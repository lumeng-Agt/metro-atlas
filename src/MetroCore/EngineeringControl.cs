using System;
using System.Collections.Generic;

namespace MetroCore
{
    public enum Stock { Custom, A6, A8, Express }
    public static class RollingStock
    {
        // Same sampling scale as the standard service.
        public static int Capacity(Stock type)=>type switch
        {
            Stock.A6=>144, Stock.A8=>192, Stock.Express=>168,
            _=>throw new ArgumentOutOfRangeException(nameof(type))
        };
        public static int Speed(Stock type)=>type==Stock.Express?140:80;
        public static double CostFactor(Stock type)=>type==Stock.Express?1.32:type==Stock.A8?1.14:1;
    }

    public sealed partial class Simulation
    {
        public long ShortBoardings=>s.ShortBoardings;
        public long ShortReversals=>s.Reversals;
        public Passage Connection(int directedIndex)=>s.Net.Passages[directedIndex];

        public double PassageCost(int a,int b)
        {
            if(a<0||b<0||a>=StationCount||b>=StationCount||Station(a).Line==Station(b).Line)return 0;
            double metres=(Station(a).Position-Station(b).Position).Length;
            if(metres>450)return 0;
            foreach(var link in s.Net.Passages)if(link.From==a&&link.To==b)return 0;
            return 8000000+Math.Ceiling(metres)*85000;
        }

        public bool Stitch(int a,int b)
        {
            double cost=PassageCost(a,b);
            if(cost<=0||(!Unlimited&&cost>s.Ledger.Cash))return false;
            int walk=70+(int)Math.Ceiling((Station(a).Position-Station(b).Position).Length/1.25);
            var net=new NetworkBuilder(s.Net).Build(false);
            int n=net.Passages.Length;
            Array.Resize(ref net.Passages,n+2);
            net.Passages[n]=new Passage{From=a,To=b,Seconds=walk,Cost=cost};
            net.Passages[n+1]=new Passage{From=b,To=a,Seconds=walk,Cost=cost};
            Extend(net);
            return true;
        }

        // Each shuttle retains its original limits until the last rider alights,
        // even when the player changes the inner terminals during service.
        public bool ShortTurn(int index,int first=-1,int last=-1)
        {
            var line=Route(index);
            bool off=first==-1&&last==-1;
            if(!off&&(first<line.First||last>line.Last||first>=last||
                first==line.First&&last==line.Last||line.DepotCapacity<=line.Fleet))return false;
            if(off&&!line.HasShort||line.HasShort&&first==line.ShortFirst&&last==line.ShortLast)return true;
            PinJourneys();
            foreach(ref var train in s.Trains.AsSpan())
                if(train.ShortLast>0&&Station(train.Stop).Line==index)train.Retiring=true;
            RemoveEmpty();
            line.ShortFleet=line.ShortCycle=0;
            line.ShortFirst=off?0:first;line.ShortLast=off?0:last;
            if(!off)
            {
                for(int j=first;j<last;j++)
                    line.ShortCycle+=2*(Network.Dwell+Track(s.Net.Section(j,1)).Duration);
                int gap=Math.Max(60,(int)Math.Round(line.Headway*.65));
                line.ShortFleet=Math.Min(line.DepotCapacity-line.Fleet,(line.ShortCycle+gap-1)/gap);
                var all=new List<Train>(s.Trains);
                for(int k=0;k<line.ShortFleet;k++)
                {
                    var t=new Train{Id=++s.Serial,ShortFirst=first,ShortLast=last,Stop=first,Direction=1,
                        Time=(int)((k+.5)*line.ShortCycle/line.ShortFleet)};
                    while(true)
                    {
                        int period=Network.Dwell+Track(s.Net.Section(t.Stop,t.Direction)).Duration;
                        if(t.Time<period)break;
                        t.Time-=period;
                        MoveToNext(ref t,line);
                    }
                    all.Add(t);
                }
                s.Trains=all.ToArray();
            }
            s.Net.Lines[index]=line;
            RebuildRoutes();
            return true;
        }
    }
}
