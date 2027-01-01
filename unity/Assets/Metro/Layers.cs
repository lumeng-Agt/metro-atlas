using System;
using System.IO;
using System.Collections.Generic;
using UnityEngine;
using MetroCore;
using static Shenzhen.Geometry;

namespace Shenzhen
{
    internal static class Layers
    {
        // M1 preserves the clipped land polygons. Edges shared by a pair of
        // polygons form an internal boundary and must not receive a beach.
        static void Coast(Geometry bank,HashSet<(Vector3 a,Vector3 b)> edges,Geo projection)
        {
            foreach(var edge in edges)
            {
                var delta=edge.b-edge.a;
                if(delta.sqrMagnitude<.01f)continue;
                // A tile edge meeting a coast can be split on just one side.
                if(Mathf.Min(Mathf.Abs(delta.x),Mathf.Abs(delta.z))<delta.magnitude*.009f)
                {
                    var a=projection.Inverse(new Point(edge.a.x,edge.a.z));
                    var b=projection.Inverse(new Point(edge.b.x,edge.b.z));
                    bool Boundary(double u,double v)=>Math.Abs(u-v)<1e-6 && Math.Abs(u*20-Math.Round(u*20))<.00002;
                    if(Boundary(a.lon,b.lon)||Boundary(a.lat,b.lat))continue;
                }
                bank.Strip(edge.a,edge.b,5,Info(5),.00145f);
            }
        }

        public static Geometry[] Terrain(string file,Geo projection)
        {
            using var r=new BinaryReader(File.OpenRead(file));
            var earth=new Geometry();var bank=new Geometry();var gardens=new Geometry();
            var water=new Geometry();var hills=new Geometry();
            var boundary=new HashSet<(Vector3,Vector3)>();
            foreach(var g in Package.Open(r,PackageKind.Terrain))
            {
                r.BaseStream.Position=g.Offset;
                for(int i=0;i<g.Count;i++)
                {
                    r.ReadString();float elevation=r.ReadSingle();
                    var rings=Package.ReadRings(r);
                    switch(g.Key)
                    {
                        case 0:
                            earth.Polygon(rings,0,Info(0));
                            earth.Extrude(rings,-5,0,Info(0));
                            foreach(var ring in rings)
                            for(int j=1;j<ring.Length;j++)
                            {
                                var a=V(ring[j-1],.06f);var b=V(ring[j],.06f);
                                var key=a.x<b.x || a.x==b.x&&a.z<b.z?(a,b):(b,a);
                                if(!boundary.Add(key))boundary.Remove(key);
                            }
                            break;
                        case 1:
                            water.Polygon(rings,.48f,Info(2));
                            foreach(var p in rings)bank.Line(p,.51f,1.5f,Info(5),.00016f);
                            break;
                        case 2:
                            water.Line(rings[0],.56f,3,Info(2),.00027f);break;
                        case 3:
                            gardens.Polygon(rings,.27f,Info(3,.95f+i%7*.012f));break;
                        case 4:
                            hills.Polygon(rings,elevation,Info(4,1,elevation));
                            hills.Extrude(rings,-.1f,elevation,Info(4,.96f,elevation));
                            hills.Line(rings[0],elevation+.1f,2,Info(5),.00035f);
                            break;
                    }
                }
            }
            Coast(bank,boundary,projection);
            return new[]{earth,bank,gardens,water,hills};
        }

        public static Geometry[] Roads(string file,Dictionary<string,List<Vector3>> verges,CityProfile profile)
        {
            using var r=new BinaryReader(File.OpenRead(file));
            var result=new[]{new Geometry(),new Geometry(),new Geometry(),new Geometry()};
            float[] widths={10,7,5,3.3f};
            float[] floor={.00085f,.00065f,.00055f,.00045f};
            foreach(var g in Package.Open(r,PackageKind.Roads))
            {
                if(g.Key==100) continue;
                var mesh=result[g.Key];
                r.BaseStream.Position=g.Offset;
                for(int i=0;i<g.Count;i++)
                {
                    string street=r.ReadString();
                    bool trunk=Array.IndexOf(profile.PriorityRoads??profile.Corridor,street)>=0;
                    var ps=new Point[r.ReadInt32()];
                    for(int j=0;j<ps.Length;j++)ps[j]=Package.ReadPoint(r);
                    mesh.Line(ps,trunk?1.05f:.98f-.08f*g.Key,widths[g.Key],Info(6,g.Key,trunk?1:0),trunk?.0025f:floor[g.Key]);
                    if(g.Key==0 || g.Key==3) continue;
                    float carry=11;
                    for(int j=1;j<ps.Length;j++)
                    {
                        var a=V(ps[j-1]);var edge=V(ps[j])-a;
                        float length=edge.magnitude;
                        if(length<.1f)continue;
                        var along=edge/length;
                        var side=new Vector3(-along.z,0,along.x)*(widths[g.Key]+4.8f);
                        for(;carry<length;carry+=23)
                        {
                            for(int sign=-1;sign<=1;sign+=2)
                            {
                                var p=a+along*carry+side*sign;
                                var key=Mathf.FloorToInt(p.x/1000)+"_"+Mathf.FloorToInt(p.z/1000);
                                if(!verges.TryGetValue(key,out var list))verges[key]=list=new();
                                list.Add(p);
                            }
                        }
                        carry-=length;
                    }
                }
            }
            return result;
        }

        // The y coordinate of each sample stores a horizontal clearance radius.
        static bool Intersects(Point[] ring,Vector3[] clearance)
        {
            if(clearance.Length==0)return false;
            double x0=ring[0].X,x1=x0,z0=ring[0].Z,z1=z0;
            foreach(var p in ring)
            {
                x0=Math.Min(x0,p.X);x1=Math.Max(x1,p.X);
                z0=Math.Min(z0,p.Z);z1=Math.Max(z1,p.Z);
            }
            foreach(var q in clearance)
            {
                if(q.x<x0-q.y||q.x>x1+q.y||q.z<z0-q.y||q.z>z1+q.y)continue;
                bool inside=false;
                var a=ring[ring.Length-1];
                foreach(var b in ring)
                {
                    var d=b-a;
                    if((a.Z>q.z)!=(b.Z>q.z) && q.x<a.X+d.X*(q.z-a.Z)/d.Z)inside=!inside;
                    var v=new Point(q.x-a.X,q.z-a.Z);
                    double t=Math.Clamp((v.X*d.X+v.Z*d.Z)/Math.Max(1e-9,d.X*d.X+d.Z*d.Z),0,1);
                    if((v-d*t).Length<=q.y)return true;
                    a=b;
                }
                if(inside)return true;
            }
            return false;
        }
        public static (Geometry city,Geometry shade,Geometry trees) Tile(string file,List<Vector3> verges,Vector3[] clearance)
        {
            var clock=System.Diagnostics.Stopwatch.StartNew();
            var mesh=new Geometry();var shade=new Geometry();
            using var r=new BinaryReader(File.OpenRead(file));
            var g=Package.Open(r,PackageKind.Buildings)[0];
            r.BaseStream.Position=g.Offset;
            for(int i=0;i<g.Count;i++)
            {
                var p=Package.ReadPoint(r);
                float h=r.ReadSingle();
                var rings=Package.ReadRings(r);
                int start=mesh.Size;
                if(Intersects(rings[0],clearance))
                {
                    mesh.Ranges.Add((start,0));
                    mesh.Polygon(rings,1.04f,Info(8,.88f));
                    continue;
                }
                float seed=Mathf.Abs((float)(p.X*.271+p.Z*.167))%1;
                mesh.Polygon(rings,h,Info(8,1,seed));
                mesh.Extrude(rings,1,h,Info(7,1,seed),shade);
                if(h>25 && rings[0].Length>=5 && rings[0].Length<=9)
                {
                    // Recessed rooftop volume, derived from the footprint.
                    var cap=Array.ConvertAll(rings[0],q=>p+(q-p)*.38);
                    mesh.Polygon(new[]{cap},h+2.6f,Info(8,.955f,seed));
                    mesh.Extrude(new[]{cap},h,h+2.6f,Info(7,.94f,seed));
                }
                mesh.Ranges.Add((start,mesh.Size-start));
                mesh.Buildings++;
            }
            var trees=new Geometry();
            if(verges!=null)
                foreach(var p in verges)
                {
                    float u=Mathf.Abs((p.x*.197f+p.z*.047f)%1);
                    float radius=2.35f+u*1.65f;
                    var mid=Flat(p,1.1f+1.28f*radius);
                    var top=mid+Vector3.up*(radius*1.32f);
                    var basePoint=mid-Vector3.up*radius;
                    for(int k=0;k<6;k++)
                    {
                        float a=k*Mathf.PI/3,b=(k+1)*Mathf.PI/3;
                        var q=mid+new Vector3(Mathf.Cos(a),0,Mathf.Sin(a))*radius;
                        var s=mid+new Vector3(Mathf.Cos(b),0,Mathf.Sin(b))*radius;
                        var bevel=Vector3.up*radius*.55f;
                        var r1=Vector3.Lerp(q,mid,.26f)+bevel;
                        var r2=Vector3.Lerp(s,mid,.26f)+bevel;
                        trees.Quad(r1,top,r2,r2,Info(10,1.09f-.08f*Mathf.Cos(a),u));
                        trees.Quad(q,r1,r2,s,Info(10,.94f-.18f*Mathf.Cos(a),u));
                        trees.Quad(q,s,basePoint,basePoint,Info(10,.73f-.13f*Mathf.Cos(a),u));
                    }
                    shade.Disc(Flat(p,1.14f)+new Vector3(2,0,1),radius*1.14f,Info(9),7);
                }
            mesh.BuildMs=clock.Elapsed.TotalMilliseconds;
            return (mesh,shade,trees);
        }

        [Serializable] internal class Coord { public float X,Z; public Vector3 At(float y)=>new(X,y,Z); }
        [Serializable] internal class StopData {public string name,id; public Coord position;}
        [Serializable] internal class Route {public string name,date,status; public StopData[] stops;}
        [Serializable] internal class History {public Route[] routes,records;}

        public static Geometry Rail(History data)
        {
            var history=new Geometry();
            string[] palette={"2D9B65","C97637","1899C9","CD4153","9B5DAD","55B7A7","51A696","485984","BC7241",
                "83765F","E06989","965533","8962A9","D68538","7E6245","214E9B","15989D"};
            int line=0;
            foreach(var path in data.routes)
            {
                ColorUtility.TryParseHtmlString("#"+palette[line],out var c);
                var style=new Vector4(11,c.r,c.g,c.b);
                float y=7+line*.25f;
                Vector3 last=default;
                foreach(var stop in path.stops)
                {
                    var p=stop.position.At(y);
                    if(last!=default) history.Strip(last,p,6,style,.0034f);
                    history.Disc(p+Vector3.up*5,24,Info(13,1),14);
                    last=p;
                    if((line==1||line==8)&&stop.name=="莲塘")break;
                }
                line++;
            }
            return history;
        }
    }
}
