import {useOperations} from './simulation/client';
import type {Map as MLMap,GeoJSONSource,ExpressionSpecification} from 'maplibre-gl';
import type {Feature,FeatureCollection,LineString} from 'geojson';
import type {Point,Blueprint} from './types';
import {useStore} from './store';
import {isAtlasCampaign,useCampaign} from './campaign/state';
import {targetComplete} from './campaign/objectives';
import {distance,offset,pathLength} from './engine';
export const cityBuildingColor=(year:number):ExpressionSpecification=>['case',['<=',['coalesce',['get','cityJobYear'],2201],year],'#d4ad78','#8dbec9'];
// Local building footprints carry height, but no land-use tag. Infer a stable
// residential/job mix from proximity to era employment centres and block ids.
export function buildingJobYear(p:Point,id:string){
 let hash=0;
 for(const c of id)hash=(hash*31+c.charCodeAt(0))|0;
 const roll=Math.abs(hash)%10;
 if(roll<3)return 1998;
 if(roll>=8)return 2201;
 return ALL_HOTSPOTS.reduce((year,hotspot)=>hotspot.kind!=='居住'&&distance(hotspot.position,p)<1100?
  Math.min(year,hotspot.year):year,2201);
}
export function roadRelief(network:Blueprint,points:Point[]){if(points.length<2)return false;const a=points[0],b=points.at(-1)!;return network.lines.some(l=>l.stations.some(s=>distance(s.position,a)<1100&&l.stations.some(t=>t.id!==s.id&&distance(t.position,b)<1100&&distance(s.position,t.position)>300)));}
export {futureHotspots} from './cityData';
import {ALL_HOTSPOTS,futureHotspots,upcomingHotspots} from './cityData';
declare global {interface Window {__SZ_PLAN_BOXES?:{x:number;y:number;width:number;height:number}[]}}
export function attachLivingCity(map:MLMap,roads:FeatureCollection){
 const canvas=document.createElement('canvas');canvas.className='living-city-canvas';map.getContainer().appendChild(canvas);const ctx=canvas.getContext('2d')!;
 const hotspotRelief=new Map<string,number>(),hotTraffic=new Map<string,number>();let trafficTime=0,lastTraffic=0,guide:Point[]=[],guideNames:string[]=[];let focusAt=0,fadeAt=0,focusTimer:ReturnType<typeof setTimeout>;let frame=0,last=0,focus:Point|null=null,network:Blueprint|null=null;
 const paths=roads.features.filter(f=>['road_major','road_primary','road_trunk','road_motorway'].includes(f.properties?.kind)&&f.geometry.type==='LineString').map(f=>{
  const points=(f.geometry as LineString).coordinates as Point[];
  return {points,metres:pathLength(points),clear:undefined as boolean|undefined,relief:0,target:0};
 }).filter(r=>r.points.length>1);
 const pathGrid=new Map<string,typeof paths>();for(const road of paths){const xs=road.points.map(p=>p[0]),ys=road.points.map(p=>p[1]);for(let x=Math.floor(Math.min(...xs)*100);x<=Math.floor(Math.max(...xs)*100);x++)for(let y=Math.floor(Math.min(...ys)*100);y<=Math.floor(Math.max(...ys)*100);y++){const key=x+'_'+y,list=pathGrid.get(key)||[];list.push(road);pathGrid.set(key,list);}}
 let trafficDirty=true;
 const invalidate=()=>{trafficDirty=true;};map.on('move',invalidate);map.on('resize',invalidate);
 let visiblePaths:{road:typeof paths[number];segments:{x:number;y:number;dx:number;dy:number;length:number;start:number}[];length:number}[]=[];
 const projectTraffic=()=>{const b=map.getBounds(),west=b.getWest(),east=b.getEast(),south=b.getSouth(),north=b.getNorth(),w=map.getContainer().clientWidth,h=map.getContainer().clientHeight;visiblePaths=[];
 const candidates=new Set<typeof paths[number]>();for(let x=Math.floor(west*100);x<=Math.floor(east*100);x++)for(let y=Math.floor(south*100);y<=Math.floor(north*100);y++)for(const road of pathGrid.get(x+'_'+y)||[])candidates.add(road);
 for(const road of [...candidates].sort((a,b)=>b.metres-a.metres)){
  if(visiblePaths.length>=240)break;
  if(!road.points.some(p=>p[0]>=west&&p[0]<=east&&p[1]>=south&&p[1]<=north))continue;
  const points=road.points.map(p=>map.project(p)),segments=[];let length=0;
 for(let i=1;i<points.length;i++){const a=points[i-1],z=points[i],len=Math.hypot(z.x-a.x,z.y-a.y);if(!len)continue;segments.push({x:a.x,y:a.y,dx:z.x-a.x,dy:z.y-a.y,length:len,start:length});length+=len;}
 if(length>=9&&points.some(p=>p.x>=-20&&p.x<=w+20&&p.y>=-20&&p.y<=h+20))visiblePaths.push({road,segments,length});
 }trafficDirty=false;};
 const empty:FeatureCollection={type:'FeatureCollection',features:[]};map.addSource('city-objective',{type:'geojson',data:empty});
 map.addLayer({id:'city-objective-fill',type:'fill',source:'city-objective',paint:{'fill-color':'#76efd0','fill-opacity':.12}},'buildings');
 map.addLayer({id:'city-objective-ring',type:'line',source:'city-objective',paint:{'line-color':'#a4ffe4','line-width':2.5,'line-opacity':.75}},'buildings');
 map.addSource('city-hotspots',{type:'geojson',data:empty});map.addLayer({id:'city-hotspot-beacons',type:'fill-extrusion',source:'city-hotspots',paint:{'fill-extrusion-color':'#eac18a','fill-extrusion-height':85,'fill-extrusion-opacity':.7}});
 const beacons=()=>{const year=useCampaign.getState().game?.year||1998;(map.getSource('city-hotspots') as GeoJSONSource).setData({type:'FeatureCollection',features:ALL_HOTSPOTS.filter(h=>h.year<=year).map(h=>({type:'Feature',geometry:{type:'Polygon',coordinates:[[-22,-22],[22,-22],[22,22],[-22,22],[-22,-22]].map(([x,y])=>offset(h.position,x,y)).reduce<Point[][]>((a,p)=>{a[0].push(p);return a;},[[]])},properties:{name:h.name}}))});};beacons();const unsubYear=useCampaign.subscribe((g,p)=>{if(g.game?.year!==p.game?.year){beacons();invalidate();}if(g.menu!==p.menu)invalidate();});
 const clearFocus=()=>{focus=null;(map.getSource('city-objective') as GeoJSONSource).setData(empty);};
 const locate=(e:Event)=>{focus=(e as CustomEvent<Point>).detail;focusAt=performance.now();fadeAt=0;clearTimeout(focusTimer);focusTimer=setTimeout(clearFocus,8000);map.setPaintProperty('city-objective-fill','fill-opacity',.12);map.setPaintProperty('city-objective-ring','line-opacity',.75);const ring=Array.from({length:65},(_,i)=>offset(focus!,Math.cos(i/64*Math.PI*2)*800,Math.sin(i/64*Math.PI*2)*800));(map.getSource('city-objective') as GeoJSONSource).setData({type:'Feature',geometry:{type:'Polygon',coordinates:[ring]},properties:{}});};window.addEventListener('sz-objective-focus',locate);
 const paintBuildings=()=>{if(isAtlasCampaign())return;if(!map.getLayer('buildings'))return;const s=useStore.getState();map.setPaintProperty('buildings','fill-extrusion-color',s.cityColors?cityBuildingColor(s.year):s.theme==='dark'?'#c5dce6':'#e5dfd3');};
 window.addEventListener('sz-building-paint',paintBuildings);
 const placed=(e:Event)=>{if(focus&&distance(focus,(e as CustomEvent<Point>).detail)<=800&&!fadeAt){fadeAt=performance.now();clearTimeout(focusTimer);focusTimer=setTimeout(clearFocus,600);}};window.addEventListener('sz-station-placed',placed);
 const unsub=useStore.subscribe((s,p)=>{if(s.cityColors!==p.cityColors||s.theme!==p.theme||s.xray!==p.xray||s.tool!==p.tool){trafficDirty=true;paintBuildings();}});paintBuildings();
 const guideTargets=(e:Event)=>{const detail=(e as CustomEvent<Point[]|{points:Point[];names:string[]}>).detail;guide=Array.isArray(detail)?detail:detail.points;guideNames=Array.isArray(detail)?['罗湖口岸','华强北','福田中心区']:detail.names;trafficDirty=true;};window.addEventListener('sz-guide-targets',guideTargets);
 const reliefColor=(v:number)=>v<.5?`rgb(${Math.round(247-v*2*7)},${Math.round(95+v*2*99)},${Math.round(82+v*2*34)})`:`rgb(${Math.round(240-(v-.5)*2*126)},${Math.round(194+(v-.5)*2*45)},${Math.round(116+(v-.5)*2*92)})`;
 const draw=(now:number)=>{frame=requestAnimationFrame(draw);if(document.hidden)return;const dt=Math.min(.1,(now-last)/1000);last=now;const speed=useOperations.getState().speed,currentGame=useCampaign.getState().game;if(!speed&&!trafficDirty&&!focus&&!guide.length&&network===currentGame?.network)return;trafficTime+=dt*speed*1000;const w=map.getContainer().clientWidth,h=map.getContainer().clientHeight,ratio=devicePixelRatio||1;if(canvas.width!==w*ratio||canvas.height!==h*ratio){canvas.width=w*ratio;canvas.height=h*ratio;}ctx.setTransform(ratio,0,0,ratio,0,0);ctx.clearRect(0,0,w,h);
  const g=useCampaign.getState(),c=g.game;if(window.__SZ_PERF){window.__SZ_PLANS=[];window.__SZ_PLAN_BOXES=[];}if(!c||g.menu)return;const s=useStore.getState();if(network!==c.network){network=c.network;lastTraffic=0;for(const road of paths){road.clear=undefined;road.target=0;}}
  if(trafficDirty)projectTraffic();
  if(!lastTraffic||now-lastTraffic>1250){
   lastTraffic=now;
   const sample=useOperations.getState().snapshot,hours=Math.max(.1,((sample?.time??25200)-25200)/3600);
   const stationTraffic=network.lines.flatMap(line=>line.stations).flatMap(station=>{
    const people=sample?.stationTraffic?.[station.id]||0;
    return people?[{position:station.position,people}]:[];
   });
   const trafficNear=(p:Point)=>stationTraffic.reduce((n,station)=>
    distance(station.position,p)<1100?n+station.people:n,0)/hours;
   for(const hot of ALL_HOTSPOTS)if(hot.year<=c.year)hotTraffic.set(hot.name,trafficNear(hot.position));
   for(const {road} of visiblePaths){
    road.clear??=roadRelief(network,road.points);
    if(road.clear)road.target=Math.min(1,.5+trafficNear(road.points[Math.floor(road.points.length/2)])/3500);
   }
  }
  for(const {road} of visiblePaths)road.relief+=(road.target-road.relief)*Math.min(1,dt*.65);
  const carBatches=new Map<number,Path2D>();
  for(const {road,segments,length} of visiblePaths){const n=Math.max(1,Math.min(12,Math.ceil(length/(road.relief>.5?83:44))));for(let j=0;j<n;j++){const d=((j/n+trafficTime/(24000-road.relief*16000))%1)*length,seg=segments.find(s=>d<=s.start+s.length)||segments.at(-1)!;const f=(d-seg.start)/seg.length,x=seg.x+seg.dx*f,y=seg.y+seg.dy*f;if(x<0||x>w||y<0||y>h)continue;const size=Math.min(5,seg.length*(1-f)),key=Math.min(32,Math.round((road.relief+(j%3)*.035)*32)),path=carBatches.get(key)||new Path2D();path.moveTo(x,y);path.lineTo(x+seg.dx/seg.length*size,y+seg.dy/seg.length*size);carBatches.set(key,path);}}
  ctx.globalAlpha=.85;ctx.lineWidth=2;for(const [key,path] of carBatches){ctx.strokeStyle=reliefColor(key/32);ctx.stroke(path);}ctx.globalAlpha=1;
  if(isAtlasCampaign()&&s.tool!=='build')return;
  const active=ALL_HOTSPOTS.filter(v=>v.year<=c.year),boxes:{x:number;y:number;w:number;h:number}[]=[{x:w-160,y:200,w:300,h:250}];
  if(g.planning&&s.cityColors){const demand=(useOperations.getState().snapshot?.corridors||[]).filter(v=>!v.covered).sort((a,b)=>b.people-a.people).slice(0,8);for(const d of demand){const p=map.project(d.from),q=map.project(d.to);ctx.strokeStyle='#f3bf7e45';ctx.lineWidth=1.3;ctx.beginPath();ctx.moveTo(p.x,p.y);ctx.quadraticCurveTo((p.x+q.x)/2,(p.y+q.y)/2-55,q.x,q.y);ctx.stroke();}}
  for(const v of active){const p=map.project(v.position);if(p.x<60||p.x>w-60||p.y<100||p.y>h-110)continue;const target=Math.min(1,(hotTraffic.get(v.name)||0)/9000),old=hotspotRelief.get(v.name)||0,relief=old+(target-old)*Math.min(1,dt*.65);hotspotRelief.set(v.name,relief);const clear=relief>.7,title=({枢纽:'◇',商圈:'▣',就业:'▥',产业:'▦',居住:'⌂',换乘:'⇄'}[v.kind]||'◇')+' '+v.name,text=`${v.kind} · ${(v.heat/10000).toFixed(1)}万/日 · ${clear?'轨道顺畅分流':relief>.12?'缓解中':'地面拥堵'}`;ctx.font='600 13px Metro Sans';const width=Math.max(ctx.measureText(title).width,ctx.measureText(text).width*.83)+24;let y=p.y-65,placed=false;for(let lane=0;lane<5;lane++){y=p.y-58-lane*49;if(y<110)continue;if(!boxes.some(b=>Math.abs(b.x-p.x)<(b.w+width)/2+5&&Math.abs(b.y-y)<(b.h+42)/2+4)){placed=true;break;}}if(!placed)continue;boxes.push({x:p.x,y,w:width,h:42});ctx.strokeStyle=clear?'#72efd099':'#edb37099';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(p.x,p.y);ctx.lineTo(p.x,y+20);ctx.stroke();ctx.fillStyle=clear?'#72efd0':'#f5ac71';ctx.beginPath();ctx.arc(p.x,p.y,3,0,7);ctx.fill();ctx.fillStyle=s.theme==='light'?'#f7f9f3f0':'#112b35ef';ctx.beginPath();ctx.roundRect(p.x-width/2,y-21,width,42,12);ctx.fill();ctx.stroke();ctx.textAlign='center';ctx.textBaseline='middle';ctx.font='600 13px Metro Sans';ctx.fillStyle=s.theme==='light'?'#30565b':'#f1dfbc';ctx.fillText(title,p.x,y-7);ctx.font='10px Metro Sans';ctx.fillStyle=clear?'#72d6bd':s.theme==='light'?'#99602e':'#dcae87';ctx.fillText(text,p.x,y+10);}
  if((!isAtlasCampaign()||s.tool==='build')&&map.getZoom()>=11)for(const v of (isAtlasCampaign()?upcomingHotspots(c.year):futureHotspots(c.year))){const p=map.project(v.position);if(p.x<70||p.x>w-70||p.y<115||p.y>h-160)continue;const text=`◇ ${v.name} · ${v.year} 重点发展`;ctx.font='11px Metro Sans';const width=ctx.measureText(text).width+18;if(boxes.some(b=>Math.abs(b.x-p.x)<(b.w+width)/2&&Math.abs(b.y-p.y)<(b.h+26)/2))continue;boxes.push({x:p.x,y:p.y,w:width,h:26});ctx.globalAlpha=.68;ctx.fillStyle=s.theme==='light'?'#eef2e6dd':'#15303acc';ctx.strokeStyle='#b1bba55f';ctx.lineWidth=1;ctx.beginPath();ctx.roundRect(p.x-width/2,p.y-13,width,26,5);ctx.fill();ctx.stroke();ctx.fillStyle=s.theme==='light'?'#52645b':'#bac8b9';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(text,p.x,p.y);window.__SZ_PLANS?.push(text);window.__SZ_PLAN_BOXES?.push({x:p.x,y:p.y,width,height:26});ctx.globalAlpha=1;}
  for(let i=0;i<guide.length;i++){const p=map.project(guide[i]);ctx.strokeStyle='#98ffe1';ctx.lineWidth=3;ctx.beginPath();ctx.arc(p.x,p.y,17+4*Math.sin(now/450),0,Math.PI*2);ctx.stroke();ctx.fillStyle='#102d32f0';ctx.fillRect(p.x-65,p.y+28,130,25);ctx.fillStyle='#b7ffe7';ctx.font='12px Metro Sans';ctx.textAlign='center';ctx.fillText((i+1)+' · '+(guideNames[i]||'目标站区'),p.x,p.y+44);}
  if(focus){if(!fadeAt&&(now-focusAt>=7400||ALL_HOTSPOTS.some(h=>distance(h.position,focus!)<1&&targetComplete(c,h.name,['湖贝','红岭南'].includes(h.name)))))fadeAt=now-focusAt>=7400?focusAt+7400:now;const alpha=fadeAt?Math.max(0,1-(now-fadeAt)/600):1;map.setPaintProperty('city-objective-fill','fill-opacity',.12*alpha);map.setPaintProperty('city-objective-ring','line-opacity',.75*alpha);if(alpha===0){focus=null;(map.getSource('city-objective') as GeoJSONSource).setData(empty);return;}ctx.globalAlpha=alpha;const ring=Array.from({length:65},(_,i)=>map.project(offset(focus!,Math.cos(i/64*Math.PI*2)*800,Math.sin(i/64*Math.PI*2)*800)));ctx.beginPath();ring.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));ctx.closePath();ctx.fillStyle=`rgba(118,239,208,${.035+.025*(1+Math.sin(now/450))})`;ctx.fill();ctx.strokeStyle=`rgba(164,255,228,${.4+.25*Math.sin(now/450)})`;ctx.lineWidth=2;ctx.stroke();ctx.globalAlpha=1;}
 };frame=requestAnimationFrame(draw);
 return()=>{cancelAnimationFrame(frame);clearTimeout(focusTimer);map.off('move',invalidate);map.off('resize',invalidate);unsub();unsubYear();window.removeEventListener('sz-station-placed',placed);window.removeEventListener('sz-building-paint',paintBuildings);window.removeEventListener('sz-objective-focus',locate);window.removeEventListener('sz-guide-targets',guideTargets);canvas.remove();};
}
