Shader "Metro/Transit" {
Properties { _Test("Depth test",Float)=4 _Write("Depth write",Float)=1 _Mode("Kind",Float)=0
 _Phase("Commissioning",Float)=2 _Load("Passengers",Float)=0 _Tint("Line",Vector)=(1,1,1,1) }
SubShader {
 Tags {"RenderPipeline"="UniversalPipeline" "Queue"="Transparent" "RenderType"="Transparent"}
 Pass {
 Cull Off ZWrite [_Write] ZTest [_Test] Blend SrcAlpha OneMinusSrcAlpha
 HLSLPROGRAM
 #pragma vertex vert
 #pragma fragment frag
 #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
 float4 _Metro;
 float _SimClock;
 float _Storm;
 CBUFFER_START(UnityPerMaterial)
 float _Mode,_Phase,_Load;
 float4 _Tint;
 CBUFFER_END
 struct App {float3 p:POSITION; float4 c:COLOR; float4 uv:TEXCOORD0;};
 struct V {float4 p:SV_POSITION; float4 c:COLOR; float4 uv:TEXCOORD0;float y:TEXCOORD1;float3 local:TEXCOORD2;};
 V vert(App a){
    V o; float3 pos=TransformObjectToWorld(a.p);
    if(_Mode==1 || _Mode==2 || _Mode==5)pos.xz+=a.uv.xy*max(0,_Metro.z-150);
    if(_Mode==6){
      float3 p=a.p;
      p.y=frac(p.y-_Time.y*(1.1+a.uv.x))-.5;
      p.x=frac(p.x-_Time.y*(.34+.3*a.uv.x))-.5;
      p.xy=(p.xy*float2(3.5,1.95)+a.uv.yz)*p.z;
      pos=TransformObjectToWorld(p);
    }
    o.p=TransformWorldToHClip(pos);o.y=pos.y;o.c=a.c;o.uv=a.uv;o.local=a.p;return o;
 }
 float4 frag(V i):SV_Target{
    float3 col=i.c.rgb;float alpha=1;
    if(_Mode==0){
      if(i.c.a<.25)col+=float3(.18,.21,.20)*_Load+_Metro.x*float3(.50,.34,.14);
      else if(i.c.a<.6)col*=1.4;
      else if(i.c.a>.9)col*=1-.28*_Metro.x;
      else {
        float2 uv=float2((i.local.x+i.local.z)*.39,i.local.y*.255);
        float2 fw=fwidth(uv);
        float2 mullion=smoothstep(0,max(fw,.013),abs(frac(uv)-.5)-float2(.034,.084));
        float pane=lerp(mullion.x*mullion.y,.79,smoothstep(.22,1,max(fw.x,fw.y)));
        float shine=.5+.5*sin(i.local.x*.13+i.local.z*.066+i.local.y*.025);
        float glow=frac(sin(dot(floor(uv),float2(41,13)))*1245.53);
        float3 blue=col*(.74+.38*shine)+.18*saturate(i.y/190);
        float3 lit=lerp(float3(.09,.28,.42),float3(1,.84,.55),smoothstep(.51,.76,glow));
        col=lerp(lerp(float3(.80,.90,.91),blue,pane),lerp(float3(.12,.22,.35),lit,pane),_Metro.x);
      }
      if(i.y<-.5)col=lerp(col,col*1.16+.04,_Metro.y);
    } else if(_Mode==1 || _Mode==2) {
      float edge=abs(i.uv.z);
      col=lerp(col,float3(.97,1,1),smoothstep(.60,.85,edge));
      if(_Mode==2)alpha=lerp(.50,1,step(.18,frac(i.uv.w*24-_Time.y*.8)));
      else alpha=smoothstep(320,1100,_Metro.z)*(1-_Metro.y);
      float light=1-smoothstep(.006,.08,abs(_Phase-i.uv.w));
      col+=light*float3(.98,.87,.41);
      if(_Phase<=1.1)alpha=max(alpha,.48+light*.5);
    } else if(_Mode==5){
      col=lerp(col,1,smoothstep(.63,.88,abs(i.uv.z)));
      alpha=step(.36,frac(i.uv.w/max(110,_Metro.z*.027)));
    } else if(_Mode==6){
      col=float3(.81,.93,1);
      alpha=_Storm*(.22+.42*i.uv.x);
    } else if(_Mode==3){
      float d=length(i.uv.xy);
      float pulse=frac(_SimClock*.07);
      col=_Tint.rgb;
      alpha=(1-smoothstep(.97,1,d))*(.12+.75*step(.8,d)+.4*(1-smoothstep(.018,.05,abs(d-pulse))));
    } else if(_Mode==4){
      float d=length(i.uv.xy);
      col=lerp(_Tint.rgb,1,step(.72,d));
      alpha=(1-smoothstep(.95,1,d))*(.92-.38*d);
    }
    #if !defined(UNITY_COLORSPACE_GAMMA)
    col=pow(max(.0001,col),2.2);
    #endif
    return float4(col,alpha);
 }
 ENDHLSL
 }
}
}
