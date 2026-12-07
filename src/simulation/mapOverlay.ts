import {paintTrain,screenPath,nearestPathDistance,type ScreenPath} from './trainSprites';
import {isAtlasCampaign} from '../campaign/state';
import {cityBuildingColor} from '../livingCity';
import type {Map as MLMap,GeoJSONSource} from 'maplibre-gl';
import type {Feature,FeatureCollection} from 'geojson';
import {useOperations,currentSnapshot,currentSnapshotBlueprint,previousSnapshot,snapshotAt,snapshotInterval,send,follow} from './client';
import {useStore} from '../store';
import {useCampaign} from '../campaign/state';
import {offset,curve,nearbyBuildings,distance,isLoop} from '../engine';
import type {Blueprint,HistoryData,Point} from '../types';
const fc=(features:Feature[]):FeatureCollection=>({type:'FeatureCollection',features});
export function attachOperations(map:MLMap,clips:HistoryData['clips']=[]){
 const canvas=document.createElement('canvas');canvas.className='simulation-canvas';map.getContainer().appendChild(canvas);const ctx=canvas.getContext('2d')!;
 for(const id of ['sim-flow','sim-iso','sim-journey','sim-coverage','sim-construction'])map.addSource(id,{type:'geojson',data:fc([])});
 map.addLayer({id:'sim-coverage-fill',type:'fill',source:'sim-coverage',paint:{'fill-color':'#efbd67','fill-opacity':.13}},'rail-shadow');
 map.addLayer({id:'sim-construction-line',type:'line',source:'sim-construction',paint:{'line-color':'#eec878','line-width':5,'line-dasharray':[2,2]}});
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
 let activityNetwork:unknown=null;let activeStations:{id:string;point:Point;color:string;name:string;access:Point[]}[]=[];
 const caption=document.querySelector('.map-caption');let previousTrains:Float64Array|Float32Array|undefined,positions=new Map<number,Point>();
 let visualDirty=true,lastDrawSnapshot=currentSnapshot;const invalidate=()=>{visualDirty=true;};map.on('move',invalidate);map.on('resize',invalidate);
 let frame=0,lastGeo=0,lastLayer='',lastIso:unknown,lastIsoLayer='',lastCamera=0,trainFollow:number|null=null;
 const stopTrain=()=>{trainFollow=null;};window.addEventListener('sz-stop-train',stopTrain);
 const data=(id:string,features:Feature[])=>(map.getSource(id) as GeoJSONSource).setData(fc(features));
 const coverage=()=>{const o=useOperations.getState();if(isAtlasCampaign())return;if(map.getLayer('buildings'))map.setPaintProperty('buildings','fill-extrusion-opacity',o.enabled&&(o.layer==='coverage'||o.layer==='iso')?.8:.43);if(map.getLayer('buildings'))map.setPaintProperty('buildings','fill-extrusion-color',o.enabled&&(o.layer==='coverage'||o.layer==='iso')?['case',['in',['get','id'],['literal',[...o.coverage]]],'#ffcb77','#607b8a']:useStore.getState().cityColors?cityBuildingColor:useStore.getState().theme==='dark'?'#c5dce6':'#e5dfd3');};
 const unsubscribe=useOperations.subscribe((s,p)=>{visualDirty=true;if(s.coverage!==p.coverage||s.layer!==p.layer||s.enabled!==p.enabled)coverage();});
 const animate=(now:number)=>{frame=requestAnimationFrame(animate);if(document.hidden)return;const o=useOperations.getState(),snap=currentSnapshot,bp=currentSnapshotBlueprint;if(!snap||!bp||useCampaign.getState().menu){ctx.clearRect(0,0,canvas.width,canvas.height);return;}if(!o.speed&&!visualDirty&&lastDrawSnapshot===snap)return;visualDirty=false;lastDrawSnapshot=snap;const w=map.getContainer().clientWidth,h=map.getContainer().clientHeight,ratio=devicePixelRatio;if(canvas.width!==w*ratio||canvas.height!==h*ratio){canvas.width=w*ratio;canvas.height=h*ratio;canvas.style.width=w+'px';canvas.style.height=h+'px';}ctx.setTransform(ratio,0,0,ratio,0,0);ctx.clearRect(0,0,w,h);
  caption?.classList.toggle('caption-hidden',o.enabled||o.layer!=='none'||useStore.getState().tool!=='select'||useStore.getState().ghost||map.getZoom()>12.1);
  const {game,clockProgress}=useCampaign.getState();if(game)for(const project of game.projects.filter(p=>p.elapsed<p.months&&!p.openingAt)){const fraction=Math.min(1,(project.elapsed+(game.cash>=project.cost/project.months?clockProgress:0))/project.months);for(const line of project.blueprint.lines)for(const seg of line.segments){const points=curve(line,seg).points.map(p=>map.project(p)),limit=Math.max(1,Math.floor((points.length-1)*fraction));ctx.strokeStyle='#eec87855';ctx.lineWidth=4;ctx.setLineDash([6,5]);ctx.beginPath();points.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));ctx.stroke();ctx.setLineDash([]);ctx.strokeStyle='#f4cd81';ctx.lineWidth=5;ctx.beginPath();points.slice(0,limit+1).forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));ctx.stroke();const head=points[limit];ctx.fillStyle='#ffe7ad';ctx.beginPath();ctx.arc(head.x,head.y,6,0,7);ctx.fill();ctx.fillStyle='#102a34';ctx.fillRect(head.x-45,head.y+15,115,23);ctx.fillStyle='#ffe7ad';ctx.font='11px Metro Sans';ctx.fillText('盾构掘进 '+Math.round(fraction*100)+'%',head.x-40,head.y+31);}}
  if(!o.enabled)return;
  const interpolation=Math.max(0,Math.min(1,(now-snapshotAt)/snapshotInterval)),prev=previousSnapshot?.trains;if(prev!==previousTrains){previousTrains=prev;positions.clear();if(prev)for(let i=0;i<prev.length;i+=8)positions.set(prev[i],[prev[i+1],prev[i+2]]);}
  if(o.layer==='od')for(const c of snap.corridors){const a=map.project(c.from),b=map.project(c.to),f=(now/3500)%1;ctx.globalAlpha=c.covered?.8:.25+.25*Math.sin(now/500);ctx.fillStyle=c.covered?'#72efd0':'#ffbc69';ctx.beginPath();ctx.arc(a.x+(b.x-a.x)*f,a.y+(b.y-a.y)*f,c.covered?2.5:2,0,7);ctx.fill();}ctx.globalAlpha=1;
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
    if(entry.event.people){ctx.fillStyle=useStore.getState().theme==='light'?'#235d47':'#ceefd3';ctx.font='600 12px Metro Sans';ctx.fillText('+'+entry.event.people+'人 · +¥'+entry.event.fare,v.x+10,v.y-18-17*f);}ctx.globalAlpha=1;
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
  if(o.bands!==lastIso||(o.layer+'|'+o.followMode!==lastLayer)||now-lastGeo>450&&(o.layer!=='none'||o.followMode)){lastLayer=o.layer+'|'+o.followMode;lastGeo=now;const flow:Feature[]=[];if(o.layer==='od'){for(const c of snap.corridors){flow.push({type:'Feature',geometry:{type:'Point',coordinates:c.from},properties:{people:c.people/120}});}for(const c of snap.corridors)flow.push({type:'Feature',geometry:{type:'LineString',coordinates:Array.from({length:25},(_,i)=>{const t=i/24,dx=c.to[0]-c.from[0],dy=c.to[1]-c.from[1];return [c.from[0]+dx*t-dy*.18*Math.sin(Math.PI*t),c.from[1]+dy*t+dx*.18*Math.sin(Math.PI*t)];})},properties:{color:c.covered?'#72efd0':'#ffbc69',width:Math.max(1.5,Math.min(3.5,1.5+Math.sqrt(c.people)/20)),opacity:.21}});}if(o.layer==='load'){
  for(const section of snap.sections){
   const load=section.load||0;
   if(load<=0)continue;
   flow.push({type:'Feature',geometry:{type:'LineString',coordinates:section.points},
    properties:{color:load>=.85?'#ff655c':load>=.5?'#ffbe67':'#72efd0',width:3+load*8,opacity:.83}});
  }
 }data('sim-flow',flow);data('sim-coverage',o.layer==='coverage'?(game?.network||useStore.getState().blueprint).lines.flatMap(l=>l.stations).map(st=>({type:'Feature',geometry:{type:'Polygon',coordinates:[Array.from({length:65},(_,i)=>offset(st.position,800*Math.cos(i/64*Math.PI*2),800*Math.sin(i/64*Math.PI*2)))]},properties:{}})):[]);data('sim-construction',game?.projects.filter(p=>p.elapsed<p.months).flatMap(p=>p.blueprint.lines.flatMap(l=>l.segments.map(seg=>{const a=l.stations.find(s=>s.id===seg.from)!,b=l.stations.find(s=>s.id===seg.to)!;return {type:'Feature' as const,geometry:{type:'LineString' as const,coordinates:[a.position,seg.control,b.position]},properties:{}};})))||[]);if(o.bands!==lastIso||o.layer!==lastIsoLayer){lastIso=o.bands;lastIsoLayer=o.layer;data('sim-iso',(o.layer==='iso'||o.layer==='iso30')?o.bands.filter(b=>o.layer==='iso'||b.minutes===30).flatMap(c=>c.rings.map(ring=>({type:'Feature' as const,geometry:{type:'Polygon' as const,coordinates:[ring]},properties:{minutes:c.minutes,solo:o.layer==='iso30'}}))):[]);}data('sim-journey',o.followMode&&snap.citizen?snap.citizen.legs.filter(l=>l.points.length>1).map(l=>({type:'Feature',geometry:{type:'LineString',coordinates:l.points},properties:{}})):[]);}
 };
 frame=requestAnimationFrame(animate);
 map.on('click',e=>{const o=useOperations.getState();if(!o.enabled||useStore.getState().tool!=='select'||useStore.getState().xray)return;const point:Point=[e.lngLat.lng,e.lngLat.lat];if(o.layer==='iso'||o.layer==='iso30'){send({type:'iso',point});return;}if(o.followMode){const hit=map.queryRenderedFeatures(e.point,{layers:['stations']})[0];follow(point,hit?.properties?.id);return;}if(isAtlasCampaign()||!useCampaign.getState().game)return;const layers=['stations','hall-fill','existing-station','rail','existing-rail'].filter(id=>map.getLayer(id));if(map.queryRenderedFeatures([[e.point.x-8,e.point.y-8],[e.point.x+8,e.point.y+8]],{layers}).length)return;const tr=currentSnapshot?.trains;if(tr)for(let i=0;i<tr.length;i+=8){const p=map.project([tr[i+1],tr[i+2]]);if(Math.hypot(p.x-e.point.x,p.y-e.point.y)<20){trainFollow=tr[i];useStore.getState().set({xray:false,selection:null});useOperations.setState({cameraFollow:true,followMode:false});window.dispatchEvent(new CustomEvent('sz-follow-train',{detail:tr[i]}));return;}}});
 map.on('dragstart',()=>useOperations.setState({cameraFollow:false}));
 return ()=>{cancelAnimationFrame(frame);map.off('move',invalidatePaths);map.off('resize',invalidatePaths);map.off('move',invalidate);map.off('resize',invalidate);unsubscribe();voice?.pause();canvas.remove();window.removeEventListener('sz-stop-train',stopTrain);};
}
