using System;
using System.Collections.Generic;
using System.IO;

namespace MetroCore
{
    public struct Building
    {
        public Point Position;
        public float Height, Area;
        public int Zone;
    }
    public struct Zone
    {
        public Point Centre;
        public double Homes, Jobs, Coverage;
    }
    public struct RoadCell
    {
        public int X, Z;
        public double Capacity, Traffic;
        // Traffic is a decaying count of actual surface departures using the cell.
        public double Congestion => Math.Min(5, 1 + .6 * Math.Pow(Traffic / Math.Max(1, Capacity), 2));
    }
    public sealed class City
    {
        public Building[] Buildings = Array.Empty<Building>();
        public Zone[] Zones = Array.Empty<Zone>();
        public RoadCell[] Roads = Array.Empty<RoadCell>();

        static double Area(Point[] ring)
        {
            double a = 0;
            for (int i = 0, j = ring.Length - 1; i < ring.Length; j = i++)
                a += ring[j].X * ring[i].Z - ring[j].Z * ring[i].X;
            return Math.Abs(a) * .5;
        }

        public static City Load(string directory)
        {
            var buildings = new List<Building>();
            var zones = new List<Zone>();
            var files = Directory.GetFiles(Path.Combine(directory, "buildings"), "*.bin");
            Array.Sort(files, StringComparer.Ordinal);
            foreach (var file in files)
            {
                using var reader = new BinaryReader(File.OpenRead(file));
                var entry = Package.Open(reader, PackageKind.Buildings)[0];
                reader.BaseStream.Position = entry.Offset;
                var zone = new Zone();
                for (int i = 0; i < entry.Count; i++)
                {
                    var b = new Building { Zone = zones.Count, Position = Package.ReadPoint(reader), Height = reader.ReadSingle() };
                    var rings = Package.ReadRings(reader);
                    double area = Area(rings[0]);
                    for (int j = 1; j < rings.Length; j++) area -= Area(rings[j]);
                    b.Area = (float)Math.Max(1, area);
                    buildings.Add(b);
                    double floors = b.Area * Math.Max(1, b.Height / 3.2);
                    double jobs = .15 + .48 * Math.Exp(-b.Position.Length / 10000) + .12 * Math.Min(1, b.Height / 80);
                    zone.Homes += floors * (1 - jobs);
                    zone.Jobs += floors * jobs;
                    zone.Centre += b.Position * floors;
                    zone.Coverage += b.Area / 1000000;
                }
                zone.Centre *= 1 / (zone.Homes + zone.Jobs);
                zones.Add(zone);
            }
            using var roads = new BinaryReader(File.OpenRead(Path.Combine(directory, "roads.bin")));
            var index = Array.Find(Package.Open(roads, PackageKind.Roads), e => e.Key == 100);
            roads.BaseStream.Position = index.Offset;
            var cells = new RoadCell[index.Count];
            for (int i = 0; i < cells.Length; i++)
            {
                ref var c = ref cells[i];
                c.X = roads.ReadInt32(); c.Z = roads.ReadInt32();
                c.Capacity = 32;
                int n = roads.ReadInt32();
                for (int j = 0; j < n; j++) c.Capacity += 2.0 / (1 + (roads.ReadInt32() >> 24));
            }
            return new City { Buildings = buildings.ToArray(), Zones = zones.ToArray(), Roads = cells };
        }
    }

    public sealed class Survey
    {
        readonly Dictionary<(int, int), double> density = new Dictionary<(int, int), double>();
        readonly Dictionary<(int, int), List<(int kind, Point[][] rings)>> cells =
            new Dictionary<(int, int), List<(int, Point[][])>>();

        public Survey(string directory, City city, double developedFraction=1)
        {
            foreach (var z in city.Zones) density[(z.Centre.CellX, z.Centre.CellZ)] = z.Coverage*developedFraction;
            using var r = new BinaryReader(File.OpenRead(Path.Combine(directory, "terrain_water.bin")));
            foreach (var entry in Package.Open(r, PackageKind.Terrain))
            {
                if (entry.Key != 0 && entry.Key != 1 && entry.Key != 4) continue;
                r.BaseStream.Position = entry.Offset;
                for (int i = 0; i < entry.Count; i++)
                {
                    r.ReadString(); r.ReadSingle();
                    var rings = Package.ReadRings(r);
                    int xmin = int.MaxValue, xmax = int.MinValue, zmin = xmin, zmax = xmax;
                    foreach (var p in rings[0])
                    {
                        xmin = Math.Min(xmin, p.CellX); xmax = Math.Max(xmax, p.CellX);
                        zmin = Math.Min(zmin, p.CellZ); zmax = Math.Max(zmax, p.CellZ);
                    }
                    for (int x = xmin; x <= xmax; x++)
                        for (int z = zmin; z <= zmax; z++)
                        {
                            if (!cells.TryGetValue((x, z), out var list)) cells[(x, z)] = list = new List<(int, Point[][])>();
                            list.Add((entry.Key, rings));
                        }
                }
            }
        }

        static bool Contains(Point[][] rings, Point p)
        {
            bool inside = false;
            foreach (var ring in rings)
                for (int i = 0, j = ring.Length - 1; i < ring.Length; j = i++)
                {
                    var a = ring[i]; var b = ring[j];
                    if ((a.Z > p.Z) != (b.Z > p.Z) && p.X < a.X + (b.X - a.X) * (p.Z - a.Z) / (b.Z - a.Z)) inside = !inside;
                }
            return inside;
        }

        public Method At(Point p)
        {
            var key = (p.CellX, p.CellZ);
            bool land = false;
            if (cells.TryGetValue(key, out var list))
                foreach (var part in list)
                    if (Contains(part.rings, p))
                    {
                        if (part.kind != 0) return Method.Shield;
                        land = true;
                    }
            density.TryGetValue(key, out double coverage);
            return Engineering.Choose(land, false, coverage);
        }
    }

    public static class Urban
    {
        public static double Radius(Development level) => level == Development.Shops ? 550 :
            level == Development.Hub ? 800 : level == Development.Depot ? 1000 : 0;

        public static double Growth(Stop stop, double distance)
        {
            double radius = Radius(stop.Tod);
            if (distance >= radius || stop.Visits == 0) return 0;
            double occupancy = 1 - Math.Exp(-stop.Visits / 800.0);
            return (1 - distance / radius) * (1 - Math.Exp(-stop.AgeDays / 730)) * .5 * (int)stop.Tod * occupancy;
        }

        public static double MonthlyRent(Stop stop) => Growth(stop, 0) * 3000000;
    }
}
