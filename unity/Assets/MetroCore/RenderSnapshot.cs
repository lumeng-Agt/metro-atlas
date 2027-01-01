using System;

namespace MetroCore
{
    public readonly struct TrainView
    {
        public readonly Point Position, Heading;
        public readonly int Id, Section, Direction;
        public readonly bool ShortTurn;
        public readonly double Progress;
        public readonly double Speed;
        public readonly int Line, Passengers;
        public TrainView(Point p, double speed, int line, int load, Point heading=default, int id=0,
            int section=0, int direction=1, double progress=0,bool shortTurn=false)
        {
            Position = p; Speed = speed; Line = line; Passengers = load;
            Heading=heading; Id=id; Section=section; Direction=direction; Progress=progress;ShortTurn=shortTurn;
        }
    }

    // A captured frame owns its arrays. Callers may keep it across advances.
    public sealed class RenderSnapshot
    {
        public long Seconds { get; }
        public ReadOnlyMemory<TrainView> Trains { get; }
        public ReadOnlyMemory<int> Queues { get; }
        public ReadOnlyMemory<int> SectionLoads { get; }
        public ReadOnlyMemory<float> Congestion { get; }
        public ReadOnlyMemory<float> Heights { get; }
        internal RenderSnapshot(long seconds, TrainView[] trains, int[] queues, int[] loads, float[] roads, float[] heights)
        {
            Seconds = seconds; Trains = trains; Queues = queues; SectionLoads = loads; Congestion = roads; Heights = heights;
        }
    }

    public sealed partial class Simulation
    {
        // Prefix distances match Segment.Create's 64 subdivisions. A Bezier
        // parameter is generally not proportional to physical distance.
        double[] arcs;
        void IndexCurves()
        {
            arcs = new double[s.Net.Segments.Length * 65];
            for (int i = 0; i < s.Net.Segments.Length; i++)
            {
                var curve = s.Net.Segments[i].Path;
                int offset = i * 65;
                for (int j = 1; j <= 64; j++)
                    arcs[offset + j] = arcs[offset + j - 1] + (curve.At(j / 64d) - curve.At((j - 1) / 64d)).Length;
            }
        }

        Point OnCurve(int section, double distance)
        {
            var path = s.Net.Segments[section].Path;
            int offset = section * 65;
            int index = Array.BinarySearch(arcs, offset, 65, distance);
            if (index >= 0) return path.At((index - offset) / 64d);
            int i = ~index;
            if (i >= offset + 65) return path.D;
            if (i <= offset) return path.A;
            double fraction = (distance - arcs[i - 1]) / (arcs[i] - arcs[i - 1]);
            return path.At((i - 1 - offset + fraction) / 64);
        }

        public RenderSnapshot Capture()
        {
            var trains = new TrainView[s.Trains.Length];
            var queues = new int[s.Queues.Length];
            var loads = new int[s.Net.Segments.Length];
            var roads = new float[s.City.Roads.Length];
            var heights = new float[s.City.Buildings.Length];
            CopyTransport(trains, queues, loads);
            CopyCity(roads, heights);
            return new RenderSnapshot(s.Clock, trains, queues, loads, roads, heights);
        }

        // Reuse renderer-owned buffers every frame; city data can refresh less often.
        public void CopyTransport(Span<TrainView> trains, Span<int> queues, Span<int> loads)
        {
            loads.Clear();
            for (int i = 0; i < s.Trains.Length; i++)
            {
                var t = s.Trains[i];
                int section = s.Net.Section(t.Stop, t.Direction);
                ref var seg = ref s.Net.Segments[section];
                int sec = t.Time - Network.Dwell;
                double phase=sec+t.PhaseRemainder;
                Step(section,seg,phase,out double end);
                double start=seg.AtTime(phase);
                double distance=start+(end-start)*((s.Fraction%TimeSpan.TicksPerSecond)/(double)TimeSpan.TicksPerSecond);
                if (t.Direction < 0) distance = seg.Length - distance;
                var delta=OnCurve(section,Math.Min(seg.Length,distance+1))-OnCurve(section,Math.Max(0,distance-1));
                double speed=Math.Max(0,Math.Min(RestrictedSpeed(section),Math.Min(phase,seg.Duration-phase)));
                trains[i] = new TrainView(OnCurve(section, distance), speed, s.Net.Stops[t.Stop].Line,
                    t.Riders.Count,delta*(t.Direction/Math.Max(delta.Length,1e-8)),t.Id,section,t.Direction,distance/seg.Length,t.ShortLast>0);
                if (sec >= 0) loads[section] += t.Riders.Count;
            }
            for (int i = 0; i < s.Queues.Length; i++) queues[i] = s.Queues[i].Count;
        }

        public void CopyCity(Span<float> roads, Span<float> heights)
        {
            CopyCity(roads);
            CopyHeights(heights);
        }
        public void CopyCity(Span<float> roads)
        {
            for (int i = 0; i < s.City.Roads.Length; i++) roads[i] = (float)s.City.Roads[i].Congestion;
        }
        void CopyHeights(Span<float> heights)
        {
            if(s.Calendar!=null)RefreshGrowth();
            for (int i = 0; i < s.City.Buildings.Length; i++)
            {
                double boost=Boost(i);
                heights[i] = (float)(s.City.Buildings[i].Height * (1 + boost));
            }
        }

        // Recount every live chain independently of the incremental counters.
        public long Audit()
        {
            var seen = new bool[s.Next];
            long walking = 0, transfer = 0, waiting = 0, riding = 0;
            void Check(Chain chain, Stage expected)
            {
                int total = 0, last = 0;
                for (int id = chain.Head; id != 0; id = s.Pool[id].Next)
                {
                    var b = s.Pool[id];
                    if (seen[id] || b.Count <= 0) throw new InvalidOperationException("Invalid live batch");
                    seen[id] = true; total += b.Count; last = id;
                    if (expected != Stage.Access && b.Stage != expected) throw new InvalidOperationException("Wrong chain");
                    switch (b.Stage)
                    {
                        case Stage.Queue: waiting += b.Count; break;
                        case Stage.Train: riding += b.Count; break;
                        case Stage.Transfer: transfer += b.Count; break;
                        default: walking += b.Count; break;
                    }
                }
                if (total != chain.Count || last != chain.Tail) throw new InvalidOperationException("Broken chain");
            }
            foreach (var q in s.Queues) Check(q, Stage.Queue);
            foreach (var t in s.Trains) Check(t.Riders, Stage.Train);
            foreach (var timer in s.Timers) Check(timer, Stage.Access);
            for (int i = 1; i < s.Next; i++)
                if (!seen[i] && s.Pool[i].Count != 0) throw new InvalidOperationException("Lost batch");
            var c = s.Totals;
            if (walking != c.Walking || transfer != c.Transferring || waiting != c.Waiting || riding != c.Riding)
                throw new InvalidOperationException("Counter mismatch");
            return c.Generated - c.Ground - c.Delivered - walking - transfer - waiting - riding;
        }
    }
}
