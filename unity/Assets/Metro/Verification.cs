using System;
using System.IO;
using System.Collections;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Profiling;
using MetroCore;

namespace Shenzhen
{
    internal static class Verification
    {
        [Serializable] sealed class Shot
        {
            public string name;
            public double fps,p95Ms,allocatedMiB;
            public long seconds,passengers;
            public int trains,buildings;
        }
        [Serializable] sealed class Report
        {
            public string engine=Application.unityVersion,device=SystemInfo.graphicsDeviceName;
            public int width=Screen.width,height=Screen.height,consoleErrors,framesPerSample=120;
            public int buildingsInRadius,lines,trains,landmarks,closedMonths,year,month;
            public long conservationError,passengersBefore,passengersAfter,withoutTodPassengers;
            public long stationBefore,stationAfter,stationControl,seconds;
            public double averageHeightBefore,averageHeightAfter,withoutTodHeight,meanHeightReloaded;
            public double monthlyFares,monthlyRent,monthlyEnergy,monthlyMaintenance,monthlyInterest,monthlyNet;
            public double priorSharePercent,commercialSharePercent,balancedControlPercent,affordableControlPercent;
            public double commercialFares,balancedControlFares,affordableControlFares;
            public double cash,peakSampledMiB;
            public bool restart,coreIdentical,appearanceIdentical,ledgerIdentical,heightIdentical,passed;
            public string savedCashBits,savedNetBits,savedHeightBits,loadedCashBits,loadedNetBits,loadedHeightBits;
            public List<Shot> shots=new();
        }
        static double Now=>Time.realtimeSinceStartupAsDouble;
        public static IEnumerator Run(CityView v,LocalCity restored)
        {
            var args=Environment.GetCommandLineArgs();
            var docs=args[Array.IndexOf(args,"-metroM4")+1];
            var dir=Path.Combine(docs,"screenshots","m4");
            Directory.CreateDirectory(dir);
            var path=Path.Combine(docs,"m4-verification.json");
            var report=restored==null?new Report():JsonUtility.FromJson<Report>(File.ReadAllText(path));
            var g=v.Game;var sim=g.Sim;var city=g.Opening;
            double Height(Simulation world)
            {
                double sum=0;int count=0;
                var scales=new float[world.BuildingCount];world.CopyGrowth(scales);
                var point=world.Station(6).Position;
                for(int i=0;i<scales.Length;i++)
                {
                    var b=city.City.Buildings[i];
                    if((b.Position-point).Length>800)continue;
                    sum+=b.Height*scales[i];count++;
                }
                report.buildingsInRadius=count;
                return sum/count;
            }
            IEnumerator Capture(string name)
            {
                double t=Now;
                do yield return null;while(Now-t<.7 || (v.Tiles.Waiting>0&&Now-t<12));
                var frames=new double[report.framesPerSample];
                double begin=Now,last=begin;
                for(int i=0;i<frames.Length;i++)
                {
                    yield return null;double end=Now;frames[i]=(end-last)*1000;last=end;
                }
                Array.Sort(frames);
                var shot=new Shot{name=name,fps=frames.Length/(last-begin),p95Ms=frames[(int)(frames.Length*.95)-1],
                    allocatedMiB=Profiler.GetTotalAllocatedMemoryLong()/1048576d,seconds=sim.Seconds,
                    passengers=sim.TodayPassengers,trains=sim.TrainCount,buildings=v.Tiles.Visible};
                report.shots.Add(shot);report.peakSampledMiB=Math.Max(report.peakSampledMiB,shot.allocatedMiB);
                Debug.Log("M4 "+JsonUtility.ToJson(shot));
                yield return new WaitForEndOfFrame();
                var image=ScreenCapture.CaptureScreenshotAsTexture();
                File.WriteAllBytes(Path.Combine(dir,name+".png"),image.EncodeToPNG());
                UnityEngine.Object.Destroy(image);
                yield return null;
            }
            void Drop(int i)
            {
                g.Hover(city.Areas[i].Centre);
                if(!g.Drop())throw new InvalidOperationException("Stop "+i);
            }
            string Bits(double value)=>BitConverter.DoubleToInt64Bits(value).ToString("X16");
            void Skyline()=>v.Orbit.Set(166,-379,455,-24,32);
            Simulation Fork()
            {
                var other=Simulation.Load(sim.FreezeShenzhen()(),city);
                other.SetSpeed(1);return other;
            }
            void CatchUp(Simulation other)
            {
                other.Advance(TimeSpan.FromTicks((sim.Seconds-other.Seconds)*TimeSpan.TicksPerSecond/Business.Rate));
            }
            if(restored==null)
            {
                g.Build(true);
                for(int i=11;i>=0;i--)Drop(i);
                g.Open();g.Build(true);Drop(12);Drop(5);Drop(13);g.Open();
                g.Select(0);g.Dispatch(Service.Peak);g.Select(-1);g.Speed(8);
                Skyline();
                while(sim.ClosedMonths<2)yield return null;
                g.Speed(1);
                yield return Capture("01-tod-before");
                report.averageHeightBefore=Height(sim);report.passengersBefore=sim.TodayPassengers;
                report.stationBefore=sim.Activity(6).Boarded;
                var control=Fork();
                foreach(int i in new[]{6,4})
                {
                    g.Select(0,i);
                    if(!g.Hud.Commit(i==6?3:2))throw new InvalidOperationException("Investment failed");
                }
                g.Select(-1);
                g.Speed(8);
                while(sim.ClosedMonths<3)yield return null;
                g.Speed(1);Skyline();
                yield return Capture("02-tod-landmark-growth");
                CatchUp(control);
                report.passengersAfter=sim.TodayPassengers;report.withoutTodPassengers=control.TodayPassengers;
                report.stationAfter=sim.Activity(6).Boarded;report.stationControl=control.Activity(6).Boarded;
                report.averageHeightAfter=Height(sim);report.withoutTodHeight=Height(control);
                v.Night=true;v.Orbit.Set(369,-332,404,29,28);
                yield return Capture("03-tod-night-skyline");
                report.priorSharePercent=sim.Previous.Share*100;
                var affordable=Fork();var balanced=Fork();affordable.SetFare(FarePolicy.Affordable);
                g.Hud.Fare(FarePolicy.Commercial);
                g.Speed(8);
                while(sim.ClosedMonths<4)yield return null;
                g.Speed(1);
                CatchUp(affordable);CatchUp(balanced);
                var m=sim.Previous;
                report.commercialSharePercent=m.Share*100;
                report.balancedControlPercent=balanced.Previous.Share*100;
                report.affordableControlPercent=affordable.Previous.Share*100;
                report.commercialFares=m.Fares;report.balancedControlFares=balanced.Previous.Fares;
                report.affordableControlFares=affordable.Previous.Fares;
                report.monthlyFares=m.Fares;report.monthlyRent=m.Rent;report.monthlyEnergy=m.Electricity;
                report.monthlyMaintenance=m.Maintenance;report.monthlyInterest=m.Interest;report.monthlyNet=m.Net;
                report.year=m.Year;report.month=m.Month;
                v.Night=false;v.Orbit.Set(393,-544,625,-31,34);
                g.Hud.Ledger(0,true);
                yield return Capture("04-finance-fares");
                yield return new WaitForSecondsRealtime(4.6f);
                g.Hud.Fare(FarePolicy.Balanced);
                v.Orbit.Set(2760,460,443,-28,31);
                g.Select(0,4);
                g.Hud.Offer(3);
                yield return Capture("05-citizen-feed");
                g.Select(-1);
                v.Orbit.Set(1530,-320,10750,0,56);
                g.Speed(0);
                report.lines=sim.LineCount;report.trains=sim.TrainCount;report.landmarks=g.Projects.Count;
                report.seconds=sim.Seconds;report.cash=sim.Accounts.Cash;report.closedMonths=sim.ClosedMonths;
                report.consoleErrors=v.Errors;report.conservationError=sim.Audit();
                var save=LocalCity.Write(g,"verification");
                while(!save.IsCompleted)yield return null;
                save.GetAwaiter().GetResult();
                var disk=LocalCity.Read("verification",city);
                report.coreIdentical=sim.FreezeShenzhen()()==disk.Sim.FreezeShenzhen()();
                report.appearanceIdentical=JsonUtility.ToJson(LocalCity.Capture(g))==JsonUtility.ToJson(disk.Style);
                report.meanHeightReloaded=Height(sim);
                report.savedCashBits=Bits(sim.Accounts.Cash);report.savedNetBits=Bits(sim.Previous.Net);
                report.savedHeightBits=Bits(report.meanHeightReloaded);
                File.WriteAllText(path,JsonUtility.ToJson(report,true));
                Debug.Log("M4 saved");Application.Quit(0);yield break;
            }
            report.restart=true;
            report.coreIdentical&=sim.FreezeShenzhen()()==restored.Raw;
            report.loadedCashBits=Bits(sim.Accounts.Cash);report.loadedNetBits=Bits(sim.Previous.Net);
            report.loadedHeightBits=Bits(Height(sim));
            report.ledgerIdentical=report.savedCashBits==report.loadedCashBits&&report.savedNetBits==report.loadedNetBits&&
                report.seconds==sim.Seconds&&report.closedMonths==sim.ClosedMonths;
            report.heightIdentical=report.savedHeightBits==report.loadedHeightBits;
            report.appearanceIdentical&=g.Projects.Count==report.landmarks&&g.Lines.Count==report.lines&&
                g.Cars.Length==report.trains&&JsonUtility.ToJson(LocalCity.Capture(g))==JsonUtility.ToJson(restored.Style);
            g.Hud.Ledger(0,true);
            yield return Capture("06-save-reload");
            g.Speed(1);yield return new WaitForSecondsRealtime(.3f);
            report.consoleErrors+=v.Errors;report.conservationError+=Math.Abs(sim.Audit());
            report.passed=report.shots.Count==6&&report.coreIdentical&&report.ledgerIdentical&&report.heightIdentical&&
                report.appearanceIdentical&&report.consoleErrors==0&&report.conservationError==0&&sim.Seconds>report.seconds&&
                report.monthlyNet>0&&report.monthlyRent>0&&report.passengersAfter>report.withoutTodPassengers&&
                report.averageHeightAfter>report.withoutTodHeight&&report.commercialSharePercent<report.affordableControlPercent;
            File.WriteAllText(path,JsonUtility.ToJson(report,true));
            Debug.Log("M4 verified="+report.passed);Application.Quit(report.passed?0:1);
        }
    }
}
