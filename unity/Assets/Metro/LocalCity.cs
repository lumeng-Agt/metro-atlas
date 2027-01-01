using System;
using System.IO;
using System.IO.Compression;
using System.Text;
using System.Threading.Tasks;
using MetroCore;
using UnityEngine;

namespace Shenzhen
{
    internal sealed class LocalCity
    {
        [Serializable] public sealed class Appearance
        {
            public int version=1;
            public int[] stops;
            public Vector3[] sites;
            public Color[] colors;
            public Vector3 focus;
            public float yaw,height,pitch;
            public bool night,xray,history,muted;
        }
        public static LocalCity Pending;
        public Appearance Style;
        public Simulation Sim;
        public string Raw;
        static Task last=Task.CompletedTask;
        public static string Folder
        {
            get
            {
                var app=new DirectoryInfo(Application.dataPath).Parent;
                if(Application.isEditor)return Path.Combine(app.Parent.FullName,"saves");
                if(app.Name=="Windows"&&app.Parent?.Name=="build"&&File.Exists(Path.Combine(app.Parent.Parent.FullName,"MetroShenzhen.sln")))
                    return Path.Combine(app.Parent.Parent.FullName,"saves");
                return Path.Combine(app.FullName,"saves");
            }
        }
        public static string FileName(string slot)=>Path.Combine(Folder,slot+".metro");
        public static void Wait()=>last.GetAwaiter().GetResult();
        public static bool Busy=>!last.IsCompleted;
        public static bool Failed=>last.IsFaulted;

        public static Appearance Capture(MetroGame game)
        {
            var view=game.View;var orbit=view.Orbit;
            var a=new Appearance{focus=orbit.Focus,yaw=orbit.Yaw,height=orbit.Height,pitch=orbit.Pitch,
                night=view.Night,history=view.History,xray=view.Xray,muted=game.Audio.Muted,
                colors=new Color[game.Lines.Count],sites=new Vector3[game.Projects.Count],stops=new int[game.Projects.Count]};
            for(int i=0;i<a.colors.Length;i++)a.colors[i]=game.Lines[i].Color;
            for(int i=0;i<a.stops.Length;i++){a.stops[i]=game.Projects[i].Station;a.sites[i]=game.Projects[i].Position;}
            return a;
        }

        public static Task Write(MetroGame game,string slot)
        {
            string header=JsonUtility.ToJson(Capture(game)),path=FileName(slot);
            var snapshot=game.Sim.FreezeCity();
            var preceding=last;
            return last=Task.Run(async ()=>{
                try{await preceding.ConfigureAwait(false);}catch(Exception){ /* Allow a subsequent retry. */ }
                Directory.CreateDirectory(Path.GetDirectoryName(path));
                string tmp=path+".tmp";
                using(var file=File.Create(tmp))
                using(var zip=new GZipStream(file,System.IO.Compression.CompressionLevel.Fastest))
                using(var writer=new StreamWriter(zip,new UTF8Encoding(false)))
                {
                    writer.WriteLine(header);
                    writer.Write(snapshot());
                }
                if(File.Exists(path))File.Replace(tmp,path,null);
                else File.Move(tmp,path);
            });
        }
        public static LocalCity Read(string slot,ShenzhenOpening opening)
        {
            Wait();
            using var file=File.OpenRead(FileName(slot));
            using var zip=new GZipStream(file,CompressionMode.Decompress);
            using var reader=new StreamReader(zip,Encoding.UTF8);
            var a=JsonUtility.FromJson<Appearance>(reader.ReadLine());
            var json=reader.ReadToEnd();
            var sim=Simulation.Load(json,opening);
            if(a.version!=1||a.stops.Length!=a.sites.Length||a.colors.Length!=sim.LineCount||
                sim.Current.Month<1||sim.Audit()!=0)throw new InvalidDataException();
            foreach(int i in a.stops)if(sim.Station(i).Tod==Development.None)throw new InvalidDataException();
            return new LocalCity{Style=a,Sim=sim,Raw=json};
        }
    }
}
