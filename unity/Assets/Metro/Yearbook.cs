using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using UnityEngine;
using UnityEngine.UIElements;
using MetroCore;
using static Shenzhen.TransitMesh;
using Object=UnityEngine.Object;

namespace Shenzhen
{
    // Print the same projected coordinates as the city, independently of the screen camera.
    internal sealed class Yearbook
    {
        const int W=1072,H=692;
        readonly Color32[] pixels=new Color32[W*H];
        readonly List<float> hits=new();
        readonly Color32 sea=RGB(0x93cfda);
        float scale,cx,cz;
        Vector2 Map(Point p)=>new Vector2(W*.5f+((float)p.X-cx)*scale,H*.5f+((float)p.Z-cz)*scale);
        void Polygon(Point[][] rings,Color32 ink)
        {
            var loops=new Vector2[rings.Length][];
            int low=H,high=-1;
            for(int i=0;i<rings.Length;i++)
            {
                var loop=loops[i]=Array.ConvertAll(rings[i],Map);
                foreach(var p in loop){low=Math.Min(low,(int)p.y);high=Math.Max(high,(int)p.y);}
            }
            for(int y=Math.Max(0,low);y<=Math.Min(high,H-1);y++)
            {
                hits.Clear();
                foreach(var loop in loops)
                {
                    if(loop.Length<3)continue;
                    var a=loop[loop.Length-1];
                    foreach(var b in loop)
                    {
                        if((a.y>y)!=(b.y>y))hits.Add(a.x+(b.x-a.x)*(y-a.y)/(b.y-a.y));
                        a=b;
                    }
                }
                hits.Sort();
                for(int i=1;i<hits.Count;i+=2)
                {
                    int end=Math.Min(W,Mathf.CeilToInt(hits[i]));
                    for(int x=Math.Max(0,Mathf.CeilToInt(hits[i-1]));x<end;x++)pixels[y*W+x]=ink;
                }
            }
        }
        void Stroke(Vector2 a,Vector2 b,float radius,Color32 ink,float phase=-1)
        {
            var d=b-a;float len=Mathf.Max(.0001f,d.magnitude);d/=len;
            int top=Math.Min(H,(int)(Mathf.Max(a.y,b.y)+radius+2)),right=Math.Min(W,(int)(Mathf.Max(a.x,b.x)+radius+2));
            for(int y=Math.Max(0,(int)(Mathf.Min(a.y,b.y)-radius-1));y<top;y++)
            for(int x=Math.Max(0,(int)(Mathf.Min(a.x,b.x)-radius-1));x<right;x++)
            {
                var p=new Vector2(x,y)-a;
                float t=Mathf.Clamp(Vector2.Dot(p,d),0,len);
                if(phase>=0&&(phase+t)%23>14)continue;
                float alpha=radius+.5f-(p-d*t).magnitude;
                if(alpha>0)pixels[y*W+x]=Color32.Lerp(pixels[y*W+x],ink,alpha);
            }
        }
        Texture2D Chart(MetroGame game,EpochMap epoch)
        {
            var sim=game.Sim;
            var bounds=new Bounds(new Vector3(-1300,0,-1100),new Vector3(20300,0,11000));
            foreach(var path in epoch.Paths)foreach(var p in path)bounds.Encapsulate(p);
            for(int i=0;i<sim.StationCount;i++)bounds.Encapsulate(Geometry.V(sim.Station(i).Position,0));
            cx=bounds.center.x;cz=bounds.center.z;
            scale=Mathf.Min((W-106)/bounds.size.x,(H-106)/bounds.size.z);
            Array.Fill(pixels,sea);
            using var r=new BinaryReader(File.OpenRead(Path.Combine(Application.streamingAssetsPath,"Shenzhen","terrain_water.bin")));
            foreach(var g in Package.Open(r,PackageKind.Terrain))
            {
                r.BaseStream.Position=g.Offset;
                for(int i=0;i<g.Count;i++)
                {
                    r.ReadString();float h=r.ReadSingle();var rings=Package.ReadRings(r);
                    if(g.Key==2)
                    {
                        var line=rings[0];
                        for(int j=1;j<line.Length;j++)Stroke(Map(line[j-1]),Map(line[j]),1,sea);
                    }
                    else Polygon(rings,g.Key==0?RGB(0xedece1):g.Key==1?(Color)sea:g.Key==3?RGB(0xc9dfbd):
                        Color.Lerp(RGB(0xb6d6b3),RGB(0x75b1a5),h/600));
                }
            }
            for(int pass=0;pass<2;pass++)
            for(int i=0;i<sim.SectionCount;i++)
            {
                var s=sim.Track(i);var c=game.Lines[sim.Station(s.From).Line].Color;
                for(int j=0;j<48;j++)Stroke(Map(s.Path.At(j/48d)),Map(s.Path.At((j+1)/48d)),pass==0?9:6,pass==0?Color.white:c);
            }
            foreach(var path in epoch.Paths)
            {
                float d=0;
                for(int i=1;i<path.Length;i++)
                {
                    Vector2 P(Vector3 v)=>Map(new Point(v.x,v.z));
                    var a=P(path[i-1]);var b=P(path[i]);
                    Stroke(a,b,3.1f,RGB(0xf5891c),d);d+=(a-b).magnitude;
                }
            }
            for(int i=0;i<sim.StationCount;i++)
            {
                var stop=sim.Station(i);var p=Map(stop.Position);
                float size=scale>.023?10:5;
                Stroke(p,p,size,game.Lines[stop.Line].Color);Stroke(p,p,size*.56f,Color.white);
            }
            var tex=new Texture2D(W,H,TextureFormat.RGBA32,false);
            tex.SetPixels32(pixels);tex.Apply();return tex;
        }

        static void Layout(VisualElement page,Texture2D chart,MetroGame game,EpochMap epoch)
        {
            const int ink=0x123544,green=0x00796a,amber=0xc55e0c;
            var font=FontDefinition.FromFont(Resources.Load<Font>("Transit"));
            var sim=game.Sim;
            page.style.backgroundColor=RGB(0xfbfaf3);page.style.width=1200;page.style.height=1680;
            void Put(VisualElement e,int x,int y,int w,int h)
            {
                var s=e.style;s.position=Position.Absolute;s.left=x;s.top=y;s.width=w;s.height=h;
                s.marginLeft=s.marginTop=s.marginRight=s.marginBottom=0;
                s.paddingLeft=s.paddingTop=s.paddingRight=s.paddingBottom=0;page.Add(e);
            }
            void Block(int x,int y,int w,int h,int color)
            {
                var e=new VisualElement();e.style.backgroundColor=RGB(color);Put(e,x,y,w,h);
            }
            void Print(string value,int x,int y,int size,int color=ink,bool bold=false)
            {
                var e=new Label(value);var s=e.style;s.unityFontDefinition=font;s.color=RGB(color);s.fontSize=size;
                s.unityTextAlign=TextAnchor.MiddleLeft;if(bold)s.unityFontStyleAndWeight=FontStyle.Bold;
                Put(e,x,y,1200-x,(int)(size*1.6));
            }
            Block(64,58,834,13,green);Block(898,58,238,13,0xf5891c);
            Print(sim.Config.Latin+"    /    METRO     YEARBOOK",64,92,29,green,true);
            Print(sim.Config.Name+"轨道年鉴",57,136,97,ink,true);
            Print($"{sim.Current.Year}.{sim.Current.Month:00}",867,155,60,green,true);
            Print(sim.Unlimited?"自由沙盒":sim.Era.Cleared==sim.Config.Chapters.Length?"总规划师":sim.Chapter.Title,873,248,28);
            Put(new Image{image=chart},64,329,W,H);
            Block(64,1062,82,10,green);
            Print("我的深圳",164,1043,30);
            for(int i=0;i<3;i++)Block(421+i*31,1062,22,10,0xf5891c);
            Print($"历史线网   /   {epoch.Year}",536,1043,30,amber);
            Print("北  ↑",1030,1043,30);
            Block(64,1122,W,2,ink);
            void Stat(int x,int y,string label,string value)
            {
                Print(label,x,y,27);Print(value,x,y+49,value.Length>=8?42:55,green,true);
            }
            Stat(64,1162,"线路",sim.LineCount.ToString());Stat(332,1162,"车站站次",sim.StationCount.ToString());
            Stat(600,1162,"总里程  km",sim.Kilometres.ToString("N1"));Stat(868,1162,"TOD 地标",sim.Landmarks.ToString());
            Stat(64,1365,"最高日客流  人次",sim.Era.Peak.ToString("N0"));
            Stat(332,1365,"轨道分担率",sim.TodayShare.ToString("P1"));Stat(600,1365,"市民满意度",sim.Satisfaction.ToString("F0"));
            Print("年代称号",868,1365,27);
            Print(sim.Unlimited?"自由规划师":sim.Chapter.Rank,868,1427,40,green,true);
            Block(64,1563,W,2,ink);Print("造一座地铁    /    "+sim.Config.Name,64,1590,25,ink,true);
            Print($"{sim.Config.Lon:0.000}° E      {sim.Config.Lat:0.000}° N",793,1590,25);
        }
        public static IEnumerator Export(MetroGame game,EpochMap epoch,Action<string> done)
        {
            var panel=Object.Instantiate(Resources.Load<PanelSettings>("MetroPanel"));
            var target=new RenderTexture(1200,1680,24,RenderTextureFormat.ARGB32);
            var go=new GameObject("年鉴");go.SetActive(false);
            Texture2D chart=null,image=null;
            string result=null;
            try
            {
                var date=game.Sim.Current;
                string file=$"{game.Sim.Config.Name}轨道年鉴-{date.Year}.{date.Month:00}-{DateTime.Now:yyyyMMdd-HHmmss-fff}.png";
                target.Create();panel.targetTexture=target;panel.scaleMode=PanelScaleMode.ConstantPixelSize;panel.scale=1;
                panel.clearColor=true;
                var doc=go.AddComponent<UIDocument>();doc.panelSettings=panel;go.SetActive(true);
                chart=new Yearbook().Chart(game,epoch);Layout(doc.rootVisualElement,chart,game,epoch);
                yield return null;yield return null;yield return new WaitForEndOfFrame();
                var old=RenderTexture.active;
                try
                {
                    RenderTexture.active=target;image=new Texture2D(1200,1680,TextureFormat.RGB24,false);
                    image.ReadPixels(new Rect(0,0,1200,1680),0,0);image.Apply();
                }
                finally{RenderTexture.active=old;}
                try
                {
                    Directory.CreateDirectory(LocalCity.Folder);
                    var path=Path.Combine(LocalCity.Folder,file);
                    File.WriteAllBytes(path,image.EncodeToPNG());result=path;
                }
                catch(IOException){}catch(UnauthorizedAccessException){}
            }
            finally
            {
                go.SetActive(false);Object.Destroy(go);Object.Destroy(panel);Object.Destroy(chart);Object.Destroy(image);
                target.Release();Object.Destroy(target);done(result);
            }
        }
    }
}
