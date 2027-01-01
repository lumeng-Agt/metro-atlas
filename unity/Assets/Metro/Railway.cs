using UnityEngine;
using MetroCore;
using static Shenzhen.TransitMesh;

namespace Shenzhen
{
    internal sealed class Railway
    {
        readonly Simulation sim;
        public readonly Line Line;
        public readonly int Index;
        public readonly Color Color;
        public readonly Mesh Body,Cab;
        readonly Material trace;
        readonly double[][] lengths;
        readonly float[] levels;
        readonly float lit;
        public Service Setting=Service.Regular;
        public static float Height(Method m)=>m==Method.Shield?-30:m==Method.Shallow?-15:m==Method.Elevated?13.5f:2.2f;
        public Railway(Simulation sim,int index,Material solid,Color? saved=null)
        {
            this.sim=sim;Index=index;Line=sim.Route(index);Color=saved??Hue(index);Setting=Line.Setting;
            Body=Car(Color,false);Cab=Car(Color,true);
            levels=new float[Line.Last-Line.First+1];
            lengths=new double[levels.Length-1][];
            for(int k=0;k<levels.Length;k++)
            {
                float a=Height(sim.Track(Line.FirstSegment+Mathf.Min(k,levels.Length-2)).Method);
                float b=Height(sim.Track(Line.FirstSegment+Mathf.Max(0,k-1)).Method);
                levels[k]=a<0||b<0?Mathf.Min(a,b):Mathf.Max(a,b);
            }
            var infrastructure=new TransitMesh();var map=new TransitMesh();
            for(int k=0;k<lengths.Length;k++)
            {
                var seg=sim.Track(Line.FirstSegment+k);
                var span=lengths[k]=new double[65];
                for(int j=1;j<=64;j++)span[j]=span[j-1]+(seg.Path.At(j/64d)-seg.Path.At((j-1)/64d)).Length;
            }
            // A car can straddle two sections. Complete the arc tables before
            // sampling any mesh, including points a rounding unit past a joint.
            for(int k=0;k<lengths.Length;k++)
            {
                var seg=sim.Track(Line.FirstSegment+k);
                int n=Mathf.Max(8,Mathf.CeilToInt((float)seg.Length/14));
                for(int j=0;j<n;j++)
                {
                    var a=Sample(k,seg.Length*j/n);
                    var b=Sample(k,j+1==n?seg.Length:seg.Length*(j+1)/n);
                    float u=(k+j/(float)n)/lengths.Length;
                    map.Strip(a,b,Color,u,u+1f/(lengths.Length*n));
                    Viaduct(infrastructure,a,b,j,seg.Method);
                }
            }
            for(int j=0;j<levels.Length;j++)Station(infrastructure,j);
            Place(Line.Name+" / 土建",infrastructure.Bake(Line.Name),solid);
            trace=Paint(1,3010);
            Place(Line.Name+" / 导向线",map.Bake("线网"),trace);
            lit=Time.unscaledTime-(saved.HasValue?3:0);trace.SetFloat("_Phase",saved.HasValue?2:0);
        }

        public void Light()
        {
            float age=Time.unscaledTime-lit;
            if(age<2.5f)trace.SetFloat("_Phase",age*.55f);
        }
        public Vector3 StationPosition(int global)=>Geometry.V(sim.Station(global).Position,levels[global-Line.First]);
        public Vector3 Sample(int k,double distance)
        {
            if(k>0 && distance<0)return Sample(k-1,sim.Track(Line.FirstSegment+k-1).Length+distance);
            var s=sim.Track(Line.FirstSegment+k);
            if(distance>s.Length && k<lengths.Length-1)return Sample(k+1,distance-s.Length);
            var arc=lengths[k];
            int low=0,high=64;
            while(high-low>1){int mid=(low+high)/2;if(arc[mid]<distance)low=mid;else high=mid;}
            double t=(low+(distance-arc[low])/System.Math.Max(.00001,arc[high]-arc[low]))/64d;
            float len=(float)s.Length,d=(float)distance;
            float ramp=Mathf.Min(len*.45f,480);
            float y=Height(s.Method);
            if(d<ramp)y=Mathf.SmoothStep(levels[k],y,Mathf.InverseLerp(60,ramp,d));
            if(len-d<ramp)y=Mathf.SmoothStep(levels[k+1],y,Mathf.InverseLerp(60,ramp,len-d));
            return Geometry.V(s.Path.At(t),y);
        }

        void Viaduct(TransitMesh m,Vector3 a,Vector3 b,int j,Method method)
        {
            float length=(b-a).magnitude;
            Vector3 c=(a+b)*.5f,f=(b-a).normalized,r=Right(f),up=Vector3.up;
            bool tunnel=method==Method.Shallow||method==Method.Shield;
            void Beam(float dx,float y,float width,float h,Color color)
                =>m.Box(c+r*dx+up*y,f,width,h,length+.22f,color);
            Beam(0,-1.05f,12,1.7f,tunnel?Steel:Cement);
            if(c.y>5 && j%3==0)
            {
                m.Box(c-up*(c.y*.5f+.5f),f,2.5f,c.y-1,2.4f,Cement);
                m.Box(c-up*2.35f,f,9,1.4f,2.75f,White);
                m.Box(c-up*(c.y-1.25f),f,4.4f,1.4f,3.25f,Cement);
            }
            for(int side=-1;side<=1;side+=2)
            {
                Beam(side*5.94f,-.19f,.54f,1.65f,White);
                Beam(side*6.24f,-.32f,.22f,.79f,Color);
                if(tunnel)
                {
                    Beam(side*6,1,.46f,2,Steel);
                    Beam(side*6,2.14f,.56f,.36f,new Color(.28f,1,.87f,.48f));
                }
                for(int k=-1;k<=1;k+=2) Beam(side*3.05f+k*.79f,.19f,.22f,.28f,tunnel?White:Steel);
            }
            for(int k=0;k<4;k++)m.Box(Vector3.Lerp(a,b,(k+.5f)/4)-up*.04f,Right(f),.48f,.19f,9.4f,Steel);
        }
        void Station(TransitMesh m,int j)
        {
            int stop=Line.First+j;
            var p=StationPosition(stop);
            var f=(StationPosition(Mathf.Min(stop+1,Line.Last))-StationPosition(Mathf.Max(stop-1,Line.First))).normalized;
            f.y=0;f.Normalize();
            var right=Right(f);
            void Part(Vector3 origin,float x,float y,float z,float w,float h,float l,Color color)
                =>m.Box(origin+right*x+Vector3.up*y+f*z,f,w,h,l,color);
            Part(p,0,-1.6f,0,26,2,115,Steel);
            for(int side=-1;side<=1;side+=2)
            {
                Part(p,side*8.7f,.28f,0,7,1.5f,112,White);
                Part(p,side*5.5f,1.13f,0,.48f,.2f,111,Lamp);
                Part(p,side*12,1,0,1,2.8f,115,Color);
                if(p.y<0)
                {
                    Part(p,side*11.5f,2,0,1,4,110,Glass);
                    Part(p,side*11.5f,4,0,1.5f,.65f,111,Lamp);
                }
                else
                {
                    for(int i=-3;i<=3;i++)Part(p,side*9,3,i*14,.65f,5,.65f,Steel);
                    Part(p,side*9,5.4f,0,8,.6f,104,White);
                    Part(p,side*9,5.06f,0,8.2f,.44f,104,Color);
                }
                var g=Geometry.Flat(p,1);
                Part(g,side*17,2.6f,side*30,6,5,18,Glass);
                Part(g,side*17,5.4f,side*30,7,.8f,20,Color);
                Part(g,side*17,5.96f,side*30,6.6f,.4f,19,White);
                Part(g,side*17,3.8f,side*30,6.2f,.26f,18.2f,Lamp);
                if(p.y>5)Part(g,side*11,p.y*.5f,side*30,5,p.y,7,Cement);
            }
        }
    }

    internal sealed class Consist
    {
        readonly Transform[] cars;
        readonly MeshRenderer[] walls;
        readonly MaterialPropertyBlock props=new();
        readonly Railway line;
        int previous=-1;
        public Vector3 Position;
        public Consist(Railway line,Material material)
        {
            this.line=line;
            cars=new Transform[line.Line.Stock==Stock.A8?8:6];walls=new MeshRenderer[cars.Length];
            for(int i=0;i<cars.Length;i++)
            {
                var car=Place(line.Line.Name+" / 车 "+i,i==0?line.Cab:line.Body,material);
                cars[i]=car.transform;walls[i]=car.GetComponent<MeshRenderer>();
            }
        }
        public void Move(TrainView v,Segment seg)
        {
            int k=v.Section-line.Line.FirstSegment;
            if(previous!=v.Passengers)
            {
                previous=v.Passengers;props.SetFloat("_Load",v.Passengers/(float)line.Line.Capacity);
                for(int j=0;j<cars.Length;j++)walls[j].SetPropertyBlock(props);
            }
            for(int j=0;j<cars.Length;j++)
            {
                double d=v.Progress*seg.Length+v.Direction*((cars.Length-1)*.5-j)*19.6;
                var a=line.Sample(k,d-9);var b=line.Sample(k,d+9);
                var f=(b-a).normalized*v.Direction;
                var center=(a+b)*.5f+Right(f)*3.05f+Vector3.up*.38f;
                cars[j].SetPositionAndRotation(center,Quaternion.LookRotation(f));
                if(j==1)Position=center;
            }
        }
        public void Remove(){foreach(var car in cars)Object.Destroy(car.gameObject);}
    }
}

