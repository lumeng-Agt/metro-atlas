import {formatFareReceipt} from './formatFare';
import {paintTrain,screenPath,nearestPathDistance,type ScreenPath} from './trainSprites';
import {isAtlasCampaign} from '../campaign/state';
import {activeEngineeringWorks,activePhasedProjects,projectInstallment} from '../campaign/model';
import {corridorPoint,corridorTitle,corridorDemand} from './corridors';
import {cityBuildingColor} from '../livingCity';
import {unpaidInterchangeGaps} from '../interchanges';
import type {Map as MLMap,GeoJSONSource} from 'maplibre-gl';
import type {Feature,FeatureCollection} from 'geojson';
import {useOperations,currentSnapshot,currentSnapshotBlueprint,previousSnapshot,snapshotAt,snapshotInterval,send,follow} from './client';
import {useStore} from '../store';
import {useCampaign} from '../campaign/state';
import {offset,curve,nearbyBuildings,distance,isLoop} from '../engine';
import type {Blueprint,HistoryData,Line,Point,Segment} from '../types';
type ScreenPoint={x:number;y:number};
type MapLabel={text:string;x:number;y:number;width:number;height:number};
type WorkMarker={lineId:string;head:ScreenPoint;fraction:number;text:string;width:number};
declare global {interface Window {__SZ_WORK_MARKERS?:WorkMarker[];__SZ_OD_LABELS?:MapLabel[];__SZ_UPGRADE_LABELS?:MapLabel[];__SZ_FARE_RIPPLES?:{label:string;raw:number}[]}}

const alignments=new WeakMap<Line,{points:Point[];chainage:number[]}>();
function alignment(line:Line){
 const cached=alignments.get(line);
 if(cached)return cached;
 const points=line.segments.flatMap((segment,i)=>curve(line,segment).points.slice(i?1:0));
 const chainage=points.map(()=>0);
 for(let i=1;i<points.length;i++)chainage[i]=chainage[i-1]+distance(points[i-1],points[i]);
 const plan={points,chainage};
 alignments.set(line,plan);
 return plan;
}

function drawConstruction(map:MLMap,ctx:CanvasRenderingContext2D,line:Line,fraction:number,text:string){
 const {points,chainage}=alignment(line);
 if(points.length<2)return;
 const metre=fraction*chainage.at(-1)!;
 const i=Math.max(1,chainage.findIndex(d=>d>=metre));
 const a=points[i-1],b=points[i],t=(metre-chainage[i-1])/Math.max(1e-9,chainage[i]-chainage[i-1]);
 const head=map.project([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]),screen=points.map(p=>map.project(p));
 const stroke=(path:ScreenPoint[])=>{
  ctx.beginPath();ctx.moveTo(path[0].x,path[0].y);
  for(const point of path.slice(1))ctx.lineTo(point.x,point.y);
  ctx.stroke();
 };
 ctx.strokeStyle='#b87b2a';ctx.lineWidth=3;ctx.setLineDash([6,5]);
 stroke([head,...screen.slice(i)]);
 ctx.setLineDash([]);
 ctx.strokeStyle='#e5a546';ctx.lineWidth=5;
 stroke([...screen.slice(0,i),head]);
 ctx.fillStyle='#ffe5a3';ctx.strokeStyle='#805621';ctx.lineWidth=2;
 ctx.beginPath();ctx.arc(head.x,head.y,6,0,Math.PI*2);ctx.fill();ctx.stroke();
 ctx.font='600 11px Metro Sans';
 const width=ctx.measureText(text).width+14;
 ctx.fillStyle='#173339';ctx.beginPath();ctx.roundRect(head.x-width/2,head.y+11,width,21,5);ctx.fill();
 ctx.fillStyle='#ffe5a3';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(text,head.x,head.y+22);
 if(window.__SZ_PERF)window.__SZ_WORK_MARKERS?.push({lineId:line.id,head,fraction,text,width});
}

const restrictedPaths=new WeakMap<Segment,Point[]>();
function drawRestriction(map:MLMap,ctx:CanvasRenderingContext2D,line:Line,segment:Segment,kind:'night'|'closure'|'incident',
 now:number,w:number,h:number,label?:string){
 let points=restrictedPaths.get(segment);
 if(!points){points=curve(line,segment).points.filter((_,i)=>i%4===0);restrictedPaths.set(segment,points);}
 const screen=points.map(point=>map.project(point));
 const path=new Path2D();
 screen.forEach(({x,y},i)=>i?path.lineTo(x,y):path.moveTo(x,y));
 const color=kind==='closure'?'#ff8178':'#ffd183';
 ctx.save();
 ctx.strokeStyle=color;ctx.lineCap='round';ctx.lineJoin='round';
 ctx.setLineDash(kind==='night'?[7,5]:[8,5]);
 if(kind==='night'){
  ctx.lineWidth=2;
  for(const dy of [-2.5,2.5]){ctx.save();ctx.translate(0,dy);ctx.stroke(path);ctx.restore();}
 }else{
  ctx.globalAlpha=.63+.24*Math.sin(now/220);
  ctx.lineWidth=kind==='closure'?7:5;ctx.stroke(path);ctx.globalAlpha=1;
 }
 const mid=screen[Math.floor(screen.length/2)];
 if(label&&mid){
  ctx.font='600 11px Metro Sans';
  const width=ctx.measureText(label).width+16,height=20,x=mid.x,y=mid.y-20;
  if(x>=width/2&&x<=w-width/2&&y>=78&&y<=h-105){
   ctx.fillStyle='#281e20';ctx.lineWidth=1;ctx.setLineDash([]);
   ctx.beginPath();ctx.roundRect(x-width/2,y-height/2,width,height,5);ctx.fill();ctx.stroke();
   ctx.fillStyle=color;ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(label,x,y);
   if(window.__SZ_PERF)window.__SZ_UPGRADE_LABELS?.push({text:label,width,height,x,y});
   ctx.restore();return true;
  }
 }
 ctx.restore();return false;
}

const fc=(features:Feature[]):FeatureCollection=>({type:'FeatureCollection',features});
export function attachOperations(map:MLMap,clips:HistoryData['clips']=[]){
 const canvas=document.createElement('canvas');canvas.className='simulation-canvas';map.getContainer().appendChild(canvas);const ctx=canvas.getContext('2d')!;
 for(const id of ['sim-flow','sim-iso','sim-journey','sim-coverage'])map.addSource(id,{type:'geojson',data:fc([])});
 map.addLayer({id:'sim-coverage-fill',type:'fill',source:'sim-coverage',paint:{'fill-color':'#efbd67','fill-opacity':.13}},'rail-shadow');
 map.addLayer({id:'sim-iso-fill',type:'fill',source:'sim-iso',paint:{'fill-color':['match',['get','minutes'],15,'#72efd0',30,'#428ddd','#ad97ef'],'fill-opacity':['case',['get','solo'],.3,.15]}},'rail-shadow');
 map.addLayer({id:'sim-iso-outline',type:'line',source:'sim-iso',paint:{'line-color':['match',['get','minutes'],15,'#72efd0',30,'#428ddd','#ad97ef'],'line-width':['case',['get','solo'],2,1],'line-opacity':['case',['get','solo'],.85,.48]}},'rail-shadow');
 map.addLayer({id:'sim-flow-line',type:'line',source:'sim-flow',filter:['==',['geometry-type'],'LineString'],paint:{'line-color':['get','color'],'line-width':['get','width'],'line-opacity':['coalesce',['get','opacity'],.65]}});
 map.addLayer({id:'sim-journey-line',type:'line',source:'sim-journey',paint:{'line-color':'#fff0ac','line-width':4,'line-dasharray':[2,1]}});
 map.addLayer({id:'sim-demand-heat',type:'heatmap',source:'sim-flow',filter:['==',['geometry-type'],'Point'],paint:{'heatmap-radius':38,'heatmap-weight':['get','people'],'heatmap-opacity':.35,'heatmap-color':['interpolate',['linear'],['heatmap-density'],0,'rgba(0,0,0,0)',.3,'#2b8f92',.7,'#ffbc69',1,'#ff746b']}},'buildings');
 let routePaths:ScreenPath[]=[],routeBlueprint:unknown=null,pathsDirty=true;const trainDirections=new Map<number,number>();
 const invalidatePaths=()=>{pathsDirty=true;};map.on('move',invalidatePaths);map.on('resize',invalidatePaths);
 const trainTracks=(bp:Blueprint)=>{if(!pathsDirty&&routeBlueprint===bp)return;routeBlueprint=bp;pathsDirty=false;routePaths=bp.lines.map(l=>screenPath(l.segments.flatMap(seg=>curve(l,seg).points.filter((_,i)=>i%4===0)).map(p=>map.project(p)),isLoop(l)));};
 let eventSnapshot=currentSnapshot,lastPlayed=0,voice:HTMLAudioElement|null=null;
 const ripples=new Map<string,{at:number;event:NonNullable<NonNullable<typeof currentSnapshot>['arrivals']>[number]}>();
 let gapNetwork:Blueprint|undefined,gaps:ReturnType<typeof unpaidInterchangeGaps>=[];
 const unsubTool=useStore.subscribe((s,p)=>{if(s.tool!==p.tool)invalidate();});
 let activityNetwork:unknown=null;let activeStations:{id:string;point:Point;color:string;name:string;access:Point[]}[]=[];
 const caption=document.querySelector('.map-caption');let previousTrains:Float64Array|Float32Array|undefined,positions=new Map<number,Point>();
 let visualDirty=true,lastDrawSnapshot=currentSnapshot;const invalidate=()=>{visualDirty=true;};map.on('move',invalidate);map.on('resize',invalidate);
 let frame=0,lastGeo=0,lastLayer='',lastIso:unknown,lastIsoLayer='',lastCamera=0,trainFollow:number|null=null;
 let lastOd='',lastCoverage:Blueprint|undefined;
 const stopTrain=()=>{trainFollow=null;};window.addEventListener('sz-stop-train',stopTrain);
 const data=(id:string,features:Feature[])=>(map.getSource(id) as GeoJSONSource).setData(fc(features));
 const coverage=()=>{const o=useOperations.getState();if(isAtlasCampaign())return;if(map.getLayer('buildings'))map.setPaintProperty('buildings','fill-extrusion-opacity',o.enabled&&(o.layer==='coverage'||o.layer==='iso')?.8:.43);if(map.getLayer('buildings'))map.setPaintProperty('buildings','fill-extrusion-color',o.enabled&&(o.layer==='coverage'||o.layer==='iso')?['case',['in',['get','id'],['literal',[...o.coverage]]],'#ffcb77','#607b8a']:useStore.getState().cityColors?cityBuildingColor(useStore.getState().year):useStore.getState().theme==='dark'?'#c5dce6':'#e5dfd3');};
 const unsubCampaign=useCampaign.subscribe((s,p)=>{if(s.game?.network!==p.game?.network||s.game?.projects!==p.game?.projects||s.game?.works!==p.game?.works||s.game?.cash!==p.game?.cash||s.menu!==p.menu)invalidate();});
 const unsubscribe=useOperations.subscribe((s,p)=>{visualDirty=true;if(s.coverage!==p.coverage||s.layer!==p.layer||s.enabled!==p.enabled)coverage();});
 const animate=(now:number)=>{frame=requestAnimationFrame(animate);if(document.hidden)return;const o=useOperations.getState(),snap=currentSnapshot,bp=currentSnapshotBlueprint;if(!snap||!bp||useCampaign.getState().menu){ctx.clearRect(0,0,canvas.width,canvas.height);return;}if(!o.speed&&!visualDirty&&lastDrawSnapshot===snap)return;visualDirty=false;lastDrawSnapshot=snap;const w=map.getContainer().clientWidth,h=map.getContainer().clientHeight,ratio=devicePixelRatio;if(canvas.width!==w*ratio||canvas.height!==h*ratio){canvas.width=w*ratio;canvas.height=h*ratio;canvas.style.width=w+'px';canvas.style.height=h+'px';}ctx.setTransform(ratio,0,0,ratio,0,0);ctx.clearRect(0,0,w,h);
  caption?.classList.toggle('caption-hidden',o.enabled||o.layer!=='none'||useStore.getState().tool!=='select'||useStore.getState().ghost||map.getZoom()>12.1);
  if(window.__SZ_PERF){window.__SZ_WORK_MARKERS=[];window.__SZ_OD_LABELS=[];window.__SZ_UPGRADE_LABELS=[];window.__SZ_FARE_RIPPLES=[];}
  const {game,clockProgress}=useCampaign.getState();
  if(game&&map.getZoom()>=12.2&&useStore.getState().tool==='select'){
   if(game.network!==gapNetwork){gapNetwork=game.network;gaps=unpaidInterchangeGaps(gapNetwork);}
   ctx.save();ctx.strokeStyle='#ffb334';ctx.lineWidth=2;ctx.setLineDash([5,3]);
   ctx.shadowColor='#543407';ctx.shadowBlur=3;
   for(const gap of gaps){
    const a=map.project(gap.from.position),b=map.project(gap.to.position);
    if(Math.max(a.x,b.x)<-20||Math.min(a.x,b.x)>w+20||Math.max(a.y,b.y)<-20||Math.min(a.y,b.y)>h+20)continue;
    ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);
    for(const [p,r] of [[a,13],[b,18]] as const){ctx.moveTo(p.x+r,p.y);ctx.arc(p.x,p.y,r,0,Math.PI*2);}
    ctx.stroke();
   }
   ctx.restore();
  }
  if(game)for(const project of activePhasedProjects(game)){
   const funded=game.infinite||game.cash+1e-9>=projectInstallment(project);
   const fraction=Math.min(1,(project.elapsed+(funded?clockProgress:0))/project.months);
   for(const line of project.blueprint.lines){
    const text=line.name+' · '+(funded?'盾构 '+Math.floor(fraction*100)+'% ('+project.elapsed+'/'+project.months+'月)':'待补款暂停');
    drawConstruction(map,ctx,line,fraction,text);
   }
  }
  if(game){
   for(const work of activeEngineeringWorks(game)){
    const line=game.network.lines.find(item=>item.id===work.lineId);
    if(!line)continue;
    let labeled=false;
    for(const segment of line.segments){
     if(!work.segmentIds.includes(segment.id))continue;
     const label:string|undefined=labeled?undefined:work.mode==='night'?'施工慢行 · 降速 30%':'施工封闭 · 禁止通行';
     labeled=drawRestriction(map,ctx,line,segment,work.mode,now,w,h,label)||labeled;
    }
   }
   const incident=snap.incident;
   if(incident&&incident.month===game.year*12+game.month){
    const line=game.network.lines.find(item=>item.id===incident.lineId);
    const segment=line?.segments.find(item=>item.id===incident.segmentId);
    if(line&&segment)drawRestriction(map,ctx,line,segment,'incident',now,w,h,
     '⚠ '+(incident.kind==='signal'?'信号降级':'道岔阻滞')+' · '+incident.speed+' km/h');
   }
  }
  ctx.textAlign='start';ctx.textBaseline='alphabetic';
  if(!o.enabled)return;
  const interpolation=Math.max(0,Math.min(1,(now-snapshotAt)/snapshotInterval)),prev=previousSnapshot?.trains;if(prev!==previousTrains){previousTrains=prev;positions.clear();if(prev)for(let i=0;i<prev.length;i+=8)positions.set(prev[i],[prev[i+1],prev[i+2]]);}
  if(o.layer==='od'){
   const labels:MapLabel[]=[];
   for(const c of snap.corridors){
    const moving=map.project(corridorPoint(c,(now/3500)%1));
    ctx.globalAlpha=c.covered?.8:.25+.25*Math.sin(now/500);ctx.fillStyle=c.covered?'#72efd0':'#ffbc69';
    ctx.beginPath();ctx.arc(moving.x,moving.y,c.covered?2.5:2,0,Math.PI*2);ctx.fill();ctx.globalAlpha=1;
    if(c.covered||!c.fromName||!c.toName||labels.length>=4)continue;
    const mid=map.project(corridorPoint(c,.5));
    const text=corridorTitle(c)+' · '+corridorDemand(c);
    ctx.font='600 11px Metro Sans';
    const width=ctx.measureText(text).width+14,height=21;
    if(mid.x<width/2||mid.x>w-width/2||mid.y<78||mid.y>h-110)continue;
    const y=[0,-24,24,-48,48].map(d=>mid.y+d).find(y=>y>78&&y<h-110&&
     !labels.some(label=>Math.abs(label.x-mid.x)<(label.width+width)/2+4&&Math.abs(label.y-y)<height+3));
    if(y===undefined)continue;
    const label={text,x:mid.x,y,width,height};
    labels.push(label);
    ctx.fillStyle='#fff2db';ctx.strokeStyle='#c58f54';ctx.lineWidth=1;
    ctx.beginPath();ctx.roundRect(mid.x-width/2,y-height/2,width,height,4);ctx.fill();ctx.stroke();
    ctx.fillStyle='#66421d';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(text,mid.x,y);
   }
   if(window.__SZ_PERF)window.__SZ_OD_LABELS=labels;
   ctx.textAlign='start';ctx.textBaseline='alphabetic';
  }
  trainTracks(bp);const tr=snap.trains;
  if(bp!==activityNetwork){activityNetwork=bp;activeStations=bp.lines.flatMap(l=>l.stations.map(st=>({id:st.id,point:st.position,color:l.color,name:st.name,access:nearbyBuildings(st.position,500).slice(0,3).map(b=>[(b[1]+b[3])/2,(b[2]+b[4])/2] as Point)}))); }
  if(eventSnapshot!==snap){
   eventSnapshot=snap;
   const byId=new Map(activeStations.map(s=>[s.id,s]));
   for(const event of snap.arrivals||[]){
    const id=event.station+'|'+event.time;if(ripples.has(id))continue;
    const st=byId.get(event.station);if(!st)continue;
    ripples.set(id,{at:now,event});
    if(map.getZoom()>14.7&&now-lastPlayed>4000&&distance(st.point,[map.getCenter().lng,map.getCenter().lat])<700){
      const clip=clips.find(v=>v.name===st.name);
      if(clip){lastPlayed=now;voice?.pause();voice=new Audio('./'+clip.path);voice.volume=.2;void voice.play().catch(()=>{});}
    }
   }
  }
  for(const [id,entry] of ripples){
    const age=now-entry.at;if(age>4700){ripples.delete(id);continue;}if(age>1300)continue;
    const st=activeStations.find(s=>s.id===entry.event.station);if(!st)continue;
    const v=map.project(st.point);if(v.x<0||v.x>w||v.y<0||v.y>h)continue;
    const f=age/1300;ctx.globalAlpha=1-f;ctx.strokeStyle=st.color;ctx.lineWidth=2;ctx.beginPath();ctx.arc(v.x,v.y,8+25*f,0,Math.PI*2);ctx.stroke();
    if(entry.event.people){ctx.fillStyle=useStore.getState().theme==='light'?'#235d47':'#ceefd3';ctx.font='600 12px Metro Sans';const label='+'+entry.event.people+'人 · +¥'+formatFareReceipt(entry.event.fare);ctx.fillText(label,v.x+10,v.y-18-17*f);
     if(window.__SZ_PERF)window.__SZ_FARE_RIPPLES?.push({label,raw:entry.event.fare});}ctx.globalAlpha=1;
  }
  if(map.getZoom()>=13.2){
   const batch=new Path2D();
   for(const st of activeStations){const p=map.project(st.point);if(p.x<0||p.x>w||p.y<0||p.y>h)continue;
    st.access.forEach((point,i)=>{const a=map.project(point),f=(now/1750+i*.33)%1;const x=a.x+(p.x-a.x)*f,y=a.y+(p.y-a.y)*f;batch.moveTo(x+1.5,y);batch.arc(x,y,1.5,0,Math.PI*2);});
   }
   ctx.fillStyle=useStore.getState().theme==='light'?'#d38b48aa':'#f5cc81bb';ctx.fill(batch);
  }
  for(let i=0;i<tr.length;i+=8){const old=positions.get(tr[i])||[tr[i+1],tr[i+2]],p:Point=[old[0]+(tr[i+1]-old[0])*interpolation,old[1]+(tr[i+2]-old[1])*interpolation],q=map.project(p);if(q.x< -20||q.x>w+20||q.y< -20||q.y>h+20)continue;const link=snap.trainLinks?.[tr[i]],line=bp.lines[tr[i+3]];const path=link&&distance(...link)>1?screenPath(link.map(point=>map.project(point))):routePaths[tr[i+3]];if(path?.points.length&&line){const d=nearestPathDistance(path,q),oldQ=map.project(old),index=path.lengths.findIndex(v=>v>=d),a=path.points[Math.max(0,index-1)],b=path.points[Math.max(1,index)]||a,direction=Math.hypot(q.x-oldQ.x,q.y-oldQ.y)>.02?((q.x-oldQ.x)*(b.x-a.x)+(q.y-oldQ.y)*(b.y-a.y)<0?-1:1):(trainDirections.get(tr[i])||1);trainDirections.set(tr[i],direction);paintTrain(ctx,path,d,direction,line.color,map.getZoom(),true,tr[i+7]===1,direction*(tr[i+7]===1?4:2));}if(tr[i]===trainFollow){ctx.strokeStyle='#ffe3a0';ctx.lineWidth=2;ctx.beginPath();ctx.arc(q.x,q.y,17,0,7);ctx.stroke();if(o.cameraFollow&&now-lastCamera>60){map.easeTo({center:p,duration:180,essential:false});lastCamera=now;}}}
  const q=snap.queues;for(let i=0;i<q.length;i+=4)if(q[i+2]>0){const p=map.project([q[i],q[i+1]]);if(p.x< -20||p.x>w+20||p.y< -20||p.y>h+20)continue;ctx.strokeStyle=q[i+2]>q[i+3]?'#ff746b':'#ffbc69';ctx.lineWidth=2;ctx.beginPath();ctx.arc(p.x,p.y,7+Math.min(14,q[i+2]/60)+Math.sin(now/170)*1.6,0,Math.PI*2);ctx.stroke();if(q[i+2]>q[i+3]){ctx.fillStyle=ctx.strokeStyle;ctx.font='11px Metro Sans';ctx.fillText(`${Math.round(q[i+2])} 人候车`,p.x+15,p.y-12);}}
  if(o.followMode&&snap.citizen){const p=map.project(snap.citizen.position);ctx.fillStyle='#fff0ac';ctx.beginPath();ctx.arc(p.x,p.y,6,0,7);ctx.fill();ctx.strokeStyle='#fff0ac';ctx.lineWidth=1;ctx.beginPath();ctx.arc(p.x,p.y,12,0,7);ctx.stroke();if(o.cameraFollow&&now-lastCamera>900){map.easeTo({center:snap.citizen.position,duration:950,essential:false});lastCamera=now;}}
  if(o.bands!==lastIso||(o.layer+'|'+o.followMode!==lastLayer)||now-lastGeo>450&&(o.layer!=='none'||o.followMode)){
 const changedLayer=o.layer+'|'+o.followMode!==lastLayer;
 lastLayer=o.layer+'|'+o.followMode;lastGeo=now;
 const odKey=o.layer==='od'?JSON.stringify(snap.corridors.map(c=>[c.from,c.to,c.people,c.covered])):'';
 const refreshFlow=changedLayer||o.layer==='load'||odKey!==lastOd;
 lastOd=odKey;
 const flow:Feature[]=[];
 if(refreshFlow&&o.layer==='od'){for(const c of snap.corridors){flow.push({type:'Feature',geometry:{type:'Point',coordinates:c.from},properties:{people:c.people/120}});}for(const c of snap.corridors)flow.push({type:'Feature',geometry:{type:'LineString',coordinates:Array.from({length:25},(_,i)=>corridorPoint(c,i/24))},properties:{color:c.covered?'#72efd0':'#ffbc69',width:Math.max(1.5,Math.min(3.5,1.5+Math.sqrt(c.people)/20)),opacity:.21}});}if(o.layer==='load'){
  for(const section of snap.sections){
   const load=section.load||0;
   if(load<=0)continue;
   flow.push({type:'Feature',geometry:{type:'LineString',coordinates:section.points},
    properties:{color:load>=.85?'#ff655c':load>=.5?'#ffbe67':'#72efd0',width:3+load*8,opacity:.83}});
  }
 }
 if(refreshFlow)data('sim-flow',flow);
 const coverageNetwork=o.layer==='coverage'?(game?.network||useStore.getState().blueprint):undefined;
 if(coverageNetwork!==lastCoverage){
  lastCoverage=coverageNetwork;
  data('sim-coverage',coverageNetwork?coverageNetwork.lines.flatMap(l=>l.stations).map(st=>({type:'Feature',geometry:{type:'Polygon',coordinates:[Array.from({length:65},(_,i)=>offset(st.position,800*Math.cos(i/64*Math.PI*2),800*Math.sin(i/64*Math.PI*2)))]},properties:{}})):[]);
 }
 if(o.bands!==lastIso||o.layer!==lastIsoLayer){lastIso=o.bands;lastIsoLayer=o.layer;data('sim-iso',(o.layer==='iso'||o.layer==='iso30')?o.bands.filter(b=>o.layer==='iso'||b.minutes===30).flatMap(c=>c.rings.map(ring=>({type:'Feature' as const,geometry:{type:'Polygon' as const,coordinates:[ring]},properties:{minutes:c.minutes,solo:o.layer==='iso30'}}))):[]);}if(o.followMode||changedLayer)data('sim-journey',o.followMode&&snap.citizen?snap.citizen.legs.filter(l=>l.points.length>1).map(l=>({type:'Feature',geometry:{type:'LineString',coordinates:l.points},properties:{}})):[]);}
 };
 frame=requestAnimationFrame(animate);
 map.on('click',e=>{const o=useOperations.getState();if(!o.enabled||useStore.getState().tool!=='select'||useStore.getState().xray)return;const point:Point=[e.lngLat.lng,e.lngLat.lat];if(o.layer==='iso'||o.layer==='iso30'){send({type:'iso',point});return;}if(o.followMode){const hit=map.queryRenderedFeatures(e.point,{layers:['stations']})[0];follow(point,hit?.properties?.id);return;}if(isAtlasCampaign()||!useCampaign.getState().game)return;const layers=['stations','hall-fill','existing-station','rail','existing-rail'].filter(id=>map.getLayer(id));if(map.queryRenderedFeatures([[e.point.x-8,e.point.y-8],[e.point.x+8,e.point.y+8]],{layers}).length)return;const tr=currentSnapshot?.trains;if(tr)for(let i=0;i<tr.length;i+=8){const p=map.project([tr[i+1],tr[i+2]]);if(Math.hypot(p.x-e.point.x,p.y-e.point.y)<20){trainFollow=tr[i];useStore.getState().set({xray:false,selection:null});useOperations.setState({cameraFollow:true,followMode:false});window.dispatchEvent(new CustomEvent('sz-follow-train',{detail:tr[i]}));return;}}});
 map.on('dragstart',()=>useOperations.setState({cameraFollow:false}));
 return ()=>{cancelAnimationFrame(frame);map.off('move',invalidatePaths);map.off('resize',invalidatePaths);map.off('move',invalidate);map.off('resize',invalidate);unsubscribe();unsubCampaign();unsubTool();voice?.pause();canvas.remove();window.removeEventListener('sz-stop-train',stopTrain);};
}
