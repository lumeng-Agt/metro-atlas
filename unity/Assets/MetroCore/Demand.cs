using System;
using System.Collections.Generic;

namespace MetroCore
{
    public struct RandomStream
    {
        public uint State;
        public double Next()
        {
            State = unchecked(State * 1664525u + 1013904223u);
            return State / 4294967296d;
        }
    }

    public struct Commute
    {
        public int Home, Work;
        public int Era;
        // Optional route through named arterial cells. Otherwise sample a direct corridor.
        public int[] SurfaceCells;
        public double People;
        public double Phase;
    }

    public static class Demand
    {
        // Sparse gravity matrix. Draw employment candidates by floor area, then
        // select among them using a distance kernel. Each entry also generates a return trip.
        public static Commute[] Generate(Zone[] zones, int year, int pairs, int commuters, uint seed, int baseline=1998,int end=2034)
        {
            if (year < baseline || year > end || zones.Length < 2 || pairs < 1 || commuters < 0)
                throw new ArgumentOutOfRangeException();
            var random = new RandomStream { State = seed };
            double era = (year - baseline) / 28d;
            double[] homes = new double[zones.Length], jobs = new double[zones.Length];
            double h = 0, j = 0;
            for (int i = 0; i < zones.Length; i++)
            {
                double suburban = Math.Min(1, zones[i].Centre.Length / 30000);
                // Earlier development concentrates along the east-west urban strip.
                double strip = Math.Abs(zones[i].Centre.Z) / 3300 + Math.Abs(zones[i].Centre.X) / 16000;
                double developed = Math.Exp(-Math.Max(0, 1 - era) * strip);
                homes[i] = h += zones[i].Homes * developed * (1 + suburban * (era - 1) * .72);
                jobs[i] = j += zones[i].Jobs * developed * (1 + suburban * (era - 1) * .85);
            }
            if (h <= 0 || j <= 0) throw new ArgumentException("Empty zones");
            int Draw(double[] weights)
            {
                int index = Array.BinarySearch(weights, random.Next() * weights[weights.Length - 1]);
                return index < 0 ? ~index : index;
            }
            var result = new Commute[pairs];
            for (int n = 0; n < pairs; n++)
            {
                int home = Draw(homes), work = -1;
                double best = double.PositiveInfinity;
                for (int k = 0; k < 14; k++)
                {
                    int candidate = Draw(jobs);
                    if (candidate == home) continue;
                    double d = (zones[home].Centre - zones[candidate].Centre).Length;
                    double score = -Math.Log(1 - random.Next()) * Math.Exp(Math.Min(20, d / 11000));
                    if (score < best) { best = score; work = candidate; }
                }
                if (work < 0) work = (home + 1) % zones.Length;
                result[n] = new Commute { Home = home, Work = work, People = (.38 + .62 * era) * commuters / pairs, Phase = random.Next() };
            }
            return result;
        }

        // Cumulative hourly mixture, sampled by each OD's deterministic fractional offset.
        public static double[] Profile(bool morning)
        {
            var cdf = new double[1441];
            for (int i = 0; i < 1440; i++)
            {
                double hour = (i + .5) / 60;
                double x = (hour - (morning ? 8 : 18)) / (morning ? .67 : .95);
                cdf[i + 1] = cdf[i] + (hour < 6 ? 0 : Math.Exp(-.5 * x * x) + .025);
            }
            for (int i = 0; i < cdf.Length; i++) cdf[i] /= cdf[1440];
            return cdf;
        }
    }
}

