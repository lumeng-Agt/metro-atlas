using MetroCore;
using Xunit;

namespace MetroCore.Tests;

public class BusinessTests
{
    static readonly Lazy<ShenzhenOpening> Package=new(()=>new ShenzhenOpening(
        Path.GetFullPath(Path.Combine(AppContext.BaseDirectory,"../../../../../data/compiled"))));
    static Simulation Open(int month=5)
    {
        var city=Package.Value;
        var sim=city.Start();
        sim.BeginBusiness(1998,month);
        var stations=city.Areas.Take(12).Reverse().Select(a=>new Stop{Name=a.Name,
            Position=city.Snap(a.Centre,out _)}).ToArray();
        sim.AddLine("1",stations,survey:city.Survey.At,capacity:144,service:Service.Peak);
        return sim;
    }
    [Fact]
    public void ClosedMonthsReconcileCashDebtAndActualFares()
    {
        var s=Open(12);
        double start=s.Accounts.Cash;
        Assert.True(s.Finance(true));
        s.SetSpeed(0);s.Advance(TimeSpan.FromSeconds(100));
        Assert.Equal(0,s.Station(0).AgeDays);
        s.SetSpeed(1);s.Advance(TimeSpan.FromSeconds(45));
        Assert.Equal(1999,s.Current.Year);Assert.Equal(1,s.Current.Month);
        Assert.Equal(1998,s.Previous.Year);Assert.Equal(12,s.Previous.Month);
        Assert.Equal(30,s.Station(0).AgeDays,7);
        Assert.Equal(10000000,s.Previous.Interest,3);
        Assert.True(s.Finance(false));Assert.False(s.Finance(false));
        Assert.Equal(start+s.Previous.Net,s.Accounts.Cash,3);
        Assert.True(s.Invest(6,Development.Tower));
        double cost=s.Accounts.Investments;
        Assert.False(s.Invest(6,Development.Shops));
        s.SetSpeed(4);s.Advance(TimeSpan.FromSeconds(11.25));
        Assert.Equal(2,s.ClosedMonths);
        Assert.True(s.Previous.Net>1e8 && s.Previous.Rent>0);
        var a=s.Accounts;
        Assert.Equal(start+a.Fares+a.Rent-a.Interest-a.Electricity-a.Maintenance-cost,a.Cash,3);
        Assert.Equal(0,s.Audit());
    }
    [Fact]
    public void FaresTradeOffRevenueAndModeShare()
    {
        var saved=Open().FreezeShenzhen()();
        Statement Sample(FarePolicy policy)
        {
            var s=Simulation.Load(saved,Package.Value);
            s.SetFare(policy);
            s.Advance(TimeSpan.FromSeconds(90));
            Assert.Equal(0,s.Audit());
            return s.Previous;
        }
        var a=Sample(FarePolicy.Affordable);var b=Sample(FarePolicy.Balanced);var c=Sample(FarePolicy.Commercial);
        Assert.True(a.Share>b.Share&&b.Share>c.Share);
        Assert.True(a.Fares<b.Fares&&b.Fares<c.Fares);
    }
    [Fact]
    public void InvestmentRaisesDemandBoardingsAndHeightsAgainstSimultaneousControl()
    {
        var s=Open();
        s.Advance(TimeSpan.FromSeconds(45));
        var no=Simulation.Load(s.FreezeShenzhen()(),Package.Value);
        var low=new float[s.BuildingCount];var high=new float[s.BuildingCount];
        no.CopyGrowth(low);
        Assert.Contains(low,x=>x>1);
        Assert.True(s.Invest(6,Development.Shops));
        Assert.True(s.Invest(6,Development.Tower));
        Assert.Equal(15e8,s.Accounts.Investments);
        s.Advance(TimeSpan.FromSeconds(90));no.Advance(TimeSpan.FromSeconds(90));
        s.CopyGrowth(high);no.CopyGrowth(low);
        Assert.True(high.Average()>low.Average());
        Assert.True(s.Counts.Generated>no.Counts.Generated);
        Assert.True(s.TodayPassengers>no.TodayPassengers);
        Assert.True(s.Activity(6).Boarded>no.Activity(6).Boarded);
        Assert.True(s.Accounts.Rent>0);Assert.Equal(0,no.Accounts.Rent);
    }
    [Fact]
    public void FrozenSaveRoundTripsActiveJourneysAndResumesAtExactSubsecond()
    {
        var s=Open();
        s.Advance(TimeSpan.FromSeconds(58.192));
        s.Invest(6,Development.Hub);
        s.Dispatch(0,Service.Frequent);
        s.SetFare(FarePolicy.Commercial);
        var freeze=s.FreezeShenzhen();
        string expected=freeze();
        var loaded=Simulation.Load(expected,Package.Value);
        Assert.Equal(expected,loaded.FreezeShenzhen()());
        s.Advance(TimeSpan.FromSeconds(49));loaded.Advance(TimeSpan.FromSeconds(49));
        Assert.Equal(expected,freeze());
        Assert.Equal(s.FreezeShenzhen()(),loaded.FreezeShenzhen()());
        Assert.Equal(0,loaded.Audit());
    }
    [Fact]
    public void ShortfallRequiresExplicitBorrowAndDoesNotChangeLiveNetwork()
    {
        var sim=new Simulation(new Network(),new City(),Array.Empty<Commute>(),cash:0);
        sim.BeginBusiness();
        var stops=new[]{new Stop(),new Stop{Position=new Point(1500,0)}};
        string original=sim.Save();
        Assert.Equal(-1,sim.AddLine("1",stops));
        Assert.Equal(original,sim.Save());
        Assert.True(sim.Finance(true));
        Assert.Equal(0,sim.AddLine("1",stops));
        Assert.Equal(Simulation.Bond-sim.Accounts.Construction,sim.Accounts.Cash);
        Assert.False(sim.Finance(false));
    }

    [Fact]
    public void AlreadyDepartedPassengersKeepTheirFareAfterPolicyChange()
    {
        var sim=Open();
        sim.Advance(TimeSpan.FromSeconds(45.05));
        var other=Simulation.Load(sim.FreezeShenzhen()(),Package.Value);
        sim.SetFare(FarePolicy.Affordable);
        other.SetFare(FarePolicy.Commercial);
        // No new OD injection until the next whole minute.
        sim.Advance(TimeSpan.FromSeconds(2.8));
        other.Advance(TimeSpan.FromSeconds(2.8));
        Assert.True(sim.Current.Fares>0);
        Assert.Equal(sim.Accounts.Fares,other.Accounts.Fares);
        Assert.Equal(sim.Counts,other.Counts);
    }

    [Fact]
    public void NoPassengersMeansNoRentAndCreditHasALimit()
    {
        var s=new Simulation(new Network(),new City(),Array.Empty<Commute>(),cash:2e9);
        s.BeginBusiness();
        Assert.Equal(0,s.AddLine("A",new[]{new Stop(),new Stop{Position=new Point(1000,0)}}));
        Assert.True(s.Invest(0,Development.Hub));
        Assert.False(s.Invest(1,Development.Tower));
        for(int i=0;i<6;i++)Assert.True(s.Finance(true));
        Assert.False(s.Finance(true));
        s.Advance(TimeSpan.FromSeconds(90));
        Assert.Equal(0,s.Accounts.Rent);Assert.Equal(0,s.Station(0).Rise);
        Assert.True(s.Previous.Net<0);
    }
}
