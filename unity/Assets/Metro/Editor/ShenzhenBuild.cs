using System;
using System.IO;
using UnityEditor;
using UnityEditor.Build.Reporting;
using UnityEngine;
using UnityEngine.UIElements;

public static class ShenzhenBuild
{
    const string Folder="Assets/Metro/Resources/";
    [InitializeOnLoadMethod]
    static void OnLoad()=>EditorApplication.delayCall+=EnsurePanel;

    static void EnsurePanel()
    {
        var theme=AssetDatabase.LoadAssetAtPath<ThemeStyleSheet>(Folder+"MetroTheme.tss");
        if(!theme || AssetDatabase.LoadAssetAtPath<PanelSettings>(Folder+"MetroPanel.asset"))return;
        var panel=ScriptableObject.CreateInstance<PanelSettings>();
        panel.themeStyleSheet=theme;
        AssetDatabase.CreateAsset(panel,Folder+"MetroPanel.asset");
        AssetDatabase.SaveAssets();
    }

    [MenuItem("Metro/Build verification player")]
    public static void Player()=>Build(true);

    [MenuItem("Metro/Build Windows player")]
    public static void Release()=>Build(false);

    public static void Native()=>Publish(ScriptingImplementation.IL2CPP);
    public static void Managed()=>Publish(ScriptingImplementation.Mono2x);
    static void Publish(ScriptingImplementation backend)
    {
        CityCenter.Check();
        PlayerSettings.SetScriptingBackend(UnityEditor.Build.NamedBuildTarget.Standalone,backend);
        Debug.Log("Metro backend: "+backend);
        Build(false,backend==ScriptingImplementation.IL2CPP?"Native":"Managed");
    }
    public static void Both()
    {
        Player();
        Release();
    }

    static void Build(bool profile,string stage=null)
    {
        EnsurePanel();
        const string scene="Assets/Scenes/Shenzhen.scene";
        string root=Path.GetFullPath(Path.Combine(Application.dataPath,stage!=null?"../../.m2-run/"+stage:profile?"../../.m2-run/Player":"../../build/Windows"));
        Directory.CreateDirectory(root);
        PlayerSettings.defaultScreenWidth=1920;
        PlayerSettings.defaultScreenHeight=1080;
        PlayerSettings.fullScreenMode=FullScreenMode.Windowed;
        PlayerSettings.runInBackground=true;
        var report=BuildPipeline.BuildPlayer(new BuildPlayerOptions {
            scenes=new[]{scene},target=BuildTarget.StandaloneWindows64,
            locationPathName=Path.Combine(root,"Metro.exe"),options=profile?BuildOptions.Development:BuildOptions.None
        });
        Debug.Log("Metro build: "+report.summary.result+" errors="+report.summary.totalErrors);
        if(report.summary.result!=BuildResult.Succeeded || report.summary.totalErrors!=0)
            throw new Exception("Player build failed");
    }
}
