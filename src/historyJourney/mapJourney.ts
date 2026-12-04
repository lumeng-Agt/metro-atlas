import type {Map as MLMap,GeoJSONSource,MapMouseEvent} from 'maplibre-gl';
import type {Feature,FeatureCollection} from 'geojson';
import type {HistoryData,HistoryStation,Point} from '../types';
import {distance,offset,pointSegment} from '../engine';
import {useStore} from '../store';
import {availableRoutes,chosenCorridor,currentSite,decisionView,journeyPeak,liveOverrides,tourCorridor,useJourney} from './state';
import {litFootprints} from '../buildingFootprints';
import {WALK_RADIUS} from '../smartPreview';
import {sketchPreview} from './sketch';
import {corridorMetrics,drawnStations,smoothTrack,stationKey,type JourneyLine,type SpatialContext} from './model';
import {constrainStation,hasPeak,initialPeak,isFinalNetwork,journeyNetwork,ORGANIZATIONS,peakCosts,peakStep,stationAnchors,stationMetrics,type PeakProgress,type PeakScenario} from './decisions';
import {directCamera,focusStation} from './cameraDirector';
import {paintTrain,screenPath,samplePath,type ScreenPath} from '../simulation/trainSprites';

const fc=(features:Feature[]):FeatureCollection=>({type:'FeatureCollection',features});
const feature=(type:'LineString'|'Polygon'|'Point',coordinates:unknown,properties:Record<string,unknown>):Feature=>({type:'Feature',geometry:{type,coordinates} as Feature['geometry'],properties});
type ScreenStation={s:HistoryStation;color:string;x:number;y:number;d:number};
interface ScreenLine {line:JourneyLine;path:ScreenPath;stations:ScreenStation[];durations:number[];cycle:number;express:boolean;stops:ScreenStation[];fullDurations:number[];fullCycle:number}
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
 for(const id of ['journey-network','journey-options','journey-lit','journey-sketch','journey-sketch-lit'])map.addSource(id,{type:'geojson',data:fc([])});
 map.addLayer({id:'journey-lit-fill',type:'fill-extrusion',source:'journey-lit',paint:{'fill-extrusion-color':'#e3b857','fill-extrusion-height':['get','height'],'fill-extrusion-opacity':.5}},'ghost-glow');
 map.addLayer({id:'journey-network-case',type:'line',source:'journey-network',layout:{'line-join':'round','line-cap':'round'},paint:{'line-color':'#fff9ed','line-width':7,'line-opacity':.85}});
 map.addLayer({id:'journey-network-line',type:'line',source:'journey-network',layout:{'line-join':'round','line-cap':'round'},paint:{'line-color':['get','color'],'line-width':4,'line-opacity':.92}});
 map.addLayer({id:'journey-option-glow',type:'line',source:'journey-options',layout:{'line-join':'round','line-cap':'round'},paint:{'line-color':['get','color'],'line-width':17,'line-opacity':.13}});
 map.addLayer({id:'journey-option-line',type:'line',source:'journey-options',layout:{'line-join':'round','line-cap':'round'},paint:{'line-color':['get','color'],'line-width':['case',['get','solid'],5,3],'line-opacity':['case',['get','muted'],.48,.94],'line-dasharray':['case',['get','solid'],['literal',[1,0]],['literal',[2,1.25]]]}});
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
 let network:JourneyLine[]=[],ghost:JourneyLine[]=[],screens:ScreenLine[]=[],stations:HistoryStation[]=[],nodes:ScreenStation[]=[],allNodes:ScreenStation[]=[],tourPath:ScreenPath|undefined,tourStops:ScreenStation[]=[],networkStations=0,rewritten=0;
 let scenario:PeakScenario|undefined,peak:PeakProgress|undefined,peakClock=0,passedAt=0,peakScreens:{x:number;y:number}[]=[];
 let dragId:number|null=null,pending:Point|null=null,restorePan=false;
 let site:ReturnType<typeof currentSite>=null,anchors:ReturnType<typeof stationAnchors>=[],walk:ReturnType<typeof stationMetrics>|null=null;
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
 }
 function rebuild(){
  const s=useJourney.getState(),e=currentEpisode=decisionView(s.episodes[s.index],s);
  if(!e)return;
  const menu=s.mode==='menu',opened=s.phase==='opened',date=menu?'2026-10-01':e.date;
  network=journeyNetwork(history,date,menu||opened,menu?{}:liveOverrides(s));
  rewritten=menu||s.historicalOnly?0:Object.values(s.overrides).filter(o=>history.records.some(r=>r.id===o.recordId&&(opened?r.date<=date:r.date<date))).length;
  ghost=!menu&&s.historicalOnly&&Object.keys(s.overrides).length?journeyNetwork(history,date,opened,s.overrides).filter((l,i)=>l.points.some((p,j)=>p[0]!==network[i].points[j]?.[0]||p[1]!==network[i].points[j]?.[1])):[];
  data('journey-network',network.map(l=>feature('LineString',l.points,{color:l.color,key:l.key})));
  drawTargets=network.flatMap(l=>l.stations);
  const actual=chosenCorridor(e,{choice:'actual',draw:[]}),chosen=chosenCorridor(e,s);
  const blind=e.archetype==='blind_corridor'&&s.phase==='corridor';
  routes=blind&&!s.drawing?availableRoutes(e):[];
  site=s.phase==='station'||s.phase==='tour'?currentSite(e,s):null;
  anchors=site&&s.phase==='station'?stationAnchors(site,spatial):[];
  stationChanged(s.anchor);
  tourLine=s.phase==='tour'?tourCorridor(e,s):null;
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
  if(!menu&&opened&&hasPeak(e)){
   scenario=journeyPeak(e,s,spatial,network);
   peak=initialPeak(scenario);peakClock=0;passedAt=0;
  }else{scenario=undefined;peak=undefined;}
  ui.service=peak;
 }
 function project(){
  const s=useJourney.getState(), zoom=map.getZoom(),mode=s.phase==='opened'?s.organization:'local',pattern=ORGANIZATIONS[mode];
  peakNames=new Set(scenario?.stations.map(b=>b.name));
  screens=network.map(line=>{
   const path=screenPath(line.points.map(p=>map.project(p)));
   const all=line.stations.map((st,i)=>toScreen(st,line.color,path.lengths[i*12]));
   const relevant=line.stations.some(st=>peakNames.has(stationKey(st.name)));
   const express=mode==='express'&&relevant&&all.length>=7;
   const core=mode==='short'&&relevant&&all.length>=7;
   const hub=all.findIndex(st=>peakNames.has(stationKey(st.s.name)));
   const start=core?Math.max(0,hub-3):0, end=core?Math.min(all.length,hub+5):all.length;
   const stops=all.slice(start,end).filter((st,i,a)=>!express||i===0||i===a.length-1||i%pattern.eligibleStride===0||peakNames.has(stationKey(st.s.name)));
   const timetable=(served:ScreenStation[],speed:number)=>{
    const span=[0];
    for(let i=1;i<served.length;i++)span.push(span[i-1]+(served[i].d===served[i-1].d?0:distance(served[i-1].s.position,served[i].s.position)/speed)+.65);
    return span;
   };
   const durations=timetable(stops,express?390:275),fullDurations=core||express?timetable(all,275):durations;
   return {line,path,stations:all,durations,cycle:durations.at(-1)!+.65,express,stops,fullDurations,fullCycle:fullDurations.at(-1)!+.65};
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
  peakScreens=scenario?.stations.map(b=>map.project(b.position))||[];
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
  if(s.mode!=='history')return;
  if(s.phase==='station'&&site){focusStation(map,site.station.position);cleanupCamera=()=>map.stop();return;}
  if(isFinalNetwork(e)){
   map.flyTo({center:[114.045,22.638],zoom:11.35,pitch:32,bearing:-12,duration:reducedMotion()?0:850});return;
  }
  if(s.phase==='opened'&&scenario?.stations.length){
   cleanupCamera=directCamera(map,{...e,corridorPoints:scenario.stations.filter(b=>!b.risk||b.key).map(b=>b.position)},[]);return;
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
  const layout=chapter||entry||s.planning!==p.planning;
  if(layout||s.drawing!==p.drawing||s.choice!==p.choice||s.draw!==p.draw||s.overrides!==p.overrides||s.historicalOnly!==p.historicalOnly){rebuild();}
  if(layout){map.getCanvas().style.cursor='';endDrag();tourTime=s.tourIndex*TICK/Math.max(1,(tourLine?.stations.length||1)-1);lastStop=-1;ui.tour=undefined;audio.pause();focus();}
  if(s.drawing!==p.drawing){map.getCanvas().style.cursor=s.drawing?'crosshair':'';if(!s.drawing)clearSketch();}
  if(s.fleetOrders!==p.fleetOrders||s.retrofits!==p.retrofits||s.peakRun!==p.peakRun){
   if(scenario&&s.phase==='opened'){
    scenario=journeyPeak(currentEpisode,s,spatial,network);
    peak=initialPeak(scenario);ui.service=peak;peakClock=0;passedAt=0;dirty=true;
   }
  }
  if(s.organization!==p.organization||s.headway!==p.headway){
   if(scenario&&peak?.failed){peak=initialPeak(scenario);ui.service=peak;peakClock=0;}
   if(s.organization!==p.organization)dirty=true;
  }
  if(s.anchor!==p.anchor&&s.phase==='station')stationChanged(s.anchor);
  if(s.tourJump!==p.tourJump){
   tourTime=s.tourIndex*TICK/Math.max(1,(tourLine?.stations.length||1)-1);lastStop=-1;
   const stop=tourLine?.stations[s.tourIndex];
   if(stop)map.easeTo({center:stop.position,padding:{top:0,bottom:105,left:0,right:0},duration:reducedMotion()?0:380});
  }
  if(s.selected!==p.selected){dirty=true;refreshLabels();}
 });
 function click(e:MapMouseEvent){
  const s=useJourney.getState();if(s.mode!=='history'||performance.now()<swallowClick)return;
  const p:Point=[e.lngLat.lng,e.lngLat.lat];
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
  const st=allNodes.find(st=>Math.hypot(st.x-e.point.x,st.y-e.point.y)<16);
  if(st){s.set({selected:st.s,hovered:null});announce(st.s.name);return;}
  for(const l of screens)if(l.line.points.slice(1).some((b,i)=>pointSegment(p,l.line.points[i],b).distance<9*156543*Math.cos(p[1]*Math.PI/180)/Math.pow(2,map.getZoom()))){s.set({line:l.line.key,drawer:'growth'});break;}
 }
 function hover(e:MapMouseEvent){
  const s=useJourney.getState();if(s.mode!=='history'||s.phase==='tour')return;
  if(s.drawing){
   pointer=[e.point.x,e.point.y];
   sketchPending=true;return;
  }
  if(s.phase==='station'){
   const marker=ui.stationMarker;
   map.getCanvas().style.cursor=marker&&Math.hypot(e.point.x-marker.x,e.point.y-marker.y)<28?'grab':'';
   return;
  }
  if(s.phase==='corridor'&&currentEpisode.archetype==='blind_corridor')return;
  const st=allNodes.find(st=>Math.hypot(st.x-e.point.x,st.y-e.point.y)<12)?.s||null;
  if(st?.id!==s.hovered?.id)s.set({hovered:st});
 }
 function down(e:PointerEvent){
  const s=useJourney.getState(), marker=ui.stationMarker;
  if(e.button===2&&s.drawing)rightDown={x:e.clientX,y:e.clientY,moved:false};
  if(e.button!==0||s.phase!=='station'||!marker)return;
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
  if(e.type==='pointerup'&&e.button===2&&s.drawing&&!rightDown.moved&&Math.hypot(e.clientX-rightDown.x,e.clientY-rightDown.y)<5)s.set({draw:s.draw.slice(0,-1)});
  rightDown=undefined;
 }
 const noMenu=(e:MouseEvent)=>{if(useJourney.getState().drawing)e.preventDefault();};
 const leaveSketch=()=>{pointer=null;rightDown=undefined;clearSketch();};
 function clearSketch(){
  if(!sketchActive)return;
  data('journey-sketch',[]);data('journey-sketch-lit',[]);
  hint.hidden=true;estimate.hidden=true;sketchActive=false;ui.sketch=undefined;
 }
 function paintSketch(s:ReturnType<typeof useJourney.getState>){
  if(!s.drawing||!pointer)return;
  const {lng,lat}=map.unproject(pointer);
  const v=sketchPreview(currentEpisode,[lng,lat],s.draw,drawTargets,spatial);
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
  let trains=0,cars=0,drawn=0;
  const operationalHeadway=scenario?peakCosts(scenario,s.headway,s.organization).actualHeadway:s.headway;
  for(const l of screens){
   const mixed=l.fullDurations!==l.durations;
   const count=Math.min(10,Math.max(mixed?3:1,Math.ceil(l.fullCycle/(operationalHeadway/20))));
   for(const direction of [1,-1])for(let i=0;i<count;i++){
    trains++;
    const special=mixed&&i%2===1,stops=special?l.stops:l.stations,timetable=special?l.durations:l.fullDurations,cycle=special?l.cycle:l.fullCycle;
    const cyclePhase=(time+i*cycle/count)%cycle,phase=direction>0?cyclePhase:cycle-cyclePhase;
    let k=1;while(k<timetable.length-1&&timetable[k]<phase)k++;
    const travel=timetable[k]-timetable[k-1]-.65, elapsed=phase-timetable[k-1];
    const a=stops[k-1],b=stops[k];if(!a||!b)continue;
    const d=a.d+(b.d-a.d)*Math.max(0,Math.min(1,elapsed/Math.max(.01,travel))),p=samplePath(l.path,d);
    if(p.x< -100||p.x>w+100||p.y< -100||p.y>h+100)continue;
    cars+=paintTrain(ctx,l.path,d,direction,special&&l.express?'#418f85':l.line.color,zoom);drawn++;
    if(special&&l.express&&elapsed<travel){ctx.strokeStyle='#66b9ac80';ctx.lineWidth=1.5;const tail=samplePath(l.path,d-direction*18);ctx.beginPath();ctx.moveTo(tail.x,tail.y);ctx.lineTo(p.x,p.y);ctx.stroke();}
   }
  }
  if(s.phase==='station'&&site&&pointerAnchor&&walk){
   const p=map.project(pointerAnchor);ui.stationMarker={x:p.x,y:p.y};
   ctx.setLineDash([5,4]);
   for(const target of walk.landmarks)walkLine(pointerAnchor,target.position,'#358e73aa');
   for(const target of walk.links)walkLine(pointerAnchor,target.position,'#d08150');
   if(walk.street.name)walkLine(pointerAnchor,walk.street.position,'#809aa7');
   ctx.setLineDash([]);
   for(const [i,a] of anchors.entries()){
    const q=map.project(a.position);
    if(Math.hypot(q.x-p.x,q.y-p.y)<15)continue;
    circle(q.x,q.y,10,paper,'#9b8258');label('ABC'[i],q.x,q.y+4,dark,11);
   }
   circle(p.x,p.y,22,'#4c9b7f38');circle(p.x,p.y,11,paper,walk.cost>=.6?'#c36d4a':tone,4);
   label('拖动站位',p.x,p.y-19,dark);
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
  if(peak&&scenario){
   peakClock+=dt*s.speed;
   if(peakClock>=.16&&!peak.passed&&!peak.failed){
    peak=peakStep(peak,peakClock*66,s.headway,s.organization,scenario);peakClock=0;ui.service=peak;
    if(peak.passed&&!passedAt){passedAt=time;s.awardPeak();}
   }
   for(const [i,p] of peakScreens.entries()){
    const q=peak.queues[i], good=q<600, color=good?'#4ebfa1':'#cc7951';
    const wave=passedAt?Math.min(1,(time-passedAt)/2):0;
    if(wave>0&&wave<1){ctx.globalAlpha=1-wave;circle(p.x,p.y,18+wave*49,'#70d8b82a','#64d8b1',3);ctx.globalAlpha=1;}
    circle(p.x,p.y,15+Math.min(25,q/145),good?'#48caa344':'#e0a06550',color,2.5);
    label(scenario.stations[i].name+' · '+Math.round(q).toLocaleString(),p.x,p.y-30,dark,13);
    if(scenario.stations[i].risk)label('⚠ 换乘通道偏远',p.x,p.y+38,dark,11);
   }
  }
  ui.network={lines:network.length,stations:networkStations,trains,carriages:trains*4,rewritten};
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
