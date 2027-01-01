using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UIElements;
using UnityEngine.Profiling;
using MetroCore;
using Button=UnityEngine.UIElements.Button;

namespace Shenzhen
{
    internal sealed class MapUI
    {
        readonly CityView view;
        public VisualElement Root=>root;
        readonly VisualElement root,map,choices,metrics;
        readonly VisualElement[] clickable;
        readonly Button time,xray,history,north;
        readonly Label scale,metres,mode;
        readonly VisualElement ruler;
        readonly List<(Label label,Vector3 world,int level)> labels=new();
        readonly List<Rect> occupied=new();
        readonly VisualElement sun;
        float stamp,angle=-999;
        int frames;

        public MapUI(CityView view)
        {
            this.view=view;
            var settings=UnityEngine.Object.Instantiate(Resources.Load<PanelSettings>("MetroPanel"));
            settings.scaleMode=PanelScaleMode.ScaleWithScreenSize;
            settings.referenceResolution=new Vector2Int(1600,900);
            settings.match=.46f;
            var hud=new GameObject("深圳 / 导视");
            hud.SetActive(false);
            var doc=hud.AddComponent<UIDocument>();
            doc.panelSettings=settings;doc.visualTreeAsset=Resources.Load<VisualTreeAsset>("Metro");
            hud.SetActive(true);
            root=doc.rootVisualElement;
            root.style.flexGrow=1;
            root.styleSheets.Add(Resources.Load<StyleSheet>("Controls"));
            root.style.unityFont=Resources.Load<Font>("Transit");
            root.pickingMode=PickingMode.Ignore;
            map=root.Q("map");choices=root.Q("choices");metrics=root.Q("settings");
            scale=root.Q<Label>("scale");metres=root.Q<Label>("metres");ruler=root.Q("ruler");
            time=root.Q<Button>("time");xray=root.Q<Button>("xray");history=root.Q<Button>("history");north=root.Q<Button>("north");
            var locate=root.Q<Button>("locate");
            var stats=root.Q<Button>("stats");
            clickable=new[]{root.Q("left"),root.Q("right"),choices,metrics,root.Q("design"),north,root.Q("numbers"),root.Q("dock"),root.Q("card"),root.Q("routes"),root.Q("ledger"),root.Q("property"),root.Q("storage"),root.Q("feed")};
            Label Caption(Button button,int width,int start)
            {
                var caption=new Label(button.text){pickingMode=PickingMode.Ignore};
                button.text="";
                button.style.width=width;
                button.style.flexShrink=0;
                caption.AddToClassList("caption");
                caption.style.left=start;
                caption.style.width=width-start-4;
                button.Add(caption);
                return caption;
            }
            mode=Caption(time,82,35);
            Caption(xray,107,36);
            Caption(history,107,36);
            Caption(locate,110,9);
            time.clicked+=()=>view.Night=!view.Night;
            xray.clicked+=()=>view.Xray=!view.Xray;
            history.clicked+=()=>view.History=!view.History;
            north.clicked+=view.Orbit.North;
            locate.clicked+=()=>Toggle(choices);
            stats.clicked+=()=>Toggle(metrics);
            Icon(root.Q("brand"),0,0,36);
            sun=Icon(time,1);
            Icon(xray,2);Icon(history,3);Icon(stats,4,8);Icon(locate,5,82);
            Icon(north,6,6,36);
            void Destination(string name,double lon,double lat,float h=1650)
            {
                var b=new Button(()=>{view.Orbit.Locate(lon,lat,h);choices.style.display=DisplayStyle.None;}){text=name};
                choices.Add(b);
            }
            root.Q<Label>(className:"city").text=view.Profile.Name;
            foreach(var pin in view.Profile.Destinations)Destination(pin.Name,pin.Lon,pin.Lat,pin.Value);
            void Pin(string name,Vector3 p,int level)
            {
                var label=new Label(name){pickingMode=PickingMode.Ignore};
                label.AddToClassList("pin");
                if(level>0)label.AddToClassList("small");
                if(level==2)label.AddToClassList("water");
                map.Add(label);
                labels.Add((label,p,level));
            }
            foreach(var pin in view.Profile.Labels)
                Pin(pin.Name,Geometry.V(view.Profile.Projection.Project(pin.Lon,pin.Lat),100),pin.Value);
            var face=FontDefinition.FromFont(Resources.Load<Font>("Transit"));
            root.Query<TextElement>().ForEach(t=>t.style.unityFontDefinition=face);
        }
        static void Toggle(VisualElement el)=>el.style.display=el.resolvedStyle.display==DisplayStyle.None?DisplayStyle.Flex:DisplayStyle.None;
        public bool OverPanel()
        {
            var point=RuntimePanelUtils.ScreenToPanel(root.panel,new Vector2(Input.mousePosition.x,Screen.height-Input.mousePosition.y));
            bool over=false;
            foreach(var panel in clickable)
                if(panel.resolvedStyle.display!=DisplayStyle.None && panel.worldBound.Contains(point)){over=true;break;}
            if(!over && Input.GetMouseButtonDown(0)) choices.style.display=DisplayStyle.None;
            return over;
        }
        VisualElement Icon(VisualElement parent,int type,int left=10,int size=20)
        {
            var el=new VisualElement{pickingMode=PickingMode.Ignore};
            el.style.width=size;el.style.height=size;
            if(type!=0){el.style.position=Position.Absolute;el.style.left=left;el.style.top=(type==6?6:8);}
            parent.Add(el);
            el.generateVisualContent+=ctx=>{
                var g=ctx.painter2D;
                var ink=parent.ClassListContains("on")?Color.white:new Color(.135f,.235f,.266f);
                g.strokeColor=ink;g.fillColor=ink;g.lineWidth=1.8f;g.lineCap=LineCap.Round;g.lineJoin=LineJoin.Round;
                void Line(params float[] coords)
                {
                    g.BeginPath();g.MoveTo(new(coords[0],coords[1]));
                    for(int i=2;i<coords.Length;i+=2)g.LineTo(new(coords[i],coords[i+1]));
                    g.Stroke();
                }
                void Dot(float x,float y,float r,bool fill=false)
                {
                    g.BeginPath();g.Arc(new Vector2(x,y),r,Angle.Degrees(0),Angle.Degrees(360));
                    if(fill)g.Fill();else g.Stroke();
                }
                switch(type)
                {
                    case 0:
                        g.fillColor=new Color(.035f,.48f,.415f);Dot(18,18,18,true);
                        g.strokeColor=Color.white;g.lineWidth=3.2f;
                        Line(9,24,9,13,13,13,18,21,23,13,27,13,27,24);break;
                    case 1:
                        if(view.Night){Dot(10,10,7,true);g.fillColor=Color.white;Dot(13,7,6,true);break;}
                        g.strokeColor=new Color(.94f,.56f,.145f);Dot(10,10,4);
                        for(int i=0;i<8;i++){float a=i*Mathf.PI/4,u=Mathf.Cos(a),v=Mathf.Sin(a);Line(10+7*u,10+7*v,10+9*u,10+9*v);}break;
                    case 2: Line(1,6,10,2,19,6,10,10,1,6);Line(1,10,10,14,19,10);Line(1,14,10,18,19,14);break;
                    case 3: Dot(4,15,2.4f);Dot(16,5,2.4f);Line(6.4f,15,10,15,10,5,13.6f,5);break;
                    case 4: g.lineWidth=2.5f;Line(4,16,4,11);Line(10,16,10,4);Line(16,16,16,8);break;
                    case 5: Line(5,8,10,13,15,8);break;
                    case 6:
                        for(int i=0;i<2;i++){
                            var dir=Quaternion.Euler(0,0,-view.Orbit.Yaw+180*i);
                            Vector2 P(float x,float y)=>new Vector2(18,18)+(Vector2)(dir*new Vector3(x,y,0));
                            g.fillColor=i==0?new Color(.9f,.30f,.23f):ink;
                            g.BeginPath();g.MoveTo(P(0,-15));g.LineTo(P(-5,0));g.LineTo(P(5,0));g.ClosePath();g.Fill();
                        }break;
                }
            };
            return el;
        }

        public void Update()
        {
            frames++;
            float h=view.Orbit.Height;
            scale.text=view.Orbit.Scale;
            if(view.Night!=(mode.text=="夜景")) {mode.text=view.Night?"夜景":"日景";sun.MarkDirtyRepaint();}
            root.EnableInClassList("night",view.Night||view.Xray);
            if(xray.ClassListContains("on")!=view.Xray){xray.EnableInClassList("on",view.Xray);xray[1].MarkDirtyRepaint();}
            if(history.ClassListContains("on")!=view.History){history.EnableInClassList("on",view.History);history[1].MarkDirtyRepaint();}
            if(Mathf.Abs(angle-view.Orbit.Yaw)>.1f){angle=view.Orbit.Yaw;north[0].MarkDirtyRepaint();}
            if(Time.realtimeSinceStartup-stamp>.4f)
            {
                float fps=frames/(Time.realtimeSinceStartup-stamp);
                metrics.Q<Label>("metrics").text=$"FPS     {fps:F0}\n建筑    {view.Tiles.Visible:N0}\n分块    {view.Tiles.Loaded}\n绘制    {(view.Draws.Valid?view.Draws.LastValue:0)}\n内存    {Profiler.GetTotalAllocatedMemoryLong()/1048576} MiB";
                frames=0;stamp=Time.realtimeSinceStartup;
            }
            float w=root.resolvedStyle.width,ht=root.resolvedStyle.height;
            if(!(w>0 && ht>0))return;
            float perPixel=(view.Orbit.Floor(new Vector3(100,36))-view.Orbit.Floor(new Vector3(200,36))).magnitude*.01f*Screen.width/w;
            float length=100*perPixel;
            float power=Mathf.Pow(10,Mathf.Floor(Mathf.Log10(length)));
            float units=power*(length/power>5?5:length/power>2?2:1);
            ruler.style.width=units/perPixel;
            metres.text=units>=1000?$"{units/1000:0.#} km":$"{units:0} m";
            occupied.Clear();
            foreach(var (label,world,level) in labels)
            {
                bool show=!view.Xray && (level==0?h>9000:level==1?h>=700&&h<=9000:level==2&&h>7000);
                if(view.Game!=null && (view.Game.Building || (level==1&&view.Game.Sim.LineCount>0)))show=false;
                var p=view.Cam.WorldToViewportPoint(world);
                float width=label.text.Length*(level==0?24:20)+18;
                Rect rect=new(p.x*w-width/2,(1-p.y)*ht-16,width,32);
                show&=p.z>0&&rect.x>10&&rect.xMax<w-10&&rect.y>90&&rect.yMax<ht-60;
                if(show)foreach(var prev in occupied)if(prev.Overlaps(rect)){show=false;break;}
                label.style.display=show?DisplayStyle.Flex:DisplayStyle.None;
                if(!show)continue;
                occupied.Add(rect);label.style.width=width;label.style.height=32;
                label.style.left=rect.x;label.style.top=rect.y;
            }
        }
    }
}

