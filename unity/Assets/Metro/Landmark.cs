using System.Collections.Generic;
using MetroCore;
using UnityEngine;
using static Shenzhen.TransitMesh;

namespace Shenzhen
{
    internal sealed class Landmark
    {
        public readonly int Station;
        public readonly Vector3 Position;
        readonly GameObject tower,ring;
        readonly float start;
        readonly MetroGame game;
        bool finished;

        public static bool Clear(MetroGame game,Vector3 position,int id)
        {
            foreach(var other in game.Projects)
                if(other.Station!=id&&(other.Position-position).sqrMagnitude<150*150)return false;
            for(int k=0;k<game.Sim.SectionCount;k++)
            {
                var seg=game.Sim.Track(k);
                int count=Mathf.Max(8,Mathf.CeilToInt((float)seg.Length/32));
                for(int j=0;j<=count;j++)
                    if((Geometry.V(seg.Path.At(j/(double)count))-position).sqrMagnitude<88*88)return false;
            }
            return true;
        }
        public static bool Find(MetroGame game,int stop,out Vector3 p)
        {
            var origin=Geometry.V(game.Sim.Station(stop).Position);
            for(int r=132;r<=465;r+=44)
            for(int k=0;k<24;k++)
            {
                p=origin+Quaternion.Euler(0,45+15*k,0)*Vector3.forward*r;
                if(Clear(game,p,stop)&&game.Opening.Survey.At(new Point(p.x,p.z))!=Method.Shield)return true;
            }
            p=default;return false;
        }

        public Landmark(MetroGame game,int id,Vector3 p,bool animate,Material solid,GameObject pulse)
        {
            this.game=game;Station=id;Position=p;ring=pulse;
            start=Time.unscaledTime;
            int tier=(int)game.Sim.Station(id).Tod;
            var m=new TransitMesh();var axis=Vector3.forward;
            var blue=new Color(.25f,.51f,.67f,.75f);
            var pale=new Color(.47f,.69f,.78f,.75f);
            var led=new Color(.40f,.91f,1,.45f);
            void Block(float x,float z,float y,float w,float d,float h,Color c)
                =>m.Box(new Vector3(x,y+h/2,z),axis,w,h,d,c);
            Block(0,0,0,116,88,2,White);
            for(int j=0;j<3;j++)
            {
                Block(0,0,2+j*5,104-j*4,76-j*3,4.8f,pale);
                Block(0,0,6+j*5,106-j*4,78-j*3,.92f,j==0?Lamp:White);
            }
            void Shaft(float x,float z,float w,float d,float h,Color glass)
            {
                float y=17;
                for(int j=0;j<3;j++)
                {
                    float step=h*(j==2?.24f:.38f);
                    Block(x,z,y,w,d,step,glass);
                    for(int side=-1;side<=1;side+=2)
                    for(int edge=-1;edge<=1;edge+=2)
                        Block(x+side*w*.5f,z+edge*d*.5f,y,1.05f,1.05f,step,side==edge?led:White);
                    y+=step;
                    Block(x,z,y-1.7f,w+.7f,d+.7f,1.7f,Steel);
                    Block(x,z,y-.8f,w+1,d+1,.85f,j==1?Lamp:led);
                    w-=2;d-=2;
                }
                Block(x,z,y,w,d,1,White);
                Block(x,z,y+1,w*.72f,d*.68f,5,Steel);
                Block(x,z,y+6,w*.74f,d*.72f,.8f,Lamp);
            }
            Shaft(-21,5,42,44,tier==1?32:tier==2?134:252,blue);
            Shaft(23,-10,31,34,tier==1?19:tier==2?73:139,pale);
            if(tier==3)
            {
                Shaft(26,21,26,22,79,blue);
                Block(-21,5,275,1.3f,1.3f,24,White);
                Block(-21,5,299,2,2,2,Lamp);
            }
            tower=Place("TOD / "+game.Sim.Station(id).Name,m.Bake("站区物业"),solid);
            tower.transform.position=p;
            game.View.Tiles.Reserve(new List<Vector3>{Geometry.Flat(p,73)});
            ring.transform.position=p+Vector3.up*2.3f;
            finished=!animate;ring.SetActive(animate);
            if(animate)Update();
        }
        public void Update()
        {
            if(finished)return;
            float t=Mathf.Clamp01((Time.unscaledTime-start)/2);
            tower.transform.localScale=new Vector3(1,Mathf.Max(.002f,Mathf.SmoothStep(0,1,t)),1);
            ring.transform.localScale=Vector3.one*(80+85*Mathf.Sin(Mathf.PI*t));
            if(t<1)return;
            finished=true;ring.SetActive(false);game.Audio.Complete();
            game.Hud.Completed(Station);
        }
        public void Remove()
        {
            Object.Destroy(tower.GetComponent<MeshFilter>().sharedMesh);
            Object.Destroy(tower);Object.Destroy(ring);
        }
    }
}
