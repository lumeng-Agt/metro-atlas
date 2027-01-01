using System;
using System.IO;
using System.Runtime.Serialization.Json;
using System.Text;

namespace MetroCore
{
    public struct Totals
    {
        public long Generated, Walking, Waiting, Riding, Transferring, Delivered, Ground;
        public long Boardings, FirstBoardings, LeftBehind;
        public long Error => Generated - Walking - Waiting - Riding - Transferring - Delivered - Ground;
        public double RailShare => Generated == 0 ? 0 : (Generated - Ground) / (double)Generated;
    }

    public struct Ledger
    {
        public double Cash, Fares, Electricity, Maintenance, Construction, Rent, Debt, Interest, Investments;
        public void Build(double cost)
        {
            if (cost < 0) throw new ArgumentOutOfRangeException(nameof(cost));
            double loan = Math.Max(0, cost - Cash);
            Debt += loan; Construction += cost; Cash += loan - cost;
        }
        public void Repay(double amount)
        {
            if (amount < 0 || amount > Debt || amount > Cash) throw new ArgumentOutOfRangeException(nameof(amount));
            Debt -= amount; Cash -= amount;
        }
    }

    public enum Stage { Access, Queue, Train, Transfer, Egress }
    public struct Batch
    {
        public int Plan, Option, Leg, Count, Next, Locked; public long Due;
        public double FareFactor;
        public Stage Stage;
    }
    public struct Chain { public int Head, Tail, Count; }
    public struct Train
    {
        public int Stop, Direction, Time, Id;
        public double PhaseRemainder;
        public bool Retiring;
        public int ShortFirst,ShortLast;
        public Chain Riders;
    }

    [System.Runtime.Serialization.DataContract]
    internal sealed class State
    {
        [System.Runtime.Serialization.DataMember] public int Version = 5;
        [System.Runtime.Serialization.DataMember] public CityProfile ProfileData;
        [System.Runtime.Serialization.DataMember] public string CityId;
        [System.Runtime.Serialization.DataMember] public long ShortBoardings, Reversals;
        [System.Runtime.Serialization.DataMember] public EraState Era;
        [System.Runtime.Serialization.DataMember] public Business Calendar;
        [System.Runtime.Serialization.DataMember] public Journey[] Locked = Array.Empty<Journey>();
        [System.Runtime.Serialization.DataMember] public StationActivity[] Activity = Array.Empty<StationActivity>();
        [System.Runtime.Serialization.DataMember] public LineActivity[] Revenue = Array.Empty<LineActivity>();
        [System.Runtime.Serialization.DataMember] public int Serial;
        [System.Runtime.Serialization.DataMember] public Totals Today;
        [System.Runtime.Serialization.DataMember] public Network Net;
        [System.Runtime.Serialization.DataMember] public City City;
        [System.Runtime.Serialization.DataMember] public Commute[] Matrix;
        [System.Runtime.Serialization.DataMember] public double[] Carry;
        [System.Runtime.Serialization.DataMember] public RandomStream Random;
        [System.Runtime.Serialization.DataMember] public long Clock, Fraction;
        [System.Runtime.Serialization.DataMember] public int Speed = 1;
        [System.Runtime.Serialization.DataMember] public Totals Totals;
        [System.Runtime.Serialization.DataMember] public Ledger Ledger;
        [System.Runtime.Serialization.DataMember] public Train[] Trains;
        [System.Runtime.Serialization.DataMember] public Chain[] Queues;
        [System.Runtime.Serialization.DataMember] public Batch[] Pool = new Batch[1024];
        [System.Runtime.Serialization.DataMember] public int Next = 1, Free;
        [System.Runtime.Serialization.DataMember] public Chain[] Timers = new Chain[2048];
        [System.Runtime.Serialization.DataMember] public double[] Density;
        [System.Runtime.Serialization.DataMember] public double RentPerSecond;

        // Copy only mutable arrays on the game thread. Track geometry and
        // pinned journeys are immutable. Buildings and OD come from the package.
        public State Freeze()
        {
            var frozen=(State)MemberwiseClone();
            frozen.City=new City{Roads=(RoadCell[])City.Roads.Clone()};
            frozen.Matrix=null;frozen.ProfileData=null;
            frozen.Net=new Network{Stops=(Stop[])Net.Stops.Clone(),Lines=(Line[])Net.Lines.Clone(),
                Segments=Net.Segments,Passages=Net.Passages};
            frozen.Activity=(StationActivity[])Activity.Clone();
            frozen.Revenue=(LineActivity[])Revenue.Clone();
            frozen.Carry=(double[])Carry.Clone();
            frozen.Trains=(Train[])Trains.Clone();
            frozen.Queues=(Chain[])Queues.Clone();
            frozen.Pool=(Batch[])Pool.Clone();
            frozen.Timers=(Chain[])Timers.Clone();
            frozen.Density=(double[])Density.Clone();
            if(Calendar!=null)frozen.Calendar=new Business{Elapsed=Calendar.Elapsed,Closed=Calendar.Closed,
                Current=Calendar.Current,Previous=Calendar.Previous,Policy=Calendar.Policy};
            return frozen;
        }

        public int Allocate(Batch b)
        {
            int id = Free;
            if (id != 0) Free = Pool[id].Next;
            else
            {
                if (Next == Pool.Length) Array.Resize(ref Pool, Pool.Length * 2);
                id = Next++;
            }
            Pool[id] = b;
            return id;
        }
        public void Release(int id)
        {
            Pool[id] = new Batch { Next = Free }; Free = id;
        }
        public void Append(ref Chain chain, int id)
        {
            Pool[id].Next = 0;
            if (chain.Head == 0) chain.Head = id;
            else Pool[chain.Tail].Next = id;
            chain.Tail = id;
            chain.Count += Pool[id].Count;
        }
        public int Pop(ref Chain chain)
        {
            int id = chain.Head;
            chain.Head = Pool[id].Next;
            if (chain.Head == 0) chain.Tail = 0;
            chain.Count -= Pool[id].Count;
            return id;
        }
    }

    public sealed partial class Simulation
    {
        readonly State s;
        public Totals Counts => s.Totals;
        public Ledger Accounts => s.Ledger;
        public long Seconds => s.Clock;
        public int Speed => s.Speed;
        public void SetSpeed(int value)
        {
            if (value != 0 && value != 1 && value != 2 && value != 4 && value != 8 && value != 16)
                throw new ArgumentOutOfRangeException(nameof(value));
            s.Speed = value;
        }
        public void Advance(TimeSpan elapsed)=>AdvanceFrame(elapsed,int.MaxValue);
        public long PendingSteps=>s.Fraction/TimeSpan.TicksPerSecond;
        public int AdvanceFrame(TimeSpan elapsed,int maxSteps=12)
        {
            if(maxSteps<1)throw new ArgumentOutOfRangeException(nameof(maxSteps));
            if(s.Speed==0)return 0;
            int steps=0;
            if (elapsed.Ticks < 0) throw new ArgumentOutOfRangeException(nameof(elapsed));
            s.Fraction = checked(s.Fraction + elapsed.Ticks * s.Speed * (s.Calendar==null?1:Business.Rate));
            while (s.Fraction >= TimeSpan.TicksPerSecond && steps<maxSteps)
            {
                s.Fraction -= TimeSpan.TicksPerSecond;
                Tick();steps++;
            }
            return steps;
        }

        static DataContractJsonSerializer Serializer() => new DataContractJsonSerializer(typeof(State),
            new DataContractJsonSerializerSettings { MaxItemsInObjectGraph = int.MaxValue });
        public Func<string> FreezeShenzhen()=>FreezeCity();
        public Func<string> FreezeCity()
        {
            var snapshot=s.Freeze();
            return ()=>Serialize(snapshot);
        }
        public string Save()=>Serialize(s);
        internal static string Serialize(State data)
        {
            using var stream = new MemoryStream();
            Serializer().WriteObject(stream, data);
            return Encoding.UTF8.GetString(stream.ToArray());
        }
        public static Simulation Load(string json,CityOpening source=null)
        {
            using var stream = new MemoryStream(Encoding.UTF8.GetBytes(json));
            var state = (State)Serializer().ReadObject(stream);
            if (state.Version == 1)
            {
                state.Version = 2;
                state.Locked = Array.Empty<Journey>();
                state.Today = state.Totals;
                state.Activity = new StationActivity[state.Net.Stops.Length];
                state.Revenue = new LineActivity[state.Net.Lines.Length];
                foreach (ref var train in state.Trains.AsSpan()) train.Id = ++state.Serial;
            }
            if (state.Version == 2)state.Version=3;
            if(state.Version==3)state.Version=4;
            if(state.Version==4)state.Version=5;
            if (state.Version != 5) throw new InvalidDataException("Unsupported city version");
            if(state.ProfileData==null&&source!=null)
            {
                if(state.CityId!=null&&state.CityId!=source.Profile.Id)throw new InvalidDataException("Wrong city");
                state.ProfileData=source.Profile;state.CityId=source.Profile.Id;
            }
            if(state.Era.Mode!=PlayMode.Classic&&state.ProfileData==null)
                throw new InvalidDataException("The original city package is required");
            if(state.Matrix==null)
            {
                if(source==null || state.City.Roads.Length!=source.City.Roads.Length)
                    throw new InvalidDataException("City data mismatch");
                state.Matrix=source.Matrix;
                state.City.Buildings=source.City.Buildings;
                state.City.Zones=source.City.Zones;
                if(state.Era.Mode!=PlayMode.Classic)Eras.Expand(state);
                if(state.Carry.Length!=state.Matrix.Length*2||state.Density.Length!=state.City.Zones.Length)
                    throw new InvalidDataException("City OD mismatch");
            }
            return new Simulation(state);
        }
    }
}

