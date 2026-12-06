import type {Map as MLMap,GeoJSONSource,MapMouseEvent} from 'maplibre-gl';
import type {Feature,FeatureCollection} from 'geojson';
import type {HistoryData,HistoryStation,Point} from '../types';
import {distance,offset,pointSegment} from '../engine';
import {useStore} from '../store';
import {availableRoutes,chosenCorridor,currentSite,decisionView,journeyPeak,liveOverrides,tourCorridor,useJourney} from './state';
import {litFootprints} from '../buildingFootprints';
import {WALK_RADIUS} from '../smartPreview';
import {probeStation,sketchPreview} from './sketch';
import {futureNetwork,futureTrack} from './future';
import {commuterTrip} from './commuterStories';
import {corridorMetrics,drawnStations,smoothTrack,stationKey,type JourneyLine,type SpatialContext} from './model';
import {constrainStation,hasPeak,isFinalNetwork,journeyNetwork,stationAnchors,stationMetrics} from './decisions';
import {PEAK_CLOCK_RATE,servicePosition,startDispatch,stepDispatch,type DispatchPlan,type DispatchProgress} from './dispatch';
import {sitePoint} from './stationSites';
import {paintSiteDiagram} from './stationDiagram';
import {directCamera,focusStation} from './cameraDirector';
import {paintTrain,screenPath,samplePath,type ScreenPath} from '../simulation/trainSprites';

const fc=(features:Feature[]):FeatureCollection=>({type:'FeatureCollection',features});
const feature=(type:'LineString'|'Polygon'|'Point',coordinates:unknown,properties:Record<string,unknown>):Feature=>({type:'Feature',geometry:{type,coordinates} as Feature['geometry'],properties});
type ScreenStation={s:HistoryStation;color:string;x:number;y:number;d:number};
interface ScreenLine {line:JourneyLine;path:ScreenPath;stations:ScreenStation[];times:number[];cycle:number}
const tone='#327e68';
const reducedMotion=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
const TICK=9;

export function attachJourney(map:MLMap,history:HistoryData,spatial:SpatialContext,onLabels:(stations:HistoryStation[])=>void){
 const ui=window.__SZ_JOURNEY,container=map.getContainer(),canvas=document.createElement('canvas'),stationCanvas=document.createElement('canvas');
 canvas.className=stationCanvas.className='journey-canvas';
 const hint=document.createElement('div');
 hint.className='journey-sketch-hint';hint.dataset.testid='sketch-hint';hint.hidden=true;
 const hintName=document.createElement('strong'),hintHeat=document.createElement('span'),hintArea=document.createElement('small');
 hint.append(hintName,hintHeat,hintArea);
 const estimate=document.createElement('output');
 estimate.className='journey-sketch-estimate';estimate.dataset.testid='sketch-estimate';estimate.hidden=true;
 container.append(hint,estimate);
 container.append(stationCanvas,canvas);
 const ctx=canvas.getContext('2d')!,stationCtx=stationCanvas.getContext('2d')!;
 for(const id of ['journey-network','journey-options','journey-lit','journey-sketch','journey-sketch-lit','journey-story','journey-relief'])map.addSource(id,{type:'geojson',data:fc([])});
 map.addLayer({id:'journey-lit-fill',type:'fill-extrusion',source:'journey-lit',paint:{'fill-extrusion-color':'#e3b857','fill-extrusion-height':['get','height'],'fill-extrusion-opacity':.5}},'ghost-glow');
 map.addLayer({id:'journey-network-case',type:'line',source:'journey-network',layout:{'line-join':'round','line-cap':'round'},paint:{'line-color':'#fff9ed','line-width':7,'line-opacity':.85}});
 map.addLayer({id:'journey-network-line',type:'line',source:'journey-network',layout:{'line-join':'round','line-cap':'round'},paint:{'line-color':['get','color'],'line-width':4,'line-opacity':.92}});
 map.addLayer({id:'journey-option-glow',type:'line',source:'journey-options',layout:{'line-join':'round','line-cap':'round'},paint:{'line-color':['get','color'],'line-width':17,'line-opacity':.13}});
 map.addLayer({id:'journey-option-line',type:'line',source:'journey-options',layout:{'line-join':'round','line-cap':'round'},paint:{'line-color':['get','color'],'line-width':['case',['get','solid'],5,4],'line-opacity':['case',['get','muted'],.84,.98],'line-dasharray':['case',['get','solid'],['literal',[1,0]],['literal',[2,1.25]]]}});
 map.addLayer({id:'journey-story-halo',type:'line',source:'journey-story',filter:['==','$type','LineString'],
  paint:{'line-color':'#fff2cd','line-width':10,'line-opacity':.7}});
 map.addLayer({id:'journey-story-route',type:'line',source:'journey-story',filter:['==','$type','LineString'],
  paint:{'line-color':'#ad6334','line-width':3,'line-dasharray':[1.1,2.4]}});
 map.addLayer({id:'journey-story-endpoints',type:'circle',source:'journey-story',filter:['==','$type','Point'],
  paint:{'circle-color':'#ffe9a8','circle-radius':8,'circle-stroke-width':2.5,'circle-stroke-color':'#ad6334'}});
 map.addLayer({id:'journey-relief-links',type:'line',source:'journey-relief',
  paint:{'line-color':'#298f79','line-width':4,'line-dasharray':[2,1.6],'line-opacity':.9}});
 map.addLayer({id:'journey-sketch-lit',type:'fill-extrusion',source:'journey-sketch-lit',paint:{'fill-extrusion-color':'#ffce73','fill-extrusion-height':['get','height'],'fill-extrusion-base':['get','base'],'fill-extrusion-opacity':.79}},'ghost-glow');
 map.addLayer({id:'journey-walk-fill',type:'fill',source:'journey-sketch',filter:['==','kind','walk'],paint:{'fill-color':'#ffd578','fill-opacity':.11}});
 map.addLayer({id:'journey-walk-ring',type:'line',source:'journey-sketch',filter:['==','kind','walk'],paint:{'line-color':'#c38a35','line-width':2,'line-dasharray':[2,3]}});
 map.addLayer({id:'journey-rubber-glow',type:'line',source:'journey-sketch',filter:['==','kind','rubber'],paint:{'line-color':'#dfb450','line-width':16,'line-opacity':.22}});
 map.addLayer({id:'journey-rubber',type:'line',source:'journey-sketch',filter:['==','kind','rubber'],layout:{'line-join':'round','line-cap':'round'},paint:{'line-color':'#a46c22','line-width':3,'line-dasharray':[3,2]}});
 map.addLayer({id:'journey-platform',type:'fill',source:'journey-sketch',filter:['==','kind','station'],paint:{'fill-color':['get','color'],'fill-opacity':.48}});
 map.addLayer({id:'journey-platform-edge',type:'line',source:'journey-sketch',filter:['==','kind','station'],paint:{'line-color':['get','color'],'line-width':3}});
 map.addLayer({id:'journey-magnet',type:'circle',source:'journey-sketch',filter:['==','kind','transfer'],paint:{'circle-radius':23,'circle-color':'#64dba2','circle-opacity':.26,'circle-stroke-color':'#349669','circle-stroke-width':3}});
 const data=(id:string,features:Feature[])=>(map.getSource(id) as GeoJSONSource).setData(fc(features));
 const audio=new Audio();audio.volume=.45;
 const clips=new Map(history.clips.map(c=>[c.name,c.path]));
 const announce=(name:string)=>{const s=useJourney.getState();if(s.subtitle!==name)s.set({subtitle:name});const clip=clips.get(name);if(s.audio&&clip){audio.pause();audio.src='./'+clip;void audio.play().catch(()=>{});}};
 const probe=window.__SZ_PERF;
 const frameTimes:{at:number;cpu:number}[]=[];
 let drawnFrames=0,nextPaint=0,framePeriod=1000/144;
 void window.desktop?.renderSettings?.().then(settings=>{framePeriod=1000/(settings.highRefresh?144:60);});
 let frame=0,last=0,time=0,tourTime=0,lastStop=-1,dirty=true,labelZoom=-1,cleanupCamera=()=>{},swallowClick=0;
 let currentNames=new Set<string>(),lastTheme='';
 let routes:ReturnType<typeof availableRoutes>=[],routeNodes:{color:string;x:number;y:number;selected:boolean}[]=[];
 let pointer:Point|null=null,sketchPending=false,sketchAt=0,sketchActive=false;
 let rightDown:{x:number;y:number;moved:boolean}|undefined;
 let drawTargets:HistoryStation[]=[];
 let lineCount=0;
 let network:JourneyLine[]=[],ghost:JourneyLine[]=[],screens:ScreenLine[]=[],stations:HistoryStation[]=[],nodes:ScreenStation[]=[],allNodes:ScreenStation[]=[],tourPath:ScreenPath|undefined,tourStops:ScreenStation[]=[],networkStations=0,rewritten=0;
 let dispatch:DispatchPlan|undefined,peak:DispatchProgress|undefined,dispatchTime=0,peakClock=0,peakScreens:{x:number;y:number}[]=[];
 let siteExits: {name:string;position:Point}[]=[];
 let overtakes=0;
 const passing=new Map<string,{delta:number;frame:number}>();
 let dragId:number|null=null,pending:Point|null=null,restorePan=false;
 let site:ReturnType<typeof currentSite>=null,anchors:ReturnType<typeof stationAnchors>=[],walk:ReturnType<typeof stationMetrics>|null=null;
 let story:ReturnType<typeof commuterTrip>=null;
 let currentEpisode=useJourney.getState().episodes[0];
 let tourOffset=0, peakNames=new Set<string>();
 let tourLine:ReturnType<typeof tourCorridor>|null=null, pointerAnchor:Point|null=null;
 const invalidate=()=>{dirty=true;};map.on('move',invalidate);map.on('resize',invalidate);
 const toScreen=(s:HistoryStation,color:string,d=0):ScreenStation=>({s,color,...map.project(s.position),d});
 function refreshLabels(){
  const s=useJourney.getState(),zoom=map.getZoom();
  labelZoom=zoom;
  onLabels([
   ...(zoom>=12.8?network.flatMap(l=>l.stations):[]),
   ...stations.filter((st,i)=>zoom>=12.8||i===0||i===stations.length-1||st.id===s.selected?.id),
  ]);
 }
 function stationChanged(anchor:Point|null){
  pointerAnchor=anchor;
  walk=site&&anchor?stationMetrics(site,anchor,spatial):null;
  const option=site?.story.options?.[useJourney.getState().siteOption];
  siteExits=site?[...site.story.links,...option?.exits||[]].map(link=>({name:link.name,position:sitePoint(site!.sceneStation.position,link)})):[];

 }
 function rebuild(){
  const s=useJourney.getState(),e=currentEpisode=decisionView(s.episodes[s.index],s);
  if(!e)return;
  if(s.mode==='future'&&s.future){
   const grouped=futureNetwork(history,s.future);lineCount=grouped.length;
   network=grouped.flatMap(l=>[l,...(l.branches??[]).map(branch=>({...l,...branch,loop:false}))]);
   rewritten=Object.keys(s.future.inherited).length;
   drawTargets=network.flatMap(l=>l.stations);
   networkStations=new Set(drawTargets.map(st=>stationKey(st.name))).size;
   data('journey-network',network.map(l=>feature('LineString',l.points,{color:l.color,key:l.key})));
   ghost=[];routes=[];site=null;anchors=[];tourLine=null;story=null;
   data('journey-story',[]);data('journey-lit',[]);rebuildFutureDraft();resetDispatch();
   return;
  }
  const menu=s.mode==='menu',opened=s.phase==='opened',date=menu?'2026-10-01':e.date;
  network=journeyNetwork(history,date,menu||opened,menu?{}:liveOverrides(s));
  lineCount=network.length;
  rewritten=menu||s.historicalOnly?0:Object.values(s.overrides).filter(o=>history.records.some(r=>r.id===o.recordId&&(opened?r.date<=date:r.date<date))).length;
  ghost=!menu&&s.historicalOnly&&Object.keys(s.overrides).length?journeyNetwork(history,date,opened,s.overrides).filter((l,i)=>l.points.some((p,j)=>p[0]!==network[i].points[j]?.[0]||p[1]!==network[i].points[j]?.[1])):[];
  data('journey-network',network.map(l=>feature('LineString',l.points,{color:l.color,key:l.key})));
  drawTargets=network.flatMap(l=>l.stations);
  const actual=chosenCorridor(e,{choice:'actual',draw:[]}),chosen=chosenCorridor(e,s);
  const blind=e.archetype==='blind_corridor'&&s.phase==='corridor';
  routes=blind&&!s.drawing?availableRoutes(e):[];
  site=s.phase==='station'||s.phase==='tour'?currentSite(e,s):null;
  anchors=site&&s.phase==='station'&&!site.story.options?stationAnchors(site,spatial):[];
  stationChanged(s.anchor);
  tourLine=s.phase==='tour'?tourCorridor(e,s):null;
  story=!menu&&(opened||tourLine)?commuterTrip(history,e,spatial,tourLine?{...liveOverrides(s),...s.draft}:liveOverrides(s),
   s.historicalOnly?[]:s.retrofits.filter(name=>!s.retrofitDates[name]||s.retrofitDates[name]<=e.date)):null;
  data('journey-story',story?[feature('LineString',story.points,{}),...story.endpoints.map(p=>feature('Point',p,{}))]:[]);
  const options:Feature[]=ghost.map(l=>feature('LineString',l.points,{color:'#a185bd',solid:false}));
  const add=(c:typeof chosen,color:string,solid:boolean,muted=false)=>{for(const points of c.sections||[c.points])if(points.length>1)options.push(feature('LineString',smoothTrack(points),{color,solid,muted}));};
  if(!menu&&(!opened||e.kind!=='opening')){
   if(tourLine)add(tourLine,tourLine.color,true);
   else if(blind){
    if(s.drawing){
     if(s.draw.length>=2)add(chosen,chosen.color,true);
     else if(s.draw[0]){
      const first=actual.stations[0].position,last=actual.stations.at(-1)!.position;
      const origin=actual.loop||distance(first,s.draw[0])<distance(last,s.draw[0])?first:last;
      add({...actual,points:[origin,s.draw[0]],sections:undefined},'#a575b8',true);
     }
    }else{
     for(const route of routes.filter(c=>c.id!==s.choice))add(route,route.color,false,true);
     const selected=routes.find(c=>c.id===s.choice);
     if(selected)add(selected,selected.color,true);
     else add(chosen,chosen.color,true);
    }
   }else if(opened&&e.archetype==='blind_corridor')add(chosen,tone,false);
   else{
    add(actual,tone,true);
    if(s.choice!=='actual')add(chosen,'#b080a7',false);
   }
  }
  data('journey-options',options);
  const coveragePoints=!s.drawing&&!menu&&(!opened||e.archetype==='evolution_beat')&&s.phase!=='station'&&s.phase!=='tour';
  let boxes=coveragePoints?corridorMetrics(chosen,spatial).boxes:[];
  if(coveragePoints&&e.archetype==='evolution_beat'){
   const earlier=s.episodes.slice(0,s.index).reverse().find(p=>p.focus[0]?.id!==e.focus[0]?.id&&p.focus[0]?.name.startsWith('1号线'));
   if(earlier&&['2000-05','2002-05'].includes(e.date)){
    const prior=chosenCorridor(earlier,{choice:'actual',draw:[]});
    const old=new Set(corridorMetrics(prior,spatial).boxes.map(b=>b[0]));
    add(prior,'#b080a7',false);data('journey-options',options);
    boxes=boxes.filter(b=>!old.has(b[0]));
   }
  }
  data('journey-lit',boxes.slice(0,1100).map(b=>feature('Polygon',[[[b[1],b[2]],[b[3],b[2]],[b[3],b[4]],[b[1],b[4]],[b[1],b[2]]]],{height:b[5]})));
  stations=menu||opened||blind&&!s.drawing?[]:tourLine?.stations||chosen.stations;
  if(blind&&s.drawing&&s.draw.length<2){
   stations=drawnStations(actual,s.draw,drawTargets);
  }
  sketchPending=!!pointer;
  if(!s.drawing)clearSketch();
  dirty=true;refreshLabels();
  networkStations=new Set(network.flatMap(l=>l.stations.map(st=>stationKey(st.name)))).size;
  resetDispatch();
 }
 function rebuildFutureDraft(){
  const {futureDraft,drawing}=useJourney.getState();
  stations=futureDraft?.stations??[];
  const points=futureDraft&&stations.length>1?futureTrack(stations,futureDraft.loop):[];
  data('journey-options',futureDraft?[
   ...(points.length?[feature('LineString',points,{color:futureDraft.color,solid:false})]:[]),
   ...(futureDraft.branches??[]).map(branch=>feature('LineString',futureTrack(branch),{color:futureDraft.color,solid:false})),
  ]:[]);
  if(!drawing)clearSketch();
  dirty=true;sketchPending=!!pointer;refreshLabels();
 }
 function resetDispatch(){
  const s=useJourney.getState();
  dispatch=s.mode==='history'&&s.phase==='opened'&&hasPeak(currentEpisode)?journeyPeak(currentEpisode,s,spatial,network):undefined;
  peak=dispatch?startDispatch(dispatch):undefined;
  data('journey-relief',dispatch?.relief.map(link=>feature('LineString',[link.start,link.end],{from:link.from,to:link.to,fraction:link.fraction}))??[]);
  ui.service=peak;ui.dispatch=undefined;
  dispatchTime=peakClock=overtakes=0;
  passing.clear();
  dirty=true;
 }
 function project(){
  const s=useJourney.getState(), zoom=map.getZoom();
  peakNames=new Set(dispatch?.scenario.stations.map(b=>b.name));
  screens=network.map(line=>{
   const path=screenPath(line.points.map(p=>map.project(p)));
   const stops=line.loop?[...line.stations,line.stations[0]]:line.stations;
   const all=stops.map((st,i)=>toScreen(st,line.color,path.lengths[i*12]));
   const times=[0];
   for(let i=1;i<all.length;i++)times.push(times[i-1]+distance(all[i-1].s.position,all[i].s.position)/275+.65);
   return {line,path,stations:all,times,cycle:times.at(-1)!+.65};
  });
  const projected=tourLine&&tourLine.points.length>1?smoothTrack(tourLine.points).map(p=>map.project(p)):[];
  tourOffset=0;
  if(projected.length>1){
   const start=projected[0],next=projected.find(p=>Math.hypot(p.x-start.x,p.y-start.y)>1);
   if(next){
    const dx=next.x-start.x,dy=next.y-start.y,length=Math.hypot(dx,dy);
    tourOffset=92;projected.unshift({x:start.x-dx/length*tourOffset,y:start.y-dy/length*tourOffset} as typeof start);
   }
  }
  tourPath=projected.length?screenPath(projected):undefined;
  tourStops=tourLine?.stations.map(st=>toScreen(st,tourLine!.color,tourPath?nearestStop(tourPath,st.position):0))||[];
  routeNodes=routes.flatMap(c=>c.stations.map(st=>({...map.project(st.position),color:c.color,selected:c.id===s.choice})));
  routeNodes.sort((a,b)=>Number(a.selected)-Number(b.selected));
  nodes=stations.map(st=>toScreen(st,tourLine?.color||tone));
  currentNames=new Set(nodes.map(n=>n.s.name));
  allNodes=nodes.concat(screens.flatMap(l=>l.stations));
  peakScreens=dispatch?.scenario.stations.map(b=>map.project(b.position))||[];
  if((labelZoom<12.8)!==(zoom<12.8))refreshLabels();
  dirty=false;
 }
 function nearestStop(path:ScreenPath,position:Point){
  const p=map.project(position);
  let best=Infinity,along=0;
  for(let i=0;i<path.points.length;i++){const q=path.points[i],n=(p.x-q.x)**2+(p.y-q.y)**2;if(n<best){best=n;along=path.lengths[i];}}
  return Math.max(tourOffset,along);
 }
 function focus(){
  const s=useJourney.getState();cleanupCamera();
  const e=currentEpisode;
  if(s.mode==='future'){
   const positions=network.flatMap(line=>line.stations.map(st=>st.position));
   if(positions.length){
    const longitude=positions.map(p=>p[0]),latitude=positions.map(p=>p[1]);
    const overview=map.cameraForBounds([[Math.min(...longitude),Math.min(...latitude)],[Math.max(...longitude),Math.max(...latitude)]],
     {bearing:-12,padding:{top:105,bottom:160,left:100,right:100},maxZoom:11.25});
    if(overview)map.flyTo({...overview,padding:{top:0,bottom:40,left:0,right:0},pitch:28,duration:reducedMotion()?0:650});
   }
   return;
  }
  if(s.mode!=='history')return;
  if(s.phase==='station'&&site){
   if(site.story.layout==='viaduct'){
    const endpoint=siteExits[1].position;
    cleanupCamera=directCamera(map,{...e,corridorPoints:[site.station.position,endpoint]},[]);
   }else{focusStation(map,site.station.position);cleanupCamera=()=>map.stop();}
   return;
  }
  if(isFinalNetwork(e)){
   map.flyTo({center:[114.045,22.638],zoom:11.35,pitch:32,bearing:-12,duration:reducedMotion()?0:850});return;
  }
  if(s.phase==='opened'&&dispatch?.scenario.stations.length){
   cleanupCamera=directCamera(map,{...e,corridorPoints:dispatch.scenario.stations.filter(b=>!b.risk||b.key).map(b=>b.position)},[]);return;
  }
  if(e.archetype==='blind_corridor'&&s.phase==='corridor'){
   cleanupCamera=directCamera(map,{...e,corridorPoints:availableRoutes(e).flatMap(c=>c.points)},[]);return;
  }
  cleanupCamera=directCamera(map,tourLine?{...e,corridorPoints:tourLine.points}:e,[]);
 }
 function endDrag(){
  if(dragId===null)return;
  if(pending&&site)useJourney.getState().set({anchor:constrainStation(site.station.position,pending)});
  pending=null;dragId=null;
  if(restorePan)map.dragPan.enable();
  canvas.style.cursor='';
  container.classList.remove('dragging-station');
  swallowClick=performance.now()+250;
  useJourney.getState().set({dragging:false});
 }
 const unsubscribe=useJourney.subscribe((s,p)=>{
  const chapter=s.index!==p.index||s.mode!==p.mode||s.recordId!==p.recordId;
  const entry=s.phase!==p.phase;
  const layout=chapter||entry||s.siteIndex!==p.siteIndex;
  if(!layout&&s.mode==='future'){
   if(s.future!==p.future){rebuild();focus();}
   else if(s.futureDraft!==p.futureDraft){
    if(s.futureDraft?.stations!==p.futureDraft?.stations||s.futureDraft?.color!==p.futureDraft?.color||s.drawing!==p.drawing)rebuildFutureDraft();
    if(s.futureDraft?.id!==p.futureDraft?.id&&s.futureDraft&&s.futureDraft.id!=='free'){
     cleanupCamera();cleanupCamera=directCamera(map,{...currentEpisode,corridorPoints:[...s.futureDraft.stations,...(s.futureDraft.branches??[]).flat()].map(st=>st.position)},[]);
    }
    if(s.futureDraft?.replace!==p.futureDraft?.replace)sketchPending=!!pointer;
   }
  }else if(layout||s.drawing!==p.drawing||s.choice!==p.choice||s.draw!==p.draw||s.draft!==p.draft||s.overrides!==p.overrides||s.historicalOnly!==p.historicalOnly){rebuild();}
  if(layout){map.getCanvas().style.cursor='';endDrag();tourTime=s.tourIndex*TICK/Math.max(1,(tourLine?.stations.length||1)-1);lastStop=-1;ui.tour=undefined;audio.pause();focus();}
  if(s.drawing!==p.drawing){map.getCanvas().style.cursor=s.drawing?'crosshair':'';if(!s.drawing)clearSketch();}
  if(!layout&&(s.fleetOrders!==p.fleetOrders||s.retrofits!==p.retrofits||s.peakRun!==p.peakRun||s.tactics!==p.tactics||s.organization!==p.organization||s.headway!==p.headway)&&dispatch)resetDispatch();
  if((s.anchor!==p.anchor||s.siteOption!==p.siteOption)&&s.phase==='station')stationChanged(s.anchor);
  if(s.dispatchLine!==p.dispatchLine)map.setPaintProperty('journey-network-line','line-width',s.dispatchLine?['case',['==',['get','key'],s.dispatchLine],6.5,4]:4);
  if(s.tourJump!==p.tourJump){
   tourTime=s.tourIndex*TICK/Math.max(1,(tourLine?.stations.length||1)-1);lastStop=-1;
   const stop=tourLine?.stations[s.tourIndex];
   if(stop)map.easeTo({center:stop.position,padding:{top:0,bottom:105,left:0,right:0},duration:reducedMotion()?0:380});
  }
  if(s.selected!==p.selected){dirty=true;refreshLabels();}
 });
 function click(e:MapMouseEvent){
  const s=useJourney.getState();if(!['history','future'].includes(s.mode)||performance.now()<swallowClick)return;
  const p:Point=[e.lngLat.lng,e.lngLat.lat];
  if(s.mode==='future'){
   const draft=s.futureDraft;
   if(!draft?.editing||!s.drawing)return;
   const preview=sketchAtPosition(p,s);
   if(preview.reason||draft.stations.length>=100&&draft.replace===null)return;
   const stations=[...draft.stations];
   const index=draft.replace??stations.length;
   const station={id:'future-'+draft.key+'-'+index,name:preview.name,position:preview.position};
   stations[index]=station;
   s.editFuture({...draft,stations,replace:null});
   return;
  }
  if(s.drawing){
   const preview=sketchPreview(currentEpisode,p,s.draw,drawTargets,spatial);
   if(!preview.reason&&s.draw.length<100)s.set({draw:[...s.draw,preview.position],choice:'draw'});
   return;
  }
  if(s.phase==='station'){
   const target=anchors.find(a=>{const q=map.project(a.position);return Math.hypot(q.x-e.point.x,q.y-e.point.y)<20;});
   if(target)s.set({anchor:target.position});
   return;
  }
  if(s.phase==='corridor'&&currentEpisode.archetype==='blind_corridor')return;
  if(dispatch){
   const station=dispatch.scenario.stations.find((_,i)=>peakScreens[i]&&Math.hypot(peakScreens[i].x-e.point.x,peakScreens[i].y-e.point.y)<34);
   if(station){
    const serves=(l:ScreenLine)=>l.stations.some(st=>stationKey(st.s.name).replace(/^深圳北站$/,'深圳北')===station.name);
    const line=station.risk?.line??screens.find(l=>l.line.key===s.dispatchLine&&serves(l))?.line.key??screens.find(serves)?.line.key;
    s.set({dispatchStation:station.name,dispatchLine:line??null,selected:null,hovered:null,drawer:'none'});return;
   }
   const hit=map.queryRenderedFeatures([[e.point.x-8,e.point.y-8],[e.point.x+8,e.point.y+8]],{layers:['journey-network-line']})
    .find(item=>dispatch!.lines.some(line=>line.key===item.properties.key));
   if(hit){s.set({dispatchLine:hit.properties.key,dispatchStation:null,selected:null,hovered:null,drawer:'none'});return;}
  }
  const st=allNodes.find(st=>Math.hypot(st.x-e.point.x,st.y-e.point.y)<16);
  if(st){s.set({selected:st.s,hovered:null});announce(st.s.name);return;}
  for(const l of screens)if(l.line.points.slice(1).some((b,i)=>pointSegment(p,l.line.points[i],b).distance<9*156543*Math.cos(p[1]*Math.PI/180)/Math.pow(2,map.getZoom()))){s.set({line:l.line.key,drawer:'growth'});break;}
 }
 function hover(e:MapMouseEvent){
  const s=useJourney.getState();if(s.mode!=='future'&&(s.mode!=='history'||s.phase==='tour'))return;
  if(s.drawing){
   pointer=[e.point.x,e.point.y];
   sketchPending=true;return;
  }
  if(s.mode==='future')return;
  if(s.phase==='station'){
   const marker=ui.stationMarker;
   map.getCanvas().style.cursor=!site?.story.options&&marker&&Math.hypot(e.point.x-marker.x,e.point.y-marker.y)<28?'grab':'';
   return;
  }
  if(s.phase==='corridor'&&currentEpisode.archetype==='blind_corridor')return;
  if(dispatch){
   const hits=map.queryRenderedFeatures([[e.point.x-5,e.point.y-5],[e.point.x+5,e.point.y+5]],{layers:['journey-network-line']});
   map.getCanvas().style.cursor=peakScreens.some(p=>Math.hypot(p.x-e.point.x,p.y-e.point.y)<34)||hits.some(item=>dispatch!.lines.some(l=>l.key===item.properties.key))?'pointer':'';
   return;
  }
  const st=allNodes.find(st=>Math.hypot(st.x-e.point.x,st.y-e.point.y)<12)?.s||null;
  if(st?.id!==s.hovered?.id)s.set({hovered:st});
 }
 function down(e:PointerEvent){
  const s=useJourney.getState(), marker=ui.stationMarker;
  if(e.button===2&&s.drawing)rightDown={x:e.clientX,y:e.clientY,moved:false};
  if(e.button!==0||s.mode!=='history'||s.phase!=='station'||!marker||site?.story.options)return;
  const bounds=container.getBoundingClientRect();
  if(Math.hypot(e.clientX-bounds.left-marker.x,e.clientY-bounds.top-marker.y)>29)return;
  e.preventDefault();e.stopImmediatePropagation();
  map.stop();restorePan=map.dragPan.isEnabled();map.dragPan.disable();
  dragId=e.pointerId;container.setPointerCapture(e.pointerId);container.classList.add('dragging-station');s.set({dragging:true});
 }
 function move(e:PointerEvent){
  if(rightDown&&Math.hypot(e.clientX-rightDown.x,e.clientY-rightDown.y)>=5)rightDown.moved=true;
  if(e.pointerId!==dragId)return;
  const bounds=container.getBoundingClientRect(),p=map.unproject([e.clientX-bounds.left,e.clientY-bounds.top]);
  pending=[p.lng,p.lat];
 }
 function up(e:PointerEvent){
  if(e.pointerId===dragId)endDrag();
  if(!rightDown)return;
  const s=useJourney.getState();
  if(e.type==='pointerup'&&e.button===2&&s.drawing&&!rightDown.moved&&Math.hypot(e.clientX-rightDown.x,e.clientY-rightDown.y)<5){
   if(s.mode==='future'&&s.futureDraft?.id==='free')s.editFuture({...s.futureDraft,stations:s.futureDraft.stations.slice(0,-1)});
   if(s.mode==='history')s.set({draw:s.draw.slice(0,-1)});
  }
  rightDown=undefined;
 }
 const noMenu=(e:MouseEvent)=>{if(useJourney.getState().drawing)e.preventDefault();};
 const leaveSketch=()=>{pointer=null;rightDown=undefined;clearSketch();};
 function clearSketch(){
  if(!sketchActive)return;
  data('journey-sketch',[]);data('journey-sketch-lit',[]);
  hint.hidden=true;estimate.hidden=true;sketchActive=false;ui.sketch=undefined;
 }
 function sketchAtPosition(point:Point,s:ReturnType<typeof useJourney.getState>){
  const draft=s.futureDraft;
  if(s.mode!=='future'||!draft)return sketchPreview(currentEpisode,point,s.draw,drawTargets,spatial);
  const occupied=draft.stations.filter((_,i)=>i!==draft.replace);
  return probeStation(point,occupied.map(st=>st.position),drawTargets,occupied,spatial,
   draft.stations[draft.replace===null?draft.stations.length-1:draft.replace-1]?.position);
 }
 function paintSketch(s:ReturnType<typeof useJourney.getState>){
  if(!s.drawing||!pointer)return;
  const {lng,lat}=map.unproject(pointer);
  const v=sketchAtPosition([lng,lat],s);
  const color=v.reason?'#b47065':v.target?'#349669':'#bb883d';
  const features=[feature('Polygon',[v.platform],{kind:'station',color})];
  if(!v.reason){
   const ring=Array.from({length:49},(_,i)=>offset(v.position,Math.cos(i*Math.PI/24)*WALK_RADIUS,Math.sin(i*Math.PI/24)*WALK_RADIUS));
   features.push(feature('Polygon',[ring],{kind:'walk'}));
   if(v.target)features.push(feature('Point',v.position,{kind:'transfer'}));
   if(v.rubber.alignment.length>1)features.push(feature('LineString',v.rubber.alignment,{kind:'rubber'}));
  }
  data('journey-sketch',features);data('journey-sketch-lit',litFootprints(v.buildings));
  const p=map.project(v.position),width=container.clientWidth,height=container.clientHeight;
  hintName.textContent=v.name;hintHeat.textContent=v.message;hintArea.textContent='📍 '+v.detail;
  hint.dataset.blocked=String(!!v.reason);hint.hidden=false;
  const x=Math.max(140,Math.min(width-140,p.x)),y=Math.max(175,Math.min(height-230,p.y-28));
  hint.style.transform='translate3d('+x+'px,'+y+'px,0) translate(-50%,-100%)';
  estimate.hidden=!!v.reason||v.rubber.alignment.length<2;
  if(!estimate.hidden){
   const q=map.project(v.rubber.alignment[Math.floor(v.rubber.alignment.length/2)]);
   estimate.textContent='+'+(v.rubber.length/1000).toFixed(1)+' km · 约 ¥'+v.rubber.cost.toFixed(1)+' 亿';
   estimate.style.transform='translate3d('+q.x+'px,'+(q.y+18)+'px,0) translateX(-50%)';
  }
  ui.sketch={name:v.name,road:v.road,position:v.position,reason:v.reason,buildings:v.buildings.length,target:v.target?.name,rubber:v.rubber.length,x:p.x,y:p.y};
  sketchActive=true;
 }
 map.on('click',click);map.on('mousemove',hover);
 container.addEventListener('contextmenu',noMenu);map.getCanvas().addEventListener('mouseleave',leaveSketch);
 container.addEventListener('pointerdown',down,true);container.addEventListener('pointermove',move);
 for(const event of ['pointerup','pointercancel','lostpointercapture'] as const)container.addEventListener(event,up);
 function circle(x:number,y:number,r:number,fill:string,stroke?:string,width=2,context=ctx){
  context.beginPath();context.arc(x,y,r,0,Math.PI*2);context.fillStyle=fill;context.fill();
  if(stroke){context.strokeStyle=stroke;context.lineWidth=width;context.stroke();}
 }
 function label(text:string,x:number,y:number,dark:boolean,size=12,context=ctx){
  context.font='600 '+size+'px "Metro Sans",sans-serif';context.textAlign='center';context.lineWidth=3;
  context.strokeStyle=dark?'#18333f':'#f3efe6';context.strokeText(text,x,y);
  context.fillStyle=dark?'#edf4e9':'#2b4a41';context.fillText(text,x,y);
 }
 function walkLine(from:Point,to:Point,color:string){
  const a=map.project(from),b=map.project(to);
  ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.strokeStyle=color;ctx.lineWidth=2;ctx.stroke();
  circle(b.x,b.y,3,color);
 }
 function paintStations(w:number,h:number,ratio:number,zoom:number,dark:boolean){
  const s=useJourney.getState(),paper=dark?'#193842':'#fff9eb',showNames=zoom>=12.8&&s.mode==='history';
  stationCtx.setTransform(ratio,0,0,ratio,0,0);stationCtx.clearRect(0,0,w,h);
  const names=new Set<string>();
  for(const l of screens)for(const st of l.stations){
   if(st.x<15||st.y<82||st.x>w-15||st.y>h-120)continue;
   circle(st.x,st.y,zoom>14?5:3.2,paper,l.line.color,zoom>14?2:1.4,stationCtx);
   if(showNames&&!names.has(st.s.name)&&!currentNames.has(st.s.name)&&!peakNames.has(stationKey(st.s.name))){
    names.add(st.s.name);label(st.s.name,st.x,st.y-10,dark,12,stationCtx);
   }
  }
  for(const [i,st] of nodes.entries()){
   if(st.x<15||st.y<85||st.x>w-15||st.y>h-140)continue;
   circle(st.x,st.y,4.5,paper,st.color,2,stationCtx);
   if(showNames||i===0||i===nodes.length-1||st.s.id===s.selected?.id||s.drawing&&st.s.id.startsWith('draw-'))label(st.s.name,st.x,st.y-11,dark,12,stationCtx);
  }
  for(const st of routeNodes){
   if(st.x<15||st.y<85||st.x>w-15||st.y>h-140)continue;
   stationCtx.globalAlpha=st.selected?1:.68;circle(st.x,st.y,st.selected?4.3:3.2,paper,st.color,2,stationCtx);
  }
  if(story){
   for(const [index,point] of story.endpoints.entries()){
    const p=map.project(point);
    label(index===0?'出发 · '+story.from:'到达 · '+story.to,p.x,p.y-13,dark,12,stationCtx);
   }
  }
  stationCtx.globalAlpha=1;
 }
 function draw(now:number){
  frame=requestAnimationFrame(draw);if(document.hidden)return;
  if(now+.65<nextPaint)return;
  nextPaint=Math.max(nextPaint+framePeriod,now+framePeriod*.38);
  const start=performance.now(),dt=last?Math.min(.06,(now-last)/1000):0;last=now;
  const s=useJourney.getState(),zoom=map.getZoom(),w=container.clientWidth,h=container.clientHeight,ratio=devicePixelRatio||1;
  const width=Math.round(w*ratio),height=Math.round(h*ratio);
  if(canvas.width!==width||canvas.height!==height){stationCanvas.width=canvas.width=width;stationCanvas.height=canvas.height=height;dirty=true;}
  if(pending&&site){const anchor=constrainStation(site.station.position,pending);pending=null;s.set({anchor});}
  if(s.drawing&&pointer&&(sketchPending||dirty)&&now-sketchAt>=40&&!map.isMoving()){
   paintSketch(s);sketchPending=false;sketchAt=now;
  }
  const theme=useStore.getState().theme,dark=theme==='dark',paper=dark?'#193842':'#fff9eb';
  if(dirty||theme!==lastTheme){
   if(dirty){project();if(s.drawing&&pointer)sketchPending=true;}
   paintStations(w,h,ratio,zoom,dark);lastTheme=theme;
  }
  time+=dt*s.speed;
  ctx.setTransform(ratio,0,0,ratio,0,0);ctx.clearRect(0,0,w,h);
  let trains=0,cars=0,drawn=0,expressCount=0;
  const dispatchDelta=s.whitepaper?0:dt*s.speed*PEAK_CLOCK_RATE;
  dispatchTime+=dispatchDelta;
  const pointOn=(l:ScreenLine,from:number,to:number,progress:number)=>{
   const a=l.stations[from].d,b=l.stations[to].d;
   return a+(b-a)*progress;
  };
  const drawTrain=(l:ScreenLine,d:number,direction:number,express=false,lane=0)=>{
   const p=samplePath(l.path,d);
   if(p.x< -100||p.x>w+100||p.y< -100||p.y>h+100)return;
   cars+=paintTrain(ctx,l.path,d,direction,l.line.color,zoom,s.mode==='future',express,lane);drawn++;
   if(express)expressCount++;
  };
  for(const l of screens){
   const service=dispatch?.lines.find(line=>line.key===l.line.key);
   if(service){
    const regular:{d:number;direction:number;key:number}[]=[];
    for(const run of service.services)for(let i=0;i<run.count;i++){
     trains++;
     const train=servicePosition(run,i,dispatchTime);
     const d=pointOn(l,train.from,train.to,train.fraction),express=run.mode==='express';
     const atStop=train.fraction===0||train.fraction===1;
     drawTrain(l,d,train.direction,express,express&&!atStop?train.direction*5:0);
     if(probe&&run.mode==='local')regular.push({d,direction:train.direction,key:i});
     if(express&&probe)for(const other of regular){
      if(other.direction!==train.direction)continue;
      const key=l.line.key+'/'+i+'/'+other.key+'/'+train.direction;
      const delta=(d-other.d)*train.direction,prior=passing.get(key);
      if(prior?.frame===drawnFrames-1&&prior.delta<0&&delta>=0&&delta-prior.delta<42)overtakes++;
      passing.set(key,{delta,frame:drawnFrames});
     }
    }
    continue;
   }
   const count=Math.min(10,Math.max(1,Math.ceil(l.cycle/(s.headway/20))));
   for(const direction of [1,-1])for(let i=0;i<count;i++){
    trains++;
    const orbit=(time+i*l.cycle/count)%l.cycle,phase=direction>0?orbit:l.cycle-orbit;
    let k=1;while(k<l.times.length-1&&l.times[k]<phase)k++;
    const travel=l.times[k]-l.times[k-1]-.65,elapsed=phase-l.times[k-1];
    drawTrain(l,pointOn(l,k-1,k,Math.max(0,Math.min(1,elapsed/Math.max(.01,travel)))),direction);
   }
  }
  if(s.mode==='history'&&s.phase==='station'&&site&&pointerAnchor&&walk){
   ui.stationMarker=map.project(pointerAnchor);
   paintSiteDiagram(ctx,map,site,pointerAnchor,walk,siteExits,anchors,s.siteOption,paper,
    (text,x,y,size)=>label(text,x,y,dark,size));
  }else ui.stationMarker=undefined;
  if(s.phase==='tour'&&site&&s.anchor){
   const p=map.project(site.station.position),q=map.project(s.anchor);
   if(distance(site.station.position,s.anchor)>2)walkLine(s.anchor,site.station.position,'#bd8a55');
   circle(p.x,p.y,10,paper,'#bd8a55',3);
   label('当年建成 · '+site.station.name,p.x,p.y-17,dark);
   if(distance(site.station.position,s.anchor)>2)label('你的站位',q.x,q.y+24,dark);
  }
  if(s.phase==='tour'&&tourPath&&tourStops.length){
   const count=tourStops.length,units=tourTime/TICK*Math.max(0,count-1);
   const i=Math.min(count-1,Math.floor(units+.0001)),a=tourStops[i],b=tourStops[Math.min(count-1,i+1)];
   const step=Math.min(1,Math.max(0,(units-i-.26)/.74)),d=a.d+(b.d-a.d)*step;
   const p=samplePath(tourPath,d);
   circle(a.x,a.y,15,'#469e8550',tone);
   const tourCars=paintTrain(ctx,tourPath,d,1,tourLine!.color,Math.max(13.3,zoom),true);
   ui.tour={x:a.x,y:a.y,name:a.s.name,cars:tourCars};
   const bubble=document.getElementById('journey-tour-stop');
   if(bubble)bubble.style.transform='translate3d('+Math.max(125,Math.min(w-125,a.x))+'px,'+Math.max(155,Math.min(h-175,a.y-21))+'px,0) translate(-50%,-100%)';
   if(lastStop!==i){
    lastStop=i;announce(a.s.name);if(s.tourIndex!==i)s.set({tourIndex:i});
    if((p.x<100||p.x>w-100||p.y<130||p.y>h-170)&&!map.isMoving())map.easeTo({center:a.s.position,padding:{top:10,bottom:110,left:0,right:0},duration:reducedMotion()?0:420});
   }
   if(!s.tourPaused)tourTime=Math.min(TICK,tourTime+dt*s.speed);
  }
  if(peak&&dispatch){
   peakClock+=dispatchDelta;
   if(peakClock>=2&&!peak.passed&&!peak.failed){
    const next=stepDispatch(peak,peakClock,dispatch);
    peak=next;peakClock=0;ui.service=peak;
    if(next.passed)s.awardPeak();
   }
   const scenario=dispatch.scenario;
   for(const [i,p] of peakScreens.entries()){
    if(peak.elapsed>=dispatch.wave.start&&peak.elapsed<dispatch.wave.end&&dispatch.wave.stations.includes(i)){
     const pulse=(dispatchTime%48)/48;
     ctx.globalAlpha=(1-pulse)*.7;circle(p.x,p.y,29+pulse*40,'#e4aa6520','#d88943',2);ctx.globalAlpha=1;
    }
    const q=peak.queues[i],good=q===0,color=good?'#4ebfa1':'#d06749',station=scenario.stations[i];
    const wave=(dispatchTime-peak.lastBoarded[i])/59;
    if(wave>=0&&wave<1){ctx.globalAlpha=1-wave;circle(p.x,p.y,19+wave*45,'#85dbb335','#61ca9f',3);ctx.globalAlpha=1;}
    if(s.dispatchStation===station.name)circle(p.x,p.y,41,'#cdb47526',paper,2);
    circle(p.x,p.y,15+Math.min(25,q/145),good?'#48caa344':'#e0a06550',color,2.5);
    label(station.name+' · '+Math.round(q).toLocaleString(),p.x,p.y-30,dark,13);
    if(station.risk)label('换乘 '+station.risk.meters+' m',p.x,p.y+38,dark,11);
   }
   if(probe)ui.dispatch={stations:peakScreens.map((p,i)=>({...p,name:scenario.stations[i].name})),express:expressCount,overtakes,arrivals:peak.arrivalCount};
  }
  ui.network={lines:lineCount,stations:networkStations,trains,carriages:trains*4,rewritten};
  const cpu=performance.now()-start;
  ui.render={cpu,drawnTrains:drawn,drawnCars:cars,frames:++drawnFrames};
  if(probe){
   if(frameTimes.length>=1800)frameTimes.shift();
   frameTimes.push({at:now,cpu});
  }
 }
 if(probe)ui.paintedFrames=frameTimes;
 rebuild();focus();frame=requestAnimationFrame(draw);
 return ()=>{
  endDrag();cancelAnimationFrame(frame);unsubscribe();cleanupCamera();audio.pause();map.off('move',invalidate);map.off('resize',invalidate);map.off('click',click);map.off('mousemove',hover);
  container.removeEventListener('pointerdown',down,true);container.removeEventListener('pointermove',move);
  for(const event of ['pointerup','pointercancel','lostpointercapture'] as const)container.removeEventListener(event,up);
  container.removeEventListener('contextmenu',noMenu);map.getCanvas().removeEventListener('mouseleave',leaveSketch);
  canvas.remove();stationCanvas.remove();hint.remove();estimate.remove();ui.sketch=undefined;onLabels([]);
 };
}
