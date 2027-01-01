using MetroCore;
using Xunit;
using System.Text.Json.Nodes;

namespace MetroCore.Tests;

public class EraTests
{
    static readonly Lazy<ShenzhenOpening> Data=new(()=>new ShenzhenOpening(Path.GetFullPath(
        Path.Combine(AppContext.BaseDirectory,"../../../../../data/compiled"))));
    static Stop[] Stops(params int[] ids)=>ids.Select(id=>new Stop{Name=Data.Value.Profile.Places[id].Name,Position=Data.Value.Profile.Places[id].Position}).ToArray();
    static Simulation Game(int month=5,PlayMode mode=PlayMode.Campaign)
    {
        var sim=Data.Value.Start();sim.BeginBusiness(1998,month);sim.StartEra(mode);return sim;
    }
    static void Spine(Simulation sim)
    {
        sim.AddLine("1",Stops(0,1,12,2),survey:_=>Method.Elevated,service:Service.Peak,capacity:600);
        sim.AddLine("4",Stops(3,1,4),survey:_=>Method.Shallow,service:Service.Peak);
    }
    [Fact]
    public void FiveErasRequireLiveTripsAndPayOnce()
    {
        var sim=Game(); Spine(sim);
        sim.SetSpeed(0);sim.Advance(TimeSpan.FromMinutes(3));
        Assert.False(sim.Completed);Assert.False(sim.NextEra());
        sim.SetSpeed(1);
        for(int chapter=0;chapter<5;chapter++)
        {
            Assert.Equal(chapter,sim.Era.Index);
            Assert.False(sim.Completed);
            if(chapter==1){sim.AddLine("North",Stops(1,5,6,8,7));Assert.True(sim.Invest(1,Development.Hub));}
            if(chapter==2)sim.AddLine("West",Stops(7,11,10,9));
            if(chapter==3){sim.AddLine("East",Stops(8,14,15,16,13));sim.Invest(2,Development.Shops);sim.Invest(3,Development.Shops);}
            if(chapter==4){sim.AddLine("Bay",Stops(10,19,21,20));sim.Invest(0,Development.Shops);}
            sim.Advance(TimeSpan.FromSeconds(chapter==0?80:20));
            Assert.True(sim.Completed,$"chapter {chapter} / {sim.Goal(0)} {sim.Goal(1)} {sim.Goal(2)} {sim.Satisfaction} {sim.TodayShare}");
            double award=sim.Era.Grants+sim.Era.Bonuses;
            Assert.True(award>0);
            sim.Advance(TimeSpan.FromSeconds(1));Assert.Equal(award,sim.Era.Grants+sim.Era.Bonuses);
            Assert.Equal(chapter<4,sim.NextEra());
        }
        Assert.Equal(5,sim.Era.Cleared);Assert.Equal(0,sim.Audit());
        Assert.True(sim.AvailableCredit>Simulation.Limit);
    }
    [Fact]
    public void StormActuallySlowsExposedTrainsAndKeepsUndergroundService()
    {
        var sim=Game(8);Spine(sim);
        Assert.Equal(Incident.Typhoon,sim.Era.Event);
        Assert.Equal(1.5,sim.SurfaceMultiplier);Assert.True(sim.RestrictedSpeed(3)>12.5);
        var views=new TrainView[sim.TrainCount];var q=new int[14];var loads=new int[5];
        for(int i=0;i<150;i++){
            sim.Advance(TimeSpan.FromSeconds(.05));
            sim.CopyTransport(views,q,loads);
            foreach(var t in views.Where(t=>t.Line==0))Assert.InRange(t.Speed,0,12.5);
        }
        Assert.Contains(views,t=>t.Line==0&&t.Speed==12.5);
        var money=sim.Accounts.Cash;
        Assert.True(sim.Respond(Response.Mobilize));Assert.Equal(money-3e8,sim.Accounts.Cash);
        Assert.False(sim.Respond(Response.Hold));
        var clone=Simulation.Load(sim.FreezeShenzhen()(),Data.Value);
        Assert.Equal(sim.Era,clone.Era);
        sim.Advance(TimeSpan.FromSeconds(39));clone.Advance(TimeSpan.FromSeconds(39));
        Assert.Equal(Incident.None,sim.Era.Event);
        Assert.Equal(1,sim.Era.Commendations);
        Assert.Equal(sim.FreezeShenzhen()(),clone.FreezeShenzhen()());
        Assert.Equal(0,sim.Audit());
    }
    [Fact]
    public void GatewayAndSignalArePhysicalAndSandboxIsOptional()
    {
        var gate=Game(10);var normal=Game(5);var sandbox=Game(8,PlayMode.Sandbox);
        foreach(var s in new[]{gate,normal,sandbox})s.Advance(TimeSpan.FromSeconds(30));
        Assert.Equal(Incident.Crossing,gate.Era.Event);
        Assert.True(gate.Current.Departed>normal.Current.Departed);
        Assert.Equal(Incident.None,sandbox.Era.Event);
        var cash=sandbox.Accounts.Cash;
        Spine(sandbox);sandbox.Invest(0,Development.Tower);Assert.Equal(cash,sandbox.Accounts.Cash);
        var signal=Game(3);Spine(signal);signal.Advance(TimeSpan.FromSeconds(45));
        Assert.Equal(Incident.Signal,signal.Era.Event);
        int section=signal.Era.SignalSection;
        Assert.Equal(22,signal.RestrictedSpeed(section)*3.6,4);
        Assert.True(signal.Respond(Response.Mobilize));Assert.Equal(42,signal.RestrictedSpeed(section)*3.6,4);
    }
    [Fact]
    public void SatisfactionRespondsToFaresAndLegacyCityKeepsItsLedger()
    {
        var a=Game();var b=Game();Spine(a);Spine(b);
        a.SetFare(FarePolicy.Affordable);b.SetFare(FarePolicy.Commercial);
        a.Advance(TimeSpan.FromSeconds(15));b.Advance(TimeSpan.FromSeconds(15));
        Assert.InRange(a.Satisfaction,0,100);Assert.True(a.Satisfaction>b.Satisfaction);
        var original=Data.Value.Start();original.BeginBusiness();Spine(original);
        original.Advance(TimeSpan.FromSeconds(23));
        var old=JsonNode.Parse(original.FreezeShenzhen()())!.AsObject();
        old["Version"]=3;old.Remove("Era");
        var loaded=Simulation.Load(old.ToJsonString(),Data.Value);
        Assert.Equal(original.Accounts,loaded.Accounts);Assert.Equal(original.Counts,loaded.Counts);
        Assert.Equal(PlayMode.Classic,loaded.Era.Mode);Assert.Equal(0,loaded.Audit());
    }
}
