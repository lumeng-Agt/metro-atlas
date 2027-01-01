using System;
using System.IO;
using System.Collections.Generic;

namespace MetroCore
{
    // 1998 sandbox: short feeder walks to neighbourhood centres, and a common
    // east-west surface route along the actual named road polylines.
    public sealed class ShenzhenOpening : CityOpening
    {
        public ShenzhenOpening(string folder):base(folder){}
    }

    public class CityOpening
    {
        public struct Catchment
        {
            public string Name;
            public Point Centre;
            public int Zone;
            public double Homes, Jobs;
        }
        readonly struct Street
        {
            public readonly Point A, B;
            public Street(Point a,Point b){ A=a; B=b; }
        }
        readonly Dictionary<(int,int),List<Street>> streets=new Dictionary<(int,int),List<Street>>();
        public readonly City City;
        public readonly Survey Survey;
        public readonly int[] Corridor;
        public readonly Catchment[] Areas;
        public readonly Commute[] Matrix;

        public readonly CityProfile Profile;
        public CityOpening(string folder)
        {
            Profile=CityProfile.Load(folder);
            City=City.Load(folder);
            // Scenario assumption: 55% of today's developed footprint in 1998.
            Survey=new Survey(folder,City,Profile.Developed);
            var ids=new Dictionary<(int,int),int>();
            for(int i=0;i<City.Roads.Length;i++)
            {
                var c=City.Roads[i];
                ids[(c.X,c.Z)]=i;
            }
            var route=new SortedSet<int>();
            using(var reader=new BinaryReader(File.OpenRead(Path.Combine(folder,"roads.bin"))))
            foreach(var group in Package.Open(reader,PackageKind.Roads))
            {
                if(group.Key>2)continue;
                reader.BaseStream.Position=group.Offset;
                for(int j=0;j<group.Count;j++)
                {
                    var name=reader.ReadString();
                    bool main=Array.IndexOf(Profile.Corridor,name)>=0;
                    int n=reader.ReadInt32();
                    Point a=default;
                    for(int k=0;k<n;k++)
                    {
                        var b=Package.ReadPoint(reader);
                        if(k>0)
                        {
                            for(int x=Math.Min(a.CellX,b.CellX);x<=Math.Max(a.CellX,b.CellX);x++)
                            for(int z=Math.Min(a.CellZ,b.CellZ);z<=Math.Max(a.CellZ,b.CellZ);z++)
                            {
                                if(!streets.TryGetValue((x,z),out var list))streets[(x,z)]=list=new List<Street>();
                                list.Add(new Street(a,b));
                                if(main && x>=Profile.MinCell && x<=Profile.MaxCell && ids.TryGetValue((x,z),out var id)) route.Add(id);
                            }
                        }
                        a=b;
                    }
                }
            }
            Corridor=new List<int>(route).ToArray();
            var areas=new List<Catchment>();
            var zones=new List<Zone>(City.Zones);
            void Centre(string name,double x,double z)
            {
                var centre=new Point(x,z);
                double homes=0,jobs=0;
                foreach(var zone in City.Zones)
                {
                    double d=(zone.Centre-centre).Length;
                    if(d>1500)continue;
                    double weight=Math.Exp(-d/750);
                    homes+=weight*zone.Homes;
                    jobs+=weight*zone.Jobs;
                }
                areas.Add(new Catchment{Name=name,Centre=centre,Zone=zones.Count,Homes=homes,Jobs=jobs});
                zones.Add(new Zone{Centre=centre,Homes=homes,Jobs=jobs});
            }
            foreach(var area in Profile.Areas)Centre(area.Name,area.X,area.Z);
            Areas=areas.ToArray();
            var trips=new List<Commute>(Demand.Generate(City.Zones,Profile.Chapters[0].Start,Profile.Pairs,Profile.BaseDemand,(uint)Profile.Chapters[0].Start,Profile.Chapters[0].Start,Profile.Chapters[Profile.Chapters.Length-1].End));
            City.Zones=zones.ToArray();
            var random=new RandomStream{State=54321};
            var local=new List<Commute>();
            double sum=0;
            for(int i=0;i<Areas.Length;i++)
            for(int j=0;j<Areas.Length;j++)
            {
                var a=Areas[i];var b=Areas[j];
                double distance=(a.Centre-b.Centre).Length;
                if(distance<2200)continue;
                double weight=Math.Pow(Math.Max(1,a.Homes*b.Jobs),.22)*Profile.Areas[i].Homes*Profile.Areas[j].Jobs*Math.Exp(-distance/14500);
                var cells=new List<int>();
                foreach(int id in Corridor)
                {
                    int x=City.Roads[id].X;
                    if(x>=Math.Min(a.Centre.CellX,b.Centre.CellX) && x<=Math.Max(a.Centre.CellX,b.Centre.CellX))cells.Add(id);
                }
                foreach(var point in new[]{a.Centre,b.Centre})
                    if(ids.TryGetValue((point.CellX,point.CellZ),out int k)&&!cells.Contains(k))cells.Add(k);
                local.Add(new Commute{Home=a.Zone,Work=b.Zone,People=weight,Phase=random.Next(),SurfaceCells=cells.ToArray()});
                sum+=weight;
            }
            foreach(var trip in local)
            {
                var flow=trip;
                flow.People=sum>0?trip.People*Profile.LocalDemand/sum:0;
                trips.Add(flow);
            }
            foreach(int id in Corridor)City.Roads[id].Capacity=210+City.Roads[id].Capacity*1.4;
            Matrix=trips.ToArray();
        }

        public Simulation Start()
        {
            var sim=new Simulation(new Network(),City,Matrix,(uint)Profile.Chapters[0].Start,7,Profile.StartCash);
            sim.Bind(Profile);
            sim.Advance(TimeSpan.FromMinutes(48));
            return sim;
        }

        public Point Snap(Point point,out bool snapped)
        {
            double best=140;
            Point answer=point;
            snapped=false;
            for(int x=point.CellX-1;x<=point.CellX+1;x++)
            for(int z=point.CellZ-1;z<=point.CellZ+1;z++)
            {
                if(!streets.TryGetValue((x,z),out var list))continue;
                foreach(var road in list)
                {
                    var d=road.B-road.A;
                    double length=d.X*d.X+d.Z*d.Z;
                    if(length<.001)continue;
                    var from=point-road.A;
                    double t=Math.Clamp((from.X*d.X+from.Z*d.Z)/length,0,1);
                    var p=road.A+d*t;
                    double dist=(point-p).Length;
                    if(dist>best)continue;
                    snapped=true;best=dist;answer=p;
                }
            }
            return answer;
        }
    }
}
