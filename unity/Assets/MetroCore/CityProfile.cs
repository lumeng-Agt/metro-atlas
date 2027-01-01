using System;
using System.IO;
using System.Runtime.Serialization.Json;

namespace MetroCore
{
    public sealed class MapPin
    {
        public string Name;
        public double Lon,Lat;
        public int Value;
    }
    public sealed class Anchor
    {
        public string Name;
        public double X,Z,Homes,Jobs,Radius,Port;
        public int Unlock;
        public Point Position=>new Point(X,Z);
    }
    public sealed class GoalRule
    {
        public string Kind,Text;
        public int[] Ids;
        public int Need;
    }
    public sealed class Replacement
    {
        public int Since;
        public string Prefix,OldDate;
    }
    public sealed class Chapter
    {
        public string Title,Rank;
        public int Start,End,Year,DailyYear,Lines,Stations;
        public double Grant,Bonus,Daily,Km;
        public GoalRule[] Goals;
    }
    // One instance per city. No process-wide projection or active campaign.
    public sealed class CityProfile
    {
        public string Id,Name,Latin,History;
        public double Lon,Lat,StartCash,Developed;
        public int StartMonth,Anchor,MinCell,MaxCell,LocalDemand,BaseDemand,Pairs;
        public int[] Origins;
        public string[] Corridor,PriorityRoads;
        public Point OpeningView;
        public Replacement[] HistoryReplacements;
        public bool Superseded(string name,string date,int year)
        {
            if(HistoryReplacements!=null)
                foreach(var item in HistoryReplacements)
                    if(year>=item.Since&&name.StartsWith(item.Prefix,StringComparison.Ordinal)&&date.StartsWith(item.OldDate,StringComparison.Ordinal))return true;
            return false;
        }
        public MapPin[] Destinations,Labels;
        public Anchor[] Areas,Places;
        public Chapter[] Chapters;
        public Geo Projection=>new Geo(Lon,Lat);
        public static CityProfile Load(string directory)
        {
            using var stream=File.OpenRead(Path.Combine(directory,"city_profile.json"));
            var result=(CityProfile)new DataContractJsonSerializer(typeof(CityProfile)).ReadObject(stream);
            result.Validate();
            return result;
        }
        public void Validate()
        {
            if(string.IsNullOrWhiteSpace(Id)||string.IsNullOrWhiteSpace(Name)||Math.Abs(Lat)>=90||Math.Abs(Lon)>180||
               Places==null||Anchor<0||Anchor>=Places.Length||Areas==null||Areas.Length<2||Chapters==null||
               Chapters.Length==0||Origins==null||Corridor==null||Destinations==null||Labels==null||
               StartMonth<1||StartMonth>12||Pairs<1||Developed<=0||LocalDemand<0||BaseDemand<0||
               string.IsNullOrEmpty(History)||Path.GetFileName(History)!=History)
                throw new InvalidDataException("Invalid city profile");
            foreach(int id in Origins)Check(id);
            foreach(var p in Places)if(p.Radius<=0||p.Unlock<0||p.Unlock>Chapters.Length)throw new InvalidDataException(p.Name);
            foreach(var ch in Chapters)
            {
                if(ch.Start>ch.End||ch.Goals==null||ch.Goals.Length<1||ch.Goals.Length>3)
                    throw new InvalidDataException(ch.Title);
                foreach(var goal in ch.Goals)
                {
                    if(goal.Ids==null||goal.Ids.Length==0||Array.IndexOf(new[]{"any","all","transfer","riders","tod","share","districts","mood"},goal.Kind)<0)
                        throw new InvalidDataException(goal.Text);
                    foreach(int id in goal.Ids)Check(id);
                }
            }
            void Check(int id){if(id<0||id>=Places.Length)throw new InvalidDataException("Unknown district");}
        }
    }
    public sealed partial class Simulation
    {
        public CityProfile Config=>s.ProfileData;
        public Chapter Chapter=>Config.Chapters[Era.Index];
        internal void Bind(CityProfile profile){s.CityId=profile.Id;s.ProfileData=profile;}
    }
}
