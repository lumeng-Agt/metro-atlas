Shader "Metro/Model" {
 Properties { _Depth("Depth",Float)=1 _Test("Test",Float)=4 }
 SubShader {
 Tags { "RenderPipeline"="UniversalPipeline" "RenderType"="Transparent" "Queue"="Transparent" }
 Pass {
 Cull Off ZWrite [_Depth] ZTest [_Test]
 Blend SrcAlpha OneMinusSrcAlpha
 HLSLPROGRAM
 #pragma vertex vert
 #pragma fragment frag
 #pragma target 4.0
 #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
 float4 _Metro;
 TEXTURE2D(_RoadMap); SAMPLER(sampler_RoadMap);
 float _SimClock;
 float _Storm,_TreeDensity;
 struct In { float3 pos:POSITION; float4 data:TEXCOORD0; float4 uv:TEXCOORD1; };
 struct Out { float4 clip:SV_POSITION; float3 world:TEXCOORD0; float4 data:TEXCOORD1; float4 uv:TEXCOORD2; };
 Out vert(In a) {
   Out o; float k=a.data.x;
   float3 p=a.pos;
   if((k==5 || k==6 || k==2 || k==11) && abs(a.uv.z)>.5) p.xz+=a.uv.xy*_Metro.z;
   if(k==13) p.xz+=a.uv.xy*min(_Metro.z*.004,80);
   if(k==7 || k==8) p.y*=a.uv.w;
   o.clip=TransformWorldToHClip(p);
   if(k==10 && a.data.z>_TreeDensity)o.clip=float4(0,0,-2,0);
   o.world=p; o.data=a.data; o.uv=a.uv;
   return o;
 }
 float hash(float2 p) {
   float3 a=frac(float3(p.xyx)*float3(.1031,.1030,.0973));
   a+=dot(a,a.yzx+33.33);
   return frac((a.x+a.y)*a.z);
 }
 float grid(float2 p) {
   float2 d=abs(frac(p-.5)-.5)/max(fwidth(p),.0001);
   return 1-saturate(min(d.x,d.y));
 }
 float4 frag(Out i):SV_Target {
   float k=round(i.data.x), v=i.data.y, seed=i.data.z, night=_Metro.x, xray=_Metro.y, h=_Metro.z;
   float3 p=i.world; float2 q=p.xz;
   float dist=distance(p,_WorldSpaceCameraPos);
   float3 day=float3(.887,.883,.841), dark=float3(.18,.258,.346);
   float alpha=1;
   float farView=saturate(h/17000);
   if(k==0) {
     day=lerp(day,float3(.80,.841,.754),farView);
     float m=.5+.5*sin(q.x*.001+sin(q.y*.0014))*cos(q.y*.001);
     day+=m*.016;
   }
   if(k==1 || k==2) {
     float2 f=q/(25+h*.006);
     float a=sin(f.y+.6*sin(.48*f.x)+_Time.y*.48);
     float spec=smoothstep(.84,1,a)*smoothstep(.38,1,cos(.67*f.x+sin(.78*f.y)));
     float haze=saturate(.36+q.y*.000014+sin(q.x*.000075)*.2);
     day=lerp(float3(.295,.692,.765),float3(.613,.855,.842),haze);
     dark=lerp(float3(.054,.162,.275),float3(.117,.33,.45),haze);
     day+=spec*.058+a*.006; dark+=spec*.04;
     if(k==2)day+=.045;
   }
   if(k==3){
     float2 xy=q*.075;
     float n=hash(floor(xy));
     float clump=smoothstep(-.3,.65,sin(q.x*.043+sin(.029*q.y))+cos(q.y*.025+1.8*sin(.033*q.x)));
     float canopy=(1-smoothstep(.21,.44,length(frac(xy)-.5)))*clump*(.55+.45*n)*(1-smoothstep(1300,7500,h));
     day=lerp(float3(.625,.81,.55),float3(.31,.59,.399),.09*clump+canopy*.56)*v;
     dark=float3(.105,.326,.316)*v*(1-canopy*.36);
   }
   if(k==4){
     day=lerp(float3(.40,.682,.518),float3(.778,.87,.616),saturate(seed/450))*v;
     dark=lerp(float3(.088,.295,.29),float3(.27,.46,.417),saturate(seed/450))*v;
   }
   if(k==5){ day=float3(.811,.944,.863); dark=float3(.31,.557,.622); alpha=.76; }
   if(k==6) {
     float lateral=abs(i.uv.z);
     float edge=smoothstep(.7,.88,lateral);
     float paint=(1-smoothstep(.015,.05,lateral))*(v<2?1:0)*step(.5,frac(i.uv.w/10));
     float close=1-smoothstep(260,1400,h);
     float3 pavement=lerp(float3(.985,.85,.607),float3(.988,.984,.95),saturate(v*.72));
     day=lerp(pavement,float3(.598,.651,.677),close*.87);
     day=lerp(day,float3(.968,.957,.898),edge*close+paint*close);
     day=lerp(day,float3(.703,.721,.70),edge*(1-close)*.42);
     dark=lerp(float3(1,.773,.465),float3(.449,.566,.647),saturate(v*.38));
     dark=lerp(dark,float3(.30,.388,.464),close*.49*(1-edge));
     float lamp=pow(saturate(1-abs(frac(i.uv.w/35)-.5)*5),2);
     dark+=paint*.22+float3(.38,.231,.125)*lamp*edge*close;
     float2 address=(floor(q/1000)+float2(64.5,64.5))/float2(160,128);
     float2 cell=SAMPLE_TEXTURE2D_LOD(_RoadMap,sampler_RoadMap,address,0).rg;
     float load=cell.r*4;
     float intensity=saturate(max(seed,cell.g)*.85+smoothstep(.12,.9,load));
     intensity*=v<=1?1:v==2?.30:0;
     float3 flow=lerp(float3(.26,.77,.53),float3(1,.654,.164),smoothstep(.32,.76,load));
     flow=lerp(flow,float3(.924,.216,.162),smoothstep(.76,1.25,load));
     float stream=frac((i.uv.w-_SimClock*8/(1+load))/(30+h*.01));
     float pulse=smoothstep(.73,.99,stream)*(1-edge);
     flow+=pulse*.23;
     day=lerp(day,flow,intensity*(1-.38*edge));
     dark=lerp(dark,flow,intensity);
     float cutoff=v==3?3000:v==2?8800:v==1?15500:65000;
     alpha=(1-smoothstep(cutoff*.69,cutoff,h))*(1-.28*farView);
   }
   if(k==7 || k==8) {
     float ao=smoothstep(0,15,p.y);
     float tint=(seed-.5)*.08;
     day=float3(.99,.978,.938)*(v+tint);
     dark=float3(.31,.414,.54)*(v+tint);
     if(k==7){
       day*=.68+.32*ao;
       dark*=.65+.35*ao;
       float2 cell=float2(i.uv.x*(seed > .65 ? .245 : .30),p.y*.286);
       float2 f=frac(cell);
       float reveal=1-smoothstep(375,2450,dist);
       float pane=step(.29,f.y)*step(f.y,.87)*step(.13,f.x)*step(f.x,.89)*reveal*ao;
       float light=hash(floor(cell)+seed*19);
       day=lerp(day,float3(.42,.598,.673)*v,pane*(.35+.33*seed));
       dark=lerp(dark,light>.48?lerp(float3(1.26,.835,.49),float3(1.09,1,.78),seed):float3(.169,.295,.402),pane);
       dark+=float3(.25,.14,.062)*(.16+.84*seed)*ao*(1-reveal)*(1-smoothstep(1800,10500,dist));
       day+=.032*step(.96,i.uv.y);
     } else {
       day+=.001;
       dark+=float3(.046,.045,.04);
     }
     day=lerp(day,float3(.99,.647,.256),i.data.w);
     dark=lerp(dark,float3(.99,.647,.256),i.data.w);
     alpha=1-smoothstep(11500,15500,h);
   }
   if(k==9) {day=float3(.17,.266,.334);dark=float3(.025,.047,.092);alpha=.36*(1-smoothstep(4000,11500,h));}
   if(k==10){
     day=lerp(float3(.32,.58,.416),float3(.683,.792,.446),seed)*v;
     dark=float3(.101,.286,.266)*v;
     alpha=1-smoothstep(2600,4700,h);
   }
   if(k==11 || k==13){
     day=k==13?(v>0?float3(.99,1,.99):float3(.06,.252,.287)):i.data.yzw;
     dark=day*1.12;
     alpha=_Metro.w;
   }
   if(k==12){
     float stepSize=h>6500?500:h>2400?200:50;
     float g=grid(q/stepSize);
     float major=grid(q/(stepSize*5));
     day=dark=lerp(float3(.054,.183,.253),float3(.32,.662,.731),.30*g+.54*major);
     alpha=v>0?xray*(g*.22+major*.4):xray;
   }
   if(k!=1 && k!=11 && k!=13 && k!=12) {
     float ghost=k==7?.105:k==8?.18:k==6?.18:k==0?.072:k==9?0:.095;
     alpha*=lerp(1,ghost,xray);
     day=lerp(day,float3(.60,.807,.88),xray);
     dark=lerp(dark,float3(.38,.60,.73),xray);
   }
   float air=smoothstep(h*1.55+650,h*3+4300,dist)*.56;
   if(k==11 || k==13 || k==12)air*=.15;
   day=lerp(day,float3(.81,.901,.92),air);
   dark=lerp(dark,float3(.118,.214,.342),air);
   float3 c=lerp(day,dark,night);
   float cloud=.5+.5*sin(q.x*.0008+q.y*.001+_Time.y*.35);
   c=lerp(c,lerp(c*float3(.46,.56,.67),float3(.40,.52,.62),saturate(.14+.36*air+.14*cloud)),_Storm);
   #if !defined(UNITY_COLORSPACE_GAMMA)
      c=pow(max(c,.0001),2.2);
   #endif
   return float4(c,alpha);
 }
 ENDHLSL
 }
 }
}
