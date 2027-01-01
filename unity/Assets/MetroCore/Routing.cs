using System;
using System.Collections.Generic;

namespace MetroCore
{
    public struct Leg
    {
        public int Board, Exit, TransferSeconds;
        public int Direction => Board < Exit ? 1 : -1;
    }

    public sealed class Journey
    {
        public Leg[] Legs;
        public int WalkIn, WalkOut;
        public double Seconds, Fare;
    }

    public sealed class Router
    {
        readonly Network net;
        readonly List<(int to, double seconds, int walk)>[] edges;
        readonly Dictionary<int, (int[] prev, int[] walk, double[] cost)> trees =
            new Dictionary<int, (int[], int[], double[])>();
        const double FareSeconds = 45;

        public Router(Network network)
        {
            net = network;
            edges = new List<(int, double, int)>[net.Stops.Length];
            for (int i = 0; i < edges.Length; i++) edges[i] = new List<(int, double, int)>();
            foreach (var s in net.Segments)
            {
                double time = s.Duration + Network.Dwell + FareSeconds * .22 * s.Length / 1000;
                edges[s.From].Add((s.To, time, 0));
                edges[s.To].Add((s.From, time, 0));
            }
            foreach (var p in net.Passages)
                edges[p.From].Add((p.To, p.Seconds + 120 + Wait(p.To), p.Seconds));
        }

        double Wait(int stop) => net.Lines[net.Stops[stop].Line].Headway * .5;

        (int[] prev, int[] walk, double[] cost) Search(int start, int skipFrom = -1, int skipTo = -1)
        {
            if (skipFrom < 0 && trees.TryGetValue(start, out var saved)) return saved;
            var prev = new int[edges.Length];
            var walk = new int[edges.Length];
            var cost = new double[edges.Length];
            Array.Fill(prev, -1);
            Array.Fill(cost, double.PositiveInfinity);
            var frontier = new SortedSet<(double time, int node)>();
            cost[start] = Wait(start) + 2 * FareSeconds;
            frontier.Add((cost[start], start));
            while (frontier.Count > 0)
            {
                var next = frontier.Min;
                frontier.Remove(next);
                int i = next.node;
                if (cost[i] < next.time) continue;
                foreach (var e in edges[i])
                {
                    if (i == skipFrom && e.to == skipTo) continue;
                    double t = cost[i] + e.seconds;
                    if (cost[e.to] <= t) continue;
                    cost[e.to] = t;
                    prev[e.to] = i; walk[e.to] = e.walk;
                    frontier.Add((t, e.to));
                }
            }
            if (skipFrom < 0) trees[start] = (prev, walk, cost);
            return (prev, walk, cost);
        }

        List<(int seconds, int stop)> Nearby(Point p)
        {
            var list = new List<(int seconds, int stop)>();
            for (int i = 0; i < net.Stops.Length; i++)
            {
                double d = (net.Stops[i].Position - p).Length;
                if (d <= 1600) list.Add(((int)Math.Ceiling(d / 1.35) + 20, i));
            }
            list.Sort();
            if (list.Count > 5) list.RemoveRange(5, list.Count - 5);
            return list;
        }

        Journey Trace(int a, int b, int enter, int leave, (int[] prev, int[] walk, double[] cost) tree)
        {
            if (a == b || tree.prev[b] < 0) return null;
            var legs = new List<Leg>();
            int exit = b;
            double fare = 2;
            for (int i = b; i != a;)
            {
                int j = tree.prev[i];
                if (tree.walk[i] > 0)
                {
                    if (i == exit) return null;
                    legs.Add(new Leg { Board = i, Exit = exit, TransferSeconds = tree.walk[i] });
                    exit = j;
                }
                else fare += .22 * net.Segments[net.Section(j, i - j)].Length / 1000;
                i = j;
            }
            if (exit == a) return null;
            legs.Add(new Leg { Board = a, Exit = exit });
            legs.Reverse();
            return new Journey
            {
                WalkIn = enter,
                WalkOut = leave,
                Seconds = tree.cost[b] + enter + leave,
                Fare = Math.Round(fare, 2),
                Legs = legs.ToArray()
            };
        }

        public Journey[] Options(Point home, Point work)
        {
            var from = Nearby(home); var to = Nearby(work);
            var choices = new List<Journey>();
            foreach (var a in from)
                foreach (var b in to)
                {
                    var path = Trace(a.stop, b.stop, a.seconds, b.seconds, Search(a.stop));
                    if (path != null) choices.Add(path);
                }
            // When only one pair of access stops exists, also try avoiding its first transfer.
            if (choices.Count == 1 && choices[0].Legs.Length > 1)
            {
                var path = choices[0]; var legs = path.Legs;
                var alt = Trace(legs[0].Board, legs[legs.Length - 1].Exit, path.WalkIn, path.WalkOut,
                    Search(legs[0].Board, legs[0].Exit, legs[1].Board));
                if (alt != null) choices.Add(alt);
            }
            choices.Sort((a, b) => a.Seconds.CompareTo(b.Seconds));
            if (choices.Count > 3) choices.RemoveRange(3, choices.Count - 3);
            return choices.ToArray();
        }
    }
}
