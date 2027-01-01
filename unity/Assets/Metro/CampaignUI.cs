using System;
using System.Collections.Generic;
using System.IO;
using UnityEngine;
using UnityEngine.SceneManagement;
using UnityEngine.UIElements;
using MetroCore;
using PlayMode=MetroCore.PlayMode;
using Button=UnityEngine.UIElements.Button;

namespace Shenzhen
{
    internal sealed class CampaignUI
    {
        readonly CityView v;
        readonly MetroGame g;
        readonly Simulation sim;
        readonly VisualElement root,layer,menu,chapter,card,incident,locations;
        readonly Label info,title,status,condition,cardTitle,caption,side,results,alertTitle,detail,banner;
        readonly Button badge,returnCard,warning,next,paid,hold;
        readonly Button[] goals=new Button[3];
        readonly List<VisualElement> controls=new();
        readonly FontDefinition face=FontDefinition.FromFont(Resources.Load<Font>("Transit"));
        public readonly Conditions Effects;
        readonly string[] names={"","台风预警","深港通关潮","信号降级"};
        readonly int[] cursor={0,0,0};
        GameObject overlay;
        EpochMap archive;
        int epoch=-1,seen,thanks,priorSpeed;
        long last=-1;
        float start,travel;
        public string Poster;
        public bool InMenu{get;private set;}
        public bool Comparing{get;private set;}
        public bool Showing{get;private set;}
        public bool Blocked=>InMenu||Comparing||Showing||travel>0;
        public EpochMap Archive=>archive;
        public bool Over()
        {
            var pt=RuntimePanelUtils.ScreenToPanel(root.panel,new Vector2(Input.mousePosition.x,Screen.height-Input.mousePosition.y));
            foreach(var e in controls)if(e.resolvedStyle.display!=DisplayStyle.None&&e.worldBound.Contains(pt))return true;
            return false;
        }
        static void Show(VisualElement e,bool on)=>e.style.display=on?DisplayStyle.Flex:DisplayStyle.None;
        static bool Visible(VisualElement e)=>e.resolvedStyle.display!=DisplayStyle.None;
        T Add<T>(VisualElement parent,T e,string cls) where T:VisualElement
        {
            if(e is TextElement t)t.style.unityFontDefinition=face;
            if(cls!="")e.AddToClassList(cls);
            parent.Add(e);
            if(parent==layer)controls.Add(e);
            return e;
        }
        VisualElement Box(VisualElement p,string cls)=>Add(p,new VisualElement(),cls);
        Label Text(VisualElement p,string s,string cls="")=>Add(p,new Label(s),cls);
        Button Key(VisualElement p,string s,Action click,string cls="")=>Add(p,new Button(click){text=s},cls);
        void Base(bool on)
        {
            foreach(var child in root.Children())if(child!=layer)
                child.style.visibility=on?Visibility.Visible:Visibility.Hidden;
        }
        public CampaignUI(CityView view,bool fresh)
        {
            v=view;g=v.Game;sim=g.Sim;root=v.UI.Root;
            locations=root.Q("choices");
            Effects=new Conditions(v);
            if(!fresh&&sim.Era.Mode==PlayMode.Classic)sim.StartEra(PlayMode.Campaign);
            seen=sim.Era.Cleared;thanks=sim.Era.Commendations;
            layer=new VisualElement{pickingMode=PickingMode.Ignore};
            layer.AddToClassList("eras");root.Add(layer);
            menu=Box(layer,"front");
            var mark=Box(menu,"motif");
            mark.generateVisualContent+=ctx=>{
                var brush=ctx.painter2D;
                for(int i=0;i<3;i++)
                {
                    brush.strokeColor=TransitMesh.RGB(new[]{0x007f6c,0xf27843,0x29739b}[i]);brush.lineWidth=8;
                    brush.lineCap=LineCap.Round;brush.lineJoin=LineJoin.Round;
                    brush.BeginPath();brush.MoveTo(new Vector2(6,14+i*15));brush.LineTo(new Vector2(122-i*6,14+i*15));
                    brush.LineTo(new Vector2(172-i*6,64+i*15));brush.LineTo(new Vector2(365,64+i*15));brush.Stroke();
                    brush.fillColor=Color.white;brush.lineWidth=4;
                    brush.BeginPath();brush.Arc(new Vector2(230+i*49,64+i*15),7,Angle.Degrees(0),Angle.Degrees(360));
                    brush.Fill();brush.Stroke();
                }
            };
            var profile=v.Profile;
            var city=profile.Name;
            var since=profile.Chapters[0].Start;
            Text(menu,$"{city}   /   {profile.Latin}     {since} — {profile.Chapters[profile.Chapters.Length-1].End}","eyebrow");
            Text(menu,"造一座地铁","brandTitle");
            Text(menu,"从"+(profile.Corridor.Length>0?profile.Corridor[0]:city)+"的第一座车站开始。","subtitle");
            Key(menu,$"{since} {city}时代战役      →",()=>Start(PlayMode.Campaign),"primary");
            var resume=Key(menu,"继续我的"+city,()=>g.Hud.Load(slot),"resume");
            info=Text(menu,"还没有本机存档","resumeInfo");
            Key(menu,"自由沙盒    /    无限资金",()=>Start(PlayMode.Sandbox),"free");
            if(fresh)
            {
                foreach(var file in new[]{"manual","auto"})
                {
                    if(!File.Exists(LocalCity.FileName(file)))continue;
                    if(slot!=null&&File.GetLastWriteTimeUtc(LocalCity.FileName(slot))>=File.GetLastWriteTimeUtc(LocalCity.FileName(file)))continue;
                    try
                    {
                        var old=LocalCity.Read(file,g.Opening).Sim;
                        info.text=$"{old.Current.Year}.{old.Current.Month:00}     {old.LineCount} 条线     "+(old.Unlimited?"无限资金":$"现金 {old.Accounts.Cash/1e8:F2} 亿");
                        slot=file;
                    }
                    catch(Exception){if(slot==null)info.text="未找到可读取的本机存档";}
                }
            }
            resume.SetEnabled(slot!=null);
            badge=Key(layer,"",()=>{
                if(sim.Completed)Results();
                else if(Visible(chapter))Show(chapter,false);
                else OpenTargets();
            },"eraPill");
            chapter=Box(layer,"goals");
            title=Text(chapter,"","sheetTitle");
            status=Text(chapter,"","mutedText");
            for(int i=0;i<3;i++){int k=i;goals[i]=Key(chapter,"",()=>Locate(k),"goal");}
            condition=Text(chapter,"","note");
            warning=Key(layer,"",()=>Crisis(!Visible(incident)),"warning");
            incident=Box(layer,"incident");
            alertTitle=Text(incident,"","sheetTitle");detail=Text(incident,"","details");
            paid=Key(incident,"",()=>Decide(Response.Mobilize),"primary");
            hold=Key(incident,"",()=>Decide(Response.Hold),"free");
            card=Box(layer,"result");
            caption=Text(card,"","eyebrow");cardTitle=Text(card,"","eraTitle");
            var head=Box(card,"resultRow");
            Text(head,"你的"+city,"compareHead");
            Text(head,"同期"+city,"compareHead");
            var row=Box(card,"resultRow");
            results=Text(row,"","own");
            Text(row,"运营线路\n车站站次\n运营里程\n覆盖人口估算\n日客流","rowNames");
            side=Text(row,"","historical");
            foot=Text(card,"","finePrint");
            Key(card,"3D 叠印同期历史线网",Compare,"primary");
            var actions=Box(card,"resultRow");
            Key(actions,"留在本年代",Stay,"secondary");Key(actions,"导出轨道年鉴",Export,"secondary");
            next=Key(actions,"下一时代  →",Next,"secondary");
            returnCard=Key(layer,$"返回对比卡    /    实线 我的{city}     虚线 同期{city}",Results,"comparePill");
            banner=Text(layer,"","exportPath");
            root.Q<Button>("export").clicked+=Export;
            root.Q<Button>("home").clicked+=Home;
            foreach(var e in controls)Show(e,false);
            InMenu=fresh;Show(menu,fresh);
            if(fresh){Base(false);start=Time.unscaledTime;Shader.SetGlobalFloat("_Storm",0);}
            else Prepare();
        }
        readonly Label foot;
        string slot;
        float hideBanner;
        public void Start(PlayMode mode)
        {
            if(!InMenu)return;
            InMenu=false;Show(menu,false);Base(true);
            sim.StartEra(mode);Prepare();g.Speed(1);
            v.Orbit.Fly((float)sim.Config.OpeningView.X,(float)sim.Config.OpeningView.Z,8650);
        }
        void Prepare()
        {
            epoch=sim.Era.Index;
            archive=new EpochMap(v,epoch);
            if(overlay)
            {
                UnityEngine.Object.Destroy(overlay.GetComponent<MeshFilter>().sharedMesh);
                UnityEngine.Object.Destroy(overlay.GetComponent<MeshRenderer>().sharedMaterial);
                UnityEngine.Object.Destroy(overlay);
            }
            Show(badge,!sim.Unlimited);last=-1;
        }
        void Home()
        {
            if(sim.LineCount>0&&!v.Verifying)
            {
                try{LocalCity.Write(g,"auto");LocalCity.Wait();}
                catch(Exception){g.Hud.Message("未能保存，请检查磁盘");return;}
            }
            SceneManager.LoadScene(0);
        }
        string GoalName(GoalRule rule)
        {
            string value=rule.Kind switch{
                "riders"=>sim.TodayPassengers.ToString("N0"),"share"=>(sim.TodayShare*100).ToString("F0")+"%",
                "mood"=>sim.Satisfaction.ToString("F0"),"districts"=>sim.ConnectedDistricts.ToString(),
                "tod"=>sim.Landmarks.ToString(),_=>null};
            return rule.Text+(value==null?"":$" {value} / {rule.Need}"+(rule.Kind=="share"?"%":""));
        }
        public void OpenTargets(){Show(chapter,true);Effects.Locate(sim.Config.Anchor,false);}
        void Locate(int i)
        {
            var list=sim.Chapter.Goals[i].Ids;int id=list[cursor[i]++%list.Length];
            Effects.Locate(id,true);g.Hud.Message("目标 / "+sim.Config.Places[id].Name);
        }
        public void Results()
        {
            if(!Showing&&!Comparing){priorSpeed=sim.Speed;g.Speed(0);}
            Showing=true;Comparing=false;
            if(overlay)overlay.SetActive(false);
            Show(returnCard,false);Show(chapter,false);Show(badge,false);Show(card,true);
            Show(warning,false);Show(incident,false);Effects.ClearTargets();
            Base(false);
            caption.text=epoch+1==sim.Config.Chapters.Length?$"{sim.Config.Chapters[0].Start} — {sim.Chapter.End}     /     总规划师终局总评":$"第 {epoch+1} 章完成     /     {sim.Chapter.Start} — {sim.Chapter.End}";
            cardTitle.text=epoch+1==sim.Config.Chapters.Length?$"{sim.Chapter.Title}   /   满意度 {sim.Satisfaction:F0}":sim.Chapter.Title;
            string People(long n)=>n>=10000?$"{n/10000d:N1} 万":n.ToString("N0");
            results.text=$"{sim.LineCount} 条\n{sim.StationCount} 站\n{sim.Kilometres:F1} km\n{People(sim.CoveredResidents)}\n{People(sim.TodayPassengers)}";
            side.text=$"{archive.Lines} 条\n{archive.Stations} 站\n{archive.Km:F1} km\n{People(archive.Residents)}\n{archive.Daily:F2} 万";
            foot.text=$"专项拨款 +{sim.LastGrant/1e8:0} 亿    通车奖金 +{sim.LastBonus/1e8:0} 亿\n"+
                $"历史参照 {archive.Year} 年"+(sim.Chapter.DailyYear!=archive.Year?$"（客流取 {sim.Chapter.DailyYear} 年）":"")+" / 玩家为当日抽样，历史为日均";
            Show(next,epoch+1<sim.Config.Chapters.Length);
        }
        public void Compare()
        {
            Showing=false;Comparing=true;Show(card,false);Show(returnCard,true);
            v.History=false;v.Xray=false;
            if(!overlay)overlay=archive.Draw();
            overlay.SetActive(true);
            v.Orbit.Set(epoch==0?-1200:-2400,epoch==0?-290:9000,epoch==0?8870:epoch==1?19500:32900,0,epoch==0?64:76);
        }
        public void Stay()
        {
            if(overlay)overlay.SetActive(false);
            Showing=Comparing=false;Show(card,false);Show(returnCard,false);
            Show(badge,true);Base(true);g.Speed(priorSpeed);last=-1;
        }
        void Next()
        {
            if(!sim.NextEra())return;
            Stay();Prepare();travel=1.3f;
            v.Orbit.Fly(-900,4300,15700);
            OpenTargets();
        }
        public void Crisis(bool expand)
        {
            var e=sim.Era;
            Show(incident,expand&&e.Event!=Incident.None&&e.Choice==Response.Pending);
            if(!expand)return;
            int kind=(int)e.Event;
            alertTitle.text=names[kind];
            detail.text=kind==1?"高架与地面限速 45 km/h\n道路耗时升至 1.5 倍":kind==2?"口岸出行需求升至 1.6 倍\n留意站台回流":"异常区间限速 22 km/h\n注意两端候车人数";
            paid.text=kind==1?"应急接驳    /    3 亿":kind==2?"增开口岸通道    /    3 亿":"加派抢修组    /    3 亿";
            hold.text=kind==1?"限速坚守    /    自主调车":kind==2?"维持通行    /    自主调车":"降级运行    /    自主调车";
            if(kind==3)
            {
                var p=sim.Track(e.SignalSection).Path.At(.5);
                v.Orbit.Fly((float)p.X,(float)p.Z,3100);
            }
            else if(kind==2)v.Orbit.Fly(3200,-1300,5500);
        }
        public void Decide(Response response)
        {
            if(!sim.Respond(response)){g.Hud.Message("现金不足，可选择自主调车");return;}
            Show(incident,false);
            g.Hud.Message(response==Response.Mobilize?"应急方案已启动":"保持运营，可随时调整配车");
        }
        bool writing;
        public void Export()
        {
            if(writing)return;
            Show(root.Q("storage"),false);writing=true;
            v.StartCoroutine(Yearbook.Export(g,archive,path=>{
                writing=false;Poster=path;banner.text=path==null?"无法写入年鉴，请检查磁盘":"年鉴已保存   /   "+path;
                Show(banner,true);hideBanner=Time.unscaledTime+9;
            }));
        }
        public void Update()
        {
            if(InMenu)
            {
                float t=Time.unscaledTime-start;
                var anchor=v.Profile.Places[v.Profile.Anchor];
                v.Orbit.Set((float)anchor.X+750+380*Mathf.Sin(t*.065f),(float)anchor.Z+220,920,-32+t*.65f,30);
                if(Input.GetKeyDown(KeyCode.Return))Start(PlayMode.Campaign);
                return;
            }
            if(Time.unscaledTime>hideBanner)Show(banner,false);
            if(travel>0){travel-=Time.unscaledDeltaTime;v.Orbit.Move(true,true);}
            Effects.Update();
            if(!Showing&&!Comparing&&!sim.Unlimited)
            {
                bool picking=Visible(locations);
                if(picking)Show(chapter,false);
                if(Visible(badge)==picking)Show(badge,!picking);
            }
            if(sim.Era.Cleared>seen&&!g.Building){seen=sim.Era.Cleared;Results();}
            if(thanks!=sim.Era.Commendations){thanks=sim.Era.Commendations;g.Hud.Thanks();g.Hud.Message("应急保通嘉奖   +0.5 亿");}
            if(Showing||Comparing||last==sim.Seconds)return;
            last=sim.Seconds;
            var ev=sim.Era.Event;
            Show(warning,ev!=Incident.None);
            if(ev==Incident.None)Show(incident,false);
            warning.text=names[(int)ev]+(sim.Era.Choice==Response.Pending?"   /   应对":"   /   处理中");
            if(sim.Unlimited)return;
            badge.text=sim.Completed?"时代达成   /   查看对比":$"第 {epoch+1} 章    {sim.Chapter.Title}      {sim.Satisfaction:F0} 分";
            title.text=sim.Chapter.Title;status.text=$"{sim.Chapter.Start} — {sim.Chapter.End}     满意度 {sim.Satisfaction:F0}";
            for(int i=0;i<3;i++)
            {
                Show(goals[i],i<sim.Chapter.Goals.Length);
                if(i<sim.Chapter.Goals.Length)goals[i].text=(sim.Goal(i)?"已达   ":"○   ")+GoalName(sim.Chapter.Goals[i])+"    →";
            }
            condition.text="点击定位 / 多个地点可依次查看";
        }
    }
}

