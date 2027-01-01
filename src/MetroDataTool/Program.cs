using System.Diagnostics;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Text.Encodings.Web;
using MetroCore;
using J = System.Text.Json.JsonElement;

const string source = @"D:\gam1\shenzhen-subway-builder\public\data";
string output = Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "../../../../../data/compiled"));
var Geo=CityProfile.Load(output).Projection;
string chunks = Path.Combine(output, "buildings");
Directory.CreateDirectory(chunks);
var clock = Stopwatch.StartNew();
var options = new JsonSerializerOptions { Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping };
static object Metres(Point p) => new { p.X, p.Z };
double west = double.MaxValue, south = west, east = double.MinValue, north = east;

JsonDocument Read(string name) => JsonDocument.Parse(File.ReadAllBytes(Path.Combine(source, name + ".json")));
void Log(string file) => Console.WriteLine($"{file} {new FileInfo(Path.Combine(output, file)).Length:N0} B  t={clock.Elapsed.TotalSeconds:F3}s");
void Json(string file, object value)
{
    var bytes = JsonSerializer.SerializeToUtf8Bytes(value, options);
    using var check = JsonDocument.Parse(bytes);
    var root = check.RootElement;
    if (root.GetProperty("version").GetInt32() != 1) throw new InvalidDataException(file);
    if (file == "world_meta.json")
        _ = root.GetProperty("projection").GetProperty("lon").GetDouble();
    else
        foreach (string group in new[] { "routes", "records" })
            foreach (var line in root.GetProperty(group).EnumerateArray())
                foreach (var stop in line.GetProperty("stops").EnumerateArray())
                {
                    var point = stop.GetProperty("position");
                    _ = point.GetProperty("X").GetDouble();
                    _ = point.GetProperty("Z").GetDouble();
                }
    File.WriteAllBytes(Path.Combine(output, file), bytes);
    Log(file);
}
Point Vertex(J p)
{
    Point v = Geo.Project(p[0].GetDouble(), p[1].GetDouble());
    west = Math.Min(west, v.X); south = Math.Min(south, v.Z);
    east = Math.Max(east, v.X); north = Math.Max(north, v.Z);
    return v;
}
Point[] PathPoints(J path) => path.EnumerateArray().Select(Vertex).ToArray();
static string Str(J o, string k) => o.TryGetProperty(k, out J p) ? p.GetString() ?? "" : "";
static void WritePoint(BinaryWriter w, Point p)
{
    w.Write((float)p.X); w.Write((float)p.Z);
}
static void Rings(BinaryWriter w, Point[][] rings)
{
    w.Write(rings.Length);
    foreach (var ring in rings)
    {
        w.Write(ring.Length);
        foreach (var p in ring) WritePoint(w, p);
    }
}
void Pack(string file, PackageKind kind, List<Group> groups)
{
    using (var w = new BinaryWriter(File.Create(Path.Combine(output, file)), Encoding.UTF8))
    {
        w.Write(Package.Magic); w.Write(Package.Version); w.Write((ushort)kind); w.Write(groups.Count);
        int offset = 12 + 16 * groups.Count;
        foreach (var g in groups)
        {
            w.Write(g.Key); w.Write(g.Count); w.Write(offset); w.Write((int)g.Data.Length);
            offset = checked(offset + (int)g.Data.Length);
        }
        foreach (var g in groups) { g.Data.WriteTo(w.BaseStream); g.Data.Dispose(); }
    }
    Log(file);
}

var terrainKinds = new[] { "land", "water_area", "water_line", "park", "hill" };
var roadKinds = new[] { "road_major", "road_primary", "road_secondary", "road_local" };
var terrainCounts = new SortedDictionary<string, int>(StringComparer.Ordinal);
using var engineering = Read("engineering");
var hills = engineering.RootElement.GetProperty("hills").EnumerateArray().Select(h => new
{
    name = Str(h, "name"),
    centre = Metres(Geo.Project(h.GetProperty("x").GetDouble(), h.GetProperty("y").GetDouble()))
}).ToArray();
using (var doc = Read("geography"))
{
    var terrain = terrainKinds.Select((_, i) => new Group(i)).ToList();
    foreach (var f in doc.RootElement.GetProperty("features").EnumerateArray())
    {
        var props = f.GetProperty("properties");
        string k = Str(props, "kind");
        var group = terrain[Array.IndexOf(terrainKinds, k)];
        group.Count++;
        var w = group.Writer;
        w.Write(Str(props, "name"));
        w.Write(props.TryGetProperty("elevation", out var e) ? e.GetSingle() : 0f);
        var c = f.GetProperty("geometry").GetProperty("coordinates");
        Rings(w, k == "water_line" ? new[] { PathPoints(c) } : c.EnumerateArray().Select(PathPoints).ToArray());
    }
    foreach (var g in terrain) terrainCounts[terrainKinds[g.Key]] = g.Count;
    Pack("terrain_water.bin", PackageKind.Terrain, terrain);
}

int segments = 0, roads = 0;
var roadCounts = new SortedDictionary<string, int>(StringComparer.Ordinal);
var grid = new SortedDictionary<(int, int), List<int>>();
using (var doc = Read("roads"))
{
    var groups = roadKinds.Select((_, i) => new Group(i)).ToList();
    foreach (var f in doc.RootElement.GetProperty("features").EnumerateArray())
    {
        var props = f.GetProperty("properties");
        var g = groups[Array.IndexOf(roadKinds, Str(props, "kind"))];
        var line = PathPoints(f.GetProperty("geometry").GetProperty("coordinates"));
        var w = g.Writer;
        // Upper byte identifies the grade, low 24 bits are the ordinal in that grade.
        int id = (g.Key << 24) | g.Count++;
        w.Write(Str(props, "name")); w.Write(line.Length);
        foreach (var p in line) WritePoint(w, p);
        for (int i = 1; i < line.Length; i++)
        {
            var a = line[i - 1]; var b = line[i];
            for (int x = Math.Min(a.CellX, b.CellX); x <= Math.Max(a.CellX, b.CellX); x++)
                for (int z = Math.Min(a.CellZ, b.CellZ); z <= Math.Max(a.CellZ, b.CellZ); z++)
                {
                    if (!grid.TryGetValue((x, z), out var list)) grid[(x, z)] = list = new();
                    if (list.Count == 0 || list[^1] != id) list.Add(id);
                }
        }
        segments += line.Length - 1; roads++;
    }
    foreach (var g in groups) roadCounts[roadKinds[g.Key]] = g.Count;
    var index = new Group(100) { Count = grid.Count };
    groups.Add(index);
    foreach (var ((x, z), ids) in grid)
    {
        var w = index.Writer;
        w.Write(x); w.Write(z); w.Write(ids.Count);
        foreach (var id in ids) w.Write(id);
    }
    Pack("roads.bin", PackageKind.Roads, groups);
}

int buildings = 0;
var tiles = new SortedDictionary<(int, int), Group>();
using (var catalog = Read("building-tiles"))
    foreach (var tile in catalog.RootElement.EnumerateArray().OrderBy(t => Str(t, "key"), StringComparer.Ordinal))
    {
        string key = Str(tile, "key");
        if (!Regex.IsMatch(key, @"^\d+_\d+$")) throw new InvalidDataException(key);
        using var doc = Read("buildings/" + key);
        var features = doc.RootElement.GetProperty("features");
        if (features.GetArrayLength() != tile.GetProperty("count").GetInt32()) throw new InvalidDataException(key);
        foreach (var f in features.EnumerateArray())
        {
            var rings = f.GetProperty("geometry").GetProperty("coordinates").EnumerateArray().Select(PathPoints).ToArray();
            var ring = rings[0];
            var centre = new Point((ring.Min(p => p.X) + ring.Max(p => p.X)) * .5, (ring.Min(p => p.Z) + ring.Max(p => p.Z)) * .5);
            var cell = (centre.CellX, centre.CellZ);
            if (!tiles.TryGetValue(cell, out var g)) tiles[cell] = g = new Group(0);
            g.Count++; buildings++;
            var w = g.Writer;
            WritePoint(w, centre);
            w.Write(f.GetProperty("properties").GetProperty("height").GetSingle());
            Rings(w, rings);
        }
    }
if (buildings != engineering.RootElement.GetProperty("buildings").GetArrayLength())
    throw new InvalidDataException("Building census differs from engineering");
var files = new HashSet<string>();
foreach (var ((x, z), g) in tiles)
{
    string file = $"buildings/{x}_{z}.bin";
    files.Add(Path.GetFileName(file));
    Console.Write($"{g.Count} buildings  ");
    Pack(file, PackageKind.Buildings, new() { g });
}
foreach (string file in Directory.EnumerateFiles(chunks, "*.bin"))
    if (Regex.IsMatch(Path.GetFileName(file), @"^-?\d+_-?\d+\.bin$") && !files.Contains(Path.GetFileName(file))) File.Delete(file);

using var history = Read("history");
var h = history.RootElement;
bool InPeriod(J e) => int.Parse(Str(e, "date")[..4]) is >= 1998 and <= 2026;
var events = h.GetProperty("events").EnumerateArray().Where(InPeriod).Select(e => new
{
    id = Str(e, "id"),
    date = Str(e, "date"),
    title = Str(e, "title"),
    status = Str(e, "status"),
    opening = Str(e, "opening"),
    outcome = Str(e, "outcome"),
    source = Str(e, "source")
}).ToArray();
var records = h.GetProperty("records").EnumerateArray().Where(InPeriod).Select(r => new
{
    id = Str(r, "id"),
    eventId = Str(r, "eventId"),
    date = Str(r, "date"),
    name = Str(r, "name"),
    status = Str(r, "status"),
    color = Str(r, "color"),
    precision = Str(r, "precision"),
    stops = r.GetProperty("stations").EnumerateArray().Select(s => new
    {
        id = Str(s, "id"),
        name = Str(s, "name"),
        position = Metres(Vertex(s.GetProperty("position")))
    }).ToArray()
}).ToArray();
var routes = h.GetProperty("baseline").GetProperty("routes").EnumerateArray().Select(r => new
{
    id = Str(r, "mapRouteId"),
    name = Str(r, "name"),
    stops = r.GetProperty("cutoffStationIds").EnumerateArray().Select(i =>
    {
        var station = h.GetProperty("stations").GetProperty(i.GetString()!);
        var ll = station.GetProperty("latlng");
        return new { id = i.GetString(), name = Str(station, "name"), position = Metres(Geo.Project(ll[1].GetDouble(), ll[0].GetDouble())) };
    }).ToArray()
}).ToArray();
Json("history_shenzhen.json", new { version = 1, cutoff = Str(h, "cutoff"), events, records, routes });
Json("world_meta.json", new
{
    version = 1,
    projection = new { name = "WGS84 local EN", lon = Geo.Lon, lat = Geo.Lat, units = "m", x = "east", z = "north" },
    bounds = new { west, south, east, north },
    cellMetres = 1000,
    buildingTiles = tiles.Count,
    buildings,
    roads,
    segments,
    roadCells = grid.Count,
    roadKinds,
    roadCounts,
    terrainKinds,
    terrainCounts,
    hills,
    history = new { events = events.Length, records = records.Length, routes = routes.Length, stops = routes.Sum(r => r.stops.Length) }
});
Console.WriteLine($"{buildings} buildings / {tiles.Count} tiles, {roads} roads / {segments} segments, {events.Length} events / {records.Length} phases / {routes.Length} routes, {clock.Elapsed.TotalSeconds:F3}s");

sealed class Group
{
    public int Key, Count;
    public MemoryStream Data = new();
    public BinaryWriter Writer;
    public Group(int key) { Key = key; Writer = new BinaryWriter(Data, Encoding.UTF8, true); }
}

