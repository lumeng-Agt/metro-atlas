using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UIElements;
using MetroCore;

namespace Shenzhen
{
    internal sealed partial class OperationsUI
    {
        public bool Expert {get;private set;}
        readonly Method?[] methods={null,Method.Shallow,Method.Shield,Method.Elevated,Method.Surface};
        readonly List<int> candidates=new();
        VisualElement design,precision,links;
        SliderInt interval;
        int lineId=-1,first,last,candidate,selectedMethod,stock,pending=-1;
        float applyAfter;
        void SetupControls()
        {
            design=root.Q("design");precision=root.Q("precision");links=root.Q("linkPanel");
            interval=root.Q<SliderInt>("interval");
            interval.RegisterValueChangedCallback(e=>{
                if(!Expert||game.Selected<0)return;
                pending=game.Selected;applyAfter=Time.unscaledTime+.16f;
                L("intervalTitle").text=$"计划班距    {e.newValue} 秒";
            });
            for(int i=0;i<5;i++)
            {
                int n=i;B("m"+n).clicked+=()=>Design(n,stock);
                if(i<3)
                {
                    B("v"+n).clicked+=()=>Design(selectedMethod,n);
                    B("q"+n).clicked+=()=>SetQuality(n);
                }
            }
            B("expert").clicked+=()=>ExpertMode(!Expert);
            B("begin").clicked+=()=>{
                var l=sim.Route(game.Selected);
                first=first+1<last?first+1:l.First;
                ShortLabel();
            };
            B("end").clicked+=()=>{
                var l=sim.Route(game.Selected);
                last=last==l.Last?first+1:last+1;ShortLabel();
            };
            B("short").clicked+=()=>Turn(first,last);
            B("neighbor").clicked+=()=>{
                if(candidates.Count==0)return;
                candidate=(candidate+1)%candidates.Count;LinkLabel();
            };
            B("stitch").clicked+=()=>Stitch();
            Expert=!view.Verifying&&PlayerPrefs.GetInt("metro.engineer")==1;
            ModeLabel();Design(0,0);QualityLabel();
        }
        void QualityLabel()
        {
            for(int i=0;i<3;i++)B("q"+i).EnableInClassList("on",i==view.QualityTier);
        }
        public void SetQuality(int tier){view.Quality(tier);QualityLabel();}
        void ModeLabel()
        {
            B("expert").text=Expert?"总工模式":"标准模式";
            B("expert").EnableInClassList("on",Expert);
            Show(speed[5],Expert);
        }
        public void ExpertMode(bool active)
        {
            Expert=active;ModeLabel();
            if(!view.Verifying){PlayerPrefs.SetInt("metro.engineer",active?1:0);PlayerPrefs.Save();}
            if(!active)
            {
                pending=-1;Design(0,0);
                if(sim.Speed==16)game.Speed(8);
            }
            BuildMode();Refresh();
        }
        public void Design(int method,int vehicle)
        {
            if(!Expert){method=0;vehicle=0;}
            selectedMethod=method;stock=vehicle;
            game.Override=methods[method];game.Vehicle=(Stock)(vehicle+1);
            for(int i=0;i<5;i++)B("m"+i).EnableInClassList("on",method==i);
            for(int i=0;i<3;i++)B("v"+i).EnableInClassList("on",vehicle==i);
            game.InvalidatePreview();
        }
        void ApplyPendingInterval()
        {
            if(pending<0||Time.unscaledTime<applyAfter)return;
            if(game.Selected==pending&&Expert)SetInterval(interval.value);
            pending=-1;
        }
        public void SetInterval(int seconds)
        {
            if(!Expert||game.Selected<0)return;
            pending=-1;sim.SetInterval(game.Selected,seconds);
            game.SyncFleet();Refresh();
        }
        void ShortLabel()
        {
            var l=sim.Route(game.Selected);
            B("begin").text=sim.Station(first).Name;B("end").text=sim.Station(last).Name;
            bool same=l.HasShort&&l.ShortFirst==first&&l.ShortLast==last;
            B("short").text=same?$"停开小交路    /    当前 {l.ShortFleet} 列":l.HasShort?"变更折返站":"开行区间加密车";
            B("short").SetEnabled(first<last&&(first!=l.First||last!=l.Last));
        }
        public bool Turn(int a,int b)
        {
            if(!Expert||game.Selected<0)return false;
            var l=sim.Route(game.Selected);
            bool same=l.HasShort&&l.ShortFirst==a&&l.ShortLast==b;
            bool success=same?sim.ShortTurn(game.Selected):sim.ShortTurn(game.Selected,a,b);
            if(!success){Message("请缩短交路或减少全程配车");return false;}
            first=a;last=b;game.SyncFleet();Refresh();
            Message(same?"已停止加密，载客车继续送达":"已开行小交路   /   金色标记为区间车");
            return true;
        }
        void ControlPanels()
        {
            int stop=game.SelectedStop,id=game.Selected;
            Show(precision,Expert&&id>=0&&stop<0);Show(links,false);
            if(!Expert||id<0)return;
            if(stop>=0)
            {
                candidates.Clear();candidate=0;
                for(int i=0;i<sim.StationCount;i++)if(sim.PassageCost(stop,i)>0)candidates.Add(i);
                if(candidates.Count>0){Show(links,true);LinkLabel();}
                return;
            }
            var l=sim.Route(id);
            if(lineId!=id)
            {
                lineId=id;pending=-1;
                first=l.HasShort?l.ShortFirst:l.First+(l.Last-l.First>=3?1:0);
                last=l.HasShort?l.ShortLast:l.Last-(l.Last-l.First>=2?1:0);
            }
            interval.SetValueWithoutNotify(l.RequestedInterval==0?(int)l.Headway:l.RequestedInterval);
            string type=l.Stock==Stock.A8?"8A":l.Stock==Stock.Express?"城际快线":"6A";
            L("intervalTitle").text=$"{type}   {l.Capacity} 人    /    计划 {interval.value} 秒";
            ShortLabel();
        }
        void LinkLabel()
        {
            int a=game.SelectedStop,b=candidates[candidate];
            var target=sim.Station(b);
            B("neighbor").text=$"{sim.Route(target.Line).Name}   {target.Name}   {(target.Position-sim.Station(a).Position).Length:F0} m"+(candidates.Count>1?"  →":"");
            B("stitch").text=$"修建通道   /   {sim.PassageCost(a,b)/1e4:F0} 万";
        }
        public bool Stitch()
        {
            if(!Expert||candidates.Count==0||game.SelectedStop<0)return false;
            int a=game.SelectedStop,b=candidates[candidate];
            if(!sim.Stitch(a,b)){Shortage();return false;}
            game.DrawPassage(a,b);game.Audio.Stop(true);Refresh();
            Message("付费区已连通   /   按 X 查看通道");
            return true;
        }
    }
}
