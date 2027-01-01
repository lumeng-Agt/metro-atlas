using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using UnityEngine;
using UnityEngine.Profiling;
using MetroCore;
using PlayMode=MetroCore.PlayMode;

namespace Shenzhen
{
    internal static class VerifyFive
    {
        [Serializable] sealed class Shot
        {
            public string name;
            public double fps,p95Ms,allocatedMiB;
            public int buildings;
        }
        [Serializable] sealed class Report
        {
            public string engine=Application.unityVersion,device=SystemInfo.graphicsDeviceName,poster;
            public int width=Screen.width,height=Screen.height,consoleErrors,posterWidth,posterHeight,bytes;
            public int lines,stations,archiveYear,archivePaths,chapter,commendations,typhoonMonth,elevatedSections;
            public long chapterPassengers,delivered,conservationError,beforeBoarded,stormBoarded,seconds;
            public double loadMs,peakSampledMiB,grant,bonus,km,satisfactionBefore,satisfactionStorm,satisfactionEnd;
            public double maxElevatedKmhBefore,maxElevatedKmhDuring,roadBefore,roadStorm,roadResponse,beforeShare,stormShare;
            public double rain,reliefCost,reward;
            public bool identicalPng,passed,paused;
            public bool legacySlotPresent,legacyUpgraded,stormSaveIdentical;
            public int legacyLines;
            public string posterSha256;
            public List<Shot> shots=new();
        }
        static double Now=>Time.realtimeSinceStartupAsDouble;
        public static IEnumerator Run(CityView view)
        {
            var args=Environment.GetCommandLineArgs();
            var docs=args[Array.IndexOf(args,"-metroM5")+1];
            var dir=Path.Combine(docs,"screenshots","m5");Directory.CreateDirectory(dir);
            var g=view.Game;var sim=g.Sim;var ui=view.Campaign;
            var r=new Report{loadMs=view.LoadTime};
            IEnumerator Capture(string name)
            {
                double wait=Now;
                do yield return null;while(Now-wait<1.3 || (view.Tiles.Waiting>0&&Now-wait<7));
                var times=new double[120];
                double start=Now,last=start;
                for(int i=0;i<times.Length;i++)
                {
                    yield return null;double end=Now;times[i]=(end-last)*1000;last=end;
                }
                Array.Sort(times);
                var shot=new Shot{name=name,fps=times.Length/(last-start),p95Ms=times[113],
                    allocatedMiB=Profiler.GetTotalAllocatedMemoryLong()/1048576d,buildings=view.Tiles.Visible};
                r.shots.Add(shot);r.peakSampledMiB=Math.Max(r.peakSampledMiB,shot.allocatedMiB);
                Debug.Log("M5 "+JsonUtility.ToJson(shot));
                yield return new WaitForEndOfFrame();
                var image=ScreenCapture.CaptureScreenshotAsTexture();
                File.WriteAllBytes(Path.Combine(dir,name+".png"),image.EncodeToPNG());
                UnityEngine.Object.Destroy(image);
                yield return null;
            }
            void Drop(int i)
            {
                g.Hover(g.Opening.Areas[i].Centre);
                if(!g.Drop())throw new InvalidOperationException("Stop "+i);
            }
            double MaxSpeed()
            {
                double speed=0;
                foreach(var t in g.Trains)if(sim.Track(t.Section).Method==Method.Elevated)
                    speed=Math.Max(speed,t.Speed*3.6);
                return speed;
            }
            if(!ui.InMenu)throw new InvalidOperationException("Menu");
            yield return Capture("01-main-menu");
            ui.Start(PlayMode.Campaign);view.Orbit.Set(-1300,-300,8650,0);ui.OpenTargets();
            yield return Capture("02-chapter-hud");
            g.Build(true);for(int i=11;i>=0;i--)Drop(i);
            g.Open();g.Build(true);Drop(12);Drop(5);Drop(13);g.Open();
            g.Select(0);g.Dispatch(Service.Peak);g.Select(-1);g.Speed(8);
            double deadline=Now+45;
            while(!ui.Showing&&Now<deadline)yield return null;
            if(!ui.Showing)throw new InvalidOperationException("Chapter timeout "+sim.TodayPassengers);
            r.chapter=sim.Era.Cleared;r.chapterPassengers=sim.TodayPassengers;r.delivered=sim.Counts.Delivered;
            r.lines=sim.LineCount;r.stations=sim.StationCount;r.km=sim.Kilometres;
            r.grant=sim.Era.Grants;r.bonus=sim.Era.Bonuses;
            r.archiveYear=ui.Archive.Year;r.archivePaths=ui.Archive.Paths.Count;
            for(int i=0;i<sim.SectionCount;i++)if(sim.Track(i).Method==Method.Elevated)r.elevatedSections++;
            yield return Capture("03-chapter-complete");
            long still=sim.Seconds;ui.Compare();yield return Capture("04-history-3d-compare");
            r.paused=ui.Comparing&&sim.Seconds==still;
            ui.Results();ui.Stay();r.roadBefore=sim.SurfaceMultiplier;
            deadline=Now+60;
            while(sim.Era.Event!=Incident.Typhoon&&Now<deadline)
            {
                r.maxElevatedKmhBefore=Math.Max(r.maxElevatedKmhBefore,MaxSpeed());
                r.satisfactionBefore=sim.Satisfaction;
                yield return null;
            }
            if(sim.Era.Event!=Incident.Typhoon)throw new InvalidOperationException("No typhoon");
            r.beforeBoarded=sim.Previous.Boarded;r.beforeShare=sim.Previous.Share;
            r.typhoonMonth=sim.Current.Month;r.roadStorm=sim.SurfaceMultiplier;
            g.Speed(1);view.Orbit.Set(-6500,-500,2950,-18,39);ui.Crisis(true);
            yield return Capture("05-typhoon-crisis");
            r.rain=ui.Effects.Storm;r.satisfactionStorm=sim.Satisfaction;
            ui.Decide(Response.Mobilize);r.roadResponse=sim.SurfaceMultiplier;r.reliefCost=sim.Era.Relief;
            ui.Export();deadline=Now+15;
            while(ui.Poster==null&&Now<deadline)yield return null;
            if(ui.Poster==null)throw new IOException("Poster");
            r.poster=ui.Poster;var bytes=File.ReadAllBytes(r.poster);r.bytes=bytes.Length;
            using(var hash=System.Security.Cryptography.SHA256.Create())
                r.posterSha256=BitConverter.ToString(hash.ComputeHash(bytes)).Replace("-","");
            int Dimension(int i)=>bytes[i]<<24|bytes[i+1]<<16|bytes[i+2]<<8|bytes[i+3];
            r.posterWidth=Dimension(16);r.posterHeight=Dimension(20);
            var copy=Path.Combine(dir,"06-yearbook-poster.png");
            File.Copy(r.poster,copy,true);r.identicalPng=bytes.SequenceEqual(File.ReadAllBytes(copy));
            var snapshot=sim.FreezeShenzhen()();
            var reload=Simulation.Load(snapshot,g.Opening);
            r.stormSaveIdentical=reload.Era.Event==Incident.Typhoon&&reload.Era.Choice==Response.Mobilize&&
                reload.Audit()==0&&reload.FreezeShenzhen()()==snapshot;
            g.Speed(8);deadline=Now+30;
            while(sim.Era.Event==Incident.Typhoon&&Now<deadline)
            {
                r.maxElevatedKmhDuring=Math.Max(r.maxElevatedKmhDuring,MaxSpeed());
                yield return null;
            }
            r.stormBoarded=sim.Previous.Boarded;r.stormShare=sim.Previous.Share;
            r.commendations=sim.Era.Commendations;r.reward=sim.Era.Rewards;
            r.seconds=sim.Seconds;r.satisfactionEnd=sim.Satisfaction;
            if(File.Exists(LocalCity.FileName("verification")))
            {
                var old=LocalCity.Read("verification",g.Opening).Sim;
                r.legacySlotPresent=old.Era.Mode==PlayMode.Classic;
                if(r.legacySlotPresent)
                {
                    r.legacyLines=old.LineCount;
                    var ledger=old.Accounts;var counts=old.Counts;
                    old.StartEra(PlayMode.Campaign);
                    r.legacyUpgraded=old.Accounts.Equals(ledger)&&counts.Equals(old.Counts)&&old.Audit()==0;
                    old.SetSpeed(1);old.Advance(TimeSpan.FromSeconds(2));
                    r.legacyUpgraded&=old.Audit()==0&&old.LineCount==r.legacyLines;
                }
            }
            r.conservationError=sim.Audit();r.consoleErrors=view.Errors;
            r.passed=r.stormSaveIdentical&&(!r.legacySlotPresent||r.legacyUpgraded)&&
                r.consoleErrors==0&&r.conservationError==0&&r.chapter==1&&r.delivered>0&&r.chapterPassengers>=500&&
                r.grant>0&&r.bonus>0&&r.lines==2&&r.paused&&r.archivePaths>0&&r.rain>.99&&r.roadStorm==1.5&&
                r.roadResponse<r.roadStorm&&r.maxElevatedKmhBefore>45&&r.maxElevatedKmhDuring>0&&r.maxElevatedKmhDuring<=45.001&&
                r.commendations>0&&r.stormBoarded>0&&r.identicalPng&&r.posterWidth==1200&&r.posterHeight==1680;
            File.WriteAllText(Path.Combine(docs,"m5-verification.json"),JsonUtility.ToJson(r,true));
            Debug.Log("M5 verified="+r.passed);Application.Quit(r.passed?0:1);
        }
    }
}

