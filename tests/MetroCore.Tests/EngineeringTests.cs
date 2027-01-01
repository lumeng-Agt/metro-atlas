using MetroCore;
using Xunit;
using System.Text.Json;

namespace MetroCore.Tests;
public class EngineeringTests
{
    static Stop[] Stops(params double[] x)=>x.Select(v=>new Stop{Name="S"+v,Position=new Point(v,0)}).ToArray();
    static Simulation World(int riders=12000)
    {
        var city=new City{Zones=new[]{new Zone{Centre=new Point(0,0)},new Zone{Centre=new Point(6000,0)},new Zone{Centre=new Point(9500,0)}}};
        return new Simulation(new Network(),city,new[]{new Commute{Home=0,Work=1,People=riders},
            new Commute{Home=0,Work=2,People=750}},startHour:7,cash:5e10);
    }
    [Fact]
    public void EngineeringOverridesChangeCostCapacityAndPhysics()
    {
        var sim=World();
        foreach(var stock in new[]{Stock.A6,Stock.A8,Stock.Express})
            sim.AddLine(stock.ToString(),Stops(0,6000),survey:_=>Method.Shield,stock:stock,methodOverride:Method.Elevated);
        Assert.Equal(144,sim.Route(0).Capacity);Assert.Equal(192,sim.Route(1).Capacity);
        Assert.True(sim.Track(2).MaxSpeed*3.6>130);
        Assert.InRange(sim.Track(1).MaxSpeed*3.6,75,80);
        Assert.True(sim.Track(0).Cost<sim.Track(1).Cost&&sim.Track(1).Cost<sim.Track(2).Cost);
        foreach(var method in Enum.GetValues<Method>())
        {
            int i=sim.AddLine("M",Stops(0,6000),methodOverride:method);
            Assert.Equal(method,sim.Track(i).Method);
        }
    }
    [Fact]
    public void ShortTurnsReverseFilterThroughRidersAndDrainQueue()
    {
        var sim=World(4200);
        sim.AddLine("Main",Stops(-3000,0,3000,6000,9500),stock:Stock.A6);
        int max=sim.SetInterval(0,60);
        Assert.True(sim.SetInterval(0,380)<max);
        Assert.Throws<ArgumentOutOfRangeException>(()=>sim.SetInterval(0,601));
        Assert.False(sim.ShortTurn(0,3,1));
        sim.Advance(TimeSpan.FromMinutes(50));
        var baseline=Simulation.Load(sim.Save());
        Assert.True(sim.ShortTurn(0,1,3));
        Assert.True(sim.Route(0).EffectiveInterval(1,3)<sim.Route(0).EffectiveInterval(1,4));
        long wait=0,control=0;
        for(int j=0;j<600;j++)
        {
            sim.Advance(TimeSpan.FromSeconds(1));baseline.Advance(TimeSpan.FromSeconds(1));
            wait+=sim.Counts.Waiting;control+=baseline.Counts.Waiting;
        }
        Assert.True(sim.ShortBoardings>0&&sim.ShortReversals>0);
        Assert.True(sim.Counts.FirstBoardings>baseline.Counts.FirstBoardings);
        Assert.True(wait<control,$"Passenger seconds {wait} vs {control}");
        var restored=Simulation.Load(sim.Save());
        Assert.True(restored.ShortTurn(0,2,4));
        restored.Advance(TimeSpan.FromMinutes(10));
        Assert.True(restored.ShortTurn(0));
        restored.Advance(TimeSpan.FromHours(2));
        Assert.Equal(restored.Route(0).Fleet,restored.TrainCount);
        Assert.Equal(0,restored.Audit());
    }
    [Fact]
    public void PaidPassageIsBidirectionalAndChargedExactlyOnce()
    {
        var sim=World(1500);
        sim.AddLine("A",Stops(0,3000));sim.AddLine("B",Stops(3450,6000,9500));
        Assert.Equal(0,sim.PassageCount);Assert.False(sim.Stitch(0,3));
        var cash=sim.Accounts.Cash;var cost=sim.PassageCost(1,2);
        Assert.True(cost>0&&sim.Stitch(1,2));Assert.False(sim.Stitch(2,1));
        Assert.Equal(cash-cost,sim.Accounts.Cash);Assert.Equal(1,sim.PassageCount);
        Assert.Equal(430,sim.Connection(1).Seconds);
        var resumed=Simulation.Load(sim.Save());
        resumed.Advance(TimeSpan.FromHours(2));
        Assert.True(resumed.Counts.Boardings>resumed.Counts.FirstBoardings);
        Assert.Equal(0,resumed.Audit());
    }
    [Fact]
    public void HighSpeedHasBoundedWorkAndNoLostTicks()
    {
        var sim=World();sim.AddLine("A",Stops(0,6000));sim.BeginBusiness();
        sim.SetSpeed(16);var reference=Simulation.Load(sim.Save());
        Assert.Equal(12,sim.AdvanceFrame(TimeSpan.FromSeconds(3)));
        Assert.Equal(948,sim.PendingSteps);sim.SetSpeed(0);
        Assert.Equal(0,sim.AdvanceFrame(TimeSpan.FromSeconds(1)));
        sim=Simulation.Load(sim.Save());sim.SetSpeed(16);
        while(sim.PendingSteps!=0)Assert.InRange(sim.AdvanceFrame(TimeSpan.Zero),1,12);
        reference.Advance(TimeSpan.FromSeconds(3));
        Assert.Equal(reference.Save(),sim.Save());Assert.Equal(0,sim.Audit());
    }

    [Fact]
    public void IndependentCityPackageCanOperateGrowAndAdvance()
    {
        var folder=Directory.CreateTempSubdirectory();
        try
        {
            string dir=folder.FullName;Directory.CreateDirectory(Path.Combine(dir,"buildings"));
            var points=new[]{new Anchor{Name="西港",Radius=500,Homes=1,Jobs=1},new Anchor{Name="东岸",X=6500,Radius=500,Homes=1,Jobs=1}};
            var data=new CityProfile{Id="harbor",Name="海港",History="history.json",Latin="HARBOR",Lon=118.3,Lat=33.6,
                Anchor=0,Areas=points,Places=points,Origins=new[]{0},Corridor=Array.Empty<string>(),Developed=1,
                BaseDemand=1000,LocalDemand=6000,Pairs=12,StartCash=5e10,StartMonth=5,Labels=Array.Empty<MapPin>(),Destinations=Array.Empty<MapPin>(),
                Chapters=new[]{2010,2012}.Select(y=>new Chapter{Title="港湾"+y,Start=y,End=y+1,Grant=5e7,
                    Goals=new[]{new GoalRule{Kind="all",Text="两岸",Ids=new[]{0,1}},new GoalRule{Kind="tod",Need=1,Ids=new[]{0}}}}).ToArray()};
            File.WriteAllText(Path.Combine(dir,"city_profile.json"),JsonSerializer.Serialize(data,new JsonSerializerOptions{IncludeFields=true}));
            void Bin(string name,PackageKind type,int key,int count,Action<BinaryWriter> body)
            {
                using var w=new BinaryWriter(File.Create(Path.Combine(dir,name)));
                w.Write(Package.Magic);w.Write(Package.Version);w.Write((ushort)type);w.Write(1);
                w.Write(key);w.Write(count);w.Write(28);w.Write(0);body(w);
                int size=(int)w.BaseStream.Position-28;w.BaseStream.Position=24;w.Write(size);
            }
            Bin("terrain_water.bin",PackageKind.Terrain,0,0,_=>{});
            Bin("roads.bin",PackageKind.Roads,100,0,_=>{});
            foreach(var p in points)
                Bin("buildings/"+p.X+".bin",PackageKind.Buildings,0,1,w=>{
                    w.Write((float)p.X);w.Write(0f);w.Write(30f);w.Write(1);w.Write(4);
                    foreach(var (dx,dz) in new[]{(0,0),(40,0),(40,40),(0,40)}){w.Write((float)p.X+dx);w.Write((float)dz);}
                });
            var opening=new CityOpening(dir);
            var sim=opening.Start();sim.BeginBusiness();Assert.Equal(2010,sim.Current.Year);sim.StartEra(PlayMode.Campaign);
            Assert.Equal(0,sim.Config.Projection.Project(118.3,33.6).Length,6);
            sim.AddLine("湾线",Stops(0,6500));Assert.True(sim.Invest(0,Development.Shops));
            sim.Advance(TimeSpan.FromSeconds(100));
            Assert.True(sim.Counts.Delivered>0&&sim.Station(0).Rise>0);
            Assert.True(sim.NextEra());Assert.Equal(2012,sim.Current.Year);
            var save=sim.FreezeShenzhen()();
            var other=Simulation.Load(save,new CityOpening(dir));
            Assert.Equal("海港",other.Config.Name);
            Assert.Equal(save,other.FreezeShenzhen()());
            Assert.Equal(0,other.Audit());
        }
        finally{folder.Delete(true);}
    }
}
