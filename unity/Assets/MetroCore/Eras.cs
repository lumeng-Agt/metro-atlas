using System;
using System.Collections.Generic;

namespace MetroCore
{
    public enum PlayMode { Classic, Campaign, Sandbox }
    public enum Incident { None, Typhoon, Crossing, Signal }
    public enum Response { Pending, Mobilize, Hold }

    public struct EraState
    {
        public PlayMode Mode;
        public int Index, Cleared, SignalSection, Commendations;
        public long Peak, StartDelivered, IncidentStart, LastEventEnd;
        public double Satisfaction, Grants, Bonuses, Relief, Rewards, Goodwill;
        public Incident Event, LastEvent;
        public Response Choice;
    }

    public static class Eras
    {
        // Coarse population proxy: one resident per 35 m² of residential floor.
        // Use the same base zones, excluding synthetic OD hubs, for both networks.
        public static long Residents(City city,IList<Point> stops)
        {
            var zoneIds=new HashSet<int>();
            foreach(var b in city.Buildings)zoneIds.Add(b.Zone);
            double homes=0;
            foreach(int z in zoneIds)
                for(int i=0;i<stops.Count;i++)
                    if((city.Zones[z].Centre-stops[i]).Length<=1000){homes+=city.Zones[z].Homes;break;}
            return (long)Math.Round(homes/35);
        }

        internal static void Expand(State state)
        {
            var zones=new List<Zone>(state.City.Zones);
            var trips=new List<Commute>(state.Matrix);
            int first=zones.Count;
            var config=state.ProfileData;
            foreach(var p in config.Places)zones.Add(new Zone{Centre=p.Position,Homes=30000,Jobs=30000});
            for(int i=0;i<config.Places.Length;i++)
            {
                int unlock=config.Places[i].Unlock;
                if(unlock==0)continue;
                foreach(int work in config.Origins)
                    trips.Add(new Commute{Home=first+i,Work=first+work,People=unlock==1?140:620,
                        Phase=(i*37+work*13)%100/100d,Era=unlock});
            }
            state.City.Zones=zones.ToArray();state.Matrix=trips.ToArray();
        }
    }

    public sealed partial class Simulation
    {
        public EraState Era=>s.Era;
        public bool Unlimited=>Era.Mode==PlayMode.Sandbox;
        public bool Completed=>Era.Mode==PlayMode.Campaign&&Era.Cleared>Era.Index;
        public int ConnectedDistricts{get;private set;}
        public long CoveredResidents{get;private set;}
        public double Kilometres{get;private set;}
        public int Landmarks{get;private set;}
        public double Satisfaction=>Era.Satisfaction;
        public double SurfaceMultiplier=>Era.Event==Incident.Typhoon?(Era.Choice==Response.Mobilize?1.25:1.5):1;
        public double LastGrant=>Completed?Chapter.Grant:0;
        public double LastBonus=>Completed?Chapter.Bonus:0;
        bool[] served;
        bool[] border;
        public bool Serves(int id)=>served[id];

        public void StartEra(PlayMode mode)
        {
            if(Config==null||mode==PlayMode.Classic||s.Calendar==null||Era.Mode!=PlayMode.Classic)
                throw new InvalidOperationException();
            s.Era=new EraState{Mode=mode,Satisfaction=65,Peak=TodayPassengers};
            Eras.Expand(s);
            int old=s.Carry.Length;
            Array.Resize(ref s.Carry,s.Matrix.Length*2);
            Array.Resize(ref s.Density,s.City.Zones.Length);
            for(int i=old;i<s.Carry.Length;i++)s.Carry[i]=s.Matrix[i/2].Phase;
            RebuildRoutes();
            TriggerIncident();
        }
        void IndexEra()
        {
            if(Era.Mode==PlayMode.Classic)return;
            served=new bool[Config.Places.Length];
            bool Port(Point p)
            {
                foreach(var place in Config.Places)if(place.Port>0&&(p-place.Position).Length<=place.Port)return true;
                return false;
            }
            border=new bool[s.Matrix.Length];
            for(int i=0;i<border.Length;i++)
            {
                var od=s.Matrix[i];
                border[i]=Port(s.City.Zones[od.Home].Centre)||Port(s.City.Zones[od.Work].Centre);
            }
            Array.Clear(served,0,served.Length);
            Kilometres=0;ConnectedDistricts=0;
            foreach(var seg in s.Net.Segments)Kilometres+=seg.Length/1000;
            var locations=new List<Point>();
            var connected=new bool[LineCount];
            int anchor=-1;
            foreach(var stop in s.Net.Stops)
            {
                locations.Add(stop.Position);
                if(anchor<0&&(stop.Position-Config.Places[Config.Anchor].Position).Length<=Config.Places[Config.Anchor].Radius)anchor=stop.Line;
            }
            if(anchor>=0)connected[anchor]=true;
            for(int i=0;i<LineCount;i++)
            foreach(var link in s.Net.Passages)
                if(connected[Station(link.From).Line])connected[Station(link.To).Line]=true;
            foreach(var stop in s.Net.Stops)
                if(connected[stop.Line]||Unlimited)
                    for(int i=0;i<served.Length;i++)
                        if((stop.Position-Config.Places[i].Position).Length<=Config.Places[i].Radius)served[i]=true;
            foreach(bool found in served)if(found)ConnectedDistricts++;
            CoveredResidents=Eras.Residents(s.City,locations);
            CountProjects();
        }
        void CountProjects()
        {
            Landmarks=0;
            foreach(var stop in s.Net.Stops)if(stop.Tod!=Development.None)Landmarks++;
        }
        public bool Goal(int i)
        {
            if(i>=Chapter.Goals.Length)return true;
            var goal=Chapter.Goals[i];
            switch(goal.Kind)
            {
                case "any":foreach(int j in goal.Ids)if(served[j])return true;return false;
                case "all":
                case "transfer":
                    foreach(int j in goal.Ids)if(!served[j])return false;
                    return goal.Kind!="transfer"||PassageCount>0;
                case "riders":return TodayPassengers>=goal.Need&&Counts.Delivered>0;
                case "tod":return Landmarks>=goal.Need;
                case "share":return TodayShare*100>=goal.Need;
                case "districts":return ConnectedDistricts>=goal.Need;
                case "mood":return Satisfaction>=goal.Need;
                default:return false;
            }
        }
        public bool NextEra()
        {
            if(!Completed||Era.Index+1>=Config.Chapters.Length)return false;
            s.Era.Index++;s.Era.StartDelivered=Counts.Delivered;
            s.Calendar.Current.Year=Math.Max(Chapter.Start,Current.Year);
            return true;
        }
        double DemandMultiplier(int i)
        {
            if(s.Matrix[i].Era>(Unlimited?Config.Chapters.Length:Era.Index+1))return 0;
            return Era.Event==Incident.Crossing&&border[i]?1.6:1;
        }

        void TriggerIncident()
        {
            if(Era.Mode!=PlayMode.Campaign)return;
            int month=Current.Month;
            ref var e=ref s.Era;
            e.Choice=Response.Pending;
            e.IncidentStart=Counts.Delivered;
            if(month==8+(Current.Year%2))e.Event=Incident.Typhoon;
            else if(month==2||month==10)e.Event=Incident.Crossing;
            else if(month==4&&SectionCount>0)
            {
                e.Event=Incident.Signal;e.SignalSection=Current.Year%SectionCount;
            }
        }
        public bool Respond(Response choice)
        {
            if(Era.Event==Incident.None||Era.Choice!=Response.Pending||
                (choice!=Response.Mobilize&&choice!=Response.Hold))return false;
            double cost=choice==Response.Mobilize?3e8:0;
            if(cost>s.Ledger.Cash&&cost>0)return false;
            s.Ledger.Cash-=cost;s.Era.Relief+=cost;s.Era.Choice=choice;
            return true;
        }

        public double RestrictedSpeed(int index)
        {
            var seg=Track(index);
            if(Era.Event==Incident.Signal&&index==Era.SignalSection)
                return Math.Min(seg.MaxSpeed,(Era.Choice==Response.Mobilize?42:22)/3.6);
            if(Era.Event==Incident.Typhoon&&(seg.Method==Method.Elevated||seg.Method==Method.Surface))
                return Math.Min(seg.MaxSpeed,45/3.6);
            return seg.MaxSpeed;
        }
        double IncidentDelay(Journey journey)
        {
            if(Era.Event!=Incident.Signal&&Era.Event!=Incident.Typhoon)return 0;
            double delay=0;
            foreach(var leg in journey.Legs)
            for(int j=leg.Board;j!=leg.Exit;j+=leg.Direction)
            {
                int i=s.Net.Section(j,leg.Direction);var seg=Track(i);
                delay+=seg.Length*(1/RestrictedSpeed(i)-1/seg.MaxSpeed);
            }
            return delay;
        }
        // Integrate a limited distance on the original speed profile. Keeping
        // the fractional phase avoids moving trains when an incident ends.
        double Step(int section,Segment seg,double phase,out double distance)
        {
            double next=Math.Min(phase+1,seg.Duration);
            distance=seg.AtTime(next);
            if(Era.Event!=Incident.Typhoon&&Era.Event!=Incident.Signal)return next;
            double max=seg.AtTime(phase)+RestrictedSpeed(section);
            if(distance<=max+1e-8)return next;
            distance=max;
            if(max<=.5*seg.MaxSpeed*seg.MaxSpeed)return Math.Sqrt(max*2);
            if(seg.Length-max<=.5*seg.MaxSpeed*seg.MaxSpeed)return seg.Duration-Math.Sqrt(2*(seg.Length-max));
            return max/seg.MaxSpeed+seg.MaxSpeed*.5;
        }
        void ChangeMonth()
        {
            if(Era.Mode!=PlayMode.Campaign)return;
            ref var e=ref s.Era;
            if(e.Event!=Incident.None)
            {
                if(Counts.Delivered>e.IncidentStart)
                {
                    e.Commendations++;e.Goodwill=4;e.Rewards+=5e7;s.Ledger.Cash+=5e7;
                    e.LastEvent=e.Event;e.LastEventEnd=Seconds;
                }
                e.Event=Incident.None;
            }
            if(Current.Year>Chapter.End)s.Calendar.Current.Year=Chapter.End;
            TriggerIncident();
        }
        void Evaluate()
        {
            if(Era.Mode==PlayMode.Classic)return;
            ref var e=ref s.Era;
            e.Peak=Math.Max(e.Peak,TodayPassengers);
            e.Goodwill=Math.Max(0,e.Goodwill-.003);
            if(Seconds%5!=0)return;
            double access=Math.Min(1,ConnectedDistricts/Math.Max(1,Math.Round(served.Length*.77)));
            double punctual=0;
            foreach(var t in s.Trains)
            {
                int i=s.Net.Section(t.Stop,t.Direction);
                punctual+=RestrictedSpeed(i)/Track(i).MaxSpeed;
            }
            double flow=TrainCount==0?0:.7/(1+Counts.Waiting/(double)Math.Max(100,StationCount*55))+.3*punctual/TrainCount;
            double price=Policy==FarePolicy.Affordable?20:Policy==FarePolicy.Balanced?16:9;
            double disruption=e.Event==Incident.None?0:e.Choice==Response.Mobilize?2:10;
            double score=15+37*access+28*flow+price-disruption+e.Goodwill;
            e.Satisfaction=Math.Clamp(e.Satisfaction+(score-e.Satisfaction)*.1,0,100);
            if(e.Mode!=PlayMode.Campaign||Completed||Counts.Delivered<=e.StartDelivered||
                !Goal(0)||!Goal(1)||!Goal(2))return;
            e.Cleared++;
            e.Grants+=LastGrant;e.Bonuses+=LastBonus;
            s.Ledger.Cash+=LastGrant+LastBonus;
        }
    }
}
