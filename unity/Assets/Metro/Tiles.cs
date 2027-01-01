using System;
using System.IO;
using System.Collections.Generic;
using System.Threading.Tasks;
using UnityEngine;

namespace Shenzhen
{
    internal sealed class Tiles
    {
        sealed class Tile
        {
            public string File;
            public Bounds Bounds;
            public GameObject City,Shadow,Trees;
            public List<(int start,int count)> Ranges;
            public Task<(Geometry city,Geometry shade,Geometry trees)> Pending;
            public float Priority;
            public int LastSeen=-100;
            public double Started;
            public Vector3[] Clearance=Array.Empty<Vector3>();
            public Vector3[] Submitted;
            public bool Dirty;
            public int Count;
            public int Offset,Index;
            public List<Vector4> Batch;
            public float[] Scales;
        }
        readonly List<Tile> tiles=new(),queue=new(),working=new();
        readonly Plane[] planes=new Plane[6];
        readonly Camera camera;
        readonly CityView owner;
        int revision;
        Vector3 last,forward;
        float previous;
        bool refresh=true;
        public void RefreshDetail()=>refresh=true;
        bool TreesOn(float h)=>owner.QualityTier>0&&h<(owner.QualityTier==1?2700:4700);
        bool ShadowOn(float h)=>owner.QualityTier>0&&h<(owner.QualityTier==1?3600:11500);
        public int Visible {get;private set;}
        public int Loaded {get;private set;}
        public int Waiting=>queue.Count+working.Count;
        public readonly List<double> Timings=new(),WorkerMs=new();
        public Tiles(CityView view,Camera camera,string directory)
        {
            this.camera=camera;owner=view;
            var files=Directory.GetFiles(directory,"*.bin");
            Array.Sort(files,StringComparer.Ordinal);
            int offset=0;
            foreach(var file in files)
            {
                var keys=Path.GetFileNameWithoutExtension(file).Split('_');
                float x=int.Parse(keys[0])*1000+500,z=int.Parse(keys[1])*1000+500;
                tiles.Add(new Tile {Index=tiles.Count,File=file,Offset=offset,Bounds=new Bounds(new Vector3(x,90,z),new Vector3(1120,200,1120))});
                using var reader=new BinaryReader(File.OpenRead(file));
                offset+=MetroCore.Package.Open(reader,MetroCore.PackageKind.Buildings)[0].Count;
            }
        }

        static void Drop(GameObject obj)
        {
            if(!obj)return;
            UnityEngine.Object.Destroy(obj.GetComponent<MeshFilter>().sharedMesh);
            UnityEngine.Object.Destroy(obj);
        }

        public void SetBuilding(int tile,int index,float multiplier,float highlight)
        {
            var t=tiles[tile];
            if(!t.City)return;
            if(t.Batch==null){Geometry.SetBuilding(t.City.GetComponent<MeshFilter>().sharedMesh,t.Ranges[index],multiplier,highlight);return;}
            var range=t.Ranges[index];
            for(int i=range.start;i<range.start+range.count;i++)
            {
                var uv=t.Batch[i];uv.w=multiplier;t.Batch[i]=uv;
            }
        }

        readonly List<Vector4> buffer=new();
        float[] scales;
        float nextUpdate;
        public void Grow(MetroCore.Simulation sim,bool force=false)
        {
            if(!force&&Time.unscaledTime<nextUpdate)return;
            nextUpdate=Time.unscaledTime+.08f;
            scales??=new float[sim.BuildingCount];
            sim.CopyGrowth(scales);
            foreach(var tile in tiles)if(tile.City && tile.City.activeSelf)Apply(tile);
        }
        void Apply(Tile tile)
        {
            if(scales==null||!tile.City)return;
            var mesh=tile.City.GetComponent<MeshFilter>().sharedMesh;
            for(int j=0;j<tile.Ranges.Count;j++)
            {
                float next=scales[tile.Offset+j];
                if(next==tile.Scales[j])continue;
                if(tile.Batch==null){mesh.GetUVs(1,buffer);tile.Batch=buffer;}
                owner.SetBuilding(tile.Index,j,next,0);
                tile.Scales[j]=next;
            }
            if(tile.Batch==null)return;
            mesh.SetUVs(1,buffer);tile.Batch=null;
        }

        // Preserve the source footprints and indices. Only recook intersecting
        // blocks, keeping the previous mesh visible until its replacement arrives.
        public void Reserve(Railway rail,MetroCore.Simulation sim)
        {
            var samples=new List<Vector3>();
            var line=rail.Line;
            for(int i=line.First;i<=line.Last;i++)
            {
                var p=rail.StationPosition(i);
                var f=rail.StationPosition(Math.Min(i+1,line.Last))-rail.StationPosition(Math.Max(i-1,line.First));
                f=Geometry.Flat(f,0).normalized;
                for(int side=-1;side<=1;side+=2)
                    samples.Add(Geometry.Flat(p+(f*30+TransitMesh.Right(f)*17)*side,11));
                if(p.y>=0)for(int j=-5;j<=5;j++)samples.Add(Geometry.Flat(p+f*(11*j),15));
                if(i==line.Last)break;
                int k=i-line.First;
                var seg=sim.Track(line.FirstSegment+k);
                for(double d=0;d<seg.Length;d+=9)
                {
                    var q=rail.Sample(k,d);
                    if(q.y>=-1)samples.Add(Geometry.Flat(q,9));
                }
            }
            Reserve(samples);
        }
        public void Reserve(List<Vector3> samples)
        {
            foreach(var tile in tiles)
            {
                List<Vector3> local=null;
                foreach(var point in samples)
                {
                    if(tile.Bounds.SqrDistance(point)>150*150)continue;
                    local??=new List<Vector3>(tile.Clearance);
                    local.Add(point);
                }
                if(local==null)continue;
                tile.Clearance=local.ToArray();
                tile.Dirty=true;
            }
            refresh=true;
        }

        void Select(float h)
        {
            revision++;
            refresh=false;
            queue.Clear();
            Visible=0;
            last=camera.transform.position;forward=camera.transform.forward;previous=h;
            GeometryUtility.CalculateFrustumPlanes(camera,planes);
            float radius=Mathf.Clamp(3.1f*h+2600,5200,13900)*(owner.QualityTier==0?.33f:owner.QualityTier==1?.58f:1);
            foreach(var t in tiles)
            {
                t.Priority=(t.Bounds.center-last).sqrMagnitude-h*h;
                bool wanted=h<15500 && t.Priority<radius*radius && GeometryUtility.TestPlanesAABB(planes,t.Bounds);
                if(wanted)
                {
                    t.LastSeen=revision;
                    if((!t.City||t.Dirty) && t.Pending==null)queue.Add(t);
                    if(t.City)Visible+=t.Count;
                }
                if(t.City)
                {
                    if(!wanted && (revision-t.LastSeen>3||h>=15500||t.Priority>radius*radius*1.35f))
                    {
                        Drop(t.City);Drop(t.Shadow);Drop(t.Trees);t.City=t.Shadow=t.Trees=null;t.Ranges=null;
                        Loaded--;continue;
                    }
                    t.City.SetActive(wanted);
                    if(wanted)Apply(t);
                    if(t.Shadow)t.Shadow.SetActive(wanted && ShadowOn(h));
                    if(t.Trees)t.Trees.SetActive(wanted && TreesOn(h));
                }
            }
            queue.Sort((a,b)=>b.Priority.CompareTo(a.Priority));
        }

        public void Stream(float h)
        {
            float distance=Mathf.Clamp(h*.018f,5,85);
            if(refresh || (last-camera.transform.position).sqrMagnitude>distance*distance ||
               (forward-camera.transform.forward).sqrMagnitude>.000015f || Mathf.Abs(previous-h)>distance)
                Select(h);
            double begin=Time.realtimeSinceStartupAsDouble;
            for(int i=working.Count-1;i>=0;i--)
            {
                var tile=working[i];
                if(!tile.Pending.IsCompleted)continue;
                var task=tile.Pending;tile.Pending=null;working.RemoveAt(i);
                if(task.IsFaulted){Debug.LogException(task.Exception);continue;}
                if(tile.Clearance!=tile.Submitted){refresh=true;continue;}
                if(tile.LastSeen!=revision)continue;
                var result=task.Result;
                if(tile.City)
                {
                    Drop(tile.City);Drop(tile.Shadow);Drop(tile.Trees);
                    Visible-=tile.Count;Loaded--;
                }
                tile.Dirty=false;
                var name=Path.GetFileNameWithoutExtension(tile.File);
                tile.City=owner.Draw(result.city,"楼群 "+name,CityView.Buildings,230);
                tile.Shadow=owner.Draw(result.shade,"投影 "+name,CityView.Shade);
                tile.Trees=owner.Draw(result.trees,"行道树 "+name,CityView.Buildings+1);
                if(tile.Trees)tile.Trees.SetActive(TreesOn(h));
                if(tile.Shadow)tile.Shadow.SetActive(ShadowOn(h));
                tile.Ranges=result.city.Ranges;
                tile.Scales=new float[tile.Ranges.Count];
                Array.Fill(tile.Scales,1f);Apply(tile);
                tile.Count=result.city.Buildings;
                Loaded++;Visible+=tile.Count;
                double now=Time.realtimeSinceStartupAsDouble;
                Timings.Add(1000*(now-tile.Started));
                WorkerMs.Add(result.city.BuildMs);
                if(now-begin>.0022) break;
            }
            while(working.Count<6 && queue.Count>0)
            {
                int j=queue.Count-1;
                var t=queue[j];queue.RemoveAt(j);
                t.Started=Time.realtimeSinceStartupAsDouble;
                owner.Verges.TryGetValue(Path.GetFileNameWithoutExtension(t.File),out var trees);
                var mask=t.Submitted=t.Clearance;
                t.Pending=Task.Run(()=>Layers.Tile(t.File,trees,mask));working.Add(t);
            }
        }
    }
}
