using System;
using System.Collections.Generic;
using MetroCore;
using UnityEngine;
using static Shenzhen.TransitMesh;

namespace Shenzhen
{
    internal sealed class MetroGame
    {
        public readonly CityView View;
        public readonly ShenzhenOpening Opening;
        public readonly Simulation Sim;
        public readonly Cues Audio;
        public readonly Traffic Traffic;
        public readonly OperationsUI Hud;
        public readonly List<Railway> Lines=new();
        public readonly List<Landmark> Projects=new();
        readonly Material gold=Ink(3,0xffc44e),glass=Paint(0,2943);
        int closed;
        public readonly List<Stop> Draft=new();
        public TrainView[] Trains=Array.Empty<TrainView>();
        public Consist[] Cars=Array.Empty<Consist>();
        readonly List<GameObject> shuttles=new();
        int[] queues=Array.Empty<int>(),loads=Array.Empty<int>();
        readonly Material solid=Paint(0,2904);
        readonly Mesh circle,preview=new();
        readonly TransitMesh ribbon=new();
        readonly GameObject cursor,trace;
        readonly List<GameObject> heat=new(),pulses=new(),pins=new();
        readonly Material alarm,normal,magnet,station;
        public bool Building {get; private set;}
        public bool Shared {get; private set;}
        public Stop Target {get; private set;}
        public int Selected=-1,SelectedStop=-1;
        int resume=1;
        bool valid,canPick;
        Vector3 down;
        Point previous=new(double.PositiveInfinity,0);
        public MetroGame(CityView view,ShenzhenOpening opening,LocalCity saved)
        {
            View=view;Opening=opening;Sim=saved?.Sim??opening.Start();
            if(saved==null)Sim.BeginBusiness(opening.Profile.Chapters[0].Start,opening.Profile.StartMonth);
            closed=Sim.ClosedMonths;
            Traffic=new Traffic(opening,Sim);
            Audio=new Cues(view.gameObject);
            var model=new TransitMesh();model.Circle();circle=model.Bake("半径");
            station=Ink(3,0x008577);alarm=Ink(3,0xff4617);normal=Ink(3,0x10a79d);magnet=Ink(3,0xff9616);
            cursor=Disc(magnet);cursor.SetActive(false);
            preview.MarkDynamic();
            trace=Place("方案",preview,Paint(2,3020));trace.SetActive(false);
            Hud=new OperationsUI(this);
            var blue=Ink(4,0x1475e6);var orange=Ink(4,0xff8121);
            foreach(var area in opening.Areas)
            {
                double from=0,to=0;
                foreach(var od in opening.Matrix)
                {
                    if(od.Home==area.Zone)from+=od.People;
                    if(od.Work==area.Zone)to+=od.People;
                }
                var obj=Disc(from>to?blue:orange);
                obj.transform.position=Geometry.V(area.Centre,4);
                obj.transform.localScale=Vector3.one*(65+Mathf.Sqrt((float)Math.Max(from,to))*3.4f);
                obj.SetActive(false);heat.Add(obj);
                Hud.Area(area,from>to);
            }
            if(saved!=null)
            {
                var style=saved.Style;
                view.Night=style.night;view.History=style.history;view.Xray=style.xray;
                if(style.muted)Hud.ToggleMute();
                view.Orbit.Set(style.focus.x,style.focus.z,style.height,style.yaw,style.pitch);
                for(int i=0;i<Sim.LineCount;i++)DrawLine(i,style.colors[i]);
                SyncFleet();
                for(int i=0;i<Sim.PassageCount*2;i++)
                {
                    var link=Sim.Connection(i);
                    if(link.From<link.To&&link.Cost>0)DrawPassage(link.From,link.To);
                }
                if(!Hud.Expert&&Sim.Speed>8)Speed(8);
                for(int i=0;i<style.stops.Length;i++)
                    Projects.Add(new Landmark(this,style.stops[i],style.sites[i],false,glass,Disc(gold)));
                if(Sim.Speed>0)resume=Sim.Speed;
                Hud.Message("已续玩   "+Sim.Current.Year+"."+Sim.Current.Month.ToString("00"));
            }
            View.Tiles.Grow(Sim,true);
        }
        static Material Ink(int mode,int hex)
        {
            var mat=Paint(mode,mode==4?3006:3030);mat.SetVector("_Tint",RGB(hex));return mat;
        }
        GameObject Disc(Material ink)=>Place("范围",circle,ink);
        public int Waiting(int i)=>queues[i*2]+queues[i*2+1];
        public void Speed(int speed)
        {
            if(speed>0)resume=speed;
            Sim.SetSpeed(speed);Hud.Refresh();
        }
        public void Pause()=>Speed(Sim.Speed==0?Math.Min(resume,Hud.Expert?16:8):0);
        public void Build(bool on)
        {
            Building=on;canPick=false;Select(-1);
            foreach(var o in heat)o.SetActive(on);
            foreach(var p in pins)p.SetActive(false);
            Draft.Clear();valid=false;Shared=false;
            previous=new(double.PositiveInfinity,0);
            cursor.SetActive(false);trace.SetActive(false);
            Hud.BuildMode();
        }
        public void Undo()
        {
            if(Draft.Count==0){Build(false);return;}
            pins[Draft.Count-1].SetActive(false);Draft.RemoveAt(Draft.Count-1);
            previous=new(double.PositiveInfinity,0);
            trace.SetActive(false);Hud.BuildMode();
        }
        // Shared tangents keep adjacent cubics C1 in distance along the alignment.
        static Curve[] Alignment(Stop[] stops)
        {
            Point Tangent(int i)
            {
                var d=stops[Math.Min(i+1,stops.Length-1)].Position-stops[Math.Max(0,i-1)].Position;
                return d*(1/Math.Max(.001,d.Length));
            }
            var curves=new Curve[stops.Length-1];
            for(int i=0;i<curves.Length;i++)
            {
                var a=stops[i].Position;var b=stops[i+1].Position;
                double handle=(b-a).Length/3;
                curves[i]=new Curve{A=a,B=a+Tangent(i)*handle,C=b-Tangent(i+1)*handle,D=b};
            }
            return curves;
        }
        public Method? Override;
        public Stock Vehicle=Stock.A6;
        public void InvalidatePreview()=>previous=new Point(double.PositiveInfinity,0);
        public void Hover(Point point)
        {
            if(!Building||(previous-point).Length<.08)return;
            previous=point;
            bool snapped=false;
            Shared=false;
            double best=220;
            string name=null;
            Point pos=point;
            for(int i=0;i<Sim.StationCount;i++)
            {
                var s=Sim.Station(i);double d=(point-s.Position).Length;
                if(d>best)continue;
                Shared=true;best=d;pos=s.Position;name=s.Name;
            }
            if(!Shared)
            {
                pos=Opening.Snap(point,out snapped);
                best=530;
                foreach(var area in Opening.Areas)
                {
                    double distance=(pos-area.Centre).Length;
                    if(distance>=best)continue;
                    name=area.Name;best=distance;
                }
            }
            if(!Shared&&name==null)
                for(int i=0;i<Opening.Profile.Places.Length;i++)
                    if((pos-Opening.Profile.Places[i].Position).Length<750){name=Opening.Profile.Places[i].Name;break;}
            Target=new Stop{Name=name??$"新站 {Sim.StationCount+Draft.Count+1:00}",Position=pos};
            cursor.SetActive(true);cursor.transform.position=Geometry.V(pos,5);
            cursor.GetComponent<MeshRenderer>().sharedMaterial=Shared?magnet:normal;
            valid=true;
            foreach(var item in Draft)if((item.Position-pos).Length<200)valid=false;
            string title=Shared?"付费区换乘":snapped?"吸附道路":"落站";
            string info=valid?title+" / "+Target.Name:"请与本站相距至少 200 m";
            var stops=new List<Stop>(Draft);
            if(valid)stops.Add(Target);
            trace.SetActive(stops.Count>=2);
            if(stops.Count>=2)
            {
                var array=stops.ToArray();var curves=Alignment(array);
                ribbon.Clear();
                for(int i=0;i<curves.Length;i++)
                for(int j=0;j<32;j++)
                {
                    float u=(i+j/32f)/curves.Length;
                    ribbon.Strip(Geometry.V(curves[i].At(j/32d),5),Geometry.V(curves[i].At((j+1)/32d),5),
                        Hue(Lines.Count),u,u+1f/(curves.Length*32),.005f);
                }
                ribbon.Upload(preview);
                if(valid)
                {
                    var builder=new NetworkBuilder();
                    int n=array.Length;
                    builder.AddLine("",new[]{array[n-2],array[n-1]},survey:Opening.Survey.At,tracks:new[]{curves[n-2]},stock:Vehicle,methodOverride:Override);
                    var seg=builder.Build().Segments[0];
                    string method=seg.Method switch {Method.Shield=>"盾构",Method.Shallow=>"浅埋",Method.Surface=>"地面",_=>"高架"};
                    double cost=seg.Cost+(n==2?320000000:160000000);
                    info+=$"\n{method}    {seg.Length/1000:F2} km    {cost/1e8:F2} 亿";
                }
            }
            Hud.Preview(info,Shared);
        }
        public bool Drop()
        {
            if(!Building||!valid)return false;
            if(pins.Count==Draft.Count)pins.Add(Disc(station));
            var pin=pins[Draft.Count];pin.SetActive(true);pin.transform.position=cursor.transform.position;
            Draft.Add(Target);Audio.Stop(Shared);valid=false;
            Hud.BuildMode();return true;
        }
        public void Open()
        {
            if(!Building||Draft.Count<2)return;
            var stops=Draft.ToArray();
            int i=Sim.AddLine(Number(Lines.Count)+" 号线",stops,Alignment(stops),Opening.Survey.At,stock:Vehicle,methodOverride:Override);
            if(i<0){Hud.Shortage();return;}
            DrawLine(i,null);
            SyncFleet();Build(false);Audio.Open();Hud.Opened(i);
        }
        public void DrawPassage(int from,int to)
        {
            var mesh=new TransitMesh();
            var a=Geometry.V(Sim.Station(from).Position,-17);
            var b=Geometry.V(Sim.Station(to).Position,-17);
            var f=(b-a).normalized;
            float len=(b-a).magnitude;
            mesh.Box((a+b)/2,f,14,6,len,RGB(0x126882));
            mesh.Box((a+b)/2+Vector3.up*3.2f,f,9,1,len,RGB(0xffaf39));
            for(float d=8;d<len;d+=16)
                mesh.Box(a+f*d+Vector3.up*4,f,6,1,3,RGB(0xfffbe1));
            foreach(int id in new[]{from,to})
            {
                var p=Lines[Sim.Station(id).Line].StationPosition(id);
                var q=Geometry.V(Sim.Station(id).Position,-17);
                mesh.Box((p+q)/2,f,17,Mathf.Abs(p.y-q.y)+9,17,RGB(0xffae33));
            }
            Place("付费换乘通道",mesh.Bake("换乘"),solid);
        }
        void DrawLine(int i,Color? saved)
        {
            var line=new Railway(Sim,i,solid,saved);Lines.Add(line);
            View.Tiles.Reserve(line,Sim);
            for(int j=line.Line.First;j<=line.Line.Last;j++)pulses.Add(Disc(normal));
            Hud.AddLine(line);
            for(int j=0;j<Projects.Count;j++)
            {
                var old=Projects[j];
                if(Landmark.Clear(this,old.Position,old.Station)||!Landmark.Find(this,old.Station,out var site))continue;
                old.Remove();Projects[j]=new Landmark(this,old.Station,site,false,glass,Disc(gold));
            }
        }
        public bool Invest(int id,Development tier)
        {
            var old=Projects.Find(a=>a.Station==id);
            Vector3 site=default;
            if(old!=null)site=old.Position;
            else if(!Landmark.Find(this,id,out site)){Hud.Message("站旁没有足够的空地");return false;}
            if(!Sim.Invest(id,tier)){Hud.Shortage();return false;}
            if(old!=null){old.Remove();Projects.Remove(old);}
            Projects.Add(new Landmark(this,id,site,true,glass,Disc(gold)));
            Hud.Refresh();
            return true;
        }
        public void Dispatch(Service level)
        {
            if(Selected<0)return;
            Hud.TrackDispatch(Selected,level);
            Sim.Dispatch(Selected,level);Lines[Selected].Setting=level;SyncFleet();Hud.Refresh();
        }
        public void SyncFleet()
        {
            var keep=new Dictionary<int,Consist>();
            for(int i=0;i<Cars.Length;i++)keep.Add(Trains[i].Id,Cars[i]);
            Trains=new TrainView[Sim.TrainCount];Cars=new Consist[Trains.Length];
            queues=new int[Sim.StationCount*2];loads=new int[Sim.SectionCount];
            Sim.CopyTransport(Trains,queues,loads);
            for(int i=0;i<Cars.Length;i++)
            {
                var t=Trains[i];
                Cars[i]=keep.TryGetValue(t.Id,out var existing)?existing:new Consist(Lines[t.Line],solid);
                keep.Remove(t.Id);
            }
            foreach(var old in keep.Values)old.Remove();
        }
        public void Select(int index,int stop=-1)
        {
            Selected=index;SelectedStop=stop;Hud.Refresh();
        }
        public void SelectAt(Vector2 mouse)
        {
            int label=Hud.HitStation(mouse);
            if(label>=0){Select(Sim.Station(label).Line,label);return;}
            float best=22*Screen.height/900f;int line=-1,stop=-1;
            for(int i=0;i<Sim.StationCount;i++)
            {
                var s=Sim.Station(i);
                var p=View.Cam.WorldToScreenPoint(StationAnchor(i));
                float d=Vector2.Distance(mouse,p);
                if(p.z<=0||d>=best)continue;
                best=d;line=s.Line;stop=i;
            }
            if(stop<0)foreach(var rail in Lines)
            for(int j=0;j<rail.Line.Last-rail.Line.First;j++)
            {
                var seg=Sim.Track(j+rail.Line.FirstSegment);
                int steps=Mathf.Max(12,(int)(seg.Length/60));
                var a=View.Cam.WorldToScreenPoint(rail.Sample(j,0));
                for(int k=1;k<=steps;k++)
                {
                    var b=View.Cam.WorldToScreenPoint(rail.Sample(j,seg.Length*k/steps));
                    Vector2 v=b-a;
                    float t=Mathf.Clamp01(Vector2.Dot(mouse-(Vector2)a,v)/Mathf.Max(.001f,v.sqrMagnitude));
                    float d=Vector2.Distance(mouse,(Vector2)a+t*v);
                    if(a.z>0&&b.z>0&&d<best){line=rail.Index;best=d;}
                    a=b;
                }
            }
            Select(line,stop);
        }
        public Vector3 StationAnchor(int i)
        {
            var p=Lines[Sim.Station(i).Line].StationPosition(i);
            if(!View.Xray)p.y=Mathf.Max(5,p.y);
            return p;
        }
        public void InputFrame(bool over)
        {
            if(Input.GetKeyDown(KeyCode.E)&&(Input.GetKey(KeyCode.LeftControl)||Input.GetKey(KeyCode.RightControl)))Hud.ExpertMode(!Hud.Expert);
            if(Input.GetKeyDown(KeyCode.B))Build(!Building);
            if(Input.GetKeyDown(KeyCode.Escape))Build(false);
            if(Input.GetKeyDown(KeyCode.Space))Pause();
            for(int i=0;i<(Hud.Expert?5:4);i++)if(Input.GetKeyDown((KeyCode)((int)KeyCode.Alpha1+i)))Speed(1<<i);
            var mouse=Input.mousePosition;
            if(Building)
            {
                if(Input.GetKeyDown(KeyCode.Return)){Open();return;}
                if(!over&&Input.GetMouseButtonDown(1)){Undo();return;}
                if(over||!Building)return;
                var p=View.Orbit.Floor(mouse);Hover(new Point(p.x,p.z));
                if(Input.GetMouseButtonDown(0))Drop();
                return;
            }
            if(Input.GetMouseButtonDown(0)){down=mouse;canPick=!over;}
            if(Input.GetMouseButtonUp(0)&&canPick&&!over&&(down-mouse).magnitude<6)SelectAt(mouse);
        }
        public void Tick()
        {
            Sim.AdvanceFrame(TimeSpan.FromTicks((long)(Time.unscaledDeltaTime*TimeSpan.TicksPerSecond)));
            if(closed!=Sim.ClosedMonths)
            {
                closed=Sim.ClosedMonths;Audio.Month();Hud.Month();
                if(!View.Verifying&&Sim.LineCount>0)LocalCity.Write(this,"auto");
            }
            foreach(var project in Projects)project.Update();
            View.Tiles.Grow(Sim);
            Traffic.Update();
            if(Sim.TrainCount!=Trains.Length)SyncFleet();
            Sim.CopyTransport(Trains,queues,loads);
            for(int i=0;i<Trains.Length;i++)Cars[i].Move(Trains[i],Sim.Track(Trains[i].Section));
            int count=0;
            if(Hud.Expert)
            for(int i=0;i<Trains.Length;i++)
            {
                if(!Trains[i].ShortTurn)continue;
                if(count==shuttles.Count)shuttles.Add(Disc(gold));
                var mark=shuttles[count++];mark.SetActive(true);
                mark.transform.position=Cars[i].Position+Vector3.up*6;
                mark.transform.localScale=Vector3.one*Mathf.Max(13,View.Orbit.Height*.009f);
            }
            for(int i=count;i<shuttles.Count;i++)shuttles[i].SetActive(false);
            foreach(var line in Lines)line.Light();
            float h=View.Orbit.Height;
            if(Building)
            {
                cursor.transform.localScale=Vector3.one*Mathf.Max(Shared?74:13,h*(Shared?.032f:.015f));
                for(int i=0;i<Draft.Count;i++)pins[i].transform.localScale=Vector3.one*Mathf.Max(10,h*.009f);
            }
            for(int i=0;i<pulses.Count;i++)
            {
                var obj=pulses[i];int waiting=Waiting(i);
                bool full=Sim.Activity(i).CrowdedUntil>Sim.Seconds||waiting>=70;
                obj.GetComponent<MeshRenderer>().sharedMaterial=full?alarm:normal;
                obj.transform.position=StationAnchor(i);
                float radius=Mathf.Max(12,h*.007f)*(1+Mathf.Min(1.25f,waiting/80f));
                if(full)radius*=1+.13f*Mathf.Sin((float)Sim.TimeSeconds*1.7f);
                obj.transform.localScale=Vector3.one*radius;
            }
            Hud.Update();
        }
    }
}
