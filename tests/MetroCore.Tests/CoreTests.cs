using MetroCore;
using Xunit;

namespace MetroCore.Tests;

public class CoreTests
{
    static readonly Geo Geo=new(114.055,22.543);
    static Stop S(double x, double z = 0) => new() { Position = new Point(x, z), Name = $"{x},{z}" };
    static Network Route(int seats = 600, bool transfer = false, bool connect = true)
    {
        var builder = new NetworkBuilder();
        if (transfer)
        {
            builder.AddLine("A", new[] { S(0), S(5000) }, seats, headway: 90);
            builder.AddLine("B", new[] { S(5100), S(10000) }, seats, headway: 90);
        }
        else builder.AddLine("A", new[] { S(0), S(5000), S(10000) }, seats, headway: 90);
        return builder.Build(connect);
    }
    static City Sample()
    {
        return new City
        {
            Zones = new[]{new Zone {Centre=new Point(),Homes=100,Jobs=100},
                new Zone {Centre=new Point(10000,0),Homes=100,Jobs=100}},
            Buildings = new[] { new Building { Area = 20, Height = 32, Zone = 0 }, new Building { Area = 20, Height = 32, Zone = 1, Position = new Point(10000, 0) } },
            Roads = Enumerable.Range(0, 11).Select(i => new RoadCell { X = i, Capacity = 200 }).ToArray()
        };
    }
    static Simulation Sim(Network? net = null, uint seed = 73) => new(net ?? Route(), Sample(),
        new[] { new Commute { Home = 0, Work = 1, People = 3000, Phase = .2 } }, seed, startHour: 7, cash: 1e7);

    [Fact]
    public void ProjectionThroughoutSourceBounds()
    {
        Assert.Equal(0, Geo.Project(114.055, 22.543).Length, 6);
        Assert.InRange(Geo.Project(114.056, 22.543).X, 102.8, 103);
        Assert.InRange(Geo.Project(114.055, 22.544).Z, 110.6, 110.9);
        for (double x = 113.5; x < 114.9; x += .013)
            for (double z = 22.15; z < 23.15; z += .013)
            {
                var p = Geo.Project(x, z);
                var (lon, lat) = Geo.Inverse(new Point((float)p.X, (float)p.Z));
                Assert.True(Math.Abs(lon - x) * 112000 < .02 && Math.Abs(lat - z) * 112000 < .02);
            }
    }

    [Fact]
    public void QuarterCircleAndVehicleLimit()
    {
        var curve = new Curve { A = new Point(100, 0), B = new Point(100, 55.228), C = new Point(55.228, 100), D = new Point(0, 100) };
        Assert.InRange(curve.MinRadius(), 98, 100);
        Assert.Equal(Math.Sqrt(127 * 100 * .18), Curve.LimitKmh(100, 80), 8);
        Assert.Equal(80, Curve.LimitKmh(double.PositiveInfinity, 80));
        Assert.Equal(curve.A, curve.At(0)); Assert.Equal(curve.D, curve.At(1));
        var s = Segment.Create(0, 1, curve, Method.Shallow, 80);
        Assert.Equal(s.Length, s.Distance(s.Duration), 6);
        Assert.True(s.MaxSpeed * 3.6 <= Curve.LimitKmh(curve.MinRadius(), 80));
        for (int t = 1; t <= s.Duration; t++)
        {
            Assert.True(s.Distance(t) > s.Distance(t - 1));
            Assert.True(Math.Abs(s.Speed(t) - s.Speed(t - 1)) <= 1.000001);
        }
    }

    [Theory]
    [InlineData(false, false, 0, Method.Shield)]
    [InlineData(true, true, .01, Method.Shield)]
    [InlineData(true, false, .4, Method.Shield)]
    [InlineData(true, false, .18, Method.Shallow)]
    [InlineData(true, false, .06, Method.Elevated)]
    [InlineData(true, false, .01, Method.Surface)]
    public void SurveyMethods(bool land, bool hill, double density, Method expected)
    {
        Assert.Equal(expected, Engineering.Choose(land, hill, density));
        Assert.True(Engineering.Cost(expected, 100) > 0);
    }

    [Fact]
    public void DepotAndAutomaticSurvey()
    {
        var b = new NetworkBuilder();
        b.AddLine("A", new[] { S(0), S(10000) }, depotCapacity: 2, headway: 30, survey: p => p.X >= 5000 ? Method.Shield : Method.Surface);
        var net = b.Build();
        Assert.Equal(2, net.Lines[0].Fleet);
        Assert.Equal(Method.Shield, net.Segments[0].Method);
    }

    [Fact]
    public void TransferRequiresPaidConnection()
    {
        Assert.True(NetworkBuilder.CanSnap(default, new Point(220, 0)));
        Assert.False(NetworkBuilder.CanSnap(default, new Point(220.01, 0)));
        var end = new Point(10000, 0);
        Assert.Empty(new Router(Route(600, true, false)).Options(default, end));
        var path = Assert.Single(new Router(Route(600, true)).Options(default, end));
        Assert.Equal(2, path.Legs.Length);
        Assert.Equal(150, path.Legs[1].TransferSeconds);
    }

    [Fact]
    public void AlternativePathsIncludeWalkAndWait()
    {
        var b = new NetworkBuilder();
        b.AddLine("A", new[] { S(0), S(10000) }, headway: 180);
        b.AddLine("B", new[] { S(0, 300), S(10000, 300) }, headway: 500);
        var paths = new Router(b.Build()).Options(default, new Point(10000, 0));
        Assert.Equal(2, paths.Length);
        Assert.True(paths[0].Seconds < paths[1].Seconds);
        Assert.True(paths[0].Fare >= 2);
    }

    [Fact]
    public void LiveChainsConserveThroughTransfersAndCapacitySplits()
    {
        var sim = Sim(Route(7, true));
        bool seenTransfer = false;
        for (int sec = 0; sec < 4800; sec++)
        {
            sim.Advance(TimeSpan.FromSeconds(1));
            Assert.Equal(0, sim.Counts.Error);
            if (sec % 60 == 0) Assert.Equal(0, sim.Audit());
            seenTransfer |= sim.Counts.Transferring > 0;
        }
        var frame = sim.Capture();
        Assert.True(seenTransfer && sim.Counts.LeftBehind > 0 && sim.Counts.Delivered > 0);
        Assert.Equal(sim.Counts.Waiting, frame.Queues.ToArray().Sum());
        Assert.Equal(sim.Counts.Riding, frame.Trains.ToArray().Sum(t => t.Passengers));
        Assert.All(frame.Trains.ToArray(), t => Assert.InRange(t.Passengers, 0, 7));
        Assert.True(sim.Counts.Boardings > sim.Counts.FirstBoardings);
    }

    [Fact]
    public void PauseSpeedsAndSeedReproduce()
    {
        var a = Sim(); var b = Sim();
        a.SetSpeed(0); var save = a.Save();
        a.Advance(TimeSpan.FromHours(3));
        Assert.Equal(save, a.Save());
        foreach (int speed in new[] { 1, 2, 4, 8, 16 })
        {
            a.SetSpeed(speed); a.Advance(TimeSpan.FromMinutes(1));
            b.Advance(TimeSpan.FromMinutes(speed));
        }
        a.SetSpeed(1);
        Assert.Equal(b.Save(), a.Save());
        var other = Sim(seed: 74); other.Advance(TimeSpan.FromMinutes(31));
        Assert.NotEqual(a.Save(), other.Save());
    }

    [Fact]
    public void VersionedSaveRestoresLiveBatchesAndFraction()
    {
        var a = Sim(Route(13, true));
        a.SetSpeed(4);
        a.Advance(TimeSpan.FromSeconds(800.125));
        var json = a.Save();
        Assert.Contains("\"Version\":5", json);
        Assert.Throws<InvalidDataException>(() => Simulation.Load(json.Replace("\"Version\":5", "\"Version\":9")));
        var b = Simulation.Load(json);
        Assert.Equal(json, b.Save());
        a.Advance(TimeSpan.FromSeconds(901.125)); b.Advance(TimeSpan.FromSeconds(901.125));
        Assert.Equal(a.Save(), b.Save());
        Assert.Equal(0, b.Audit());
    }

    [Fact]
    public void OpeningDuringRushHourPreservesTrafficAndClearsItOverTime()
    {
        var sim = Sim(new Network());
        sim.Advance(TimeSpan.FromMinutes(50));
        var previous = sim.Counts;
        float red = sim.Capture().Congestion.Span[5];
        sim.OpenFirstNetwork(Route());
        Assert.Equal(previous, sim.Counts);
        Assert.Equal(red, sim.Capture().Congestion.Span[5]);
        Assert.Equal(7 * 3600 + 50 * 60, sim.Seconds);
        sim.Advance(TimeSpan.FromMinutes(25));
        Assert.True(sim.Capture().Congestion.Span[5] < red - .5);
        Assert.True(sim.Counts.FirstBoardings > 0);
        Assert.Equal(0, sim.Audit());
    }

    [Fact]
    public void TimingsAreObservationalAndRendererCanReuseBuffers()
    {
        var a = Sim(); var b = Sim();
        a.Profile = true;
        a.Advance(TimeSpan.FromHours(1));
        b.Advance(TimeSpan.FromHours(1));
        var frame = a.Capture();
        var trains = new TrainView[frame.Trains.Length];
        var queues = new int[frame.Queues.Length];
        var loads = new int[frame.SectionLoads.Length];
        var roads = new float[frame.Congestion.Length];
        var heights = new float[frame.Heights.Length];
        a.CopyTransport(trains, queues, loads);
        a.CopyCity(roads, heights);
        Assert.Equal(frame.Trains.ToArray(), trains);
        Assert.Equal(frame.Queues.ToArray(), queues);
        Assert.Equal(frame.SectionLoads.ToArray(), loads);
        Assert.Equal(frame.Congestion.ToArray(), roads);
        Assert.Equal(frame.Heights.ToArray(), heights);
        Assert.Equal(a.Save(), b.Save());
    }

    [Fact]
    public void NonUniformCurveUsesPhysicalDistance()
    {
        var b = new NetworkBuilder();
        var curve = new Curve { A = default, B = new Point(1, 0), C = new Point(50, 0), D = new Point(1000, 0) };
        b.AddLine("A", new[] { S(0), S(1000) }, depotCapacity: 1, tracks: new[] { curve });
        var net = b.Build();
        var sim = Sim(net);
        sim.Advance(TimeSpan.FromSeconds(Network.Dwell + 20));
        var train = sim.Capture().Trains.Span[0];
        Assert.InRange(Math.Abs(train.Position.X - net.Segments[0].Distance(20)), 0, .25);
        Assert.Equal(20, train.Speed);
    }

    [Fact]
    public void DevelopmentFadesAtCatchmentBoundary()
    {
        foreach (var (level, radius) in new[] { (Development.Shops, 550), (Development.Hub, 800), (Development.Depot, 1000) })
        {
            var stop = S(0); stop.Tod = level; stop.AgeDays = 90; stop.Visits = 500;
            double early = Urban.Growth(stop, 0);
            stop.AgeDays = 900;
            Assert.True(Urban.Growth(stop, 0) > early);
            Assert.True(Urban.Growth(stop, radius - 1) > 0);
            Assert.Equal(0, Urban.Growth(stop, radius));
        }
    }

    [Fact]
    public void RailRelievesTheSameRoadCorridor()
    {
        var rail = Sim(); var road = Sim(new Network());
        rail.Advance(TimeSpan.FromHours(1)); road.Advance(TimeSpan.FromHours(1));
        Assert.Equal(road.Counts.Generated, rail.Counts.Generated);
        Assert.True(road.Capture().Congestion.Span[4] > rail.Capture().Congestion.Span[4] + .5);
        Assert.Equal(road.Counts.Generated, road.Counts.Ground);
        Assert.True(rail.Counts.Delivered > 0);
    }

    [Fact]
    public void TodNeedsTrafficAndFeedsNearbyTrips()
    {
        var net = Route();
        net.Stops[0].AgeDays = 3000;
        var a = Sim(net); var b = Sim(net);
        b.Develop(0, Development.Depot);
        var before = b.Capture();
        Assert.Equal(0, b.Accounts.Rent);
        b.Advance(TimeSpan.FromHours(2)); a.Advance(TimeSpan.FromHours(2));
        var frame = b.Capture();
        Assert.Equal(32, before.Heights.Span[0]);
        Assert.True(frame.Heights.Span[0] > 40);
        Assert.Equal(32, frame.Heights.Span[1]);
        Assert.True(b.Counts.Generated > a.Counts.Generated);
        Assert.True(b.Accounts.Rent > 0);
        Assert.Equal(0, a.Accounts.Rent);
    }

    [Fact]
    public void CashAndDebtReconcile()
    {
        var sim = Sim();
        Assert.Equal(0, sim.Accounts.Fares);
        sim.Advance(TimeSpan.FromHours(1));
        var l = sim.Accounts;
        Assert.True(l.Fares > 0 && l.Maintenance > 0 && l.Electricity > 0 && l.Debt > 0 && l.Interest > 0);
        Assert.Equal(1e7 + l.Debt - l.Construction + l.Fares + l.Rent - l.Maintenance - l.Electricity - l.Interest, l.Cash, 4);
        Assert.Throws<ArgumentOutOfRangeException>(() => sim.Repay(l.Debt + 1));
    }

    [Fact]
    public void LaterCityProducesMoreDemand()
    {
        var city = Sample();
        double Trips(int year) => Demand.Generate(city.Zones, year, 200, 10000, 7).Sum(o => o.People);
        Assert.True(Trips(1998) < Trips(2026) && Trips(2026) < Trips(2034));
    }

    [Fact]
    public void ExtendDuringServicePreservesPassengersAndChargesOnce()
    {
        var sim=Sim();
        sim.Advance(TimeSpan.FromMinutes(44));
        var a=sim.Counts;
        Assert.True(a.Riding>0);
        var cost=sim.Accounts.Construction;
        sim.AddLine("4",new[]{S(5000,2000),S(5000),S(5000,-2000)});
        Assert.Equal(2,sim.LineCount);
        Assert.Equal(1,sim.PassageCount);
        Assert.Equal(cost+480000000+Engineering.Cost(Method.Surface,4000),sim.Accounts.Construction,2);
        Assert.Equal(a,sim.Counts);
        Assert.Equal(0,sim.Audit());
        var restored=Simulation.Load(sim.Save());
        sim.Advance(TimeSpan.FromMinutes(32));
        restored.Advance(TimeSpan.FromMinutes(32));
        Assert.Equal(sim.Save(),restored.Save());
        Assert.True(sim.Counts.Delivered>a.Delivered);
        Assert.Equal(0,sim.Audit());
    }

    [Fact]
    public void ChangingFleetNeverLosesOrTeleportsRiders()
    {
        var s=Sim(new Network());
        s.AddLine("1",new[]{S(0),S(5000),S(10000)},service:Service.Sparse,capacity:20);
        s.Advance(TimeSpan.FromMinutes(48));
        int start=s.TrainCount;
        var positions=s.Capture().Trains.ToArray();
        var before=s.Counts;
        int fleet=s.Dispatch(0,Service.Peak);
        Assert.True(fleet>start);
        Assert.Equal(fleet,s.TrainCount);
        Assert.Equal(before,s.Counts);
        Assert.Equal(positions,s.Capture().Trains.ToArray()[..start]);
        s.Advance(TimeSpan.FromMinutes(5));
        var load=s.Counts;
        Assert.True(load.Riding>0);
        Assert.Equal(start,s.Dispatch(0,Service.Sparse));
        Assert.Equal(load,s.Counts);
        s.Advance(TimeSpan.FromMinutes(30));
        Assert.Equal(start,s.TrainCount);
        Assert.Equal(s.Counts.Boardings,s.Operations(0).Boarded);
        Assert.Equal(s.Accounts.Fares,s.Operations(0).Fares,5);
        Assert.Equal(0,s.Audit());
    }

    [Fact]
    public void DynamicOpeningRelievesRoadsAndRenderReadDoesNotAllocate()
    {
        var s=Sim(new Network());
        var roads=new float[11];
        s.Advance(TimeSpan.FromMinutes(50));
        s.CopyCity(roads);
        float before=roads[4];
        s.AddLine("1",new[]{S(0),S(5000),S(10000)},service:Service.Peak);
        s.Advance(TimeSpan.FromMinutes(23));
        var trains=new TrainView[s.TrainCount]; var q=new int[6];var sections=new int[2];
        s.CopyTransport(trains,q,sections);
        long bytes=GC.GetAllocatedBytesForCurrentThread();
        for(int i=0;i<100;i++) { s.CopyTransport(trains,q,sections); s.CopyCity(roads); }
        Assert.Equal(bytes,GC.GetAllocatedBytesForCurrentThread());
        Assert.True(before>roads[4]+.5);
        Assert.Equal(s.Road(4).Congestion,roads[4],5);
        Assert.All(trains,t=>Assert.Equal(1,t.Heading.Length,6));
        Assert.True(s.TodayPassengers>0 && s.TodayShare>0);
    }

    [Fact]
    public void AllFourServiceLevelsPreserveRidersAcrossRapidReversals()
    {
        var sim=Sim(new Network());
        sim.AddLine("A",new[]{S(0),S(5000),S(10000)},capacity:32);
        sim.Advance(TimeSpan.FromMinutes(54));
        var before=sim.Counts;
        Assert.True(before.Riding>0);
        var cycle=sim.Route(0).Cycle;
        foreach(var service in new[]{Service.Peak,Service.Sparse,Service.Frequent,Service.Regular,Service.Peak})
        {
            int target=(int)Math.Ceiling((double)cycle/Simulation.Interval(service));
            Assert.Equal(target,sim.Dispatch(0,service));
            Assert.Equal(before,sim.Counts);
            var trains=sim.Capture().Trains.ToArray();
            Assert.Equal(trains.Length,trains.Select(t=>t.Id).Distinct().Count());
            Assert.Equal(before.Riding,trains.Sum(t=>(long)t.Passengers));
            Assert.Equal(0,sim.Audit());
        }
        sim.Advance(TimeSpan.FromMinutes(12));
        Assert.True(sim.Counts.Delivered>before.Delivered);
        Assert.Equal(0,sim.Audit());
    }

    [Fact]
    public void ShenzhenMorningWithAndWithoutMetroUsesSameClockAndDemand()
    {
        var folder=Path.GetFullPath(Path.Combine(AppContext.BaseDirectory,"../../../../../data/compiled"));
        var opening=new ShenzhenOpening(folder);
        var running=opening.Start();
        var control=opening.Start();
        double Score(Simulation sim)=>opening.Corridor.Average(i=>sim.Road(i).Congestion);
        var start=Score(running);
        Assert.True(start>2);
        var stops=opening.Areas.Select(area=>{
            var p=opening.Snap(area.Centre,out var snapped);
            Assert.InRange((p-area.Centre).Length,0,snapped?140:0);
            return new Stop{Name=area.Name,Position=p};
        }).ToArray();
        running.AddLine("1",stops.Take(12).Reverse().ToArray(),survey:opening.Survey.At,capacity:144);
        running.AddLine("4",new[]{stops[12],stops[5],stops[13]},survey:opening.Survey.At,capacity:144);
        Assert.Equal(1,running.PassageCount);
        Assert.Equal(Method.Elevated,running.Track(0).Method);
        Assert.Equal(Method.Shallow,running.Track(2).Method);
        running.SetSpeed(8);
        running.Advance(TimeSpan.FromSeconds(60));
        int fleet=running.Route(0).Fleet;
        Assert.True(running.Dispatch(0,Service.Peak)>fleet);
        running.Advance(TimeSpan.FromSeconds(45));
        control.Advance(TimeSpan.FromMinutes(14));
        Assert.Equal(control.Seconds,running.Seconds);
        Assert.Equal(control.Counts.Generated,running.Counts.Generated);
        Assert.True(Score(running)<start && Score(running)<Score(control));
        Assert.True(running.Accounts.Fares>0 && running.TodayPassengers>0);
        Assert.Equal(0,running.Audit());
    }

    [Fact]
    public void BadPackageRejected()
    {
        using var reader = new BinaryReader(new MemoryStream(new byte[32]));
        Assert.Throws<InvalidDataException>(() => Package.Open(reader, PackageKind.Terrain));
    }
}
