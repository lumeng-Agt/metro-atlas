import {attachCamera} from './camera';
import {attachLivingCity,buildingUse} from './livingCity';
import {useCampaign} from './campaign/state';
import {attachOperations} from './simulation/mapOverlay';
import {useOperations} from './simulation/client';
import {useEffect,useRef,useState} from 'react';
import maplibregl,{type Map as MLMap,type GeoJSONSource,type MapMouseEvent} from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import type {Feature,FeatureCollection,Geometry} from 'geojson';
import type {HistoryData,Point,Blueprint,Line,HistoryRecord} from './types';
import {useStore} from './store';
import {stationPolygon,curve,evaluateSegment,offset,midpoint,visibleHistory,dateForYear,TRACKS,defaultExits,distance,totals} from './engine';
const collection=(features:Feature[]):FeatureCollection=>({type:'FeatureCollection',features});
const geo=(type:Geometry['type'],coordinates:unknown,properties:Record<string,unknown>):Feature=>({type:'Feature',geometry:{type,coordinates} as Geometry,properties});
const setData=(m:MLMap,id:string,features:Feature[])=> (m.getSource(id) as GeoJSONSource|undefined)?.setData(collection(features));
const palette={dark:{sea:'#0b1d2b',land:'#192e39',park:'#203f3e',hill:'#294948',road:'#39515c',artery:'#72818a',building:'#c5dce6',text:'#c1d5df'},light:{sea:'#cedfe8',land:'#edf0eb',park:'#c8dcc8',hill:'#b6cbb5',road:'#c9ceca',artery:'#a7a99d',building:'#a5adb3',text:'#4a646c'}};
type Tile={key:string;bounds:[number,number,number,number];count:number};
export default function MapView({history}:{history:HistoryData}){
 const container=useRef<HTMLDivElement>(null),canvas=useRef<HTMLCanvasElement>(null),map=useRef<MLMap|null>(null),historyRef=useRef(history),refresh=useRef<()=>void>(()=>{});
 const [ready,setReady]=useState(false);
 historyRef.current=history;
 useEffect(()=>{
  let cleanupLiving:(()=>void)|undefined;let cleanupOperations:(()=>void)|undefined;let canceled=false;const markers:Feature[]=[];let roadLabels:{name:string;position:Point}[]=[],districts:[string,number,number][]=[['南山',113.94,22.554],['福田',114.047,22.56],['罗湖',114.13,22.57],['宝安',113.865,22.625],['龙华',114.035,22.68],['龙岗',114.25,22.735],['光明',113.94,22.765],['坪山',114.35,22.7],['盐田',114.25,22.59],['大鹏',114.49,22.61]];
  let tiles:Tile[]=[],buildGeneration=0,lastBuildingView='',preview:Blueprint|null=null,drag:{id:string;p:Point}|null=null,dragPassage:{from:string;end:Point}|null=null,dragAngle:{id:string;angle:number}|null=null;
  const cache=new Map<string,FeatureCollection>();
  const m=new maplibregl.Map({container:container.current!,style:{version:8,sources:{},layers:[{id:'background',type:'background',paint:{'background-color':palette.dark.sea}}]},center:[114.087,22.542],zoom:12.6,pitch:48,bearing:-18,maxPitch:60,minZoom:9,maxZoom:18,attributionControl:false,canvasContextAttributes:{antialias:true,preserveDrawingBuffer:true}});
  map.current=m;window.__SZ_MAP=m;m.doubleClickZoom.disable();const cleanupCamera=attachCamera(m);
  const drawLabels=()=>{
   const c=canvas.current;if(!c)return;const ratio=window.devicePixelRatio||1,w=container.current!.clientWidth,h=container.current!.clientHeight;if(c.width!==w*ratio||c.height!==h*ratio){c.width=w*ratio;c.height=h*ratio;}const ctx=c.getContext('2d')!;ctx.setTransform(ratio,0,0,ratio,0,0);ctx.clearRect(0,0,w,h);
   const s=useStore.getState(),p=palette[s.theme],zoom=m.getZoom(),boxes:{x:number;y:number;w:number;h:number}[]=[];
   const label=(point:Point,text:string,size:number,color:string,bg=false,dy=0,weight=400,collide=false)=>{if(s.theme==='light'&&/^#[0-9a-f]{6}$/i.test(color))color='#'+[1,3,5].map(i=>Math.round(parseInt(color.slice(i,i+2),16)*.59).toString(16).padStart(2,'0')).join('');const q=m.project(point);q.y+=dy;if(q.x<20||q.x>w-20||q.y<90||q.y>h-65)return;ctx.font=`${weight} ${size}px "Metro Sans", sans-serif`;const tw=ctx.measureText(text).width+14,th=size+12;if(collide&&boxes.some(b=>Math.abs(b.x-q.x)<(b.w+tw)/2&&Math.abs(b.y-q.y)<(b.h+th)/2))return;if(collide)boxes.push({x:q.x,y:q.y,w:tw,h:th});ctx.textAlign='center';ctx.textBaseline='middle';if(bg){ctx.fillStyle=s.theme==='dark'?'#0e2129ee':'#fffffff0';ctx.strokeStyle=color+'55';ctx.lineWidth=1;ctx.beginPath();ctx.roundRect(q.x-tw/2,q.y-th/2,tw,th,5);ctx.fill();ctx.stroke();}ctx.lineWidth=3;ctx.strokeStyle=s.theme==='dark'?'#142932bb':'#edf0ebcc';if(!bg)ctx.strokeText(text,q.x,q.y);ctx.fillStyle=color;ctx.fillText(text,q.x,q.y);};
   if(zoom<13)districts.forEach(([name,x,y])=>label([x,y],name.split('').join('  '),19,p.text+'99',false,0,500,true));
   label([113.99,22.495],'深  圳  湾',17,s.theme==='dark'?'#6993a3':'#7c9eaf',false,0,400,true);
   if(zoom>12.2)for(const r of roadLabels)label(r.position,r.name,10,p.text+'99',false,0,400,true);
   const hr=visibleHistory(historyRef.current.records,dateForYear(s.year));
   if(s.ghost&&zoom>11.7){const seen=new Set<string>();for(const r of hr.filter(r=>r.status==='operated').reverse())for(const st of r.stations){if(seen.has(st.name))continue;seen.add(st.name);label(st.position,st.name,11,p.text,false,-13,400,true);}}
   const bp=preview||s.blueprint;
   for(const l of bp.lines){for(const st of l.stations){label(st.position,st.name,12,l.color,true,-22,600,true);if(s.xray&&zoom>14.3){st.exits.forEach((p,i)=>label(p,'ABCD'[i]+' 出口',10,'#a9e6f4',true));if(st.trackwork!=='none')label(st.position,TRACKS[st.trackwork],10,'#edc978',true,23);}}
    if(!(useOperations.getState().enabled&&!s.xray&&s.tool==='select'))for(const sg of l.segments){const v=curve(l,sg),p=v.points[32];label(p,`R ${v.radius>99999?'∞':Math.round(v.radius)+'m'}  ·  ${v.speed} km/h`,11,l.color,true,16,500,true);}}
   if(s.xray&&s.tool==='select'){const selected=bp.lines.flatMap(l=>l.stations).find(st=>st.id===s.selection?.id);if(selected&&zoom>14){const rotation=offset(selected.position,Math.cos(selected.angle*Math.PI/180)*(selected.platform/2+45),Math.sin(selected.angle*Math.PI/180)*(selected.platform/2+45));label(rotation,'↻',17,'#eac77a',true,-18);}}
   if(s.xray||zoom>=15)for(const d of bp.depots){label(d.polygon[0],d.name,12,'#ddc18a',true);}
   if(s.xray||zoom>=15)for(const p of bp.passages)label(p.points.at(-1)!,p.kind==='transfer'?'付费区换乘':'无障碍出入口',10,p.kind==='transfer'?'#cfafff':'#9bdff5',true,17,400,true);
  };
  function blueprintLayers(){
   if(!m.getSource('blueprint'))return;const s=useStore.getState(),bp=preview||s.blueprint,features:Feature[]=[],footprints:Feature[]=[],controls:Feature[]=[];
   for(const l of bp.lines){for(const sg of l.segments){const v=evaluateSegment(l,sg);features.push(geo('LineString',v.points,{kind:'rail',id:sg.id,color:l.color,method:v.method}));
    if(s.xray&&s.selection?.id===sg.id){controls.push(geo('Point',sg.control,{kind:'control',id:sg.id,color:l.color}));features.push(geo('LineString',[l.stations.find(st=>st.id===sg.from)!.position,sg.control,l.stations.find(st=>st.id===sg.to)!.position],{kind:'guide',color:'#91abb5'}));if(v.demolition)for(const b of v.hits)footprints.push(geo('Polygon',[[[b[1],b[2]],[b[3],b[2]],[b[3],b[4]],[b[1],b[4]],[b[1],b[2]]]],{kind:'demolition',color:'#ff765f'}));}}
    for(const st of l.stations){features.push(geo('Point',st.position,{kind:'station',id:st.id,color:l.color}));footprints.push(geo('Polygon',[stationPolygon(st)],{kind:'hall',id:st.id,color:l.color}));
     if(s.xray){st.exits.forEach((p,i)=>{features.push(geo('LineString',[st.position,p],{kind:'entrance',color:'#a2cbdc'}));features.push(geo('Point',p,{kind:'exit',color:'#a2cbdc'}));});
      const a=st.angle*Math.PI/180,forward=(x:number,y:number)=>offset(st.position,x*Math.cos(a)-y*Math.sin(a),x*Math.sin(a)+y*Math.cos(a)),half=st.platform/2;
      [-5,5].forEach(y=>features.push(geo('LineString',[forward(-half-40,y),forward(half+40,y)],{kind:'detail',color:'#e9ffff'})));
      if(st.trackwork==='double'||st.trackwork==='single'){features.push(geo('LineString',[forward(half-20,-5),forward(half+35,5)],{kind:'detail',color:'#f4cc74'}));if(st.trackwork==='double')features.push(geo('LineString',[forward(half-20,5),forward(half+35,-5)],{kind:'detail',color:'#f4cc74'}));}
      if(st.trackwork==='turnback')features.push(geo('LineString',[forward(0,0),forward(half+180,0)],{kind:'detail',color:'#f4cc74'}));
      if(st.trackwork==='passing')[-20,20].forEach(y=>features.push(geo('LineString',[forward(-half-70,5*Math.sign(y)),forward(-half,y),forward(half,y),forward(half+70,5*Math.sign(y))],{kind:'detail',color:'#f4cc74'})));
      if(st.trackwork==='link')features.push(geo('LineString',[forward(-half,0),forward(0,20),forward(half,65)],{kind:'detail',color:'#cfafff'}));
      if(s.selection?.id===st.id){const p=forward(half+45,0);controls.push(geo('Point',p,{kind:'rotation',id:st.id,color:'#eac77a'}));}
     }}
   }
   for(const p of bp.passages){features.push(geo('LineString',p.points,{kind:p.kind==='transfer'?'transfer':'entrance',id:p.id,color:p.kind==='transfer'?'#ccafff':'#9bdff5'}));if(p.kind==='entrance'){const center=p.points.at(-1)!;footprints.push(geo('Polygon',[Array.from({length:49},(_,i)=>offset(center,Math.cos(i/48*Math.PI*2)*400,Math.sin(i/48*Math.PI*2)*400))],{kind:'coverage',color:'#7dcddf'}));features.push(geo('Point',center,{kind:'exit',color:'#bce9ff'}));}}
   for(const d of bp.depots){footprints.push(geo('Polygon',[[...d.polygon,d.polygon[0]]],{kind:'depot',id:d.id,color:'#d7bc83'}));if(d.connection)features.push(geo('LineString',[d.polygon[0],d.connection.point],{kind:'depot-link',color:'#d7bc83'}));}
   if(s.depotDraft.length)features.push(geo('LineString',s.depotDraft.length===1?[s.depotDraft[0],s.depotDraft[0]]:s.depotDraft,{kind:'guide',color:'#e4c585'}));
   if(dragPassage){const a=bp.lines.flatMap(l=>l.stations).find(st=>st.id===dragPassage!.from);if(a)features.push(geo('LineString',[stationPolygon(a)[1],dragPassage.end],{kind:'transfer',color:s.tool==='transfer'?'#cfafff':'#a2e0f4'}));}
   window.dispatchEvent(new CustomEvent('sz-preview',{detail:preview?totals(preview):null}));
   const g=useCampaign.getState(),existing:Feature[]=[];if(g.planning&&g.game)for(const l of g.game.network.lines){for(const sg of l.segments)existing.push(geo('LineString',curve(l,sg).points,{color:l.color}));for(const st of l.stations)existing.push(geo('Point',st.position,{color:l.color}));}setData(m,'existing-network',existing);
   setData(m,'blueprint',features);setData(m,'halls',footprints);setData(m,'controls',controls);drawLabels();
  }
  const ghostLayers=()=>{const s=useStore.getState(),lines:Feature[]=[],points:Feature[]=[],seen=new Set<string>();if(s.ghost)for(const r of visibleHistory(historyRef.current.records,dateForYear(s.year))){const status=r.status==='operated'?'open':r.status==='under_construction'?'build':'plan';for(const sg of r.segments)lines.push(geo('LineString',[sg.a.position,sg.b.position],{id:r.id,status,color:r.color}));for(const st of r.stations){const k=st.name+'|'+st.position.join(',');if(seen.has(k))continue;seen.add(k);points.push(geo('Point',st.position,{id:r.id,stationId:st.id,name:st.name,status,color:r.color}));}}
   setData(m,'ghost',lines);setData(m,'ghost-stations',points);drawLabels();};
  const theme=()=>{const s=useStore.getState(),p=palette[s.theme];m.setPaintProperty('background','background-color',p.sea);m.setPaintProperty('land','fill-color',p.land);m.setPaintProperty('park','fill-color',p.park);m.setPaintProperty('water','fill-color',p.sea);m.setPaintProperty('water-line','line-color',p.sea);m.setPaintProperty('hills','fill-extrusion-color',p.hill);m.setPaintProperty('hills','fill-extrusion-opacity',s.xray?.06:.32);m.setPaintProperty('roads','line-color',p.road);m.setPaintProperty('arteries','line-color',p.artery);m.setPaintProperty('buildings','fill-extrusion-color',p.building);m.setPaintProperty('buildings','fill-extrusion-opacity',s.xray?.035:s.theme==='dark'?.43:.7);m.setPaintProperty('building-outlines','line-opacity',s.xray?.3:.08);m.setPaintProperty('hall-fill','fill-opacity',s.xray?.3:.1);m.setPaintProperty('hall-outline','line-opacity',s.xray?1:.3);m.setLayoutProperty('exits','visibility',s.xray?'visible':'none');m.setLayoutProperty('detail','visibility',s.xray?'visible':'none');drawLabels();};
  const loadBuildings=async()=>{if(canceled||!tiles.length)return;const token=++buildGeneration,b=m.getBounds(),selected=tiles.filter(t=>t.bounds[0]<b.getEast()&&t.bounds[2]>b.getWest()&&t.bounds[1]<b.getNorth()&&t.bounds[3]>b.getSouth());const all=await Promise.all(selected.map(async t=>{if(!cache.has(t.key))cache.set(t.key,await fetch(`./data/buildings/${t.key}.json`).then(r=>r.json()).then((fc:FeatureCollection)=>{for(const f of fc.features){const ring=(f.geometry as GeoJSON.Polygon).coordinates[0];f.properties={...f.properties,cityUse:buildingUse(ring[0] as Point,String(f.properties?.id||ring[0]))};}return fc;}));return cache.get(t.key)!;}));if(canceled||token!==buildGeneration)return;const z=m.getZoom(),count=all.reduce((n,fc)=>n+fc.features.length,0),stride=Math.max(z<11?8:z<12?3:z<13?2:1,Math.ceil(count/8000)),view=selected.map(t=>t.key).join('|')+':'+stride;if(view===lastBuildingView)return;lastBuildingView=view;setData(m,'buildings',all.flatMap(fc=>fc.features.filter((_,i)=>i%stride===0)));};
  const render=()=>{blueprintLayers();ghostLayers();theme();};refresh.current=render;
  m.on('load',async()=>{
   try{
    const [geography,roads,tileIndex]=await Promise.all(['geography','roads','building-tiles'].map(n=>fetch(`./data/${n}.json`).then(r=>r.json())));if(canceled)return;tiles=tileIndex;
    const important=new Set<string>();roadLabels=roads.features.filter((f:Feature)=>{const n=f.properties?.name as string;if(!n||!(/深南|宝安大道|龙岗大道|北环大道|滨海大道|南海大道|留仙大道|沙河西路|侨香路|笋岗路/.test(n))||important.has(n))return false;important.add(n);return true;}).map((f:Feature)=>({name:f.properties!.name,position:(f.geometry as GeoJSON.LineString).coordinates[Math.floor((f.geometry as GeoJSON.LineString).coordinates.length/2)] as Point}));
    m.addSource('geography',{type:'geojson',data:geography,tolerance:.8});m.addSource('roads',{type:'geojson',data:roads,tolerance:1});
    for(const id of ['buildings','ghost','ghost-stations','blueprint','halls','controls','existing-network'])m.addSource(id,{type:'geojson',data:collection(markers),tolerance:.25});
    m.addLayer({id:'land',type:'fill',source:'geography',filter:['==','kind','land'],paint:{'fill-color':palette.dark.land}});
    m.addLayer({id:'park',type:'fill',source:'geography',filter:['==','kind','park'],paint:{'fill-color':palette.dark.park,'fill-opacity':.8}});
    m.addLayer({id:'water',type:'fill',source:'geography',filter:['==','kind','water_area'],paint:{'fill-color':palette.dark.sea}});
    m.addLayer({id:'water-line',type:'line',source:'geography',filter:['==','kind','water_line'],paint:{'line-color':palette.dark.sea,'line-width':2}});
    m.addLayer({id:'hills',type:'fill-extrusion',source:'geography',filter:['==','kind','hill'],paint:{'fill-extrusion-color':palette.dark.hill,'fill-extrusion-height':['get','height'],'fill-extrusion-opacity':.32}});
    m.addLayer({id:'contours',type:'line',source:'geography',filter:['==','kind','hill'],paint:{'line-color':'#759c84','line-opacity':.22,'line-width':.7}});
    m.addLayer({id:'roads',type:'line',source:'roads',paint:{'line-color':palette.dark.road,'line-width':['interpolate',['linear'],['zoom'],10,.3,15,2.2],'line-opacity':.65}});
    m.addLayer({id:'artery-case',type:'line',source:'roads',filter:['in','kind','road_primary','road_major'],paint:{'line-color':'#0b2029','line-width':['interpolate',['linear'],['zoom'],10,1.2,15,7],'line-opacity':.5}});
    m.addLayer({id:'arteries',type:'line',source:'roads',filter:['in','kind','road_primary','road_major'],paint:{'line-color':palette.dark.artery,'line-width':['interpolate',['linear'],['zoom'],10,.6,15,3],'line-opacity':.55}});
    m.addLayer({id:'buildings',type:'fill-extrusion',source:'buildings',paint:{'fill-extrusion-color':palette.dark.building,'fill-extrusion-height':['get','height'],'fill-extrusion-opacity':.43,'fill-extrusion-vertical-gradient':true}});
    m.addLayer({id:'building-outlines',type:'line',source:'buildings',paint:{'line-color':'#a4b9c5','line-opacity':.08,'line-width':.7}});
    m.addLayer({id:'ghost-glow',type:'line',source:'ghost',paint:{'line-color':['get','color'],'line-width':5,'line-opacity':.08}});
    m.addLayer({id:'ghost-line',type:'line',source:'ghost',paint:{'line-color':['get','color'],'line-width':['match',['get','status'],'open',2.2,'build',1.9,1.3],'line-dasharray':[3,1.8],'line-opacity':['match',['get','status'],'open',.62,'build',.44,.25]}});
    m.addLayer({id:'ghost-dot',type:'circle',source:'ghost-stations',minzoom:10.8,paint:{'circle-radius':['interpolate',['linear'],['zoom'],11,2,14,4],'circle-color':['get','color'],'circle-opacity':.65,'circle-stroke-color':'#172c36','circle-stroke-width':1}});
    m.addLayer({id:'coverage',type:'fill',source:'halls',filter:['==','kind','coverage'],paint:{'fill-color':['get','color'],'fill-opacity':.055}});
    m.addLayer({id:'hall-fill',type:'fill',source:'halls',filter:['!=','kind','coverage'],paint:{'fill-color':['get','color'],'fill-opacity':.3}});
    m.addLayer({id:'hall-outline',type:'line',source:'halls',filter:['!=','kind','coverage'],paint:{'line-color':['get','color'],'line-width':['match',['get','kind'],'demolition',2,1.5]}});
    m.addLayer({id:'existing-rail',type:'line',source:'existing-network',filter:['==',['geometry-type'],'LineString'],paint:{'line-color':['get','color'],'line-width':4,'line-opacity':.75}});m.addLayer({id:'existing-station',type:'circle',source:'existing-network',filter:['==',['geometry-type'],'Point'],paint:{'circle-radius':4,'circle-color':'#142d35','circle-stroke-width':2,'circle-stroke-color':['get','color']}});
    m.addLayer({id:'rail-shadow',type:'line',source:'blueprint',filter:['==','kind','rail'],paint:{'line-color':['get','color'],'line-width':16,'line-opacity':.1,'line-blur':6}});
    m.addLayer({id:'rail',type:'line',source:'blueprint',filter:['==','kind','rail'],layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':['get','color'],'line-width':5,'line-opacity':['case',['==',['get','method'],'tunnel'],.60,.95]}});
    m.addLayer({id:'guide',type:'line',source:'blueprint',filter:['==','kind','guide'],paint:{'line-color':['get','color'],'line-dasharray':[2,2],'line-width':1.5}});
    m.addLayer({id:'passage',type:'line',source:'blueprint',filter:['in','kind','entrance','transfer','depot-link'],paint:{'line-color':['get','color'],'line-width':['match',['get','kind'],'transfer',5,2.5],'line-dasharray':[2,1]}});
    m.addLayer({id:'detail',type:'line',source:'blueprint',filter:['==','kind','detail'],minzoom:13.5,paint:{'line-color':['get','color'],'line-width':1.6}});
    m.addLayer({id:'stations',type:'circle',source:'blueprint',filter:['==','kind','station'],paint:{'circle-radius':6,'circle-color':'#142d35','circle-stroke-width':3,'circle-stroke-color':['get','color']}});
    m.addLayer({id:'exits',type:'circle',source:'blueprint',filter:['==','kind','exit'],minzoom:13,paint:{'circle-color':['get','color'],'circle-radius':3,'circle-stroke-color':'#192e39','circle-stroke-width':1}});
    m.addLayer({id:'controls',type:'circle',source:'controls',paint:{'circle-color':['get','color'],'circle-radius':7,'circle-stroke-width':3,'circle-stroke-color':'#12303c'}});
    render();cleanupOperations=attachOperations(m);cleanupLiving=attachLivingCity(m,roads);await loadBuildings();if(canceled)return;setReady(true);window.__SZ_READY=true;drawLabels();
   }catch(err){useStore.getState().set({notice:'本地地图加载失败：'+String(err)});}
  });
  m.on('pitch',()=>window.dispatchEvent(new CustomEvent('sz-pitch',{detail:m.getPitch()})));m.on('move',drawLabels);m.on('resize',drawLabels);m.on('moveend',()=>{void loadBuildings();drawLabels();});
  const hit=(e:MapMouseEvent,layers:string[])=>m.queryRenderedFeatures([[e.point.x-8,e.point.y-8],[e.point.x+8,e.point.y+8]],{layers:layers.filter(id=>m.getLayer(id))})[0];
  const select=(kind:'station'|'segment'|'depot',id:string)=>{const s=useStore.getState();s.set({selection:{kind,id},xray:true,tool:'select',notice:kind==='station'?'站厅精修 · 拖动金色旋转点 · 从站厅拉出通道':kind==='segment'?'区间精修 · 拖动青色控制点调整曲线':'车辆段 · 连接正线以启用驻车位'});if(kind==='station'){const st=s.blueprint.lines.flatMap(l=>l.stations).find(st=>st.id===id);if(st)m.easeTo({center:st.position,zoom:15.35,pitch:40,duration:700,padding:{top:0,bottom:0,left:0,right:300}});}};
  m.on('click',e=>{const s=useStore.getState(),p:Point=[e.lngLat.lng,e.lngLat.lat];if(!m.getSource('blueprint'))return;
   if(s.tool==='select'&&useOperations.getState().enabled){const snap=useOperations.getState().snapshot,tr=snap?.trains;if(tr)for(let i=0;i<tr.length;i+=8){const q=m.project([tr[i+1],tr[i+2]]);if(Math.hypot(q.x-e.point.x,q.y-e.point.y)<20)return;}if(useOperations.getState().followMode||useOperations.getState().layer==='iso')return;}
   if(s.tool==='build'){const existing=useCampaign.getState().game?.network.lines.flatMap(l=>l.stations).find(st=>distance(st.position,p)<200);s.addStation(p);if(existing){const id=useStore.getState().blueprint.lines.find(l=>l.id===s.activeLine)?.stations.at(-1)?.id;if(id)s.stationEdit(id,{name:existing.name});s.set({notice:existing.name+' · 200m 内既有站，可连接付费换乘通道'});}return;}
   if(s.tool==='depot'){s.set({depotDraft:[...s.depotDraft,p],notice:`车辆段已圈 ${s.depotDraft.length+1} 点 · Enter 闭合 · 右键撤回顶点`});return;}
   const station=hit(e,['stations','hall-fill']);
   if(s.tool==='depot-connect'&&station?.properties?.id&&s.selection?.kind==='depot'){s.connectDepot(s.selection.id,station.properties.id);return;}
   if(s.tool==='entrance'||s.tool==='transfer'){
    if(!s.passageStart&&station?.properties?.id){s.set({passageStart:station.properties.id,notice:s.tool==='entrance'?'点击道路另一侧放置出入口，也可以从站厅直接拖出':'点击另一条线路的站厅，连接付费区换乘'});return;}
    if(s.passageStart){if(s.tool==='transfer'&&!station?.properties?.id){s.set({notice:'请选择另一条线路的站厅作为换乘终点'});return;}s.passage(s.passageStart,p,s.tool==='transfer'?station?.properties?.id:undefined);return;}
   }
   if(station?.properties?.kind==='station'||station?.properties?.kind==='hall'){select('station',station.properties.id);return;}
   if(station?.properties?.kind==='depot'){select('depot',station.properties.id);return;}
   const rail=hit(e,['rail']);if(rail?.properties?.id){select('segment',rail.properties.id);return;}
   const gh=hit(e,['ghost-dot','ghost-line']);if(gh?.properties?.id)s.set({selection:{kind:'history',id:gh.properties.id,stationId:gh.properties.stationId},xray:false,notice:'史实深圳 · 查阅站点与分期档案'});
  });
  const shortRight=()=>{const s=useStore.getState();if(s.tool==='depot')s.set({depotDraft:s.depotDraft.slice(0,-1)});else if(s.tool!=='select')s.finish();};window.addEventListener('sz-right-short',shortRight);
  m.on('mousedown',e=>{if(e.originalEvent.button!==0)return;const s=useStore.getState(),h=hit(e,['controls']);if(h?.properties?.kind==='control'){drag={id:h.properties.id,p:[e.lngLat.lng,e.lngLat.lat]};m.dragPan.disable();e.preventDefault();}else if(h?.properties?.kind==='rotation'){const st=s.blueprint.lines.flatMap(l=>l.stations).find(st=>st.id===h.properties.id)!;dragAngle={id:st.id,angle:st.angle};m.dragPan.disable();e.preventDefault();}else if(s.tool==='entrance'||s.tool==='transfer'){const st=hit(e,['stations','hall-fill']);if(st?.properties?.id){dragPassage={from:st.properties.id,end:[e.lngLat.lng,e.lngLat.lat]};m.dragPan.disable();e.preventDefault();}}});
  m.on('mousemove',e=>{const s=useStore.getState(),p:Point=[e.lngLat.lng,e.lngLat.lat];if(drag){drag.p=p;preview=structuredClone(s.blueprint);for(const l of preview.lines){const sg=l.segments.find(sg=>sg.id===drag!.id);if(sg)sg.control=p;}blueprintLayers();}else if(dragAngle){const st=s.blueprint.lines.flatMap(l=>l.stations).find(st=>st.id===dragAngle!.id)!;dragAngle.angle=Math.atan2((p[1]-st.position[1]),(p[0]-st.position[0])*Math.cos(p[1]*Math.PI/180))*180/Math.PI;preview=structuredClone(s.blueprint);for(const l of preview.lines){const q=l.stations.find(q=>q.id===st.id);if(q){q.angle=dragAngle.angle;q.exits=defaultExits(q.position,q.angle);}}blueprintLayers();}else if(dragPassage){dragPassage.end=p;blueprintLayers();}m.getCanvas().style.cursor=drag||dragAngle||dragPassage?'grabbing':s.tool==='build'||s.tool==='depot'?'crosshair':hit(e,['stations','rail','ghost-dot','controls','hall-fill'])?'pointer':'';});
  m.on('mouseup',e=>{const s=useStore.getState();if(drag){const d=drag;drag=null;preview=null;s.segmentEdit(d.id,{control:d.p});m.dragPan.enable();}if(dragAngle){const d=dragAngle;dragAngle=null;preview=null;s.stationEdit(d.id,{angle:d.angle});m.dragPan.enable();}if(dragPassage){const d=dragPassage;dragPassage=null;m.dragPan.enable();const source=s.blueprint.lines.flatMap(l=>l.stations).find(st=>st.id===d.from)!;if(distance(source.position,d.end)>30){const target=hit(e,['stations','hall-fill']);if(s.tool==='transfer'&&!target?.properties?.id)s.set({notice:'请拖至另一条线路的站厅，或点击站厅后再点击目标站厅'});else s.passage(d.from,d.end,s.tool==='transfer'?target?.properties?.id:undefined);}blueprintLayers();}});
  const unsubscribe=useStore.subscribe((s,p)=>{if(m.getLayer('land')){if(s.blueprint!==p.blueprint||s.selection!==p.selection||s.xray!==p.xray||s.depotDraft!==p.depotDraft||s.tool!==p.tool)blueprintLayers();if(s.ghost!==p.ghost||s.year!==p.year)ghostLayers();if(s.theme!==p.theme||s.xray!==p.xray)theme();if(s.tool!==p.tool){if(s.tool==='select')m.dragPan.enable();else m.dragPan.disable();}}});
  const unsubCampaign=useCampaign.subscribe((g,p)=>{if(g.planning!==p.planning||g.game?.network!==p.game?.network)blueprintLayers();});
  return ()=>{canceled=true;cleanupCamera();cleanupLiving?.();unsubCampaign();window.removeEventListener('sz-right-short',shortRight);window.__SZ_READY=false;unsubscribe();cleanupOperations?.();m.remove();map.current=null;};
 },[]);
 return <><div ref={container} className="map" data-testid="map"/><canvas ref={canvas} className="map-labels"/>{!ready&&<div className="map-loading"><span className="loading-orbit"/><strong>正在铺开深圳</strong><p>加载本地城市沙盘</p></div>}</>;
}
