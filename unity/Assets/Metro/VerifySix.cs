using System;
using System.IO;
using System.Collections;
using System.Collections.Generic;
using MetroCore;
using UnityEngine;
using UnityEngine.Profiling;
using UnityEngine.UIElements;

namespace Shenzhen
{
    internal static class VerifySix
    {
        [Serializable] sealed class Sample
        {
            public string name;
            public int buildings,tiles,samples,frames,maxSteps;
            public double fps,allocatedMiB,p95Ms,elapsed;
            public long simulatedSeconds;
        }
        [Serializable] sealed class Report
        {
            public string engine=Application.unityVersion,gpu=SystemInfo.graphicsDeviceName,city,stock,method,poster;
            public int width=Screen.width,height=Screen.height,capacity,interval,shortFleet,consoleErrors;
            public int posterBytes,posterWidth,posterHeight;
            public bool standardClean,hotSwitch,passageVisible,saveIdentical,passed;
            public long reversals,shortBoardings,conservationError,firstBoardings;
            public int stepBudget=12,simulationSpeed;
            public long controlWaiting,withShortWaiting,controlBoardings,withShortBoardings;
            public bool legacyM4Read;
            public double maxKmh,passageMetres,passageCost,actualInterval,centralInterval,peakSampledMiB;
            public List<Sample> shots=new();
            public List<Sample> quality=new();
        }
        static double Now=>Time.realtimeSinceStartupAsDouble;
        public static IEnumerator Run(CityView v)
        {
            var args=Environment.GetCommandLineArgs();int arg=Array.IndexOf(args,"-metroM6");
            var docs=arg+1<args.Length&&!args[arg+1].StartsWith("-")?args[arg+1]:Path.Combine(LocalCity.Folder,"../docs");
            var dir=Path.Combine(docs,"screenshots","m6");Directory.CreateDirectory(dir);
            var g=v.Game;var sim=g.Sim;var hud=g.Hud;var ui=v.Campaign;var root=v.UI.Root;
            var r=new Report{city=v.Profile.Name};
            void Require(bool success,string reason){if(!success)throw new InvalidOperationException(reason);}
            IEnumerator Capture(string name,bool quality=false)
            {
                double start=Now;
                do yield return null;while(Now-start<1.2||v.Tiles.Waiting>0&&Now-start<10);
                var sample=new Sample{name=name,frames=quality?360:180};
                var ms=new double[sample.frames];
                long clock=sim.Seconds,prior=clock;
                double last=start=Now;
                for(int i=0;i<ms.Length;i++)
                {
                    yield return null;
                    double current=Now;ms[i]=(current-last)*1000;last=current;
                    sample.maxSteps=Math.Max(sample.maxSteps,(int)(sim.Seconds-prior));prior=sim.Seconds;
                }
                Array.Sort(ms);sample.elapsed=last-start;
                sample.simulatedSeconds=sim.Seconds-clock;
                sample.p95Ms=ms[(int)(ms.Length*.95)-1];sample.fps=ms.Length/sample.elapsed;
                sample.buildings=v.Tiles.Visible;sample.tiles=v.Tiles.Loaded;sample.samples=v.Samples;
                sample.allocatedMiB=Profiler.GetTotalAllocatedMemoryLong()/1048576d;
                r.peakSampledMiB=Math.Max(r.peakSampledMiB,sample.allocatedMiB);
                (quality?r.quality:r.shots).Add(sample);
                Debug.Log("M6 "+JsonUtility.ToJson(sample));
                if(quality)yield break;
                yield return new WaitForEndOfFrame();
                var tex=ScreenCapture.CaptureScreenshotAsTexture();
                File.WriteAllBytes(Path.Combine(dir,name+".png"),tex.EncodeToPNG());
                UnityEngine.Object.Destroy(tex);yield return null;
            }
            void Drop(int i)
            {
                g.Hover(g.Opening.Areas[i].Centre);Require(g.Drop(),"Stop "+i);
            }
            ui.Start(MetroCore.PlayMode.Sandbox);v.Orbit.Set(210,-450,1780,-18,39);
            yield return Capture("01-standard-clean");
            bool Hidden(string id)=>root.Q(id).resolvedStyle.display==DisplayStyle.None;
            r.standardClean=!hud.Expert&&Hidden("precision")&&Hidden("design")&&Hidden("s5")&&Hidden("linkPanel");
            hud.ExpertMode(true);g.Build(true);hud.Design(3,2);
            v.Orbit.Set(2300,-270,4760,0,56);
            for(int i=11;i>=6;i--)Drop(i);
            g.Hover(g.Opening.Areas[5].Centre);
            yield return Capture("02-expert-build");
            for(int i=5;i>=0;i--)Drop(i);
            g.Open();Require(sim.LineCount==1,"Main line");
            g.Select(0);hud.SetInterval(300);
            var comparison=sim.FreezeCity()();
            Require(hud.Turn(3,9),"Shuttle");
            var line=sim.Route(0);
            r.interval=line.RequestedInterval;r.actualInterval=line.Headway;r.centralInterval=line.EffectiveInterval(3,9);
            r.shortFleet=line.ShortFleet;r.capacity=line.Capacity;r.stock=line.Stock.ToString();r.method=sim.Track(0).Method.ToString();
            g.Speed(16);v.Orbit.Set(950,-370,2180,-14,43);
            double timeout=Now+26;long before=sim.Seconds;
            while(sim.Seconds-before<1650&&Now<timeout)
            {
                foreach(var train in g.Trains)r.maxKmh=Math.Max(r.maxKmh,train.Speed*3.6);
                yield return null;
            }
            yield return Capture("03-expert-shortturn");
            r.simulationSpeed=sim.Speed;
            r.shortBoardings=sim.ShortBoardings;r.reversals=sim.ShortReversals;
            g.Speed(1);g.Build(true);hud.Design(1,1);Drop(12);
            var p=sim.Station(6).Position;
            for(int j=0;j<24;j++)
            {
                double a=Math.PI*.5+(j%2==0?1:-1)*j*.13;
                g.Hover(p+new Point(Math.Cos(a)*345,Math.Sin(a)*345));
                double dist=(p-g.Target.Position).Length;
                if(dist<245||dist>440||g.Shared)continue;
                if(g.Drop())break;
            }
            Require(g.Draft.Count==2,"Offset stop");Drop(13);g.Open();
            int stop=sim.Route(1).First+1;
            var q=sim.Station(stop).Position;
            r.passageMetres=(p-q).Length;r.passageCost=sim.PassageCost(6,stop);
            g.Select(1,stop);Require(hud.Stitch(),"Stitch");v.Xray=true;
            v.Orbit.Set((float)(p.X+q.X)/2+110,(float)(p.Z+q.Z)/2,545,37,45);
            yield return Capture("04-transfer-stitch-xray");
            r.passageVisible=GameObject.Find("付费换乘通道")!=null&&v.xray==1&&sim.PassageCost(6,stop)==0;
            g.Select(-1);v.Xray=false;long switchAt=sim.Seconds;
            hud.ExpertMode(false);
            v.Orbit.Set(565,-360,2120,-24,40);
            root.Q("settings").style.display=DisplayStyle.Flex;
            for(int j=0;j<3;j++)
            {
                hud.SetQuality(j);yield return Capture(new[]{"流畅","均衡","精致"}[j],true);
            }
            r.hotSwitch=!hud.Expert&&sim.Seconds>switchAt&&sim.Route(0).HasShort;
            yield return Capture("05-quality-presets");
            ui.Export();timeout=Now+12;
            while(ui.Poster==null&&Now<timeout)yield return null;
            Require(ui.Poster!=null,"Yearbook");
            r.poster=ui.Poster;
            var bytes=File.ReadAllBytes(ui.Poster);
            int Size(int i)=>bytes[i]<<24|bytes[i+1]<<16|bytes[i+2]<<8|bytes[i+3];
            r.posterWidth=Size(16);r.posterHeight=Size(20);r.posterBytes=bytes.Length;
            File.Copy(ui.Poster,Path.Combine(dir,"06-yearbook-final.png"),true);
            var state=sim.FreezeShenzhen()();
            var clone=Simulation.Load(state,g.Opening);
            r.saveIdentical=state==clone.FreezeShenzhen()()&&clone.Audit()==0;
            // Same demand, clock and network. Only the inner service differs.
            var full=Simulation.Load(comparison,g.Opening);
            var inner=Simulation.Load(comparison,g.Opening);
            Require(inner.ShortTurn(0,3,9),"Paired service");
            full.SetSpeed(1);inner.SetSpeed(1);
            for(int j=0;j<1800;j++)
            {
                var step=TimeSpan.FromTicks(TimeSpan.TicksPerSecond/Business.Rate);
                full.Advance(step);inner.Advance(step);
                r.controlWaiting+=full.Counts.Waiting;r.withShortWaiting+=inner.Counts.Waiting;
            }
            r.controlBoardings=full.TodayPassengers;r.withShortBoardings=inner.TodayPassengers;
            Require(full.Audit()==0&&inner.Audit()==0,"Control conservation");
            if(File.Exists(LocalCity.FileName("verification")))
            {
                var old=LocalCity.Read("verification",g.Opening).Sim;
                if(old.Era.Mode==MetroCore.PlayMode.Classic)old.StartEra(MetroCore.PlayMode.Campaign);
                old.SetSpeed(1);old.Advance(TimeSpan.FromSeconds(1));
                r.legacyM4Read=old.Audit()==0;
            }
            r.firstBoardings=sim.TodayPassengers;r.conservationError=sim.Audit();r.consoleErrors=v.Errors;
            r.passed=r.standardClean&&r.hotSwitch&&r.passageVisible&&r.saveIdentical&&r.shortBoardings>0&&r.reversals>0&&
                r.passageCost>0&&r.method=="Elevated"&&r.stock=="Express"&&r.maxKmh>80&&r.shots[2].maxSteps<=12&&
                r.shots[2].simulatedSeconds>0&&r.quality[0].buildings<r.quality[2].buildings&&r.posterWidth==1200&&
                r.posterHeight==1680&&r.consoleErrors==0&&r.conservationError==0;
            File.WriteAllText(Path.Combine(docs,"m6-runtime.json"),JsonUtility.ToJson(r,true));
            Debug.Log("M6 verified="+r.passed);Application.Quit(r.passed?0:1);
        }
    }
}
