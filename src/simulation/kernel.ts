import {HOTSPOTS} from '../cityData';
import {cityPulse,inPulseZone,pulseStation,type CityPulse,type PulseObservation} from '../campaign/pulses';
import type {Blueprint,BuildingBox,Point,Station,Line,EngineeringData,Method} from '../types';
import {curve,distance,depotCapacity,pathLength,offset,isLoop,paidTransfers,transferKey,evaluateSegment} from '../engine';
import {lineSchedule,trainCapacity,type Schedule,type Stats,type Citizen,type Leg,type Phase,type Snapshot,type IsoCircle,TOD_TIERS,type TodCatchment} from './types';

// Development dates are gameplay demand activation dates, independent of ghost rail geometry.
export const HUBS:[string,number,number,number][]=[['罗湖口岸',114.117,22.532,1998],['皇岗口岸',114.067,22.523,1998],['东门',114.119,22.55,1998],['华强北',114.084,22.548,1998],['福田中心区',114.055,22.543,1998],['南山科技园',113.944,22.545,2005],['华侨城',113.988,22.54,2005],['世界之窗',113.974,22.536,2005],['宝安中心',113.884,22.554,2009],['深圳北站',114.029,22.609,2011],['龙华',114.02,22.655,2008],['布吉',114.12,22.607,2005],['大运',114.218,22.695,2011],['车公庙',114.025,22.536,2016],['前海湾',113.897,22.539,2016],['后海',113.939,22.516,2016],['留仙洞',113.945,22.581,2016],['机场枢纽',113.814,22.64,2016],['光明科学城',113.948,22.766,2018],['坪山高新区',114.36,22.7,2018]];
// Keep landmark goals and simulated commuting destinations at the same point.
for(const hub of HUBS){const h=HOTSPOTS.find(h=>h.name===hub[0]);if(h){hub[1]=h.position[0];hub[2]=h.position[1];}}
export function runningTime(length:number,limit:number,start=0,end=0){
 if(length<=0)return 0;
 const v=limit/3.6,a=.9;
 const peak=Math.min(v,Math.sqrt(a*length+(start*start+end*end)/2));
 const cruise=Math.max(0,length-(2*peak*peak-start*start-end*end)/(2*a));
 return (2*peak-start-end)/a+cruise/peak;
}
export const expressStop=(station:Station,index:number)=>index===0||
 station.trackwork!=='passing'&&(station.trackwork==='turnback'||station.trackwork==='link'||index%3===0);
export function scheduledExpressStop(schedule:Schedule,station:Station,index:number){
 return schedule.expressStops?.length?schedule.expressStops.includes(station.id):expressStop(station,index);
}

export function throughJunction(line:Line,peer?:Line){
 if(!peer||peer.id===line.id||peer.formation!==line.formation||
  line.stations.length<2||peer.stations.length<2||isLoop(line)||isLoop(peer))return;
 const ends=(l:Line)=>[l.stations[0],l.stations.at(-1)!];
 const [best]=ends(line).flatMap(from=>ends(peer).map(to=>({from,to,gap:distance(from.position,to.position)})))
  .sort((a,b)=>a.gap-b.gap||[a.from.id,a.to.id].sort().join().localeCompare([b.from.id,b.to.id].sort().join()));
 if(best.gap<=260)return best;
}

export function shortTurnBounds(line:Line,s:Schedule){
 return {start:s.shortTurnStart?line.stations.findIndex(x=>x.id===s.shortTurnStart):0,
  end:line.stations.findIndex(x=>x.id===s.shortTurn)};
}
export const hasTurnback=(station:Station)=>['turnback','double'].includes(station.trackwork);
export const lineStorageSlots=(bp:Blueprint,line:Line)=>10+bp.depots.reduce((n,d)=>
 n+(line.stations.some(s=>s.id===d.connection?.stationId)?depotCapacity(d.polygon):0),0);
export function dwellTime(queue:number,capacity:number){return queue<=capacity?25:Math.min(90,50+40*(queue/capacity-1));}
export function scheduleError(bp:Blueprint,line:Line,s:Schedule){
 if(s.shortTurn){
  const {start,end}=shortTurnBounds(line,s);
  const last=line.stations.length-1;
  if(start<0||end<=start||start===0&&end===last||(start>0||isLoop(line))&&!hasTurnback(line.stations[start])||
   (end<last||isLoop(line))&&!hasTurnback(line.stations[end]))return '请选择有效区间，并在小交路两端加建折返渡线 / 存车线';
 }
 if(s.express&&!line.stations.some(x=>x.trackwork==='passing'))return '快慢车越行需先加建四线越行副线';
 if(s.expressStops?.some(id=>!line.stations.some(st=>st.id===id)))return '快车停靠表包含无效车站';
 if(s.through){
  const peer=bp.lines.find(x=>x.id===s.through);
  if(!peer||peer.id===line.id||peer.formation!==line.formation||isLoop(line)||isLoop(peer))return '贯通线路必须采用相同制式，且两线均有首末站';
  const junction=throughJunction(line,peer);
  if(!junction||junction.from.trackwork!=='link'||junction.to.trackwork!=='link')return '贯通衔接站需同时建有跨线联络线（260m 内）';
  if(s.cars*(line.formation==='6B'?20:23.25)>Math.min(...peer.stations.map(x=>x.platform))+1)return '贯通编组超过对端站台有效长度';
 }
 if(![s.peak,s.normal,s.low].every(x=>Number.isFinite(x)&&x>=30&&x<=3600)||!Number.isInteger(s.purchased)||s.purchased<0||s.purchased>300||![4,6,8].includes(s.cars)||![s.fare,s.perKm].every(x=>Number.isFinite(x)&&x>=0&&x<=100))return '发车间隔 30–3600 秒，车辆 0–300 列，票价不可为负';
 if(s.cars* (line.formation==='6B'?20:23.25)>Math.min(...line.stations.map(x=>x.platform))+1)return '编组长度超过本站台有效长度';
 return '';
}
interface Edge {a:number;b:number;seconds:number;length:number;line:number;points:Point[];limit:number;paid:boolean;designSpeed?:number;exposed?:boolean}
interface Pop {origin:Point;destination:Point;district:string;weight:number;path:number[];access:number;egress:number;ground:number;rail:number;baseRail?:number;pulseWeight?:number;fare:number;covered:boolean}
interface Group {id:number;n:number;pop:number;phase:Phase;stage:number;remaining:number;born:number;missed:number;train:number;elapsed:number;legs:Leg[];path:number[];fare:number;fares:number[];nextFare:number;farePaid:boolean}
interface Train {id:number;line:number;route:number[];cursor:number;progress:number;velocity:number;dwell:number;passengers:number[];capacity:number;delay:number;express:boolean;departed:number;circulating:boolean}
export class Simulation {
 dailyRailBase=0;dailyGeneratedBase=0;
 private departures:number[]=[];
 arrivalEvents:NonNullable<Snapshot['arrivals']>=[];
 stationBoardings=new Map<string,number>();maxTransferQueue=0;fareDemand=0;fareRevenue=0;energyYuan=0;time=7*3600;generated=0;arrived=0;ground=0;railChosen=0;sequence=0;trainSeq=0;stations:Station[]=[];stationLines:number[]=[];edges:Edge[]=[];offsets=new Uint32Array();targets=new Uint32Array();edgeIds=new Uint32Array();weights=new Float64Array();pops:Pop[]=[];groups:Group[]=[];trains:Train[]=[];schedules:Schedule[]=[];queues:number[][]=[];nextDepart:number[]=[];slots:number[]=[];coverageIds:string[]=[];buildingCoverage=0;populationCoverage=0;peakLoads:number[]=[];errors:string[]=[];sectionFlow:Float64Array;odFlow=new Map<number,number>();roadDistances=new Map<string,number>();
 constructor(public bp:Blueprint,buildings:BuildingBox[],public year:number,public revision=0,schedules:Schedule[]=[],public roads:EngineeringData['roads']=[],tod:(TodCatchment|Point)[]=[],pulseMonth?:number,private demandScale=1){
  bp.lines.forEach((l,i)=>l.stations.forEach(s=>{this.stations.push(s);this.stationLines.push(i);}));this.queues=this.stations.map(()=>[]);
  this.schedules=bp.lines.map(l=>lineSchedule(l,schedules));this.errors=bp.lines.map((l,i)=>scheduleError(bp,l,this.schedules[i]));
  this.slots=bp.lines.map(l=>lineStorageSlots(bp,l));this.peakLoads=bp.lines.map(()=>0);this.nextDepart=bp.lines.map(()=>this.time);this.departures=bp.lines.map(()=>0);
  const index=new Map(this.stations.map((s,i)=>[s.id,i]));
  const add=(e:Edge)=>{this.edges.push(e,{...e,a:e.b,b:e.a,points:[...e.points].reverse()});};
  bp.lines.forEach((l,i)=>l.segments.forEach(s=>{
   const c=curve(l,s),method:Method=s.method==='auto'?evaluateSegment(l,s).method:s.method;
   add({a:index.get(s.from)!,b:index.get(s.to)!,seconds:runningTime(c.length,c.speed)+25,length:c.length,line:i,
    points:c.points,limit:c.speed/3.6,paid:true,designSpeed:c.speed,exposed:method==='elevated'||method==='surface'});
  }));
  const transferLinks=paidTransfers(bp);
  for(let a=0;a<this.stations.length;a++)for(let b=a+1;b<this.stations.length;b++){
   if(this.stationLines[a]===this.stationLines[b])continue;
   const from=this.stations[a],to=this.stations[b],gap=distance(from.position,to.position);
   if(gap>900)continue;
   const link=transferLinks.get(transferKey(from.id,to.id)),paid=!!link;
   const length=link?.length??gap*1.35+120;
   const points=link?(distance(from.position,link.points[0])<=distance(to.position,link.points[0])?link.points:[...link.points].reverse()):[from.position,to.position];
   add({a,b,seconds:length/1.25+(paid?30:180),length,line:-1,points,limit:1.25,paid});
  }
  bp.lines.forEach((l,i)=>{
   const cfg=this.schedules[i],junction=throughJunction(l,bp.lines.find(p=>p.id===cfg.through));
   if(!junction||this.errors[i])return;
   const {from,to,gap}=junction,a=index.get(from.id)!,b=index.get(to.id)!,length=Math.max(10,gap);
   add({a,b,seconds:runningTime(length,40),length,line:i,points:[from.position,to.position],limit:40/3.6,paid:true});
  });
  this.offsets=new Uint32Array(this.stations.length+1);for(const e of this.edges)this.offsets[e.a+1]++;for(let i=1;i<this.offsets.length;i++)this.offsets[i]+=this.offsets[i-1];const cursor=this.offsets.slice();this.targets=new Uint32Array(this.edges.length);this.edgeIds=new Uint32Array(this.edges.length);this.weights=new Float64Array(this.edges.length);this.edges.forEach((e,i)=>{const p=cursor[e.a]++;this.targets[p]=e.b;this.edgeIds[p]=i;this.weights[p]=e.seconds;});
  this.sectionFlow=new Float64Array(this.edges.length);
  if(pulseMonth!==undefined)this.setPulseMonth(pulseMonth);
  this.makePops(buildings,tod);
 }
 private pulse?:CityPulse;
 private pulseObservation?:PulseObservation;
 private pulseStops:number[]=[];
 setPulseMonth(month:number){
  if(this.pulseObservation?.month===month)return;
  const pulse=this.pulse=cityPulse(month),exposed=new Set<number>();
  for(const e of this.edges){
   if(!e.exposed)continue;
   const speed=Math.min(e.designSpeed!,pulse?.windLimit??Infinity);
   e.limit=speed/3.6;
   e.seconds=runningTime(e.length,speed)+25;
   exposed.add(e.a);
  }
  for(let i=0;i<this.weights.length;i++)this.weights[i]=this.edges[this.edgeIds[i]].seconds;
  for(const train of this.trains){
   const edge=this.edges[train.route[train.cursor]];
   train.velocity=Math.min(train.velocity,edge.limit);
  }
  this.pulseStops=pulse?this.stations.flatMap((s,i)=>{
   const line=this.stationLines[i];
   const affected=pulse.kind==='typhoon'?exposed.has(i):pulseStation(pulse,s);
   return affected&&!this.errors[line]&&this.schedules[line].purchased>0?[i]:[];
  }):[];
  this.pulseObservation=pulse?{month,affectedStations:0,peakQueue:0}:undefined;
  // Refresh cached travel times immediately. Live route choice continues to refresh as cohorts spawn.
  for(const p of this.pops){
   p.baseRail??=p.rail;
   p.rail=p.baseRail+this.windDelay(p.path);
   p.pulseWeight=pulse?.demandFactor&&(inPulseZone(pulse,p.origin)||inPulseZone(pulse,p.destination))?pulse.demandFactor:1;
  }
 }
 private windDelay(path:number[]){
  if(!this.pulse?.windLimit)return 0;
  return path.reduce((n,id)=>{
   const edge=this.edges[id];
   return n+(edge.exposed?edge.seconds-25-runningTime(edge.length,edge.designSpeed!):0);
  },0);
 }
 headway(i:number){const h=(this.time/3600)%24,s=this.schedules[i];return h>=7&&h<9||h>=17&&h<20?s.peak:h>=6&&h<23?s.normal:s.low;}
 exitCache=new Map<number,Point[]>();
 exits(i:number){if(this.exitCache.has(i))return this.exitCache.get(i)!;const value= [...this.stations[i].exits,...this.bp.passages.filter(p=>p.kind==='entrance'&&p.from===this.stations[i].id).map(p=>p.points.at(-1)!)];this.exitCache.set(i,value);return value;}
 nearest(p:Point){let best=-1,d=Infinity;this.stations.forEach((_,i)=>{const n=Math.min(...this.exits(i).map(q=>distance(p,q)*1.25));if(n<d){d=n;best=i;}});return {i:best,d};}
 route(a:number,b:number,physical=false){const n=this.stations.length,dist=new Float64Array(n).fill(Infinity),prev=new Int32Array(n).fill(-1),done=new Uint8Array(n);if(a<0||b<0)return {path:[],cost:Infinity};dist[a]=physical?60+(this.nextDepart[this.stationLines[a]]-this.time+this.headway(this.stationLines[a]))%this.headway(this.stationLines[a]):this.headway(this.stationLines[a])*.75+60;
  for(let k=0;k<n;k++){let u=-1;for(let i=0;i<n;i++)if(!done[i]&&(u<0||dist[i]<dist[u]))u=i;if(u<0||!Number.isFinite(dist[u])||u===b)break;done[u]=1;for(let p=this.offsets[u];p<this.offsets[u+1];p++){const e=this.edges[this.edgeIds[p]],v=this.targets[p];if(e.line>=0&&(this.slots[e.line]===0||this.schedules[e.line].purchased===0||this.errors[e.line]))continue;if(e.line===-2)continue;const queue=this.queues[u].reduce((n,id)=>n+(this.groups.find(g=>g.id===id)?.n||0),0);const cost=dist[u]+this.weights[p]+(physical?(e.line<0?(this.nextDepart[this.stationLines[v]]-(this.time+dist[u]+e.seconds))%this.headway(this.stationLines[v])+this.headway(this.stationLines[v]):0):(e.line<0?this.headway(this.stationLines[v])*.75+(e.paid?0:180):Math.min(queue/100,300)));if(cost<dist[v]){dist[v]=cost;prev[v]=this.edgeIds[p];}}}
  const path:number[]=[];let v=b;while(v!==a&&prev[v]>=0){const id=prev[v];path.unshift(id);v=this.edges[id].a;}return {path,cost:dist[b]};
 }
 makePops(buildings:BuildingBox[],tod:(TodCatchment|Point)[]=[]){
  const hubs=HUBS.filter(h=>h[3]<=this.year),cells=new Map<string,{b:BuildingBox;weight:number;unboosted:number;hub:typeof HUBS[number]}>();let total=0,covered=0;
  // Spatial index makes city-wide building coverage linear in building count.
  const grid=new Map<string,Point[]>();this.stations.forEach((_,i)=>this.exits(i).forEach(p=>{const key=Math.floor(p[0]*100)+','+Math.floor(p[1]*100);grid.set(key,[...(grid.get(key)||[]),p]);}));
  for(const b of buildings){const p:Point=[(b[1]+b[3])/2,(b[2]+b[4])/2];let hub=hubs[0],near=Infinity;for(const h of hubs){const d=distance(p,[h[1],h[2]]);if(d<near){near=d;hub=h;}}if(!hub||near>16000)continue;const multiplier=tod.reduce((best,t)=>{
   if(Array.isArray(t))return best;
   return distance(p,t.position)<=750?Math.max(best,TOD_TIERS[t.tier].multiplier):best;
  },1);
  const height=tod.some(t=>Array.isArray(t)&&Math.hypot(p[0]-t[0],p[1]-t[1])<.007)?b[5]*1.5:b[5];
  const weight=multiplier*Math.max(1,Math.min(5000,distance([b[1],b[2]],[b[3],b[2]])*distance([b[1],b[2]],[b[1],b[4]])*height/110));total+=weight;let hit=false;const x=Math.floor(p[0]*100),y=Math.floor(p[1]*100);for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++)if((grid.get((x+dx)+','+(y+dy))||[]).some(q=>distance(p,q)*1.25<=800))hit=true;if(hit){covered+=weight;this.coverageIds.push(b[0]);}const key=Math.floor(p[0]*150)+','+Math.floor(p[1]*150);const old=cells.get(key);if(old){old.weight+=weight;old.unboosted+=weight/multiplier;}else cells.set(key,{b,weight,unboosted:weight/multiplier,hub});}
  this.buildingCoverage=buildings.length?this.coverageIds.length/buildings.length*100:0;this.populationCoverage=total?covered/total*100:0;
  const destinations=new Map(hubs.map(h=>[h,buildings.reduce((best,b)=>{
  const nearest=Math.abs(b[1]-h[1])+Math.abs(b[2]-h[2]);
  return nearest<best.distance?{building:b,distance:nearest}:best;
 },{building:undefined as BuildingBox|undefined,distance:Infinity}).building]));
 const all=[...cells.values()].sort((a,b)=>b.weight-a.weight).slice(0,700);
  all.forEach(({b,hub,weight,unboosted},i)=>{const origin:Point=[(b[1]+b[3])/2,(b[2]+b[4])/2],target=hubs[(hubs.indexOf(hub)+1+i%Math.min(hubs.length,5))%hubs.length],hp:Point=[target[1],target[2]];const dest=destinations.get(target)||b;const destination:Point=[(dest[1]+dest[3])/2,(dest[2]+dest[4])/2],a=this.nearest(origin),z=this.nearest(destination),r=this.route(a.i,z.i),ground=this.groundTime(origin,destination);const fare=this.fare(r.path),rail=a.d/1.25+z.d/1.25+r.cost+fare*120,pulse=this.pulse;this.pops.push({
   origin,destination,district:hub[0],baseRail:rail-this.windDelay(r.path),
   pulseWeight:pulse?.demandFactor&&(inPulseZone(pulse,origin)||inPulseZone(pulse,destination))?pulse.demandFactor:1,weight:Math.min(unboosted/60,120)*weight/unboosted,path:r.path,access:a.d/1.25+60,egress:z.d/1.25,ground,rail,fare,covered:r.path.length>0&&a.d<1800&&z.d<1800});});
 }
 fare(path:number[],fares?:number[]){
  let sum=0,rounded=0,ticket=-1,km=0;
  const settle=()=>{
   if(ticket<0)return;
   const cfg=this.schedules[ticket];
   sum+=cfg.fare+(cfg.fareMode==='distance'?Math.ceil(km)*cfg.perKm:0);
   const next=Math.ceil(sum*10-1e-9)/10;
   // Round the itinerary as a whole, as before, while charging each ticket at its gate.
   fares?.push(next-rounded);
   rounded=next;
  };
  for(const id of path){
   const e=this.edges[id];
   if(e.line<0){
    if(!e.paid){settle();ticket=-1;km=0;}
    continue;
   }
   if(ticket<0)ticket=e.line;
   km+=e.length/1000;
  }
  settle();
  return rounded;
 }
 groundTime(a:Point,b:Point){const hour=(this.time/3600)%24,peak=hour>=7&&hour<9||hour>=17&&hour<20;const key=a.join(',')+'|'+b.join(',');let roadDistance=this.roadDistances.get(key)??distance(a,b)*1.35;if(!this.roadDistances.has(key)){const candidates=this.roads.filter(r=>r.points.some(p=>Math.abs(p[0]-a[0])<.02&&Math.abs(p[1]-a[1])<.02)&&r.points.some(p=>Math.abs(p[0]-b[0])<.02&&Math.abs(p[1]-b[1])<.02));for(const road of candidates){let from=0,to=0;road.points.forEach((p,i)=>{if(distance(p,a)<distance(road.points[from],a))from=i;if(distance(p,b)<distance(road.points[to],b))to=i;});const run=pathLength(road.points.slice(Math.min(from,to),Math.max(from,to)+1))+distance(a,road.points[from])+distance(b,road.points[to]);roadDistance=Math.min(roadDistance,Math.max(distance(a,b),run));}this.roadDistances.set(key,roadDistance);}const congestion=peak?1.35+Math.min(.6,this.generated/150000):1;return (roadDistance/(25/3.6)*congestion+480)*(this.pulse?.groundFactor??1);}
 demandCount=0;
 spawn(){const count=this.demandCount||this.pops.length;if(!count)return;for(let k=0;k<4;k++){const i=(this.sequence*17+k*113)%count,p=this.pops[i],n=Math.max(1,Math.round(p.weight*this.demandScale*(p.pulseWeight??1))),r=this.nearest(p.origin),z=this.nearest(p.destination);if(this.sequence%16===0){const path=this.route(r.i,z.i);p.path=path.path;p.rail=r.d/1.25+z.d/1.25+path.cost+this.fare(p.path)*120;p.covered=p.path.length>0&&r.d<1800&&z.d<1800;p.fare=this.fare(p.path);p.baseRail=p.rail-this.windDelay(p.path);}p.ground=this.groundTime(p.origin,p.destination);const rail=p.covered&&p.rail<p.ground*(1+(i%7)*.025);this.generated+=n;const id=++this.sequence;if(!rail){this.ground+=n;continue;}this.railChosen+=n;const legs:Leg[]=[{label:'出发建筑 → '+this.stations[r.i].name+' · '+this.exitName(r.i,p.origin),seconds:0,kind:'walk',points:[p.origin,...this.accessPoints(r.i,p.origin)]}];const fares:number[]=[];const fare=this.fare(p.path,fares);this.fareDemand+=fare*n;this.groups.push({id,n,pop:i,path:p.path,fare,fares,nextFare:0,farePaid:false,phase:'walk',stage:0,remaining:p.access,born:this.time,missed:0,train:-1,elapsed:0,legs});}}
 exitName(i:number,p:Point){const exits=this.exits(i),best=exits.map(q=>distance(p,q));return String.fromCharCode(65+best.indexOf(Math.min(...best)))+' 出入口';}
 accessPoints(i:number,p:Point):Point[]{const exits=this.exits(i);return [exits.reduce((a,b)=>distance(p,a)<distance(p,b)?a:b),this.stations[i].position];}
 enqueue(g:Group){const p=this.pops[g.pop];if(g.stage>=g.path.length){g.phase='walk';g.remaining=p.egress;g.legs.push({label:'出站 → 目的地建筑',seconds:0,kind:'walk',points:[this.stations[this.edges[g.path.at(-1)!].b].position,p.destination]});return;}const e=this.edges[g.path[g.stage]];if(e.line<0){if(!e.paid)g.farePaid=false;g.phase='transfer';g.remaining=e.seconds;g.legs.push({label:e.paid?'站内付费区通道步行':'出闸步行 · 重新计费',seconds:0,kind:'transfer',points:e.points});}else{g.phase='queue';g.remaining=0;this.queues[e.a].push(g.id);g.legs.push({label:this.stations[e.a].name+' · 站台候车',seconds:0,kind:'queue',points:[this.stations[e.a].position]});}}
 continueFrom(previous:Simulation){
  this.time=previous.time;this.sequence=previous.sequence;this.trainSeq=previous.trainSeq;
  this.generated=previous.generated;this.railChosen=previous.railChosen;this.arrived=previous.arrived;
  this.dailyRailBase=previous.dailyRailBase;this.dailyGeneratedBase=previous.dailyGeneratedBase;
  this.ground=previous.ground;this.fareDemand=previous.fareDemand;this.fareRevenue=previous.fareRevenue;this.energyYuan=previous.energyYuan;
  const activeStations=new Set(this.stations.map(s=>s.id));
  this.stationBoardings=new Map([...previous.stationBoardings].filter(([id])=>activeStations.has(id)));this.maxTransferQueue=previous.maxTransferQueue;
  const edgeKey=(sim:Simulation,e:Edge)=>[sim.stations[e.a].id,sim.stations[e.b].id,e.line>=0?sim.bp.lines[e.line].id:'transfer'].join('|');
  const edges=new Map(this.edges.map((e,i)=>[edgeKey(this,e),i]));
  const stations=new Map(this.stations.map((s,i)=>[s.id,i]));
  const lines=new Map(this.bp.lines.map((l,i)=>[l.id,i]));
  const priorStations=new Set(previous.stations.map(s=>s.id));
  const mapping=previous.edges.map(e=>{
   const same=edges.get(edgeKey(previous,e));
   if(same!==undefined)return [same];
   if(e.line<0||previous.stationLines[e.a]!==previous.stationLines[e.b])return;
   // A newly inserted station splits one directed edge into consecutive edges.
   const start=stations.get(previous.stations[e.a].id),end=stations.get(previous.stations[e.b].id);
   const line=lines.get(previous.bp.lines[e.line].id);
   if(start===undefined||end===undefined||line===undefined)return;
   const walk=(at:number,seen:Set<number>):number[]|undefined=>{
    for(let p=this.offsets[at];p<this.offsets[at+1];p++){
     const id=this.edgeIds[p],part=this.edges[id];
     if(part.line!==line||this.stationLines[part.b]!==line||seen.has(part.b))continue;
     if(part.b===end)return [id];
     if(priorStations.has(this.stations[part.b].id))continue;
     seen.add(part.b);
     const rest=walk(part.b,seen);
     if(rest)return [id,...rest];
    }
   };
   return walk(start,new Set([start]));
  });
  for(const [old,parts] of mapping.entries())for(const id of parts??[])this.sectionFlow[id]+=previous.sectionFlow[old];
  const surviving=new Map<number,number>(),fleet=this.bp.lines.map(()=>0);
  this.nextDepart=this.bp.lines.map(l=>{const k=previous.bp.lines.findIndex(v=>v.id===l.id);return k<0?this.time:Math.min(previous.nextDepart[k],this.time+this.headway(lines.get(l.id)!));});
  this.departures=this.bp.lines.map(l=>previous.departures[previous.bp.lines.findIndex(v=>v.id===l.id)]||0);
  for(const t of previous.trains){
   const line=lines.get(previous.bp.lines[t.line].id),parts=t.route.map(i=>mapping[i]);
   const current=parts[t.cursor];
   if(line===undefined||!current||this.errors[line]||fleet[line]>=Math.min(this.slots[line],this.schedules[line].purchased))continue;
   let begin=t.cursor,end=t.cursor+1;
   while(begin>0&&parts[begin-1])begin--;
   while(end<parts.length&&parts[end])end++;
   const route=parts.slice(begin,end).flatMap(p=>p!);
   if(this.schedules[line].through&&!previous.schedules[t.line].through&&begin===0&&end===parts.length){
    const extended=this.trainRoute(line,false,false);
    if(route.every((id,i)=>id===extended[i]))route.push(...extended.slice(route.length));
   }
   let progress=t.progress/previous.edges[t.route[t.cursor]].length*current.reduce((n,id)=>n+this.edges[id].length,0);
   let split=0;
   while(split<current.length-1&&progress>=this.edges[current[split]].length)progress-=this.edges[current[split++]].length;
   const cursor=parts.slice(begin,t.cursor).reduce((n,p)=>n+p!.length,0)+split;
   fleet[line]++;surviving.set(t.id,split);
   this.trains.push({...t,line,route,cursor,passengers:[],progress,capacity:trainCapacity(this.bp.lines[line].formation,this.schedules[line].cars),
    velocity:Math.min(t.velocity,this.edges[route[cursor]].limit),circulating:t.circulating&&begin===0&&end===parts.length});
  }
  this.demandCount=this.pops.length;
  const reused=new Map<number,number>();
  for(const g of previous.groups){
   const old=previous.pops[g.pop],parts=g.path.map(i=>mapping[i]);
   if(parts.some(x=>x===undefined)||(g.phase==='ride'&&!surviving.has(g.train))){
    if(g.phase!=='ground'&&g.phase!=='arrived')this.ground+=g.n;
    continue;
   }
   let pop=reused.get(g.pop);
   const path=parts.flatMap(p=>p!),stage=parts.slice(0,g.stage).reduce((n,p)=>n+p!.length,0)+
    (g.phase==='ride'?surviving.get(g.train)!:0);
   if(pop===undefined){pop=this.pops.length;reused.set(g.pop,pop);this.pops.push({...old,path});}
   this.groups.push({...g,pop,path,stage,legs:[...g.legs]});
  }
  const restored=new Set(this.groups.map(g=>g.id));
  for(const [i,s] of previous.stations.entries()){const next=stations.get(s.id);if(next!==undefined)this.queues[next]=previous.queues[i].filter(id=>restored.has(id));}
  for(const t of this.trains)t.passengers=previous.trains.find(old=>old.id===t.id)!.passengers.filter(id=>restored.has(id));
  if(restored.has(previous.followId))this.followId=previous.followId;
 }
 private trainRoute(i:number,short:boolean,reverse:boolean){
  const line=this.bp.lines[i],s=this.schedules[i];
  let stops=line.stations;
  if(short){
   const {start,end}=shortTurnBounds(line,s);
   stops=stops.slice(start,end+1);
  }else if(s.through){
   const peer=this.bp.lines.find(l=>l.id===s.through)!;
   const junction=throughJunction(line,peer)!;
   stops=[...(junction.from===line.stations[0]?[...stops].reverse():stops),
    ...(junction.to===peer.stations[0]?peer.stations:[...peer.stations].reverse())];
  }
  const ids=stops.map(st=>this.stations.indexOf(st));
  if(reverse)ids.reverse();
  if(!short&&isLoop(line))ids.push(ids[0]);
  const route:number[]=[];
  for(let k=1;k<ids.length;k++){
   const a=ids[k-1],b=ids[k];
   for(let p=this.offsets[a];p<this.offsets[a+1];p++){
    const id=this.edgeIds[p],e=this.edges[id];
    if(e.b===b&&e.line>=0&&(this.stationLines[a]===this.stationLines[b]||e.line===i)){
     route.push(id);
     break;
    }
   }
  }
  return route;
 }
 dispatch(i:number){
  const line=this.bp.lines[i],s=this.schedules[i];
  if(line.stations.length<2||this.errors[i])return;
  const cap=Math.min(this.slots[i],s.purchased);
  if(this.trains.filter(t=>t.line===i).length>=cap)return;
  const departure=this.departures[i]++,short=!!s.shortTurn&&Math.floor(departure/2)%2===1;
  const route=this.trainRoute(i,short,departure%2===1),circulating=!short&&isLoop(line);
  if(!route.length)return;
  const train:Train={id:++this.trainSeq,line:i,route,cursor:0,progress:0,velocity:0,dwell:25,passengers:[],capacity:trainCapacity(line.formation,s.cars),delay:0,express:s.express&&departure%3===0,departed:this.time,circulating};const waiting=this.queues[this.edges[route[0]].a].reduce((n,id)=>n+(this.groups.find(g=>g.id===id)?.n||0),0);train.dwell=dwellTime(waiting,this.stations[this.edges[route[0]].a].platform*2);train.delay=Math.max(0,train.dwell-25);this.trains.push(train);this.board(train);}
 // Populate newly commissioned routes immediately, spaced along both directions.
 launchBasicService(lineIds:string[]){for(let i=0;i<this.bp.lines.length;i++){
 if(!lineIds.includes(this.bp.lines[i].id))continue;const cap=Math.min(6,this.slots[i],this.schedules[i].purchased),perDirection=Math.ceil(cap/2);
 for(let j=0;j<cap;j++){const before=this.trains.length;this.dispatch(i);if(this.trains.length===before)break;const t=this.trains.at(-1)!,length=t.route.reduce((n,id)=>n+this.edges[id].length,0);let position=length*Math.floor(j/2)/perDirection;
 while(t.cursor<t.route.length-1&&position>=this.edges[t.route[t.cursor]].length){position-=this.edges[t.route[t.cursor]].length;t.cursor++;}t.progress=position;if(position>0||t.cursor>0)t.dwell=0;
 }this.nextDepart[i]=this.time+this.headway(i);
 }}
 stopsAt(t:Train,cursor:number){if(t.circulating)cursor%=t.route.length;if(!t.express||cursor===0||cursor>=t.route.length)return true;const next=this.edges[t.route[cursor]],prior=this.edges[t.route[cursor-1]];
  const station=this.stations[next.a];
  if(this.stationLines[next.a]!==t.line||this.stationLines[prior.a]!==this.stationLines[prior.b]||
   this.stationLines[next.a]!==this.stationLines[next.b])return true;
  return scheduledExpressStop(this.schedules[t.line],station,cursor);}
 board(t:Train){if(!this.stopsAt(t,t.cursor))return;const e=this.edges[t.route[t.cursor]],q=this.queues[e.a],map=new Map(this.groups.map(g=>[g.id,g]));let load=t.passengers.reduce((n,id)=>n+(map.get(id)?.n||0),0);for(const id of [...q]){const g=map.get(id);if(!g)continue;const path=g.path;if(path[g.stage]!==t.route[t.cursor])continue;if(t.express){let count=0;while(g.stage+count<path.length&&(t.circulating||t.cursor+count<t.route.length)&&path[g.stage+count]===t.route[(t.cursor+count)%t.route.length])count++;if(!this.stopsAt(t,t.cursor+count))continue;}if(load+g.n<=t.capacity){q.splice(q.indexOf(id),1);g.phase='ride';g.train=t.id;
    if(!g.farePaid){this.fareRevenue+=(g.fares[g.nextFare++]??0)*g.n;g.farePaid=true;}
    const sid=this.stations[e.a].id;this.stationBoardings.set(sid,(this.stationBoardings.get(sid)||0)+g.n);g.legs.push({label:this.bp.lines[e.line]?.name+' · '+this.stations[e.a].name+' → '+this.stations[e.b].name,seconds:0,kind:'ride',points:e.points});t.passengers.push(id);load+=g.n;}else g.missed++;}this.peakLoads[t.line]=Math.max(this.peakLoads[t.line],load/t.capacity*100);}
 step(seconds=1){for(let step=0;step<seconds;step++){
  this.energyYuan+=this.trains.length*.08;this.time++;if(this.time%86400===0){this.dailyRailBase=this.railChosen;this.dailyGeneratedBase=this.generated;}if(this.time%15===0)this.spawn();for(let i=0;i<this.bp.lines.length;i++)if(this.time>=this.nextDepart[i]){this.dispatch(i);this.nextDepart[i]=this.time+this.headway(i);}
  const groupMap=new Map(this.groups.map(g=>[g.id,g]));
  for(const g of this.groups){g.elapsed++;const leg=g.legs.at(-1)!;if(g.phase!=='walk'||g.stage>0)leg.seconds++;if(g.phase==='walk'||g.phase==='transfer'){if(g.phase==='walk'&&g.stage===0)leg.seconds=Math.min(this.pops[g.pop].access,leg.seconds+1);g.remaining--;if(g.remaining<=0){if(g.phase==='transfer')g.stage++;else if(g.stage>=g.path.length){g.phase='arrived';this.arrived+=g.n;continue;}this.enqueue(g);}}else if(g.phase==='queue'&&g.elapsed>this.pops[g.pop].ground*2){const e=this.edges[g.path[g.stage]];this.queues[e.a]=this.queues[e.a].filter(id=>id!==g.id);g.phase='ground';this.ground+=g.n;}}
  for(const t of this.trains){if(t.cursor>=t.route.length)continue;const e=this.edges[t.route[t.cursor]],nextCursor=t.circulating?(t.cursor+1)%t.route.length:t.cursor+1,nextEdge=t.route[nextCursor];if(t.dwell>0){t.dwell--;if(t.dwell===0)this.board(t);continue;}let gap=Infinity;
   const obeyNextBlock=!(t.express&&this.stations[e.b].trackwork==='passing');
   for(const other of this.trains){
    if(other===t||other.cursor>=other.route.length)continue;
    const on=other.route[other.cursor];
    const separation=on===t.route[t.cursor]?other.progress-t.progress:
     on===nextEdge&&obeyNextBlock?e.length-t.progress+other.progress:Infinity;
    if(separation>0&&separation<gap)gap=separation;
   }
   const leader=gap<Math.max(150,t.velocity*14);
   let target=e.limit;
   if(leader)target=Math.min(target,Math.max(0,(gap-100)/12));const canPass=t.express&&!this.stopsAt(t,t.cursor+1)&&nextEdge!==undefined&&t.passengers.every(id=>{const g=groupMap.get(id)!;return g.path[g.stage+1]===nextEdge;});if(!canPass)target=Math.min(target,Math.sqrt(2*.9*Math.max(0,e.length-t.progress)));else target=Math.min(target,Math.sqrt(this.edges[nextEdge].limit**2+1.8*Math.max(0,e.length-t.progress)));if(leader&&target<e.limit*.6)t.delay++;t.velocity=Math.max(0,Math.min(target,t.velocity+.9));const old=t.progress;t.progress=Math.min(e.length,t.progress+Math.max(.1,t.velocity));if(leader&&gap-(t.progress-old)<100)t.progress=old;
   if(t.progress>=e.length-.5){this.sectionFlow[t.route[t.cursor]]+=t.passengers.reduce((n,id)=>n+(groupMap.get(id)?.n||0),0);t.cursor=nextCursor;t.progress=0;if(!canPass)t.velocity=0;for(const id of [...t.passengers]){const g=groupMap.get(id)!;g.stage++;const next=g.path[g.stage];if(next!==t.route[t.cursor]||t.cursor>=t.route.length){t.passengers.splice(t.passengers.indexOf(id),1);this.enqueue(g);}else{g.legs.push({label:this.stations[this.edges[next].a].name+' → '+this.stations[this.edges[next].b].name,seconds:0,kind:'ride',points:this.edges[next].points});}}
    if(!canPass){
     const id=this.stations[e.b].id,before=this.stationBoardings.get(id)||0,priorFare=this.fareRevenue;
     if(t.cursor<t.route.length)this.board(t);
     const people=(this.stationBoardings.get(id)||0)-before;
     this.arrivalEvents.push({station:id,people,fare:this.fareRevenue-priorFare,line:this.bp.lines[t.line].id,time:this.time});
     if(this.arrivalEvents.length>120)this.arrivalEvents.shift();
    }
    if(t.cursor<t.route.length){const ne=this.edges[t.route[t.cursor]],queue=this.queues[ne.a].reduce((n,id)=>n+(groupMap.get(id)?.n||0),0),threshold=this.stations[ne.a].platform*2;const skip=canPass;t.dwell=skip?0:dwellTime(queue,threshold);t.delay+=Math.max(0,t.dwell-25);}
   }
  }
  if(this.pulseObservation&&this.pulseStops.length){
   this.pulseObservation.affectedStations=this.pulseStops.length;
   for(const station of this.pulseStops){
    const queue=this.queues[station].reduce((n,id)=>n+(groupMap.get(id)?.n||0),0);
    this.pulseObservation.peakQueue=Math.max(this.pulseObservation.peakQueue,queue);
   }
  }
  this.trains=this.trains.filter(t=>t.cursor<t.route.length);this.groups=this.groups.filter(g=>g.phase!=='arrived'&&g.phase!=='ground'||g.id===this.followId);
 }}
 followId=-1;
 follow(point?:Point,station?:string){const active=this.groups.filter(g=>g.phase!=='arrived'&&g.phase!=='ground');if(station){const queue=active.filter(g=>{const e=this.edges[g.path[g.stage]];return e&&this.stations[e.a].id===station;}).sort((a,b)=>b.missed-a.missed||b.elapsed-a.elapsed);if(queue.length){this.followId=queue[0].id;return;}}
  if(point&&this.pops.length){const fares:number[]=[];const base=[...this.pops].sort((a,b)=>distance(a.origin,point)-distance(b.origin,point))[0],a=this.nearest(point),z=this.nearest(base.destination),r=this.route(a.i,z.i),fare=this.fare(r.path,fares),ground=this.groundTime(point,base.destination),rail=a.d/1.25+z.d/1.25+r.cost+fare*120,pop={...base,origin:point,path:r.path,access:a.d/1.25+60,egress:z.d/1.25,ground,rail,fare,covered:r.path.length>0&&a.d<1800&&z.d<1800},chosen=pop.covered&&rail<ground;const id=++this.sequence;this.generated++;if(chosen){this.railChosen++;this.fareDemand+=fare;}else this.ground++;this.pops.push(pop);this.groups.push({id,n:1,pop:this.pops.length-1,path:pop.path,fare,fares,nextFare:0,farePaid:false,phase:chosen?'walk':'ground',stage:0,remaining:chosen?pop.access:ground,born:this.time,missed:0,train:-1,elapsed:0,legs:[{label:chosen?'出发建筑 → '+this.stations[a.i].name+' · '+this.exitName(a.i,point):'地面公交 → 目的地建筑',seconds:0,kind:chosen?'walk':'ground',points:chosen?[point,...this.accessPoints(a.i,point)]:[point,pop.destination]}]});this.followId=id;return;}
  active.sort((a,b)=>b.missed-a.missed||b.elapsed-a.elapsed);this.followId=active[0]?.id??-1;
 }
 trainPosition(t:Train):Point {const e=this.edges[t.route[Math.min(t.cursor,t.route.length-1)]],f=t.progress/e.length*(e.points.length-1),i=Math.min(e.points.length-2,Math.floor(f)),a=e.points[i],b=e.points[i+1];return [a[0]+(b[0]-a[0])*(f-i),a[1]+(b[1]-a[1])*(f-i)];}
 citizen():Citizen|null{const g=this.groups.find(g=>g.id===this.followId);if(!g)return null;const p=this.pops[g.pop],leg=g.legs.at(-1)!;let position=leg.points[0];if(g.phase==='ride'){const t=this.trains.find(t=>t.id===g.train);if(t)position=this.trainPosition(t);}else if(g.phase==='arrived')position=p.destination;else if(g.phase==='ground'){const f=Math.min(1,g.elapsed/p.ground);position=[p.origin[0]+(p.destination[0]-p.origin[0])*f,p.origin[1]+(p.destination[1]-p.origin[1])*f];}else if(g.phase==='walk'||g.phase==='transfer'){const a=leg.points[0],b=leg.points.at(-1)!,f=Math.min(1,leg.seconds/Math.max(1,leg.seconds+g.remaining));position=[a[0]+(b[0]-a[0])*f,a[1]+(b[1]-a[1])*f];}const future=g.path.slice(g.stage).map(id=>{const e=this.edges[id];return {label:e.line<0?(e.paid?'付费区换乘':'出闸步行换乘'):this.stations[e.a].name+' → '+this.stations[e.b].name,seconds:e.seconds,kind:e.line<0?'transfer':'ride',points:e.points} as Leg;});return {id:g.id,people:g.n,origin:p.origin,destination:p.destination,district:p.district,phase:g.phase,position,elapsed:g.elapsed,ground:p.ground,fare:g.phase==='ground'?0:g.fare,missed:g.missed,legs:[...g.legs,...future,{label:'目的地建筑',seconds:p.egress,kind:'walk',points:[p.destination]}],stage:g.legs.length-1,advice:g.phase==='ground'?'轨道阻抗较高，本次选择地面公交':g.missed?`已留乘 ${g.missed} 趟车，建议加密或分流`:`比地面公交${p.ground>g.elapsed?'节省':'多用'} ${Math.round(Math.abs(p.ground-(g.phase==='arrived'?g.elapsed:p.rail))/60)} 分钟`};}
 stats():Stats{const s:Stats={generated:this.generated,walk:0,queue:0,ride:0,transfer:0,arrived:this.arrived,ground:this.ground,railChosen:this.railChosen,share:this.generated?this.railChosen/this.generated*100:0,buildingCoverage:this.buildingCoverage,populationCoverage:this.populationCoverage};for(const g of this.groups)if(['walk','queue','ride','transfer'].includes(g.phase))s[g.phase as 'walk']+=g.n;return s;}
 snapshot(speed=0,buffer?:ArrayBuffer):Snapshot{
  const people=new Map(this.groups.map(g=>[g.id,g.n]));
  const edgeTraffic=new Map<Edge,{load:number;delay:number}>();
  const fleets=this.bp.lines.map(()=>[] as Train[]);
  const needed=this.trains.length*8;
  const trains=buffer&&buffer.byteLength>=needed*8?new Float64Array(buffer,0,needed):new Float64Array(needed);
  this.trains.forEach((t,i)=>{
   const p=this.trainPosition(t);
   const load=t.passengers.reduce((n,id)=>n+(people.get(id)||0),0)/t.capacity;
   const edge=this.edges[t.route[t.cursor]];
   const old=edgeTraffic.get(edge);
   edgeTraffic.set(edge,{load:Math.max(load,old?.load||0),delay:Math.max(t.delay,old?.delay||0)});
   fleets[t.line].push(t);
   trains.set([t.id,...p,t.line,load,t.delay,t.velocity,t.express?1:0],i*8);
  });
  const queues=new Float64Array(this.stations.length*4),stationQueues:Record<string,number>={};
  const bottlenecks=this.bp.lines.map(()=>({name:'—',waiting:-1}));
  this.stations.forEach((s,i)=>{
   const count=this.queues[i].reduce((n,id)=>n+(people.get(id)||0),0);
   stationQueues[s.id]=count;
   queues.set([...s.position,count,s.platform*2],i*4);
   const line=this.stationLines[i];
   if(count>bottlenecks[line].waiting)bottlenecks[line]={name:s.name,waiting:count};
  });
  return {
   pulse:this.pulseObservation&&{...this.pulseObservation},stationQueues,dailyRail:this.railChosen-this.dailyRailBase,dailyGenerated:this.generated-this.dailyGeneratedBase,
   arrivals:this.arrivalEvents.filter(e=>e.time>=this.time-30),
   announcements:Object.fromEntries(this.trains.map(t=>{const e=this.edges[t.route[t.cursor]];return [t.id,{station:this.stations[t.dwell>0?e.a:e.b].name,dwelling:t.dwell>0}];})),
   stationTraffic:Object.fromEntries([...this.stationBoardings].map(([id,n])=>[id,n*8])),
   fareDemand:this.fareDemand,fareRevenue:this.fareRevenue,energyYuan:this.energyYuan,
   time:this.time,revision:this.revision,speed,stats:this.stats(),trains,queues,
   lines:this.bp.lines.map((l,i)=>{
    const fleet=fleets[i],bottleneck=bottlenecks[i];
    return {id:l.id,name:l.name,trains:fleet.length,slots:Math.min(this.slots[i],this.schedules[i].purchased),slotLimit:this.slots[i],
     punctuality:fleet.length?fleet.filter(t=>t.delay<60).length/fleet.length*100:100,peakLoad:this.peakLoads[i],
     bottleneck:bottleneck.name,waiting:Math.max(0,bottleneck.waiting),delay:Math.max(0,...fleet.map(t=>t.delay)),headway:this.headway(i),error:this.errors[i]};
   }),
   sections:this.edges.flatMap((e,i)=>e.line>=0&&e.a<e.b?[{points:e.points,
    people:this.sectionFlow[i]+this.sectionFlow[i^1],delay:Math.max(edgeTraffic.get(e)?.delay||0,edgeTraffic.get(this.edges[i^1])?.delay||0),
    load:Math.max(edgeTraffic.get(e)?.load||0,edgeTraffic.get(this.edges[i^1])?.load||0)}]:[]),
   corridors:this.pops.filter((_,i)=>i%7===0).map(p=>({from:p.origin,to:p.destination,people:p.weight*this.demandScale*(p.pulseWeight??1),covered:p.covered&&p.rail<p.ground}))
    .sort((a,b)=>Number(a.covered)-Number(b.covered)||b.people-a.people).slice(0,32),
   citizen:this.citizen(),computeMs:0,debt:0,
  };
 }
 isochrone(point:Point):IsoCircle[]{const start=this.nearest(point),circles:IsoCircle[]=[];for(const minutes of [45,30,15]){circles.push({center:point,radius:minutes*60*1.25,minutes});if(start.i<0)continue;this.stations.forEach((s,i)=>{const r=this.route(start.i,i,true),remain=minutes*60-start.d/1.25-r.cost-40;if(remain>0)for(const p of this.exits(i))circles.push({center:p,radius:remain*1.25,minutes});});}return circles;}
}
