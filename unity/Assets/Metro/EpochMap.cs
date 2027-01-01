using System.Collections.Generic;
using UnityEngine;
using MetroCore;
using static Shenzhen.TransitMesh;

namespace Shenzhen
{
    internal sealed class EpochMap
    {
        public int Year,Stations,Lines;
        public double Km,Daily;
        public long Residents;
        public readonly List<Vector3[]> Paths=new();
        public EpochMap(CityView view,int index)
        {
            var chapter=view.Profile.Chapters[index];
            Year=chapter.Year;Lines=chapter.Lines;Km=chapter.Km;Daily=chapter.Daily;
            var points=new List<Point>();
            var platforms=new HashSet<string>();
            foreach(var line in view.Lines.records)
            {
                if(line.status!="operated"&&line.status!="opened_or_completed")continue;
                if(int.Parse(line.date.Substring(0,4))>Year)continue;
                if(view.Profile.Superseded(line.name,line.date,Year))continue;
                var path=new Vector3[line.stops.Length];
                for(int j=0;j<path.Length;j++)
                {
                    var stop=line.stops[j];
                    path[j]=stop.position.At(74);
                    points.Add(new Point(stop.position.X,stop.position.Z));
                    platforms.Add(line.name.Split('号')[0]+"/"+stop.id);
                }
                Paths.Add(path);
            }
            Stations=chapter.Stations==0?platforms.Count:chapter.Stations;
            Residents=Eras.Residents(view.Game.Opening.City,points);
        }
        public GameObject Draw()
        {
            var ink=new TransitMesh();
            foreach(var path in Paths)
            {
                float d=0;
                for(int i=1;i<path.Length;i++)
                {
                    float next=d+Vector3.Distance(path[i-1],path[i]);
                    ink.Strip(path[i-1],path[i],RGB(0xf18a12),d,next,.0046f);
                    d=next;
                }
            }
            return Place("同期运营线",ink.Bake("历史叠印"),Paint(5,3026));
        }
    }

    internal sealed class Conditions
    {
        readonly CityView view;
        readonly Simulation sim;
        readonly GameObject rain;
        readonly Mesh disc;
        readonly Material warning,gold;
        readonly List<GameObject> alerts=new(),targets=new();
        public float Storm;
        Incident previous;
        int sections=-1;
        float until;
        public Conditions(CityView v)
        {
            view=v;sim=v.Game.Sim;
            var m=new TransitMesh();m.Rain();
            rain=Place("斜雨",m.Bake("雨幕"),Paint(6,3090));
            rain.transform.SetParent(v.Cam.transform,false);
            rain.SetActive(false);m.Clear();m.Circle();disc=m.Bake("定位");
            warning=Paint(3,3040);warning.SetVector("_Tint",RGB(0xff5c16));
            gold=Paint(3,3039);gold.SetVector("_Tint",RGB(0xffb016));
        }
        void Ring(List<GameObject> list,Vector3 point,float radius,Material mat)
        {
            var obj=Place("片区",disc,mat);
            obj.transform.position=point;obj.transform.localScale=Vector3.one*radius;list.Add(obj);
        }
        public void Locate(int id,bool fly)
        {
            foreach(var obj in targets)Object.Destroy(obj);
            targets.Clear();
            var ids=new HashSet<int>();
            foreach(var goal in sim.Chapter.Goals)foreach(int i in goal.Ids)ids.Add(i);
            foreach(int i in ids)
                Ring(targets,Geometry.V(sim.Config.Places[i].Position,38),(float)sim.Config.Places[i].Radius*.53f,gold);
            if(fly)view.Orbit.Fly((float)sim.Config.Places[id].Position.X,(float)sim.Config.Places[id].Position.Z,4650);
            until=Time.unscaledTime+9;
        }
        public void ClearTargets()=>until=0;
        void Refresh()
        {
            foreach(var obj in alerts)
            {
                var mesh=obj.GetComponent<MeshFilter>().sharedMesh;
                if(mesh!=disc){Object.Destroy(mesh);Object.Destroy(obj.GetComponent<MeshRenderer>().sharedMaterial);}
                Object.Destroy(obj);
            }
            alerts.Clear();
            previous=sim.Era.Event;sections=sim.SectionCount;
            if(previous==Incident.Crossing)
            {
                foreach(var port in sim.Config.Places)if(port.Port>0)Ring(alerts,Geometry.V(port.Position,12),460,warning);
                return;
            }
            if(previous==Incident.None)return;
            var ink=new TransitMesh();bool any=false;
            for(int i=0;i<sim.SectionCount;i++)
            {
                var seg=sim.Track(i);
                if(previous==Incident.Signal?i!=sim.Era.SignalSection:seg.Method!=Method.Surface&&seg.Method!=Method.Elevated)continue;
                any=true;
                for(int j=0;j<48;j++)
                    ink.Strip(Geometry.V(seg.Path.At(j/48d),20),Geometry.V(seg.Path.At((j+1)/48d),20),
                        RGB(0xff6017),j/48f,(j+1)/48f,.0055f);
                Ring(alerts,Geometry.V(seg.Path.At(.5),32),previous==Incident.Signal?350:165,warning);
            }
            if(any)alerts.Add(Place("区间限速",ink.Bake("受影响区间"),Paint(2,3022)));
        }
        public void Update()
        {
            if(Time.unscaledTime>=until&&targets.Count>0)
            {
                foreach(var obj in targets)Object.Destroy(obj);
                targets.Clear();
            }
            if(previous!=sim.Era.Event||sections!=sim.SectionCount)Refresh();
            Storm=Mathf.MoveTowards(Storm,sim.Era.Event==Incident.Typhoon?1:0,Time.unscaledDeltaTime*.85f);
            Shader.SetGlobalFloat("_Storm",Storm);
            rain.SetActive(Storm>0);
            rain.transform.localScale=Vector3.one*view.Orbit.Height*.75f;
        }
    }
}

