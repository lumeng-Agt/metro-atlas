using System;
using System.Collections;
using System.Collections.Generic;
using System.Threading.Tasks;
using System.IO;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;
using Unity.Profiling;

namespace Shenzhen
{
    [RequireComponent(typeof(Camera))]
    public sealed class CityView : MonoBehaviour
    {
        internal const int Base=2900,Deep=2901,Shallow=2902,Subway=2903,Earth=2910,Park=2911,Water=2912,Bank=2913,Mountain=2914,Road=2920,Shade=2930,Buildings=2940,Overlay=3000;
        readonly Dictionary<int,Material> materials=new();
        Shader shader;
        GameObject history,grid1,grid2;
        internal MetroGame Game;
        internal CampaignUI Campaign;
        bool verify5,verify6;
        internal MetroCore.CityProfile Profile;
        internal int QualityTier {get;private set;}
        internal int Samples=>rendering.msaaSampleCount;
        UniversalRenderPipelineAsset rendering,previousPipeline;
        internal void Quality(int tier)
        {
            QualityTier=Mathf.Clamp(tier,0,2);
            rendering.msaaSampleCount=1<<QualityTier;
            Cam.allowMSAA=QualityTier>0;
            Shader.SetGlobalFloat("_TreeDensity",QualityTier==0?0:QualityTier==1?.48f:1);
            Tiles?.RefreshDetail();
            if(!Verifying){PlayerPrefs.SetInt("metro.quality",QualityTier);PlayerPrefs.Save();}
        }
        readonly GameObject[] roads=new GameObject[4];
        internal Orbit Orbit;
        internal Tiles Tiles;
        internal Camera Cam;
        internal MapUI UI;
        internal bool Night,Xray,History,Ready,Verifying;
        internal int Errors;
        internal double LoadTime;
        internal float night,xray,overlay;
        internal Layers.History Lines;
        internal readonly Dictionary<string,List<Vector3>> Verges=new();
        internal ProfilerRecorder Draws;
        public void SetBuilding(int tile,int building,float heightMultiplier,float highlight)
            =>Tiles.SetBuilding(tile,building,heightMultiplier,highlight);

        internal GameObject Draw(Geometry geometry,string title,int order,float padding=0)
        {
            if(geometry.Size==0)return null;
            if(!materials.TryGetValue(order,out var mat))
            {
                mat=new Material(shader){name=title,renderQueue=order};
                if(order==Shade||order==Overlay||order==Shallow)mat.SetFloat("_Depth",0);
                if(order==Overlay)mat.SetFloat("_Test",8);
                materials[order]=mat;
            }
            var go=new GameObject(title,typeof(MeshFilter),typeof(MeshRenderer));
            go.GetComponent<MeshFilter>().sharedMesh=geometry.Commit(title,padding);
            var renderer=go.GetComponent<MeshRenderer>();
            renderer.sharedMaterial=mat;
            renderer.shadowCastingMode=ShadowCastingMode.Off;
            renderer.receiveShadows=false;
            renderer.lightProbeUsage=LightProbeUsage.Off;
            renderer.reflectionProbeUsage=ReflectionProbeUsage.Off;
            return go;
        }

        GameObject Plane(string title,int layer,float y,int type,float v)
        {
            var g=new Geometry();g.Ground(y,type,v);
            return Draw(g,title,layer);
        }
        void Error(string message,string trace,LogType type)
        {
            if(type==LogType.Error||type==LogType.Exception||type==LogType.Assert)Errors++;
        }
        void Awake()
        {
            Application.logMessageReceived+=Error;
            Application.runInBackground=true;
            verify5=Array.IndexOf(Environment.GetCommandLineArgs(),"-metroM5")>=0;
            verify6=Array.IndexOf(Environment.GetCommandLineArgs(),"-metroM6")>=0;
            Verifying=verify5||verify6||Array.IndexOf(Environment.GetCommandLineArgs(),"-metroM4")>=0;
            QualitySettings.vSyncCount=0;
            Application.targetFrameRate=Verifying?-1:120;
            Cam=GetComponent<Camera>();
            Cam.clearFlags=CameraClearFlags.SolidColor;Cam.allowHDR=false;Cam.allowMSAA=true;
            Cam.useOcclusionCulling=false;
            var extra=Cam.GetUniversalAdditionalCameraData();
            extra.renderPostProcessing=false;extra.renderShadows=false;
            previousPipeline=(UniversalRenderPipelineAsset)GraphicsSettings.currentRenderPipeline;
            rendering=Instantiate(previousPipeline);
            QualitySettings.renderPipeline=rendering;
            Quality(Verifying?2:PlayerPrefs.GetInt("metro.quality",SystemInfo.graphicsMemorySize<3500?1:2));
            Orbit=new Orbit(Cam);
            shader=Resources.Load<Shader>("Model");
            Draws=ProfilerRecorder.StartNew(ProfilerCategory.Render,"Draw Calls Count");
            Orbit.Set(-1300,-300,12500,0);
        }
        IEnumerator Start()
        {
            double start=Time.realtimeSinceStartupAsDouble;
            var dir=Path.Combine(Application.streamingAssetsPath,"Shenzhen");
            Profile=MetroCore.CityProfile.Load(dir);
            Orbit.Projection=Profile.Projection;
            var terrain=Task.Run(()=>Layers.Terrain(Path.Combine(dir,"terrain_water.bin"),Profile.Projection));
            var opening=Task.Run(()=>new MetroCore.ShenzhenOpening(dir));
            var streets=Task.Run(()=>Layers.Roads(Path.Combine(dir,"roads.bin"),Verges,Profile));
            Lines=JsonUtility.FromJson<Layers.History>(File.ReadAllText(Path.Combine(dir,Profile.History)));
            var rail=Layers.Rail(Lines);
            Tiles=new Tiles(this,Cam,Path.Combine(dir,"buildings"));
            Plane("海湾",Base,-48,1,1);
            grid1=Plane("深埋",Deep,-30,12,0);grid2=Plane("浅埋",Shallow,-15,12,1);
            history=Draw(rail,"2026 线网",Overlay,400);
            UI=new MapUI(this);
            while(!terrain.IsCompleted)yield return null;
            var surface=terrain.Result;
            Draw(surface[0],"陆地",Earth);
            Draw(surface[1],"岸线",Bank,300);
            Draw(surface[2],"公园",Park);
            Draw(surface[3],"水系",Water,200);
            Draw(surface[4],"山体",Mountain);
            while(!streets.IsCompleted)yield return null;
            for(int i=0;i<4;i++)
            {
                roads[i]=Draw(streets.Result[i],"道路 "+i,Road+i,180);
                yield return null;
            }
            while(!opening.IsCompleted)yield return null;
            var saved=LocalCity.Pending;LocalCity.Pending=null;
            if(Verifying&&Array.IndexOf(Environment.GetCommandLineArgs(),"-resumeM4")>=0)
                saved=LocalCity.Read("verification",opening.Result);
            Game=new MetroGame(this,opening.Result,saved);
            if(saved==null)Orbit.Fly((float)Profile.OpeningView.X,(float)Profile.OpeningView.Z,8600);
            if(!Verifying||verify5||verify6)Campaign=new CampaignUI(this,saved==null);
            LoadTime=(Time.realtimeSinceStartupAsDouble-start)*1000;
            Ready=true;
            if(verify6)StartCoroutine(VerifySix.Run(this));
            else if(verify5)StartCoroutine(VerifyFive.Run(this));
            else if(Verifying)StartCoroutine(Verification.Run(this,saved));
        }
        void Update()
        {
            if(Verifying && Errors>0){Application.Quit(1);return;}
            if(UI==null)return;
            if(!Verifying&&Campaign!=null&&!Campaign.Blocked)
            {
                if(Input.GetKeyDown(KeyCode.X))Xray=!Xray;
                if(Input.GetKeyDown(KeyCode.N))Night=!Night;
                if(Input.GetKeyDown(KeyCode.H))History=!History;
                bool over=UI.OverPanel()||Campaign.Over();
                Orbit.Move(over,Game!=null&&Game.Building);
                Game?.InputFrame(over);
            }
            else if(Campaign!=null&&Campaign.Comparing&&!Verifying)
                Orbit.Move(Campaign.Over(),false);
            Campaign?.Update();
            float t=Time.unscaledDeltaTime*2.45f;
            night=Mathf.MoveTowards(night,Night?1:0,t);
            xray=Mathf.MoveTowards(xray,Xray?1:0,t);
            overlay=Mathf.MoveTowards(overlay,History?1:0,t);
            float h=Orbit.Height;
            Cam.backgroundColor=Color.Lerp(new Color(.80f,.9f,.92f),new Color(.118f,.214f,.342f),night);
            Shader.SetGlobalVector("_Metro",new Vector4(night,xray,h,overlay));
            history.SetActive(overlay>0);
            grid1.SetActive(xray>0);grid2.SetActive(xray>0);
            for(int i=0;i<4;i++)if(roads[i])roads[i].SetActive(i==0||h<(i==1?15500:i==2?8800:3000));
            if(Ready)Tiles.Stream(h);
            if(Campaign==null||!Campaign.InMenu)Game?.Tick();
            UI.Update();
        }
        void OnDestroy()
        {
            Application.logMessageReceived-=Error;
            Draws.Dispose();
            if(rendering){QualitySettings.renderPipeline=previousPipeline;Destroy(rendering);}
            Game?.Traffic.Dispose();
            foreach(var material in materials.Values)Destroy(material);
        }
        void OnApplicationQuit()
        {
            if(Verifying||Game==null)return;
            if(Game.Sim.LineCount>0)LocalCity.Write(Game,"auto");
            try{LocalCity.Wait();}catch(Exception e){Debug.LogWarning(e.Message);}
        }
    }
}
