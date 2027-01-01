using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;

namespace Shenzhen
{
    // Track, platform and rolling stock are all authored in metres.
    internal sealed class TransitMesh
    {
        readonly List<Vector3> verts=new();
        readonly List<Vector4> uv=new();
        readonly List<Color32> colors=new();
        readonly List<int> tris=new();
        public static readonly Color White=RGB(0xf9f8ed), Cement=RGB(0xbcc7c6), Steel=RGB(0x435a67),
            Glass=new(.12f,.25f,.32f,.12f),Lamp=new(1,.93f,.58f,.45f);
        public static Color RGB(int rgb)=>new Color32((byte)(rgb>>16),(byte)(rgb>>8),(byte)rgb,255);
        public static readonly Color[] Palette={RGB(0x008976),RGB(0xd74752),RGB(0x2278c7),RGB(0x9156b3),RGB(0xec8226),RGB(0x254981)};
        public static readonly int[] Numbers={1,4,2,3,5,6};
        public static int Number(int index)=>index<Numbers.Length?Numbers[index]:index+1;
        public static Color Hue(int i)=>Palette[i%Palette.Length];
        public static Vector3 Right(Vector3 f)=>new Vector3(f.z,0,-f.x).normalized;

        public void Clear(){verts.Clear();uv.Clear();colors.Clear();tris.Clear();}
        void Vertex(Vector3 p,Color c,Vector4 param=default)
        {verts.Add(p);colors.Add(c);uv.Add(param);}
        void Face(int a,int b,int c,int d)
        {tris.Add(a);tris.Add(b);tris.Add(c);tris.Add(a);tris.Add(c);tris.Add(d);}
        void Quad(Vector3 a,Vector3 b,Vector3 c,Vector3 d,Color color,float light)
        {
            int n=verts.Count;Face(n,n+1,n+2,n+3);
            color.r*=light;color.g*=light;color.b*=light;
            Vertex(a,color);Vertex(b,color);Vertex(c,color);Vertex(d,color);
        }
        public void Box(Vector3 center,Vector3 f,float width,float height,float length,Color color)
        {
            Vector3 x=Right(f)*(width*.5f),z=f*(length*.5f),up=Vector3.up*height;
            Vector3 a=center-x-z-up*.5f,b=a+x*2,c=b+z*2,d=c-x*2;
            Quad(a+up,b+up,c+up,d+up,color,1);
            Quad(a,b,c,d,color,.55f);
            Quad(a,b,b+up,a+up,color,.85f);
            Quad(c,d,d+up,c+up,color,.72f);
            Quad(b,c,c+up,b+up,color,.71f);
            Quad(d,a,a+up,d+up,color,.93f);
        }
        public void Strip(Vector3 p,Vector3 q,Color c,float start,float end,float width=.0032f)
        {
            var f=(q-p).normalized;
            var right=Right(f);
            int n=verts.Count;
            void Add(Vector3 a,float s,float t)
            {
                var d=right*s;
                Vertex(a+d*2.8f,c,new Vector4(d.x*width,d.z*width,s,t));
            }
            Add(p-f,-1,start);Add(p-f,1,start);Add(q+f,1,end);Add(q+f,-1,end);
            Face(n,n+1,n+2,n+3);
        }
        public void Rain()
        {
            var random=new System.Random(1998);
            for(int i=0;i<3300;i++)
            {
                var p=new Vector3((float)random.NextDouble(),(float)random.NextDouble(),.2f+(float)random.NextDouble()*.75f);
                float k=(float)random.NextDouble(),r=.0004f+k*.00055f,h=.013f+.045f*k;
                int n=verts.Count;
                Vertex(p,White,new Vector4(k,-r,0,0));Vertex(p,White,new Vector4(k,r,0,0));
                Vertex(p,White,new Vector4(k,r+h*.31f,h,0));Vertex(p,White,new Vector4(k,-r+h*.31f,h,0));
                Face(n,n+1,n+2,n+3);
            }
        }
        public void Circle()
        {
            for(int j=0;j<4;j++)
            {
                float x=j==0||j==3?-1:1,z=j<2?-1:1;
                Vertex(new(x,0,z),White,new Vector4(x,z,0,0));
            }
            Face(0,1,2,3);
        }
        public void Upload(Mesh mesh)
        {
            mesh.Clear();mesh.indexFormat=verts.Count>=65535?IndexFormat.UInt32:IndexFormat.UInt16;
            mesh.SetVertices(verts);mesh.SetColors(colors);mesh.SetUVs(0,uv);mesh.SetTriangles(tris,0);
            var bounds=mesh.bounds;bounds.Expand(450);mesh.bounds=bounds;
        }
        public Mesh Bake(string name){var mesh=new Mesh{name=name};Upload(mesh);return mesh;}
        public static Material Paint(int mode,int queue)
        {
            var mat=new Material(Resources.Load<Shader>("TransitModel")){renderQueue=queue};
            mat.SetFloat("_Mode",mode);
            if(mode!=0){mat.SetFloat("_Test",8);mat.SetFloat("_Write",0);}
            return mat;
        }
        public static GameObject Place(string name,Mesh mesh,Material mat)
        {
            var obj=new GameObject(name,typeof(MeshFilter),typeof(MeshRenderer));
            obj.GetComponent<MeshFilter>().sharedMesh=mesh;
            var r=obj.GetComponent<MeshRenderer>();
            r.sharedMaterial=mat;r.shadowCastingMode=ShadowCastingMode.Off;r.receiveShadows=false;
            r.lightProbeUsage=LightProbeUsage.Off;r.reflectionProbeUsage=ReflectionProbeUsage.Off;
            return obj;
        }
        public static Mesh Car(Color line,bool cab)
        {
            var m=new TransitMesh();var f=Vector3.forward;
            void Part(float x,float y,float z,float w,float h,float l,Color c)=>m.Box(new(x,y,z),f,w,h,l,c);
            Part(0,.45f,0,2.8f,.7f,17.8f,Steel);
            Part(0,1.8f,0,3.12f,2.72f,18.6f,White);
            Part(0,1.26f,0,3.18f,.43f,18.74f,line);
            Part(0,3.19f,0,3.16f,.19f,18.7f,line);
            Part(0,3.34f,0,2.93f,.17f,18.2f,White);
            for(int i=-1;i<=1;i+=2)
            {
                Part(0,3.57f,5*i,1.9f,.36f,3.7f,Cement);
                for(int j=0;j<10;j++)
                {
                    float z=-8.15f+j*1.8f;
                    Part(i*1.57f,2.22f,z,.09f,1.1f,1.52f,Glass);
                    if(j==2||j==7)Part(i*1.58f,1.76f,z,.1f,2.5f,.09f,Steel);
                }
                Part(0,2.29f,9.32f*i,2.78f,1.31f,.1f,Glass);
                Part(i*.95f,1.07f,9.4f,.56f,.29f,.16f,cab?Lamp:Steel);
            }
            return m.Bake("车厢");
        }
    }
}
