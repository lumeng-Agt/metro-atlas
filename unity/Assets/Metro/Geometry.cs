using System;
using System.Collections.Generic;
using System.IO;
using UnityEngine;
using UnityEngine.Rendering;
using MetroCore;
using Shenzhen.LibTessDotNet;
using Mesh = UnityEngine.Mesh;

namespace Shenzhen
{
    // Worker-owned buffers. Creating and uploading Unity objects is restricted to Commit.
    internal sealed class Geometry
    {
        readonly List<Vector3> positions = new();
        readonly List<Vector4> data = new();
        readonly List<Vector4> detail = new();
        readonly List<int> indices = new();
        public int Buildings;
        public double BuildMs;
        public int Size => positions.Count;
        public readonly List<(int start,int count)> Ranges = new();
        public static Vector3 V(Point p,float y=0) => new((float)p.X,y,(float)p.Z);
        public static Vector3 Flat(Vector3 p,float y) => new(p.x,y,p.z);
        public static Vector4 Info(int kind,float value=1,float seed=0,float highlight=0) => new(kind,value,seed,highlight);
        public static Vector4 UV(float u,float v,float t=0,float scale=1) => new(u,v,t,scale);

        public void Add(Vector3 p,Vector4 info,Vector4 uv=default)
        {
            positions.Add(p); data.Add(info); detail.Add(uv);
        }
        void Tri(int a,int b,int c) { indices.Add(a); indices.Add(b); indices.Add(c); }
        void Pair(int i) { Tri(i,i+1,i+2); Tri(i,i+2,i+3); }
        public void Quad(Vector3 a,Vector3 b,Vector3 c,Vector3 d,Vector4 info)
        {
            Pair(Size);
            Add(a,info,UV(0,0)); Add(b,info,UV(0,1)); Add(c,info,UV(1,1)); Add(d,info,UV(1,0));
        }
        public void Ground(float y,int kind,float v=1)
        {
            const float r=230000;
            Quad(new(-r,y,-r),new(-r,y,r),new(r,y,r),new(r,y,-r),Info(kind,v));
        }

        public void Polygon(Point[][] rings,float y,Vector4 info)
        {
            // Fast fan for rectangular and convex roofs, general tessellation for coastlines and holes.
            var outer=rings[0];
            int n=OpenCount(outer);
            if(n<3)return;
            bool convex=rings.Length==1 && n<=16;
            double sign=0;
            for(int j=0;j<n && convex;j++)
            {
                var a=outer[(j+1)%n]-outer[j]; var b=outer[(j+2)%n]-outer[(j+1)%n];
                double cross=a.X*b.Z-b.X*a.Z;
                if(sign*cross<0) convex=false;
                if(cross!=0)sign=cross;
            }
            int first=Size;
            if(convex)
            {
                for(int j=0;j<n;j++)Add(V(outer[j],y),info,UV(0,1));
                for(int j=2;j<n;j++)Tri(first,first+j-1,first+j);
                return;
            }
            var tess=new Tess {UsePooling=true};
            foreach(var ring in rings)
            {
                int count=OpenCount(ring);
                if(count<3) continue;
                var path=new ContourVertex[count];
                for(int i=0;i<count;i++)
                    path[i].Position=new Vec3{X=(float)ring[i].X,Y=(float)ring[i].Z};
                tess.AddContour(path);
            }
            tess.Tessellate(WindingRule.EvenOdd, ElementType.Polygons,3);
            for(int i=0;i<tess.VertexCount;i++)
            {
                var p=tess.Vertices[i].Position;
                Add(new(p.X,y,p.Y),info,UV(0,1));
            }
            for(int i=0;i<tess.ElementCount*3;i+=3)
                Tri(first+tess.Elements[i],first+tess.Elements[i+1],first+tess.Elements[i+2]);
        }
        static int OpenCount(Point[] p) => p.Length>1 && (p[0]-p[p.Length-1]).Length<.01 ? p.Length-1:p.Length;

        // UV1 stores lateral extrusion for screen-space minimum widths, and distance for lane dashes.
        public void Strip(Vector3 a,Vector3 b,float half,Vector4 info,float widthFloor=0)
        {
            Vector3 dir=b-a;
            float len=dir.magnitude;
            if(len<.01f) return;
            Vector3 side=new Vector3(-dir.z,0,dir.x)/len;
            Pair(Size);
            void Corner(Vector3 p,float sign,float t)
            {
                var s=side*sign;
                Add(p+s*half,info,UV(s.x*widthFloor,s.z*widthFloor,sign,t));
            }
            Corner(a,-1,0); Corner(a,1,0); Corner(b,1,len); Corner(b,-1,len);
        }
        public void Line(Point[] ps,float y,float half,Vector4 style,float minWidth=0)
        {
            for(int i=1;i<ps.Length;i++)
            {
                var a=V(ps[i-1],y); var b=V(ps[i],y);
                var bleed=(b-a).normalized*Mathf.Min(half*.32f,2f);
                Strip(a-bleed,b+bleed,half,style,minWidth);
            }
        }
        public void Extrude(Point[][] rings,float bottom,float top,Vector4 side,Geometry shade=null)
        {
            foreach(var ring in rings)
            {
                int n=OpenCount(ring);
                double area=0;
                for(int i=0;i<n;i++)
                {
                    var p=ring[i];var q=ring[(i+1)%n];
                    area+=p.X*q.Z-q.X*p.Z;
                }
                for(int i=0;i<n;i++)
                {
                    var a=V(ring[i],bottom);var b=V(ring[(i+1)%n],bottom);
                    var u=Flat(a,top);var v=Flat(b,top);
                    var edge=b-a;float len=edge.magnitude;
                    if(len<.02f)continue;
                    float sun=(edge.z*-.83f+edge.x*.55f)*(area>0?1:-1)/len;
                    var d=side; d.y*=.79f+.18f*sun;
                    Pair(Size);
                    Add(a,d,UV(0,0)); Add(b,d,UV(len,0)); Add(v,d,UV(len,1)); Add(u,d,UV(0,1));
                    if(shade!=null && sun<0)
                    {
                        Vector3 off=new Vector3(.62f,0,.41f)*Math.Min(top,240);
                        var p=Flat(a,1.12f);var q=Flat(b,1.12f);
                        shade.Quad(p,p+off,q+off,q,Info(9));
                    }
                }
            }
        }

        public void Disc(Vector3 p,float radius,Vector4 style,int count=16)
        {
            int first=Size;
            Add(p,style,UV(0,0));
            for(int i=0;i<count;i++)
            {
                float a=2*Mathf.PI*i/count;
                var dir=new Vector3(Mathf.Cos(a),0,Mathf.Sin(a));
                Add(p+dir*radius,style,UV(dir.x,dir.z,1));
                Tri(first,first+i+1,first+1+(i+1)%count);
            }
        }

        public Mesh Commit(string name,float padding=0)
        {
            var mesh=new Mesh{name=name,indexFormat=Size>65000?IndexFormat.UInt32:IndexFormat.UInt16};
            mesh.SetVertices(positions);
            mesh.SetUVs(0,data);mesh.SetUVs(1,detail);
            mesh.SetTriangles(indices,0,true);
            var bounds=mesh.bounds;bounds.Expand(padding);mesh.bounds=bounds;
            mesh.UploadMeshData(Ranges.Count==0);
            return mesh;
        }

        public static void SetBuilding(Mesh mesh,(int start,int count) range,float multiplier,float highlight)
        {
            var a=new List<Vector4>();var b=new List<Vector4>();
            mesh.GetUVs(0,a);mesh.GetUVs(1,b);
            for(int i=range.start;i<range.start+range.count;i++)
            {
                var d=a[i];d.w=highlight;a[i]=d;
                var v=b[i];v.w=multiplier;b[i]=v;
            }
            mesh.SetUVs(0,a);mesh.SetUVs(1,b);
        }
    }
}
