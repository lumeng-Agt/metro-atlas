using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UIElements;
using MetroCore;
using static Shenzhen.TransitMesh;

namespace Shenzhen
{
    internal sealed partial class OperationsUI
    {
        sealed class Marker
        {
            public Label Name,Delta;
            public Vector3 Position;
            public int Index;
            public long On,Off;
            public float Last=-10;
        }
        readonly List<Marker> areas=new(),stops=new();
        readonly List<Rect> occupied=new();
        readonly FontDefinition face=FontDefinition.FromFont(Resources.Load<Font>("Transit"));
        readonly MetroGame game;
        readonly Simulation sim;
        readonly CityView view;
        readonly VisualElement root,map,card;
        readonly ScrollView routes;
        readonly Button[] speed=new Button[6],service=new Button[4];
        readonly Label cash,people,share,clock,tip;
        long stamp=-1;
        Label L(string name)=>root.Q<Label>(name);
        Button B(string name)=>root.Q<Button>(name);
        static void Show(VisualElement item,bool on)=>item.style.display=on?DisplayStyle.Flex:DisplayStyle.None;
        public OperationsUI(MetroGame game)
        {
            this.game=game;sim=game.Sim;view=game.View;root=view.UI.Root;
            map=root.Q("map");card=root.Q("card");routes=root.Q<ScrollView>("routes");
            cash=L("cash");people=L("people");share=L("share");clock=L("clock");tip=L("tip");
            root.Q("foot").pickingMode=PickingMode.Ignore;
            B("build").clicked+=()=>game.Build(!game.Building);
            B("undo").clicked+=game.Undo;
            B("open").clicked+=game.Open;
            B("close").clicked+=()=>game.Select(-1);
            B("list").clicked+=()=>{
                bool open=routes.resolvedStyle.display==DisplayStyle.None;
                game.Select(-1);Show(routes,open);
            };
            var mute=B("mute");
            mute.clicked+=ToggleMute;
            for(int i=0;i<speed.Length;i++)
            {
                int k=i;speed[i]=B("s"+i);
                speed[i].clicked+=()=>{if(k==0)game.Pause();else game.Speed(1<<(k-1));};
                if(i>=4)continue;
                service[i]=B("d"+i);service[i].clicked+=()=>game.Dispatch((Service)k);
            }
            SetupBusiness();SetupControls();BuildMode();Refresh();
        }
        public void ToggleMute()
        {
            game.Audio.Toggle();B("mute").EnableInClassList("on",game.Audio.Muted);
        }
        public int HitStation(Vector2 screen)
        {
            var point=RuntimePanelUtils.ScreenToPanel(root.panel,new Vector2(screen.x,Screen.height-screen.y));
            foreach(var marker in stops)
                if(Visible(marker.Name)&&marker.Name.worldBound.Contains(point))return marker.Index;
            return -1;
        }
        Label Tag(string text,Color color)
        {
            var label=new Label(text){pickingMode=PickingMode.Ignore};
            label.style.unityFontDefinition=face;label.AddToClassList("tag");label.style.backgroundColor=color;
            map.Add(label);Show(label,false);return label;
        }
        public void Area(ShenzhenOpening.Catchment area,bool home)
        {
            areas.Add(new Marker{Position=Geometry.V(area.Centre,5),
                Name=Tag((home?"住  ":"职  ")+area.Name,RGB(home?0x1664c1:0xd86612))});
        }
        public void BuildMode()
        {
            bool edit=game.Building;
            Show(design,edit&&Expert);
            Show(B("list"),!edit);Show(B("undo"),edit);Show(B("open"),edit);
            B("build").text=edit?"退出  Esc":"修地铁  B";
            B("build").EnableInClassList("edit",edit);
            B("open").SetEnabled(game.Draft.Count>=2);
            Show(L("help"),edit);Show(tip,false);
            L("help").text=$"{Number(game.Lines.Count)} 号线    {game.Draft.Count} 站     /     蓝色居住   橙色就业     /     左键落站   右键撤回   Enter 通车";
        }
        public void Preview(string text,bool shared)
        {
            Show(tip,true);tip.text=text;tip.style.backgroundColor=RGB(shared?0xa54c0c:0x15394a);
        }
        public void AddLine(Railway rail)
        {
            var line=rail.Line;
            for(int i=line.First;i<=line.Last;i++)
                stops.Add(new Marker{Index=i,Name=Tag(sim.Station(i).Name,rail.Color),Delta=Tag("",RGB(0x203d52)),
                    On=sim.Activity(i).Boarded,Off=sim.Activity(i).Alighted});
            Show(L("empty"),false);
            var b=new Button(()=>{game.Select(rail.Index);var p=rail.StationPosition((line.First+line.Last)/2);
                view.Orbit.Fly(p.x,p.z,3150);});
            b.text=$"{line.Name}    {sim.Station(line.First).Name} — {sim.Station(line.Last).Name}";
            b.style.unityFontDefinition=face;b.style.backgroundColor=rail.Color;routes.Add(b);
        }
        public void Refresh()
        {
            Show(routes,false);Show(card,game.Selected>=0&&game.SelectedStop<0);
            bool station=game.SelectedStop>=0;
            Show(property,station);
            ControlPanels();
            if(station||game.Selected>=0||game.Building){Show(ledger,false);Show(storage,false);}
            if(lastStation!=game.SelectedStop){tier=0;lastStation=game.SelectedStop;}
            for(int i=0;i<speed.Length;i++)speed[i].EnableInClassList("on",sim.Speed==(i==0?0:1<<(i-1)));
            speed[0].text=sim.Speed==0?"继续":"暂停";
            stamp=-1;
        }
        void Figures()
        {
            stamp=sim.Seconds;
            cash.text=sim.Unlimited?"无限":$"{sim.Accounts.Cash/1e8:F2} 亿";people.text=$"{sim.TodayPassengers:N0}";
            share.text=$"{sim.TodayShare*100:F1}%";clock.text=$"{sim.Current.Year}.{sim.Current.Month:00}   {stamp/3600%24:00}:{stamp/60%60:00}";
            BusinessFigures();
            if(game.Selected<0)return;
            var rail=game.Lines[game.Selected];var line=sim.Route(rail.Index);
            L("line").text=line.Name;L("line").style.backgroundColor=rail.Color;
            L("fleet").text=$"班距 {line.Headway:F0} 秒";
            var revenue=sim.Operations(rail.Index);
            int busy=line.First,total=0;
            for(int i=line.First;i<=line.Last;i++)
            {
                total+=game.Waiting(i);
                if(game.Waiting(i)>game.Waiting(busy))busy=i;
            }
            string place=game.SelectedStop<0?"全线":sim.Station(game.SelectedStop).Name;
            L("busy").text=$"全线候车  {total} 人";
            L("queue").text="最忙车站   "+sim.Station(busy).Name;
            L("finance").text=$"今日运营净额   {(revenue.Fares-revenue.Expenses)/1e8:+0.00;-0.00;0.00} 亿";
            for(int i=0;i<4;i++)service[i].EnableInClassList("on",line.RequestedInterval==Simulation.Interval((Service)i));
        }
        public void Update()
        {
            ApplyPendingInterval();
            UpdateBusiness();
            if(stamp!=sim.Seconds)Figures();
            float w=root.resolvedStyle.width,h=root.resolvedStyle.height;
            if(!(w>0&&h>0))return;
            occupied.Clear();
            if(game.Building)
            {
                var loc=view.Cam.WorldToViewportPoint(Geometry.V(game.Target.Position,5));
                tip.style.left=Mathf.Clamp(loc.x*w+32,8,w-240);
                tip.style.top=Mathf.Clamp((1-loc.y)*h+24,90,h-185);
                occupied.Add(new Rect(tip.style.left.value.value,tip.style.top.value.value,230,64));
            }
            foreach(var a in areas)Position(a,a.Position,game.Building,48);
            foreach(var s in stops)
            {
                var act=sim.Activity(s.Index);
                if(act.Boarded>s.On||act.Alighted>s.Off)
                {
                    s.Last=Time.unscaledTime;
                    s.Delta.text=act.Boarded>s.On?$"+{act.Boarded-s.On} 人":$"到站 {act.Alighted-s.Off} 人";
                }
                s.On=act.Boarded;s.Off=act.Alighted;
                Position(s,game.StationAnchor(s.Index),!game.Building&&view.Orbit.Height<12500,40);
            }
            void Position(Marker m,Vector3 world,bool visible,float offset)
            {
                var p=view.Cam.WorldToViewportPoint(world);
                float width=m.Name.text.Length*15+21;
                Rect rect=new(p.x*w-width/2,(1-p.y)*h-offset-8,width,26);
                visible&=p.z>0&&rect.x>6&&rect.xMax<w-6&&rect.y>82&&rect.yMax<h-100;
                if(visible)foreach(var other in occupied)if(other.Overlaps(rect))
                {
                    if(m.Delta==null){visible=false;break;}
                    if((other.center-rect.center).sqrMagnitude<4){visible=false;break;}
                    rect.y=(1-p.y)*h+14;
                    if(rect.yMax>=h-100){visible=false;break;}
                    foreach(var previous in occupied)if(previous.Overlaps(rect)){visible=false;break;}
                    break;
                }
                Show(m.Name,visible);
                if(visible)
                {
                    occupied.Add(rect);m.Name.style.left=rect.x;m.Name.style.top=rect.y;m.Name.style.width=width;
                }
                if(m.Delta==null)return;
                float age=(Time.unscaledTime-m.Last)/1.35f;
                Show(m.Delta,visible&&age<1);
                if(!visible||age>=1)return;
                m.Delta.style.left=p.x*w-43;
                m.Delta.style.top=rect.y>(1-p.y)*h?rect.y+28+age*28:rect.y-28-age*28;
                m.Delta.style.width=86;m.Delta.style.opacity=1-age*age;
            }
        }
    }
}
