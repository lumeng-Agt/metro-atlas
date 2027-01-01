using System;
using System.IO;
using System.Linq;
using MetroCore;
using UnityEditor;
using UnityEngine;

public sealed class CityCenter : EditorWindow
{
    [Serializable] sealed class Metadata
    {
        public int buildings=0,buildingTiles=0,segments=0,roads=0;
        public Origin projection=null;
    }
    [Serializable] sealed class Origin{public double lon=0,lat=0;}
    static string Root=>Path.GetFullPath(Path.Combine(Application.dataPath,"../.."));
    static string PackageDir=>Path.Combine(Application.streamingAssetsPath,"Shenzhen");
    static Metadata Meta()=>JsonUtility.FromJson<Metadata>(File.ReadAllText(Path.Combine(PackageDir,"world_meta.json")));
    string status;
    MessageType severity;
    CityProfile profile;
    Metadata meta;
    [MenuItem("Metro/城市数据中心")]
    static void Open()=>GetWindow<CityCenter>("城市数据中心");
    void OnEnable()=>Run(()=>{profile=CityProfile.Load(PackageDir);meta=Meta();});
    void Run(Action task)
    {
        try{task();status="检查完成";severity=MessageType.Info;}
        catch(Exception e){status=e.Message;severity=MessageType.Error;}
    }
    void OnGUI()
    {
        GUILayout.Space(12);
        if(profile!=null&&meta!=null)
        {
            GUILayout.Label(profile.Name+"  /  "+profile.Id,EditorStyles.boldLabel);
            EditorGUILayout.LabelField("投影原点",$"{profile.Lon}  /  {profile.Lat}");
            EditorGUILayout.LabelField("建筑及分块",$"{meta.buildings:N0} 栋   {meta.buildingTiles:N0} 块");
            EditorGUILayout.LabelField("道路及区段",$"{meta.roads:N0} 条   {meta.segments:N0} 段");
            EditorGUILayout.LabelField("需求锚点 / 目标片区 / 章节",$"{profile.Areas.Length} / {profile.Places.Length} / {profile.Chapters.Length}");
        }
        EditorGUILayout.HelpBox(status??PackageDir,severity);
        using(new EditorGUI.DisabledScope(EditorApplication.isPlayingOrWillChangePlaymode||EditorApplication.isCompiling))
        {
            if(GUILayout.Button("检查城市数据完整性"))Run(ValidateData);
            if(GUILayout.Button("同步离线包与模拟核心"))Run(Sync);
            if(GUILayout.Button("执行 Windows 构建检查"))Run(Check);
        }
    }
    static void Sync()
    {
        var info=new System.Diagnostics.ProcessStartInfo("powershell.exe",
            "-NoProfile -NonInteractive -ExecutionPolicy Bypass -File \""+Path.Combine(Root,"tools/Sync-Metro.ps1")+"\"")
            {UseShellExecute=false,CreateNoWindow=true,WorkingDirectory=Root};
        using var p=System.Diagnostics.Process.Start(info);
        p.WaitForExit();if(p.ExitCode!=0)throw new IOException("同步失败");
        AssetDatabase.Refresh();ValidateData();
        var window=GetWindow<CityCenter>();
        window.profile=CityProfile.Load(PackageDir);window.meta=Meta();
    }
    static void ValidateData()
    {
        var profile=CityProfile.Load(PackageDir);var meta=Meta();
        if(meta.projection.lon!=profile.Lon||meta.projection.lat!=profile.Lat)throw new InvalidDataException("投影原点不一致");
        var files=Directory.GetFiles(Path.Combine(PackageDir,"buildings"),"*.bin");
        if(files.Length!=meta.buildingTiles)throw new InvalidDataException("分块数量不符");
        int buildings=0;
        foreach(var path in files)
        {
            using var reader=new BinaryReader(File.OpenRead(path));
            buildings+=Package.Open(reader,PackageKind.Buildings).Single().Count;
        }
        if(buildings!=meta.buildings)throw new InvalidDataException("建筑数量不符");
        var city=new CityOpening(PackageDir);
        if(city.City.Buildings.Length!=buildings)throw new InvalidDataException("建筑解析失败");
        var text=File.ReadAllText(Path.Combine(PackageDir,profile.History));
        if(!text.Contains("\"records\"")||!text.Contains("\"routes\""))throw new InvalidDataException("历史包缺少线网");
        Debug.Log($"Metro package: {profile.Id} buildings={buildings} tiles={files.Length} OD={city.Matrix.Length}");
    }
    public static void Check()
    {
        ValidateData();
        if(!File.Exists("Assets/Scenes/Shenzhen.scene")||!BuildPipeline.IsBuildTargetSupported(BuildTargetGroup.Standalone,BuildTarget.StandaloneWindows64))
            throw new InvalidOperationException("缺少主场景或 Windows 构建模块");
        foreach(var path in Directory.GetFiles(Path.Combine(Root,"src/MetroCore"),"*.cs"))
            if(!File.ReadAllBytes(path).SequenceEqual(File.ReadAllBytes(Path.Combine(Application.dataPath,"MetroCore",Path.GetFileName(path)))))
                throw new InvalidDataException("请同步 "+Path.GetFileName(path));
        foreach(var path in Directory.GetFiles(Path.Combine(Root,"data/compiled"),"*",SearchOption.AllDirectories))
        {
            string relative=Path.GetRelativePath(Path.Combine(Root,"data/compiled"),path);
            if(!File.ReadAllBytes(path).SequenceEqual(File.ReadAllBytes(Path.Combine(PackageDir,relative))))
                throw new InvalidDataException("离线包不同步 "+relative);
        }
    }
}
