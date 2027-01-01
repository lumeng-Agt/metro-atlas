using System;
using System.IO;
using System.Threading.Tasks;
using UnityEngine;
using UnityEngine.UIElements;
using UnityEngine.SceneManagement;
using MetroCore;

namespace Shenzhen
{
    internal sealed partial class OperationsUI
    {
        VisualElement ledger,property,storage,feed;
        readonly string[] tiers={"站区","便民商业","枢纽综合体","站城超级塔"};
        readonly string[] fares={"惠民","均衡","商业"};
        int tab,tier,lastStation=-1;
        bool previous,folded;
        float messageEnd;
        Label notice;
        Task saving;
        readonly float[] cooldown=new float[6];
        readonly Button[] posts=new Button[2];
        readonly float[] expires=new float[2];
        readonly int[] target=new int[2];
        readonly bool[] dispatch=new bool[2];
        int observed=-1,initial;
        long checkedAt=-1;
        void SetupBusiness()
        {
            ledger=root.Q("ledger");property=root.Q("property");storage=root.Q("storage");
            feed=root.Q("feed");notice=L("notice");
            B("money").clicked+=()=>{if(Visible(ledger))Show(ledger,false);else Ledger(0,false);};
            B("ledgerOff").clicked+=()=>Show(ledger,false);
            B("stationOff").clicked+=()=>game.Select(-1);
            B("manage").clicked+=()=>game.Select(game.Selected);
            B("saveMenu").clicked+=()=>{
                bool open=!Visible(storage);game.Select(-1);Show(ledger,false);Show(storage,open);
                B("load").SetEnabled(File.Exists(LocalCity.FileName("manual")));
                B("restore").SetEnabled(File.Exists(LocalCity.FileName("auto")));
            };
            B("save").clicked+=()=>{saving=LocalCity.Write(game,"manual");Show(storage,false);Message("正在保存");};
            B("load").clicked+=()=>Load("manual");B("restore").clicked+=()=>Load("auto");
            for(int i=0;i<3;i++)
            {
                int k=i;
                B("f"+k).clicked+=()=>Fare((FarePolicy)k);
                B("l"+k).clicked+=()=>Ledger(k,previous);
                B("t"+(k+1)).clicked+=()=>Offer(k+1);
            }
            B("current").clicked+=()=>Ledger(tab,false);
            B("last").clicked+=()=>Ledger(tab,true);
            B("borrow").clicked+=()=>Finance(true);
            B("repay").clicked+=()=>Finance(false);
            B("invest").clicked+=()=>Commit();
            B("fold").clicked+=()=>{folded=!folded;B("fold").text=folded?"市民动态  +":"市民动态  −";};
            for(int i=0;i<2;i++)
            {
                int j=i;
                posts[i]=B("post"+i);
                posts[i].clicked+=()=>{
                    int id=target[j];var stop=sim.Station(id);
                    view.Orbit.Fly((float)stop.Position.X,(float)stop.Position.Z,850);
                    game.Select(stop.Line,dispatch[j]?-1:id);
                };
            }
        }
        static bool Visible(VisualElement el)=>el.resolvedStyle.display!=DisplayStyle.None;
        public void Load(string slot)
        {
            try
            {
                LocalCity.Pending=LocalCity.Read(slot,game.Opening);
                SceneManager.LoadScene(0);
            }
            catch(Exception){LocalCity.Pending=null;Message("存档无法读取，当前城市已保留");}
        }
        public void Message(string text)
        {
            notice.text=text;messageEnd=Time.unscaledTime+3.5f;
            Show(notice,true);
        }
        public void Month()
        {
            var m=sim.Previous;
            Message($"{m.Year}.{m.Month:00}   月净   {m.Net/1e8:+0.00;-0.00;0.00} 亿");
        }
        public void Shortage()
        {
            Message($"资金不足   可借 {sim.AvailableCredit/1e8:0} 亿");
            Ledger(2,false);
        }
        public void Ledger(int page,bool prior)
        {
            game.Select(-1);
            Show(storage,false);Show(ledger,true);tab=page;
            previous=prior&&sim.ClosedMonths>0;stamp=-1;
        }
        public void Fare(FarePolicy policy)
        {
            if(policy==sim.Policy)return;
            sim.SetFare(policy);stamp=-1;
            if(sim.StationCount==0)return;
            int busy=0;
            for(int i=1;i<sim.StationCount;i++)if(sim.Activity(i).Boarded>sim.Activity(busy).Boarded)busy=i;
            Post(4,busy,$"{sim.Station(busy).Name}今天有 {sim.Activity(busy).Boarded} 人上车，刚换了{fares[(int)policy]}票价。");
        }
        void Finance(bool borrow)
        {
            bool ok=sim.Finance(borrow);
            Message(ok?(borrow?"已借入 50 亿":"已归还 50 亿"):(borrow?"授信余量不足":"现金或未还本金不足"));
            stamp=-1;
        }
        public void Offer(int level){tier=tier==level?0:level;stamp=-1;}
        public bool Commit(int level=0)
        {
            if(level>0)tier=level;
            if(tier<=0||game.SelectedStop<0)return false;
            if(!game.Invest(game.SelectedStop,(Development)tier))return false;
            tier=0;stamp=-1;
            return true;
        }
        static string Money(double amount)=>Math.Abs(amount)>=1e7?$"{amount/1e8:N2} 亿":$"{amount/1e4:N1} 万";
        void BusinessFigures()
        {
            if(Visible(ledger))
            {
                var m=previous?sim.Previous:sim.Current;
                bool debt=tab==2;
                L("ledgerTitle").text=debt?"城建债":$"{m.Year}.{m.Month:00}   资金账本";
                Show(root.Q("period"),!debt);Show(root.Q("bonds"),debt);
                Show(L("creditMood"),debt);
                L("creditMood").text=$"市民满意度     {sim.Satisfaction:F0}";
                Show(L("net"),!debt);
                Show(L("fareTitle"),!debt);Show(root.Q("policies"),!debt);
                B("last").SetEnabled(sim.ClosedMonths>0);
                B("current").EnableInClassList("on",!previous);B("last").EnableInClassList("on",previous);
                L("entry0").text=debt?"当前负债        "+Money(sim.Accounts.Debt):
                    tab==0?"票款收入        "+Money(m.Fares):"牵引与运维     "+Money(m.Electricity+m.Maintenance);
                L("entry1").text=debt?"授信余量        "+Money(sim.AvailableCredit):
                    tab==0?"物业租金        "+Money(m.Rent):"城建债利息     "+Money(m.Interest);
                L("net").text="月净收支        "+(m.Net>0?"+":"")+Money(m.Net);
                for(int i=0;i<3;i++)
                {
                    B("l"+i).EnableInClassList("on",tab==i);
                    B("f"+i).EnableInClassList("on",(int)sim.Policy==i);
                }
            }
            int id=game.SelectedStop;
            if(id<0)return;
            var station=sim.Station(id);
            L("stopName").text=station.Name.EndsWith("站")?station.Name:station.Name+"站";
            L("built").text=station.Tod==Development.None?"选择站区投资":"已建 / "+tiers[(int)station.Tod];
            for(int i=1;i<=3;i++)
            {
                var button=B("t"+i);
                button.EnableInClassList("on",tier==i||(tier==0&&(int)station.Tod==i));
                button.SetEnabled(i>(int)station.Tod);
            }
            Show(B("invest"),tier!=0);
            if(tier==0)
            {
                L("p0").text=$"今日上车         {sim.Activity(id).Boarded:N0} 人";
                L("p1").text=$"运营站龄         {station.AgeDays/30:F1} 个月";
                L("p2").text=$"站心楼高增幅   +{station.Rise*100:F0}%";
            }
            else
            {
                var quote=sim.Quote(id,(Development)tier);
                L("p0").text="本次投资         "+Money(quote.Cost);
                L("p1").text="预计月增租      "+Money(quote.Rent);
                L("p2").text=quote.Rent>0?$"预计回本         {quote.Years:F1} 年":"预计回本         等待客流";
                B("invest").text="投资建设 / "+tiers[tier];
            }
        }
        public void Opened(int line)
        {
            var l=sim.Route(line);
            Post(0,l.First,$"{sim.Station(l.First).Name}到{sim.Station(l.Last).Name}通了，全程 {l.Last-l.First+1} 站。");
        }
        public void Completed(int id)
        {
            var stop=sim.Station(id);
            Post(1,id,$"{stop.Name}站旁的{tiers[(int)stop.Tod]}开了，今天已有 {sim.Activity(id).Boarded} 人上车。");
        }
        public void TrackDispatch(int line,Service level)
        {
            if(level<=game.Lines[line].Setting)return;
            var l=sim.Route(line);
            observed=l.First;
            for(int i=l.First+1;i<=l.Last;i++)if(game.Waiting(i)>game.Waiting(observed))observed=i;
            initial=game.Waiting(observed);
        }
        void Post(int kind,int station,string text)
        {
            float now=Time.unscaledTime;
            if(cooldown[kind]>now)return;
            cooldown[kind]=now+10;
            int j=expires[0]<=expires[1]?0:1;
            target[j]=station;dispatch[j]=kind==2||kind==3;expires[j]=now+7;
            posts[j].text=text;
        }
        public void Thanks()
        {
            if(sim.StationCount>0)Post(5,0,$"这趟没耽误，刚到{sim.Station(0).Name}。保通嘉奖已到账。");
        }
        void UpdateBusiness()
        {
            if(saving!=null&&saving.IsCompleted)
            {
                Message(saving.IsFaulted?"保存未完成，请检查本机磁盘":"已保存到本机");saving=null;
            }
            float now=Time.unscaledTime;
            notice.style.opacity=Mathf.Clamp01((messageEnd-now)*2);
            if(messageEnd<=now)Show(notice,false);
            Show(feed,!game.Building);
            for(int i=0;i<2;i++)
            {
                Show(posts[i],!folded&&expires[i]>now);
                posts[i].style.opacity=Mathf.Clamp01(expires[i]-now);
            }
            if(checkedAt==sim.Seconds)return;
            checkedAt=sim.Seconds;
            if(observed>=0&&initial>0&&game.Waiting(observed)<initial*.55)
            {
                Post(3,observed,$"{sim.Station(observed).Name}加车了，候车从 {initial} 人降到 {game.Waiting(observed)} 人。");
                observed=-1;
            }
            if(cooldown[2]>now)return;
            for(int i=0;i<sim.StationCount;i++)
            {
                if(game.Waiting(i)<70)continue;
                Post(2,i,$"{sim.Station(i).Name}还有 {game.Waiting(i)} 人在等车，能加一班吗？");
                break;
            }
        }
    }
}
