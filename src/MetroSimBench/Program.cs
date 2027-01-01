using System.Diagnostics;
using System.Text.Json;
using System.Text.Encodings.Web;
using MetroCore;

var root = Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "../../../../../"));
var directory = Path.Combine(root, "data/compiled");
var watch = Stopwatch.StartNew();
var city = City.Load(directory);
var survey = new Survey(directory, city);
var options = new JsonSerializerOptions
{
    IncludeFields = true,
    WriteIndented = true,
    IgnoreReadOnlyProperties = false,
    Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
    PropertyNamingPolicy = JsonNamingPolicy.CamelCase
};
using var history = JsonDocument.Parse(File.ReadAllBytes(Path.Combine(directory, "history_shenzhen.json")));
double loadMs = watch.Elapsed.TotalMilliseconds;
const uint seed = 19982026;
using var process = Process.GetCurrentProcess();

Stop[] Stops(JsonElement line) => line.GetProperty("stops").EnumerateArray().Select(station =>
{
    var p = station.GetProperty("position");
    return new Stop
    {
        Name = station.GetProperty("name").GetString()!,
        Position = new Point(p.GetProperty("X").GetDouble(), p.GetProperty("Z").GetDouble())
    };
}).ToArray();

Network Build(bool first)
{
    var builder = new NetworkBuilder();
    var source = history.RootElement.GetProperty(first ? "records" : "routes");
    foreach (var route in source.EnumerateArray())
    {
        string name = route.GetProperty("name").GetString()!;
        if (first && (route.GetProperty("date").GetString() != "2004-12-28" ||
            route.GetProperty("status").GetString() != "operated")) continue;
        var stops = Stops(route);
        if (first && stops[0].Name == "福民") Array.Reverse(stops);
        if (name == "2号线" || name == "8号线")
        {
            int junction = Array.FindIndex(stops, p => p.Name == "莲塘");
            if (junction < 0) throw new InvalidDataException(name);
            stops = stops[..(junction + 1)];
        }
        for (int i = 0; i < stops.Length; i++)
        {
            stops[i].AgeDays = first ? 0 : 365 * 4;
            stops[i].Tod = i % 5 == 0 ? Development.Hub : Development.Shops;
        }
        builder.AddLine(name, stops, headway: first ? 360 : 240, survey: survey.At);
    }
    var net = builder.Build();
    if (net.Lines.Length != (first ? 2 : 17)) throw new InvalidDataException("Incomplete routes");
    return net;
}

object Run(bool first)
{
    int year = first ? 1998 : 2026;
    var setup = Stopwatch.StartNew();
    var net = Build(first);
    int commuters = first ? 60000 : 410000;
    var od = Demand.Generate(city.Zones, year, first ? 3600 : 8000, commuters, seed);
    var sim = new Simulation(net, city, od, seed) { Profile = true };
    double setupMs = setup.Elapsed.TotalMilliseconds;
    Console.WriteLine($"{year} setup {setupMs:F1} ms / {net.Lines.Length} lines / {net.Stops.Length} stops");
    var times = new double[1080];
    var memory = new long[times.Length];
    var counts = new Totals[times.Length + 1];
    long maxError = 0;
    for (int i = 0; i < times.Length; i++)
    {
        long start = Stopwatch.GetTimestamp();
        sim.Advance(TimeSpan.FromMinutes(1));
        times[i] = Stopwatch.GetElapsedTime(start).TotalMilliseconds;
        counts[i + 1] = sim.Counts;
        maxError = Math.Max(maxError, Math.Abs(sim.Audit()));
        process.Refresh();
        memory[i] = process.WorkingSet64;
    }
    if (maxError != 0) throw new InvalidDataException("Failed conservation");
    double Milliseconds(long ticks) => ticks * 1000d / Stopwatch.Frequency;
    object Window(int begin, int end)
    {
        var ms = times[begin..end]; Array.Sort(ms);
        var a = counts[begin]; var b = counts[end];
        long generated = b.Generated - a.Generated, ground = b.Ground - a.Ground;
        long Active(Totals c) => c.Waiting + c.Riding + c.Transferring + c.Walking;
        return new
        {
            minutes = end - begin,
            msPerMinute = ms.Average(),
            p95Ms = ms[(int)Math.Ceiling(ms.Length * .95) - 1],
            totalMs = ms.Sum(),
            peakWorkingSetMiB = memory[begin..end].Max() / 1048576d,
            generated,
            ground,
            railShare = (generated - ground) / (double)Math.Max(1, generated),
            passengers = b.FirstBoardings - a.FirstBoardings,
            boardings = b.Boardings - a.Boardings,
            delivered = b.Delivered - a.Delivered,
            leftBehind = b.LeftBehind - a.LeftBehind,
            startActive = Active(a),
            endActive = Active(b),
            conservationError = generated - ground - (b.Delivered - a.Delivered) - Active(b) + Active(a)
        };
    }
    var report = new
    {
        year,
        lines = net.Lines.Length,
        platforms = net.Stops.Length,
        passages = net.Passages.Length / 2,
        trains = net.Lines.Sum(l => l.Fleet),
        odPairs = od.Length,
        baseCommuters = commuters,
        setupMs,
        peak0700To0900 = Window(60, 180),
        day0600To2400 = Window(0, 1080),
        processPeakMiB = process.PeakWorkingSet64 / 1048576d,
        stagesMs = new
        {
            urbanAndDemand = Milliseconds(sim.DemandTicks),
            walking = Milliseconds(sim.WalkTicks),
            trains = Milliseconds(sim.TrainTicks),
            economy = Milliseconds(sim.LedgerTicks)
        },
        maxAuditError = maxError,
        finalCounts = sim.Counts,
        accounts = sim.Accounts
    };
    Console.WriteLine(JsonSerializer.Serialize(report, options));
    return report;
}

var result = new
{
    version = 1,
    seed,
    runtime = Environment.Version.ToString(),
    cpuThreads = Environment.ProcessorCount,
    loadMs,
    scenarioA = Run(true),
    scenarioB = Run(false)
};
Directory.CreateDirectory(Path.Combine(root, "docs"));
File.WriteAllBytes(Path.Combine(root, "docs/m1-benchmark.json"), JsonSerializer.SerializeToUtf8Bytes(result, options));

