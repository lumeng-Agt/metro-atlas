using System;

namespace MetroCore
{
    public struct Point
    {
        public double X, Z;
        public Point(double x, double z) { X = x; Z = z; }
        public static Point operator +(Point a, Point b) => new Point(a.X + b.X, a.Z + b.Z);
        public static Point operator -(Point a, Point b) => new Point(a.X - b.X, a.Z - b.Z);
        public static Point operator *(Point a, double s) => new Point(a.X * s, a.Z * s);
        public double Length => Math.Sqrt(X * X + Z * Z);
        public int CellX => (int)Math.Floor(X / 1000);
        public int CellZ => (int)Math.Floor(Z / 1000);
    }

    // Orthographic projection of the WGS84 ellipsoid onto the local east/north plane.
    public readonly struct Geo
    {
        public readonly double Lon,Lat;
        const double Rad = Math.PI / 180, A = 6378137, E2 = 0.0066943799901413165;
        readonly double S,C,N0;
        public Geo(double lon,double lat)
        {
            Lon=lon;Lat=lat;S=Math.Sin(lat*Rad);C=Math.Cos(lat*Rad);
            N0=A/Math.Sqrt(1-E2*S*S);
        }

        public Point Project(double lon, double lat)
        {
            double l = (lon - Lon) * Rad, s = Math.Sin(lat * Rad);
            double n = A / Math.Sqrt(1 - E2 * s * s), r = n * Math.Cos(lat * Rad);
            return new Point(r * Math.Sin(l), C * (1 - E2) * (n * s - N0 * S) - S * (r * Math.Cos(l) - N0 * C));
        }

        public (double lon, double lat) Inverse(Point p)
        {
            double lon = Lon, lat = Lat;
            for (int i = 0; i < 5; i++)
            {
                var delta = p - Project(lon, lat);
                lon += delta.X / (Rad * A * C);
                lat += delta.Z / (Rad * A);
            }
            return (lon, lat);
        }
    }

    public struct Curve
    {
        public Point A, B, C, D;
        public Point At(double t)
        {
            double u = 1 - t;
            return A * (u * u * u) + B * (3 * u * u * t) + C * (3 * u * t * t) + D * (t * t * t);
        }

        public double MinRadius(int samples = 256)
        {
            if (samples < 1) throw new ArgumentOutOfRangeException(nameof(samples));
            double min = double.PositiveInfinity;
            for (int i = 0; i <= samples; i++)
            {
                double t = (double)i / samples, u = 1 - t;
                var v = (B - A) * (3 * u * u) + (C - B) * (6 * u * t) + (D - C) * (3 * t * t);
                var a = (C - B * 2 + A) * (6 * u) + (D - C * 2 + B) * (6 * t);
                double cross = Math.Abs(v.X * a.Z - v.Z * a.X);
                if (v.Length < 1e-9 && i > 0 && i < samples) return 0;
                if (cross > 1e-12) min = Math.Min(min, Math.Pow(v.Length, 3) / cross);
            }
            return min;
        }

        public static double LimitKmh(double radius, double vehicle) =>
            Math.Min(vehicle, Math.Sqrt(127 * radius * 0.18));
    }

    public enum Method { Elevated, Surface, Shallow, Shield }

    public static class Engineering
    {
        public static Method Choose(bool land, bool mountain, double coverage)
        {
            if (!land || mountain || coverage >= .35) return Method.Shield;
            if (coverage >= .14) return Method.Shallow;
            return coverage >= .035 ? Method.Elevated : Method.Surface;
        }
        public static double Cost(Method method, double metres) =>
            metres * (method == Method.Surface ? 90000 : method == Method.Elevated ? 180000 :
                method == Method.Shallow ? 320000 : 510000);
    }
}
