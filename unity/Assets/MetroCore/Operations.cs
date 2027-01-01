using System;
using System.Collections.Generic;

namespace MetroCore
{
    public enum Service { Sparse, Regular, Frequent, Peak }
    public struct StationActivity { public long Boarded, Alighted, CrowdedUntil; }
    public struct LineActivity { public long Boarded; public double Fares, Expenses; }

    public sealed partial class Simulation
    {
        public int TrainCount => s.Trains.Length;
        public int LineCount => s.Net.Lines.Length;
        public int StationCount => s.Net.Stops.Length;
        public int SectionCount => s.Net.Segments.Length;
        public int PassageCount => s.Net.Passages.Length / 2;
        public Stop Station(int index) => s.Net.Stops[index];
        public Line Route(int index) => s.Net.Lines[index];
        public Segment Track(int index) => s.Net.Segments[index];
        public RoadCell Road(int index) => s.City.Roads[index];
        public LineActivity Operations(int line) => s.Revenue[line];
        public StationActivity Activity(int stop) => s.Activity[stop];
        public long TodayPassengers => s.Today.FirstBoardings;
        public double TodayShare => s.Today.RailShare;
        public double TimeSeconds => s.Clock + (s.Fraction%TimeSpan.TicksPerSecond) / (double)TimeSpan.TicksPerSecond;

        void RecordDay(Totals before)
        {
            s.Today.Generated += s.Totals.Generated-before.Generated;
            s.Today.Ground += s.Totals.Ground-before.Ground;
            s.Today.FirstBoardings += s.Totals.FirstBoardings-before.FirstBoardings;
            if (s.Clock % 86400 != 0) return;
            s.Today = default;
            Array.Clear(s.Revenue,0,s.Revenue.Length);
            Array.Clear(s.Activity,0,s.Activity.Length);
        }

        public static int Interval(Service level)
        {
            switch(level)
            {
                case Service.Sparse: return 480;
                case Service.Regular: return 240;
                case Service.Frequent: return 145;
                case Service.Peak: return 90;
                default: throw new ArgumentOutOfRangeException(nameof(level));
            }
        }

        public int AddLine(string name, Stop[] stops, Curve[] tracks=null, Func<Point,Method> survey=null,
            Service service=Service.Regular, int capacity=240, int depot=48, Stock stock=Stock.Custom, Method? methodOverride=null)
        {
            var builder=new NetworkBuilder(s.Net);
            builder.AddLine(name,stops,capacity,depot,Interval(service),80,survey,tracks,stock,methodOverride);
            var net=builder.Build();
            net.Lines[net.Lines.Length-1].Setting=service;
            if(!Unlimited&&s.Calendar!=null && net.Construction()-s.Net.Construction()>s.Ledger.Cash)return -1;
            Extend(net);
            return LineCount-1;
        }

        // Earlier OD option numbers become meaningless on a new network. Pin only
        // itineraries still in use, compacting the previous generation on each edit.
        void PinJourneys()
        {
            var active=new Dictionary<Journey,int>();
            var paths=new List<Journey>();
            for(int i=1;i<s.Next;i++)
            {
                ref var b=ref s.Pool[i];
                if(b.Count==0) continue;
                var path=PathOf(b);
                if(!active.TryGetValue(path,out int key))
                {
                    paths.Add(path);
                    active[path]=key=paths.Count;
                }
                b.Locked=key;
            }
            s.Locked=paths.ToArray();
        }

        void Extend(Network net)
        {
            PinJourneys();
            if(!Unlimited)s.Ledger.Build(net.Construction()-s.Net.Construction());
            else s.Ledger.Construction=net.Construction();
            int start=LineCount;
            s.Net=new Network { Stops=(Stop[])net.Stops.Clone(), Lines=(Line[])net.Lines.Clone(),
                Segments=net.Segments,Passages=net.Passages };
            Array.Resize(ref s.Activity,StationCount);
            Array.Resize(ref s.Revenue,LineCount);
            Array.Resize(ref s.Queues,2*StationCount);
            var trains=new List<Train>(s.Trains);
            foreach(var train in Deploy(s.Net))
            {
                if(Station(train.Stop).Line<start) continue;
                var t=train;
                t.Id=++s.Serial;
                trains.Add(t);
            }
            s.Trains=trains.ToArray();
            RebuildRoutes();
        }

        void RemoveEmpty() => s.Trains=Array.FindAll(s.Trains,t=>!t.Retiring || t.Riders.Count!=0);

        int Phase(Train train,Line line)
        {
            int time=train.Time;
            if(train.Direction>0)
            {
                for(int i=line.First;i<train.Stop;i++)
                    time+=Network.Dwell+Track(s.Net.Section(i,1)).Duration;
            }
            else
            {
                time+=line.Cycle/2;
                for(int i=line.Last;i>train.Stop;i--)
                    time+=Network.Dwell+Track(s.Net.Section(i,-1)).Duration;
            }
            return time;
        }

        // Insert into the largest temporal gap. Retiring trains finish their
        // passengers' current legs without accepting new boardings.
        public int Dispatch(int index,Service service)
        {
            int interval=Interval(service);
            s.Net.Lines[index].Setting=service;
            return SetInterval(index,interval);
        }

        public int SetInterval(int index,int interval)
        {
            if(interval<60||interval>600)throw new ArgumentOutOfRangeException(nameof(interval));
            s.Net.Lines[index].RequestedInterval=interval;
            var line=Route(index);
            int target=Math.Min(line.DepotCapacity-line.ShortFleet,(line.Cycle+interval-1)/interval);
            if(target==line.Fleet)return target;
            PinJourneys();
            var phases=new SortedList<int,int>();
            for(int i=0;i<TrainCount;i++)
            {
                ref var t=ref s.Trains[i];
                if(t.ShortLast>0||Station(t.Stop).Line!=index) continue;
                t.Retiring=false;
                int phase=Phase(t,line);
                while(phases.ContainsKey(phase))phase=(phase+1)%line.Cycle;
                phases.Add(phase,i);
            }
            while(phases.Count>target)
            {
                int remove=0,min=int.MaxValue;
                for(int i=0;i<phases.Count;i++)
                {
                    int next=(i+1)%phases.Count;
                    int gap=(phases.Keys[next]-phases.Keys[i]+line.Cycle)%line.Cycle;
                    if(gap<min) { min=gap; remove=next; }
                }
                s.Trains[phases.Values[remove]].Retiring=true;
                phases.RemoveAt(remove);
            }
            RemoveEmpty();
            var trains=new List<Train>(s.Trains);
            while(phases.Count<target)
            {
                int best=0,mid=0;
                for(int j=0;j<phases.Count;j++)
                {
                    int gap=(j+1==phases.Count?line.Cycle+phases.Keys[0]:phases.Keys[j+1])-phases.Keys[j];
                    if(gap>best){best=gap;mid=(phases.Keys[j]+gap/2)%line.Cycle;}
                }
                var t=new Train {Stop=line.First,Direction=1,Time=mid,Id=++s.Serial};
                while(true)
                {
                    int period=Network.Dwell+Track(s.Net.Section(t.Stop,t.Direction)).Duration;
                    if(t.Time<period)break;
                    t.Time-=period;
                    MoveToNext(ref t,line);
                }
                phases.Add(mid,trains.Count);
                trains.Add(t);
            }
            s.Trains=trains.ToArray();
            s.Net.Lines[index].Fleet=target;
            var router=new Router(s.Net);
            for(int i=0;i<plans.Length;i++)
            {
                var od=s.Matrix[i/2];
                plans[i].Options=router.Options(s.City.Zones[i%2==0?od.Home:od.Work].Centre,
                    s.City.Zones[i%2==0?od.Work:od.Home].Centre);
            }
            return target;
        }
    }
}
