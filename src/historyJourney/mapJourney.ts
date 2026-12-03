import type {Map as MLMap,GeoJSONSource,MapMouseEvent} from 'maplibre-gl';
import type {Feature,FeatureCollection} from 'geojson';
import type {HistoryData,HistoryStation,Point} from '../types';
import {distance,offset,pointSegment} from '../engine';
import {useStore} from '../store';
import {useJourney} from './state';
import {corridors,corridorMetrics,corridorHit,episodeView,keyStation,networkAt,smoothTrack,stationAnchors,transferMetrics,serviceStep,type Corridor,type JourneyLine,SpatialContext} from './model';
import {directCamera,focusStation} from './cameraDirector';
import {paintTrain,screenPath,samplePath,nearestPathDistance,type ScreenPath} from '../simulation/trainSprites';

const fc=(features:Feature[]):FeatureCollection=>({type:'FeatureCollection',features});
const feature=(type:'LineString'|'Point'|'Polygon',coordinates:unknown,properties:Record<string,unknown>):Feature=>({type:'Feature',geometry:{type,coordinates} as Feature['geometry'],properties});
interface ScreenLine {line:JourneyLine;path:ScreenPath;stations:{s:HistoryStation;color:string;x:number;y:number;d:number}[];durations:number[];cycle:number}
export function attachJourney(map:MLMap,history:HistoryData,spatial:SpatialContext){
 const canvas=document.createElement('canvas');canvas.className='journey-canvas';map.getContainer().appendChild(canvas);const ctx=canvas.getContext('2d')!;
 for(const id of ['journey-network','journey-options','journey-lit','journey-walk'])map.addSource(id,{type:'geojson',data:fc([])});
 map.addLayer({id:'journey-lit-fill',type:'fill-extrusion',source:'journey-lit',paint:{'fill-extrusion-color':'#e3b857','fill-extrusion-height':['get','height'],'fill-extrusion-opacity':.6}},'ghost-glow');
 map.addLayer({id:'journey-network-case',type:'line',source:'journey-network',layout:{'line-join':'round','line-cap':'round'},paint:{'line-color':'#fff9ed','line-width':7,'line-opacity':.85}});
 map.addLayer({id:'journey-network-line',type:'line',source:'journey-network',layout:{'line-join':'round','line-cap':'round'},paint:{'line-color':['get','color'],'line-width':4,'line-opacity':.92}});
 map.addLayer({id:'journey-option-glow',type:'line',source:'journey-options',layout:{'line-join':'round','line-cap':'round'},paint:{'line-color':['get','color'],'line-width':['case',['get','selected'],19,7],'line-opacity':['case',['get','selected'],.16,.06]}});
 map.addLayer({id:'journey-option-line',type:'line',source:'journey-options',layout:{'line-join':'round','line-cap':'round'},paint:{'line-color':['get','color'],'line-width':['case',['get','selected'],5,2.5],'line-dasharray':[3,1.2],'line-opacity':['case',['get','selected'],1,.5]}});
 map.addLayer({id:'journey-walk-line',type:'line',source:'journey-walk',paint:{'line-color':'#ca7950','line-width':2.4,'line-dasharray':[2,2]}});
 const data=(id:string,features:Feature[])=>(map.getSource(id) as GeoJSONSource).setData(fc(features));
 let network:JourneyLine[]=[],options:Corridor[]=[],screens:ScreenLine[]=[],currentStations:{s:HistoryStation;color:string;x:number;y:number}[]=[],tourPaths:{path:ScreenPath;color:string}[]=[],demand:{path:ScreenPath;label:string}[]=[],cameraCleanup=()=>{},dirty=true;
 let frame=0,last=0,time=0,tourTime=0,service={queue:2100,delivered:0,elapsed:0},lastService=0,lastSubtitle='',lastAnnouncement=-30,active=false,networkStations=0;
 const audio=new Audio();audio.volume=.45;
 const announce=(name:string)=>{const s=useJourney.getState();if(s.subtitle!==name)s.set({subtitle:name});if(!s.audio)return;const clip=history.clips.find(c=>c.name===name);if(clip){audio.pause();audio.src='./'+clip.path;audio.play().catch(()=>{});}};
 const invalidate=()=>{dirty=true;};map.on('move',invalidate);map.on('resize',invalidate);
 function rebuild(){
  const s=useJourney.getState();active=s.mode!=='sandbox';if(!active){canvas.style.display='none';for(const id of ['journey-network','journey-options','journey-lit','journey-walk'])data(id,[]);return;}
  canvas.style.display='';const e=episodeView(s.episodes[s.index],s.recordId);if(!e)return;
  network=networkAt(history,s.mode==='menu'?'2026-10-01':e.date,s.mode==='menu'||s.phase==='opened');
  options=corridors(e);if(s.choice==='draw'&&s.draw.length>1)options.push({id:'draw',label:'亲手试画',description:'你的走廊试演',color:'#9373bd',points:s.draw,stations:s.draw.map((p,i)=>({id:'draw-'+i,name:'试画站位 '+(i+1),position:p})),express:false});
  const showOptions=s.mode==='history'&&s.phase!=='opened';
  data('journey-network',network.map(l=>feature('LineString',l.points,{color:l.color,key:l.key})));
  data('journey-options',showOptions?options.filter(c=>s.phase!=='tour'||c.id==='actual').flatMap(c=>(c.sections||[c.points]).map(points=>feature('LineString',smoothTrack(points),{color:c.color,id:c.id,selected:s.choice===c.id}))):[]);
  const chosen=options.find(c=>c.id===s.choice)||options[0];
  const metrics=showOptions?corridorMetrics(chosen,spatial):null;if(metrics&&s.phase==='station'&&s.anchor)metrics.boxes=spatial.nearby(s.anchor);
  data('journey-lit',metrics?metrics.boxes.slice(0,1600).map(b=>feature('Polygon',[[[b[1],b[2]],[b[3],b[2]],[b[3],b[4]],[b[1],b[4]],[b[1],b[2]]]],{height:b[5]})):[]);
  const hub=keyStation(e);if(s.phase==='station'&&hub&&s.anchor){data('journey-walk',[feature('LineString',[hub.position,s.anchor],{}),...[-1,0,1].map(i=>feature('LineString',[s.anchor!,offset(hub.position,-120+i*130,160+i*50)],{}))]);}else data('journey-walk',[]);
  dirty=true;
  networkStations=new Set(network.flatMap(l=>l.stations.map(st=>st.name))).size;window.__SZ_JOURNEY.network={lines:network.length,stations:networkStations,trains:0,carriages:0};
 }
 function project(){
  const s=useJourney.getState(),e=episodeView(s.episodes[s.index],s.recordId);screens=network.map(line=>{
   const path=screenPath(line.points.map(p=>map.project(p))),stations=line.stations.map(st=>{const p=map.project(st.position);return {s:st,color:line.color,x:p.x,y:p.y,d:nearestPathDistance(path,p)};});
   const durations=[0];for(let i=1;i<line.stations.length;i++)durations.push(durations[i-1]+distance(line.stations[i-1].position,line.stations[i].position)/275+.65);
   return {line,path,stations,durations,cycle:(durations.at(-1)||1)+.65};
  });
  tourPaths=e.focus.flatMap(r=>{const c=corridors({...e,focus:[r]})[0];return (c.sections||[c.points]).map(points=>({path:screenPath(smoothTrack(points).map(p=>map.project(p))),color:r.color}));});
  currentStations=e.focus.flatMap(r=>r.stations.map(st=>({s:st,color:r.color,...map.project(st.position)}))).filter((st,i,a)=>a.findIndex(v=>v.s.name===st.s.name)===i);
  // Demand follows named station areas, not arbitrary city-wide particles.
  const sts=e.focus[0].stations;
  demand=[];for(let i=0;i<Math.min(5,sts.length-1);i++){
   const a=sts[Math.floor(i*(sts.length-1)/Math.min(5,sts.length-1))],b=sts[Math.floor((i+1)*(sts.length-1)/Math.min(5,sts.length-1))],p=a.position,q=b.position;
   const arc=Array.from({length:45},(_,k)=>{const t=k/44;return [p[0]+(q[0]-p[0])*t-(q[1]-p[1])*.25*Math.sin(Math.PI*t),p[1]+(q[1]-p[1])*t+(q[0]-p[0])*.25*Math.sin(Math.PI*t)] as Point;});
   demand.push({path:screenPath(arc.map(p=>map.project(p))),label:a.name+' → '+b.name});
  }
  dirty=false;
 }
 const sub=useJourney.subscribe((s,p)=>{
  if(s.index!==p.index||s.mode!==p.mode||s.recordId!==p.recordId){service={queue:2100,delivered:0,elapsed:0};tourTime=0;lastService=time;lastSubtitle='';audio.pause();rebuild();cameraCleanup();if(s.mode==='history')cameraCleanup=directCamera(map,episodeView(s.episodes[s.index],s.recordId),networkAt(history,s.episodes[s.index].date,false));}
  else if(s.phase!==p.phase||s.choice!==p.choice||s.draw!==p.draw||s.anchor!==p.anchor){rebuild();if(s.phase==='tour')tourTime=0;if(s.phase==='station'&&s.phase!==p.phase){const hub=keyStation(episodeView(s.episodes[s.index],s.recordId));if(hub)focusStation(map,hub.position);}}
 });
 function click(e:MapMouseEvent){const s=useJourney.getState();if(s.mode!=='history')return;
  const p:Point=[e.lngLat.lng,e.lngLat.lat];
  if(s.drawing){if(s.draw.length<100)s.set({draw:[...s.draw,p],choice:'draw'});return;}
  const station=currentStations.concat(screens.flatMap(l=>l.stations)).find(st=>Math.hypot(st.x-e.point.x,st.y-e.point.y)<16);
  if(s.phase==='station'){const hub=keyStation(episodeView(s.episodes[s.index],s.recordId));if(hub){const anchors=stationAnchors(hub),anchor=anchors.find(a=>{const q=map.project(a.position);return Math.hypot(q.x-e.point.x,q.y-e.point.y)<25;});if(anchor){s.set({anchor:anchor.position});return;}}}
  if(station){s.set({selected:station.s,hovered:null});announce(station.s.name);return;}
  if(s.phase==='corridor'){const other=options.filter(c=>c.id!==s.choice).find(c=>corridorHit(p,c,Math.max(80,400/Math.pow(2,map.getZoom()-13))));if(other){s.set({choice:other.id});return;}}
  for(const l of screens)if(l.line.points.slice(1).some((b,i)=>pointSegment(p,l.line.points[i],b).distance<9*156543*Math.cos(p[1]*Math.PI/180)/Math.pow(2,map.getZoom()))){s.set({line:l.line.key,drawer:'growth'});break;}
 }
 function hover(e:MapMouseEvent){const s=useJourney.getState();if(s.mode!=='history'||s.drawing)return;const st=currentStations.concat(screens.flatMap(l=>l.stations)).find(st=>Math.hypot(st.x-e.point.x,st.y-e.point.y)<12)?.s||null;if(st?.id!==s.hovered?.id)s.set({hovered:st});}
 map.on('click',click);map.on('mousemove',hover);
 function draw(now:number){
  frame=requestAnimationFrame(draw);if(document.hidden)return;const start=performance.now(),s=useJourney.getState(),dt=last?Math.min(.06,(now-last)/1000):0;last=now;if(!active||!s.episodes.length)return;
  const w=map.getContainer().clientWidth,h=map.getContainer().clientHeight,ratio=devicePixelRatio||1;if(canvas.width!==w*ratio||canvas.height!==h*ratio){canvas.width=w*ratio;canvas.height=h*ratio;dirty=true;}
  if(dirty)project();time+=dt*s.speed;
  ctx.setTransform(ratio,0,0,ratio,0,0);ctx.clearRect(0,0,w,h);const dark=useStore.getState().theme==='dark',opened=s.phase==='opened',zoom=map.getZoom();
  if(s.mode==='history')for(const d of demand){ctx.strokeStyle=opened?'#459c7950':'#db926543';ctx.lineWidth=opened?2:3;ctx.beginPath();d.path.points.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));ctx.stroke();for(let j=0;j<8;j++){const p=samplePath(d.path,((time/3+j/8)%1)*d.path.length);ctx.fillStyle=opened?'#288d68':'#d99140';ctx.beginPath();ctx.arc(p.x,p.y,j%3===0?3:1.8,0,7);ctx.fill();}}
  let trains=0,cars=0,drawn=0;
  for(const l of screens){
   for(const st of l.stations){if(st.x<0||st.y<0||st.x>w||st.y>h)continue;ctx.fillStyle=dark?'#193740':'#fffdf5';ctx.strokeStyle=l.line.color;ctx.lineWidth=zoom>14?2.5:1.6;ctx.beginPath();ctx.arc(st.x,st.y,zoom>14?5.5:3.3,0,7);ctx.fill();ctx.stroke();}
   const count=Math.min(12,Math.max(2,Math.ceil(l.cycle/(s.headway/20))));
   for(const direction of [1,-1])for(let i=0;i<count;i++){
    trains++;const cyclePhase=(time+i*l.cycle/count)%l.cycle,phase=direction>0?cyclePhase:l.cycle-cyclePhase;let k=1;while(k<l.durations.length-1&&l.durations[k]<phase)k++;
    const travel=l.durations[k]-l.durations[k-1]-.65,elapsed=phase-l.durations[k-1],dwell=elapsed>travel,f=Math.min(1,elapsed/Math.max(.01,travel));
    const a=l.stations[k-1],b=l.stations[k];if(!a||!b)continue;const d=a.d+(b.d-a.d)*f,position=samplePath(l.path,d);
    if(position.x< -100||position.x>w+100||position.y< -100||position.y>h+100)continue;
    cars+=paintTrain(ctx,l.path,d,direction,l.line.color,zoom);drawn++;
    if(dwell){ctx.strokeStyle=l.line.color;ctx.globalAlpha=Math.max(0,1-(elapsed-travel)/.65);ctx.lineWidth=1.5;ctx.beginPath();ctx.arc(position.x,position.y,8+(elapsed-travel)*30,0,7);ctx.stroke();ctx.globalAlpha=1;if(s.mode==='history'&&zoom>14&&time-lastAnnouncement>7){lastAnnouncement=time;announce(b.s.name);}}
   }
  }
  if(s.mode==='history'){
   if(s.phase==='tour'){
    const progress=Math.min(1,tourTime/2.6);
    for(const tour of tourPaths){const path=tour.path;const limit=Math.max(1,Math.floor(progress*(path.points.length-1)));ctx.strokeStyle=tour.color;ctx.lineWidth=6;ctx.lineCap='round';ctx.beginPath();path.points.slice(0,limit+1).forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));ctx.stroke();const head=path.points[limit];if(head){ctx.globalAlpha=.25;ctx.beginPath();ctx.arc(head.x,head.y,17,0,7);ctx.fillStyle=tour.color;ctx.fill();ctx.globalAlpha=1;ctx.beginPath();ctx.arc(head.x,head.y,5,0,7);ctx.fill();}}
   }
   if(s.phase==='tour'&&s.speed){tourTime+=dt*s.speed;const index=Math.min(currentStations.length-1,Math.floor(tourTime/2.6*currentStations.length)),st=currentStations[index];if(st){ctx.fillStyle=options[0].color;ctx.globalAlpha=.22;ctx.beginPath();ctx.arc(st.x,st.y,26,0,7);ctx.fill();ctx.globalAlpha=1;if(st.s.id!==lastSubtitle){lastSubtitle=st.s.id;s.set({subtitle:st.s.name,hovered:st.s});}}if(tourTime>=2.6){s.set({hovered:null});s.confirm();}}
   const selected=s.selected||s.hovered;
   for(let i=0;i<currentStations.length;i++){if(opened&&s.episodes[s.index].kind!=='opening')break;const st=currentStations[i];if(st.x<15||st.x>w-15||st.y<95||st.y>h-165)continue;
    const r=s.phase==='tour'?5:4.5;ctx.fillStyle=dark?'#1c3843':'#fffaf0';ctx.strokeStyle=st.color;ctx.lineWidth=2;ctx.beginPath();ctx.arc(st.x,st.y,r,0,7);ctx.fill();ctx.stroke();
    if(zoom>12.8||st.s.id===selected?.id||i===0||i===currentStations.length-1){ctx.font='500 12px "Metro Sans",sans-serif';ctx.textAlign='center';ctx.lineWidth=4;ctx.strokeStyle=dark?'#17313dee':'#f3efe6ee';ctx.strokeText(st.s.name,st.x,st.y-12);ctx.fillStyle=dark?'#e8eee4':'#314947';ctx.fillText(st.s.name,st.x,st.y-12);}
   }
   const hub=keyStation(episodeView(s.episodes[s.index],s.recordId));if(hub&&s.phase==='station')for(const [i,a] of stationAnchors(hub).entries()){const p=map.project(a.position),chosen=s.anchor&&distance(a.position,s.anchor)<10;ctx.strokeStyle=chosen?'#267861':'#c58450';ctx.fillStyle=dark?'#19383f':'#fff8eb';ctx.lineWidth=chosen?4:2;ctx.beginPath();ctx.arc(p.x,p.y,12,0,7);ctx.fill();ctx.stroke();ctx.font='600 13px "Metro Sans"';ctx.textAlign='center';ctx.fillStyle=dark?'#edf5e5':'#244b41';ctx.fillText(String.fromCharCode(65+i),p.x,p.y+4);}
   if(opened&&s.episodes[s.index].representative){
    // One real second represents a minute of the representative morning peak.
    if(time-lastService>=.1){const delta=time-lastService;lastService=time;service=serviceStep(service,delta*60,s.headway);window.__SZ_JOURNEY.service=service;}
    const st=screens.flatMap(l=>l.stations).find(st=>st.s.name===hub?.name);if(st){ctx.strokeStyle=service.queue>1600?'#dc8664':'#499d7a';ctx.globalAlpha=.25+.15*Math.sin(time*3);ctx.lineWidth=6;ctx.beginPath();ctx.arc(st.x,st.y,10+Math.min(27,service.queue/100),0,7);ctx.stroke();ctx.globalAlpha=1;}
   }else lastService=time;
  }
  window.__SZ_JOURNEY.network={lines:network.length,stations:networkStations,trains,carriages:trains*4};
  window.__SZ_JOURNEY.render={cpu:performance.now()-start,drawnTrains:drawn,drawnCars:cars};
 }
 rebuild();const initial=useJourney.getState();if(initial.mode==='history')cameraCleanup=directCamera(map,episodeView(initial.episodes[initial.index],initial.recordId),networkAt(history,initial.episodes[initial.index].date,false));frame=requestAnimationFrame(draw);
 return ()=>{cancelAnimationFrame(frame);sub();cameraCleanup();audio.pause();map.off('move',invalidate);map.off('resize',invalidate);map.off('click',click);map.off('mousemove',hover);canvas.remove();};
}
