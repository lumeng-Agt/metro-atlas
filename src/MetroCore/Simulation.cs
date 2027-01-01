using System;
using System.Collections.Generic;

namespace MetroCore
{
    public sealed partial class Simulation
    {
        sealed class Plan
        {
            public Journey[] Options;
            public int[] Cells;
            public double FreeFlow;
        }
        Plan[] plans;
        readonly double[][] profiles = { Demand.Profile(true), Demand.Profile(false) };
        readonly (int stop, double distance)[] influences;
        readonly double[] weights;
        double[] growth;
        int[] affected;

        // Timing is opt-in. Never use wall-clock values for simulation decisions.
        public bool Profile { get; set; }
        public long DemandTicks { get; private set; }
        public long WalkTicks { get; private set; }
        public long TrainTicks { get; private set; }
        public long LedgerTicks { get; private set; }

        public Simulation(Network net, City city, Commute[] matrix, uint seed = 42, int startHour = 6,
            double cash = 1e9) : this(Create(net, city, matrix, seed, startHour, cash)) { }

        static State Create(Network net, City city, Commute[] matrix, uint seed, int startHour, double cash)
        {
            // Copy the mutable parts. Geometry and OD input remain immutable for the lifetime of a run.
            var state = new State
            {
                Net = new Network { Stops = (Stop[])net.Stops.Clone(), Lines = (Line[])net.Lines.Clone(), Segments = net.Segments, Passages = net.Passages },
                Activity = new StationActivity[net.Stops.Length],
                Revenue = new LineActivity[net.Lines.Length],
                City = new City { Roads = (RoadCell[])city.Roads.Clone(), Zones = city.Zones, Buildings = city.Buildings },
                Matrix = matrix,
                Clock = startHour * 3600L,
                Random = new RandomStream { State = seed },
                Ledger = new Ledger { Cash = cash },
                Queues = new Chain[2 * net.Stops.Length],
                Carry = new double[matrix.Length * 2],
                Density = new double[city.Zones.Length]
            };
            state.Ledger.Build(net.Construction());
            for (int i = 0; i < matrix.Length; i++)
                state.Carry[i * 2] = state.Carry[i * 2 + 1] = matrix[i].Phase;
            state.Trains = Deploy(net);
            foreach (ref var train in state.Trains.AsSpan()) train.Id = ++state.Serial;
            return state;
        }

        static Train[] Deploy(Network net)
        {
            var trains = new List<Train>();
            foreach (var line in net.Lines)
                for (int k = 0; k < line.Fleet; k++)
                {
                    var t = new Train { Stop = line.First, Direction = 1, Time = (int)((long)k * line.Cycle / line.Fleet) };
                    while (true)
                    {
                        int period = Network.Dwell + net.Segments[net.Section(t.Stop, t.Direction)].Duration;
                        if (t.Time < period) break;
                        t.Time -= period; MoveToNext(ref t, line);
                    }
                    trains.Add(t);
                }
            return trains.ToArray();
        }

        // Commission the first lines without resetting road traffic, OD phases or the clock.
        public void OpenFirstNetwork(Network net)
        {
            if (s.Net.Lines.Length != 0 || net.Lines.Length == 0) throw new InvalidOperationException("Expected an unserved city");
            Extend(net);
        }

        static void MoveToNext(ref Train t, Line line)
        {
            t.Stop += t.Direction;
            if (t.ShortLast>0 ? t.Stop==t.ShortFirst||t.Stop==t.ShortLast : t.Stop == line.First || t.Stop == line.Last) t.Direction = -t.Direction;
        }

        Simulation(State state)
        {
            s = state;
            influences = new (int, double)[s.City.Buildings.Length];
            weights = new double[influences.Length];
            RebuildRoutes();
        }

        void RebuildRoutes()
        {
            IndexCurves();
            var router = new Router(s.Net);
            var cells = new Dictionary<(int, int), int>();
            for (int i = 0; i < s.City.Roads.Length; i++)
            {
                var c = s.City.Roads[i]; cells[(c.X, c.Z)] = i;
            }
            plans = new Plan[2 * s.Matrix.Length];
            for (int i = 0; i < plans.Length; i++)
            {
                var od = s.Matrix[i / 2];
                var a = s.City.Zones[i % 2 == 0 ? od.Home : od.Work].Centre;
                var b = s.City.Zones[i % 2 == 0 ? od.Work : od.Home].Centre;
                var list = new List<int>();
                double length = (a - b).Length;
                int steps = Math.Max(1, (int)Math.Ceiling(length / 400));
                for (int k = 0; k <= steps; k++)
                {
                    var p = a + (b - a) * ((double)k / steps);
                    if (cells.TryGetValue((p.CellX, p.CellZ), out int id) && (list.Count == 0 || list[list.Count - 1] != id))
                        list.Add(id);
                }
                plans[i] = new Plan { Options = router.Options(a, b), Cells = od.SurfaceCells ?? list.ToArray(), FreeFlow = 240 + 1.32 * length / 8.5 };
            }
            growth = new double[s.Net.Stops.Length];
            IndexBuildings();
            IndexEra();
        }

        void IndexBuildings()
        {
            var selected = new List<int>();
            var buildings=new List<Influence>();
            var nearby = new Dictionary<(int, int), List<int>>();
            for (int i = 0; i < s.Net.Stops.Length; i++)
            {
                var stop = s.Net.Stops[i];
                if (Reach(stop.Tod)==0) continue;
                for (int x = stop.Position.CellX - 1; x <= stop.Position.CellX + 1; x++)
                    for (int z = stop.Position.CellZ - 1; z <= stop.Position.CellZ + 1; z++)
                    {
                        if (!nearby.TryGetValue((x, z), out var list)) nearby[(x, z)] = list = new List<int>();
                        list.Add(i);
                    }
            }
            for (int i = 0; i < influences.Length; i++)
            {
                var b = s.City.Buildings[i];
                var zone = s.City.Zones[b.Zone];
                weights[i] = b.Area * Math.Max(1, b.Height / 3.2) / Math.Max(1, zone.Homes + zone.Jobs);
                influences[i] = (-1, double.PositiveInfinity);
                if (!nearby.TryGetValue((b.Position.CellX, b.Position.CellZ), out var list)) continue;
                foreach (int id in list)
                {
                    var stop = s.Net.Stops[id];
                    double d = (stop.Position - b.Position).Length;
                    double radius=Reach(stop.Tod);
                    if(d>=radius)continue;
                    if(s.Calendar!=null)buildings.Add(new Influence{Id=id,Building=i,Weight=1-d/radius});
                    if(d<influences[i].distance)influences[i]=(id,d);
                }
                if (influences[i].stop >= 0) selected.Add(i);
            }
            affected = selected.ToArray();
            if(s.Calendar!=null)IndexCatchments(buildings);
        }

        public void Develop(int stop, Development level)
        {
            if(s.Calendar!=null){Invest(stop,level);return;}
            s.Net.Stops[stop].Tod = level;
            IndexBuildings();
        }

        void Minute()
        {
            foreach (ref var c in s.City.Roads.AsSpan()) c.Traffic *= .9;
            Array.Clear(s.Density, 0, s.Density.Length);
            s.RentPerSecond = 0;
            if(s.Calendar!=null)BusinessDemand();
            else
            {
            for (int i = 0; i < growth.Length; i++)
            {
                growth[i] = Urban.Growth(s.Net.Stops[i], 0);
                s.RentPerSecond += Urban.MonthlyRent(s.Net.Stops[i]) / (30 * 86400);
            }
            foreach (int i in affected)
            {
                var (stop, d) = influences[i];
                double boost = growth[stop] * (1 - d / Urban.Radius(s.Net.Stops[stop].Tod));
                s.Density[s.City.Buildings[i].Zone] += boost * weights[i];
            }
            }

            int minute = (int)(s.Clock / 60 % 1440);
            for (int i = 0; i < plans.Length; i++)
            {
                var od = s.Matrix[i / 2];
                var profile = profiles[i % 2];
                double density = 1 + .5 * s.Density[od.Home] + .7 * s.Density[od.Work];
                if(Era.Mode!=PlayMode.Classic)density*=DemandMultiplier(i/2);
                s.Carry[i] += od.People * density * (profile[minute + 1] - profile[minute]);
                int n = (int)s.Carry[i];
                if (n > 0) { s.Carry[i] -= n; Depart(i, n); }
            }
        }

        void Depart(int planId, int count)
        {
            var plan = plans[planId];
            double congestion = 0;
            foreach (int id in plan.Cells) congestion += s.City.Roads[id].Congestion;
            double surface = plan.FreeFlow * (plan.Cells.Length == 0 ? 1 : congestion / plan.Cells.Length);
            surface*=SurfaceMultiplier;
            Span<int> groups = stackalloc int[3];
            groups.Clear();
            Span<double> costs = stackalloc double[3];
            for (int i = 0; i < plan.Options.Length; i++)
            {
                var path = plan.Options[i];
                double cost = path.Seconds + (FareFactor-1)*path.Fare*95 + IncidentDelay(path);
                foreach (var leg in path.Legs)
                {
                    var line = s.Net.Lines[s.Net.Stops[leg.Board].Line];
                    cost += line.EffectiveInterval(leg.Board,leg.Exit) * s.Queues[Platform(leg)].Count / line.Capacity
                        + .5*(line.EffectiveInterval(leg.Board,leg.Exit)-line.Headway);
                    if(Era.Event==Incident.Crossing&&Era.Choice==Response.Mobilize&&border[planId/2])cost-=65;
                }
                costs[i] = cost;
            }
            int ground = 0;
            for (int n = 0; n < count; n++)
            {
                double best = surface * (.8 + .4 * s.Random.Next());
                int option = -1;
                for (int i = 0; i < plan.Options.Length; i++)
                {
                    double score = costs[i] * (.9 + .2 * s.Random.Next());
                    if (score < best) { best = score; option = i; }
                }
                if (option < 0) ground++; else groups[option]++;
            }
            foreach (int id in plan.Cells) s.City.Roads[id].Traffic += ground;
            s.Totals.Generated += count; s.Totals.Ground += ground;
            for (int i = 0; i < plan.Options.Length; i++)
            {
                if (groups[i] == 0) continue;
                int id = s.Allocate(new Batch { Plan = planId, Option = i, Count = groups[i], FareFactor=FareFactor });
                int walk=plan.Options[i].WalkIn;
                if(Era.Event==Incident.Crossing&&Era.Choice==Response.Mobilize&&border[planId/2])
                    walk=Math.Max(1,walk/2);
                Schedule(id, Stage.Access, walk);
            }
        }

        static int Platform(Leg leg) => leg.Board * 2 + (leg.Direction > 0 ? 1 : 0);
        Journey PathOf(Batch b) => b.Locked > 0 ? s.Locked[b.Locked-1] : plans[b.Plan].Options[b.Option];
        void Schedule(int id, Stage stage, int delay)
        {
            ref var b = ref s.Pool[id];
            b.Due = s.Clock + delay; b.Stage = stage;
            if (stage == Stage.Transfer) s.Totals.Transferring += b.Count;
            else s.Totals.Walking += b.Count;
            s.Append(ref s.Timers[b.Due % s.Timers.Length], id);
        }

        void Walk()
        {
            ref var chain = ref s.Timers[s.Clock % s.Timers.Length];
            while (chain.Head != 0)
            {
                int id = s.Pop(ref chain);
                var b = s.Pool[id];
                if (b.Due != s.Clock) throw new InvalidOperationException("Walk outside timer range");
                if (b.Stage == Stage.Transfer) s.Totals.Transferring -= b.Count;
                else s.Totals.Walking -= b.Count;
                if (b.Stage == Stage.Egress)
                {
                    s.Totals.Delivered += b.Count;
                    double fare = PathOf(b).Fare * b.Count * (b.FareFactor==0?1:b.FareFactor)*PassengerWeight;
                    var legs = PathOf(b).Legs;
                    foreach (var leg in legs) s.Revenue[s.Net.Stops[leg.Board].Line].Fares += fare / legs.Length;
                    s.Ledger.Fares += fare; s.Ledger.Cash += fare;
                    s.Release(id);
                }
                else
                {
                    s.Pool[id].Stage = Stage.Queue;
                    s.Append(ref s.Queues[Platform(PathOf(b).Legs[b.Leg])], id);
                    s.Totals.Waiting += b.Count;
                }
            }
        }

        void Board(ref Train train, int capacity)
        {
            ref var queue = ref s.Queues[train.Stop * 2 + (train.Direction > 0 ? 1 : 0)];
            Chain through=default;
            while (queue.Head != 0 && train.Riders.Count < capacity)
            {
                int room = capacity - train.Riders.Count;
                int id = queue.Head;
                var b = s.Pool[id];
                if(train.ShortLast>0)
                {
                    int exit=PathOf(b).Legs[b.Leg].Exit;
                    if(exit<train.ShortFirst||exit>train.ShortLast)
                    {
                        int skipped=s.Pop(ref queue);
                        s.Append(ref through,skipped);
                        continue;
                    }
                    s.ShortBoardings+=Math.Min(room,b.Count);
                }
                if (b.Count <= room) s.Pop(ref queue);
                else
                {
                    s.Pool[id].Count -= room; queue.Count -= room;
                    b.Count = room; id = s.Allocate(b);
                }
                s.Pool[id].Stage = Stage.Train;
                s.Append(ref train.Riders, id);
                if (b.Leg == 0) s.Totals.FirstBoardings += b.Count;
                s.Net.Stops[train.Stop].Visits += b.Count;
                s.Net.Stops[train.Stop].RecentVisits+=b.Count;
                s.Activity[train.Stop].Boarded += b.Count;
                s.Revenue[s.Net.Stops[train.Stop].Line].Boarded += b.Count;
                s.Totals.Boardings += b.Count;
                s.Totals.Waiting -= b.Count; s.Totals.Riding += b.Count;
            }
            if(through.Head!=0)
            {
                s.Pool[through.Tail].Next=queue.Head;
                if(queue.Head==0)queue.Tail=through.Tail;
                queue.Head=through.Head;queue.Count+=through.Count;
            }
            if(train.Riders.Count<capacity)return;
            s.Totals.LeftBehind += queue.Count;
            if (queue.Count > 0) s.Activity[train.Stop].CrowdedUntil = s.Clock + 100;
        }

        void Alight(ref Train train)
        {
            Chain staying = default;
            while (train.Riders.Head != 0)
            {
                int id = s.Pop(ref train.Riders);
                ref var b = ref s.Pool[id];
                var path = PathOf(b);
                if (path.Legs[b.Leg].Exit != train.Stop) { s.Append(ref staying, id); continue; }
                s.Net.Stops[train.Stop].Visits += b.Count;
                s.Net.Stops[train.Stop].RecentVisits+=b.Count;
                s.Activity[train.Stop].Alighted += b.Count;
                s.Totals.Riding -= b.Count;
                if (++b.Leg == path.Legs.Length) Schedule(id, Stage.Egress, path.WalkOut);
                else Schedule(id, Stage.Transfer, path.Legs[b.Leg].TransferSeconds);
            }
            train.Riders = staying;
        }

        void Tick()
        {
            long start = Profile ? System.Diagnostics.Stopwatch.GetTimestamp() : 0;
            var before = s.Totals;
            double priorFares=s.Ledger.Fares;
            if (s.Clock % 60 == 0) Minute();
            long walkStart = Profile ? System.Diagnostics.Stopwatch.GetTimestamp() : 0;
            Walk();
            long trainStart = Profile ? System.Diagnostics.Stopwatch.GetTimestamp() : 0;
            double kwh = 0;
            bool retire = false;
            foreach (ref var t in s.Trains.AsSpan())
            {
                int number = s.Net.Stops[t.Stop].Line;
                var line = s.Net.Lines[number];
                if (++t.Time < Network.Dwell) continue;
                if (t.Time == Network.Dwell) { if (!t.Retiring) Board(ref t, line.Capacity); continue; }
                int sectionId=s.Net.Section(t.Stop,t.Direction);
                ref var section = ref s.Net.Segments[sectionId];
                double prior=t.Time-Network.Dwell-1+t.PhaseRemainder;
                double elapsed=Step(sectionId,section,prior,out var distance);
                t.Time=Network.Dwell+(int)elapsed;t.PhaseRemainder=elapsed-(int)elapsed;
                double cap=RestrictedSpeed(sectionId);
                double v=Math.Min(cap,Math.Min(elapsed,section.Duration-elapsed));
                double u=Math.Min(cap,Math.Min(prior,section.Duration-prior));
                double mass = (line.Stock==Stock.A8?280000:210000) + 65 * t.Riders.Count;
                double work = (mass * .5 * Math.Max(0, v * v - u * u) / .86 + 9500 * (distance-section.AtTime(prior))) / 3600000;
                kwh += work;
                s.Revenue[number].Expenses += work * .78 * OperatingWeight;
                if (elapsed == section.Duration)
                {
                    int oldDirection=t.Direction;
                    t.Time = 0; MoveToNext(ref t, line);
                    if(t.ShortLast>0&&oldDirection!=t.Direction)s.Reversals++;
                    Alight(ref t);
                    retire |= t.Retiring && t.Riders.Count == 0;
                }
            }
            long ledgerStart = Profile ? System.Diagnostics.Stopwatch.GetTimestamp() : 0;
            double rent = s.RentPerSecond;
            foreach (ref var stop in s.Net.Stops.AsSpan())
            {
                if(s.Calendar!=null)rent+=Grow(ref stop);
                else stop.AgeDays += 1d / 86400;
                s.Revenue[stop.Line].Expenses += .36*OperatingWeight;
            }
            if (retire) RemoveEmpty();
            ref var l = ref s.Ledger;
            double energy = kwh * .78, upkeep = s.Net.Stops.Length * .36, interest = l.Debt * .035 / (365 * 86400);
            if(s.Calendar!=null)
            {
                energy*=OperatingWeight;upkeep*=OperatingWeight;
                interest=l.Debt*.024/(12*Business.Period);
                Accrue(before,l.Fares-priorFares,rent,energy,upkeep,interest);
            }
            l.Rent += rent; l.Interest += interest; l.Electricity += energy; l.Maintenance += upkeep;
            l.Cash += rent - energy - upkeep - interest;
            s.Clock++;
            RecordDay(before);
            Evaluate();
            if (s.Totals.Error != 0) throw new InvalidOperationException("Passenger imbalance");
            if (Profile)
            {
                DemandTicks += walkStart - start;
                WalkTicks += trainStart - walkStart;
                TrainTicks += ledgerStart - trainStart;
                LedgerTicks += System.Diagnostics.Stopwatch.GetTimestamp() - ledgerStart;
            }
        }

        public void Repay(double amount) => s.Ledger.Repay(amount);
    }
}
