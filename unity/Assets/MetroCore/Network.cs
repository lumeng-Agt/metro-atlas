using System;
using System.Collections.Generic;

namespace MetroCore
{
    public enum Development { None, Shops, Hub, Depot, Tower=Depot }

    public struct Stop
    {
        public string Name;
        public Point Position;
        public int Line;
        public Development Tod;
        public double AgeDays;
        public double Rise, RecentVisits, Occupancy;
        public long Visits;
    }

    public struct Passage
    {
        public int From, To, Seconds;
        public double Cost;
    }

    public struct Segment
    {
        public int From, To, Duration;
        public double Length, MaxSpeed, Cost;
        public Method Method;
        public Curve Path;

        // Symmetric acceleration/cruise/braking. Solve v*(T-v/a)=distance
        // after rounding duration up, so the last tick lands exactly on the stop.
        public static Segment Create(int from, int to, Curve curve, Method method, double kmh)
        {
            var previous = curve.A;
            double length = 0;
            for (int i = 1; i <= 64; i++)
            {
                var p = curve.At(i / 64.0);
                length += (p - previous).Length;
                previous = p;
            }
            double cap = Math.Min(Curve.LimitKmh(curve.MinRadius(), kmh) / 3.6, Math.Sqrt(length));
            if (!(cap > 0)) throw new ArgumentException("Invalid track");
            int duration = checked((int)Math.Ceiling(length / cap + cap));
            return new Segment
            {
                From = from,
                To = to,
                Path = curve,
                Length = length,
                Method = method,
                Duration = duration,
                Cost = Engineering.Cost(method, length),
                MaxSpeed = 2 * length / (duration + Math.Sqrt(Math.Max(0, duration * (double)duration - 4 * length)))
            };
        }

        public double Speed(int second) => Math.Max(0, Math.Min(MaxSpeed, Math.Min(second, Duration - second)));
        public double Distance(int second)=>AtTime(second);
        public double AtTime(double second)
        {
            double t = Math.Max(0, Math.Min(second, Duration));
            if (t <= MaxSpeed) return .5 * t * t;
            if (t >= Duration - MaxSpeed) return Length - .5 * (Duration - t) * (Duration - t);
            return MaxSpeed * (t - .5 * MaxSpeed);
        }
    }

    public struct Line
    {
        public string Name;
        public int First, Last, FirstSegment, Capacity, DepotCapacity, Fleet, Cycle;
        public Service Setting;
        public Stock Stock;
        public int RequestedInterval, ShortFirst, ShortLast, ShortFleet, ShortCycle;
        public bool HasShort => ShortFleet>0;
        public double EffectiveInterval(int from,int to) =>
            HasShort&&Math.Min(from,to)>=ShortFirst&&Math.Max(from,to)<=ShortLast
            ? 1/(1/Headway+(double)ShortFleet/ShortCycle) : Headway;
        public double Headway => (double)Cycle / Fleet;
    }

    public sealed class Network
    {
        public const int Dwell = 25;
        public Stop[] Stops = Array.Empty<Stop>();
        public Segment[] Segments = Array.Empty<Segment>();
        public Line[] Lines = Array.Empty<Line>();
        public Passage[] Passages = Array.Empty<Passage>();
        public int Section(int stop, int direction)
        {
            var line = Lines[Stops[stop].Line];
            return line.FirstSegment + stop - line.First + (direction < 0 ? -1 : 0);
        }
        public double Construction()
        {
            double cost = Stops.Length * 160000000d;
            foreach (var s in Segments) cost += s.Cost;
            foreach(var p in Passages)if(p.From<p.To)cost+=p.Cost;
            return cost;
        }
    }

    public sealed class NetworkBuilder
    {
        public NetworkBuilder() { }
        public NetworkBuilder(Network existing)
        {
            stops.AddRange(existing.Stops);
            lines.AddRange(existing.Lines);
            passages.AddRange(existing.Passages);
            sections.AddRange(existing.Segments);
        }
        readonly List<Stop> stops = new List<Stop>();
        readonly List<Line> lines = new List<Line>();
        readonly List<Passage> passages = new List<Passage>();
        readonly List<Segment> sections = new List<Segment>();
        public static bool CanSnap(Point a, Point b) => (a - b).Length <= 220;

        public int AddLine(string name, Stop[] platforms, int capacity = 1400, int depotCapacity = 60,
            int headway = 240, double vehicleKmh = 80, Func<Point, Method> survey = null, Curve[] tracks = null, Stock stock=Stock.Custom, Method? methodOverride=null)
        {
            if (platforms.Length < 2 || capacity < 1 || depotCapacity < 1 || headway < 1)
                throw new ArgumentException("Invalid line");
            if(stock!=Stock.Custom)
            {
                capacity=RollingStock.Capacity(stock);
                vehicleKmh=RollingStock.Speed(stock);
            }
            var line = new Line
            {
                Name = name, Stock=stock, RequestedInterval=headway,
                First = stops.Count,
                Last = stops.Count + platforms.Length - 1,
                FirstSegment = sections.Count,
                Capacity = capacity,
                DepotCapacity = depotCapacity
            };
            for (int i = 0; i < platforms.Length; i++)
            {
                var stop = platforms[i];
                stop.Line = lines.Count;
                if (i > 0)
                {
                    var a = platforms[i - 1].Position;
                    var d = stop.Position;
                    var path = tracks == null ? new Curve { A = a, B = a + (d - a) * (1d / 3), C = a + (d - a) * (2d / 3), D = d } : tracks[i - 1];
                    if ((a - path.A).Length > .001 || (d - path.D).Length > .001) throw new ArgumentException("Track endpoints");
                    var method = methodOverride??Method.Surface;
                    if (!methodOverride.HasValue && survey != null)
                        for (int k = 0; k <= 16; k++)
                        {
                            var sample = survey(path.At(k / 16d));
                            if (Engineering.Cost(sample,1) > Engineering.Cost(method,1)) method=sample;
                        }
                    var segment = Segment.Create(stops.Count - 1, stops.Count, path, method, vehicleKmh);
                    segment.Cost*=RollingStock.CostFactor(stock);
                    line.Cycle += 2 * (Network.Dwell + segment.Duration);
                    sections.Add(segment);
                }
                stops.Add(stop);
            }
            line.Fleet = Math.Min(depotCapacity, (line.Cycle + headway - 1) / headway);
            lines.Add(line);
            return line.First;
        }

        public void Connect(int a, int b)
        {
            var from = stops[a]; var to = stops[b];
            if (from.Line == to.Line || !CanSnap(from.Position, to.Position)) throw new ArgumentException("Not a transfer");
            int seconds = 70 + (int)Math.Ceiling((from.Position - to.Position).Length / 1.25);
            passages.Add(new Passage { From = a, To = b, Seconds = seconds });
            passages.Add(new Passage { From = b, To = a, Seconds = seconds });
        }

        public Network Build(bool autoConnect = true)
        {
            if (autoConnect)
                for (int i = 0; i < stops.Count; i++)
                    for (int j = 0; j < i; j++)
                        if (stops[i].Line != stops[j].Line && CanSnap(stops[i].Position, stops[j].Position)
                            && !passages.Exists(p => p.From == i && p.To == j)) Connect(i, j);
            return new Network
            {
                Stops = stops.ToArray(),
                Lines = lines.ToArray(),
                Segments = sections.ToArray(),
                Passages = passages.ToArray()
            };
        }
    }
}
