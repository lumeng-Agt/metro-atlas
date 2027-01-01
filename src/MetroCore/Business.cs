using System;
using System.Collections.Generic;

namespace MetroCore
{
    public enum FarePolicy { Affordable, Balanced, Commercial }

    public struct Statement
    {
        public int Year, Month;
        public double Fares, Rent, Electricity, Maintenance, Interest;
        public long Boarded, Departed, Rail;
        public double Expenses => Electricity+Maintenance+Interest;
        public double Net => Fares+Rent-Expenses;
        public double Share => Departed==0?0:Rail/(double)Departed;
    }

    public struct Project
    {
        public double Cost, Rent;
        public double Years => Rent>0?Cost/(12*Rent):double.PositiveInfinity;
    }

    // A rolling 15 minutes of actual service represents a 30-day operating
    // month. Accounting weights never change passenger or train counts.
    public sealed class Business
    {
        public const int Rate=20, Period=45*Rate;
        public const double Windows=30*18*3600d/Period, Riders=12;
        public int Elapsed, Closed;
        public Statement Current, Previous;
        public FarePolicy Policy=FarePolicy.Balanced;
    }

    public sealed partial class Simulation
    {
        public const double Bond=5e9, Limit=30e9;
        public double AvailableCredit=>Math.Max(0,Limit+(Satisfaction>=85?2:Satisfaction>=75?1:0)*Bond-s.Ledger.Debt);
        public Statement Current=>s.Calendar.Current;
        public Statement Previous=>s.Calendar.Previous;
        public int ClosedMonths=>s.Calendar.Closed;
        public FarePolicy Policy=>s.Calendar?.Policy??FarePolicy.Balanced;
        public double FareFactor=>Policy==FarePolicy.Affordable?.65:Policy==FarePolicy.Commercial?1.55:1;
        public int BuildingCount=>s.City.Buildings.Length;
        public double PassengerWeight=>s.Calendar==null?1:Business.Windows*Business.Riders;
        double OperatingWeight=>s.Calendar==null?1:Business.Windows;

        public void BeginBusiness(int year=0,int month=0)
        {
            if(year==0)year=Config?.Chapters[0].Start??1998;
            if(month==0)month=Config?.StartMonth??5;
            if(s.Calendar!=null||month<1||month>12||year<1)throw new InvalidOperationException();
            s.Calendar=new Business{Current=new Statement{Year=year,Month=month}};
            IndexBuildings();
        }

        public void SetFare(FarePolicy policy)
        {
            if((uint)policy>2)throw new ArgumentOutOfRangeException(nameof(policy));
            s.Calendar.Policy=policy;
        }

        public bool Finance(bool borrow)
        {
            if(borrow)
            {
                if(AvailableCredit<Bond)return false;
                s.Ledger.Debt+=Bond;s.Ledger.Cash+=Bond;
            }
            else
            {
                if(s.Ledger.Debt<Bond||s.Ledger.Cash<Bond)return false;
                Repay(Bond);
            }
            return true;
        }

        static double Price(Development level)=>level switch {
            Development.None=>0,Development.Shops=>1.8e8,Development.Hub=>6.5e8,Development.Tower=>15e8,
            _=>throw new ArgumentOutOfRangeException(nameof(level))};
        static double Lease(Development level)=>level switch {
            Development.Shops=>4.5e6,Development.Hub=>13e6,Development.Tower=>29e6,_=>0};
        public Project Quote(int id,Development level)
        {
            var stop=Station(id);
            if(level<=stop.Tod)return default;
            return new Project{Cost=Price(level)-Price(stop.Tod),
                Rent=(Lease(level)-Lease(stop.Tod))*(1-Math.Exp(-stop.RecentVisits/85))};
        }

        public bool Invest(int id,Development level)
        {
            if(s.Calendar==null)throw new InvalidOperationException();
            var project=Quote(id,level);
            if(project.Cost<=0||(!Unlimited&&project.Cost>s.Ledger.Cash))return false;
            if(!Unlimited)s.Ledger.Cash-=project.Cost;
            s.Ledger.Investments+=project.Cost;
            s.Net.Stops[id].Tod=level;
            CountProjects();
            IndexBuildings();
            return true;
        }

        struct Influence {public int Id,Building; public double Weight;}
        Influence[] lots=Array.Empty<Influence>(),centres=Array.Empty<Influence>();
        double[] factors;
        double Reach(Development level)=>level==Development.None&&s.Calendar!=null?550:Urban.Radius(level);
        void IndexCatchments(List<Influence> buildings)
        {
            lots=buildings.ToArray();
            factors=new double[BuildingCount];
            var zones=new List<Influence>();
            // Synthetic commuter centres have no separate building records.
            var hasFootprint=new bool[s.City.Zones.Length];
            foreach(var b in s.City.Buildings)hasFootprint[b.Zone]=true;
            for(int z=0;z<hasFootprint.Length;z++)
            {
                if(hasFootprint[z])continue;
                for(int i=0;i<StationCount;i++)
                {
                    var station=Station(i);
                    double distance=(s.City.Zones[z].Centre-station.Position).Length;
                    double reach=Reach(station.Tod);
                    if(distance<reach)zones.Add(new Influence{Id=i,Building=z,Weight=1-distance/reach});
                }
            }
            centres=zones.ToArray();
            RefreshGrowth();
        }

        void RefreshGrowth()
        {
            // Use the strongest local effect at a shared station, without
            // double-counting the same homes and jobs on both platforms.
            foreach(int i in affected)factors[i]=0;
            foreach(var lot in lots)
                factors[lot.Building]=Math.Max(factors[lot.Building],lot.Weight*s.Net.Stops[lot.Id].Rise);
        }

        public void CopyGrowth(Span<float> target)
        {
            if(s.Calendar!=null)RefreshGrowth();
            for(int i=0;i<BuildingCount;i++)target[i]=(float)(1+Boost(i));
        }
        double Boost(int i)
        {
            if(s.Calendar!=null)return factors[i];
            var (id,d)=influences[i];
            return id<0?0:Urban.Growth(Station(id),d);
        }
        void BusinessDemand()
        {
            RefreshGrowth();
            foreach(int i in affected)s.Density[s.City.Buildings[i].Zone]+=factors[i]*weights[i];
            foreach(var c in centres)
                s.Density[c.Building]=Math.Max(s.Density[c.Building],c.Weight*s.Net.Stops[c.Id].Rise);
        }

        double Grow(ref Stop stop)
        {
            stop.AgeDays+=30d/Business.Period;
            stop.RecentVisits*=.9988895059442793; // exp(-1/900), one representative month
            double demand=1-Math.Exp(-stop.RecentVisits/85);
            double age=1-Math.Exp(-stop.AgeDays/62);
            double potential=.29+(int)stop.Tod*.51;
            double target=age*potential*(1-Math.Exp(-stop.Visits/175.0));
            stop.Rise+=Math.Max(0,target-stop.Rise)*.003;
            if(stop.Tod==Development.None)return 0;
            stop.Occupancy+=(demand-stop.Occupancy)*.004;
            return Lease(stop.Tod)*stop.Occupancy/Business.Period;
        }
        void Accrue(Totals before,double fares,double rent,double energy,double upkeep,double interest)
        {
            var calendar=s.Calendar;
            ref var month=ref calendar.Current;
            month.Fares+=fares;month.Rent+=rent;
            month.Electricity+=energy;month.Maintenance+=upkeep;month.Interest+=interest;
            month.Boarded+=s.Totals.FirstBoardings-before.FirstBoardings;
            long departures=s.Totals.Generated-before.Generated;
            month.Departed+=departures;month.Rail+=departures-(s.Totals.Ground-before.Ground);
            if(++calendar.Elapsed<Business.Period)return;
            calendar.Closed++;calendar.Elapsed=0;
            calendar.Previous=month;
            month=new Statement{Year=month.Year+(month.Month==12?1:0),Month=month.Month%12+1};
            ChangeMonth();
        }
    }
}
