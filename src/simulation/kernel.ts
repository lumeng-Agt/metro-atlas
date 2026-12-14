import {atriumGroups,transferSeconds,crossPlatformSet,crossPlatformStations} from '../interchanges';
import {isActiveWork,inducedDemandMultiplier} from '../engineeringWork';
import {isInsideShenzhenMainland} from '../shenzhenBorder';
import {ALL_HOTSPOTS} from '../cityData';
import {cityPulse,inPulseZone,pulseStation,selectNetworkIncident,incidentShortTurn,type CityPulse,type PulseObservation,type NetworkIncident,type IncidentObservation} from '../campaign/pulses';
import type {Blueprint,BuildingBox,Point,Station,Line,EngineeringData,Method,EngineeringWork} from '../types';
import {curve,distance,depotCapacity,pathLength,offset,isLoop,paidTransfers,transferKey,evaluateSegment} from '../engine';
import {lineSchedule,trainCapacity,fareFactorsValid,type Schedule,type YService,type Stats,type Citizen,type Leg,type Phase,type Snapshot,type IsoCircle,TOD_TIERS,type TodCatchment,type StationDiagnostic} from './types';
import {MACRO_RIDER_SCALE,monthlyLineNet,type LineAccountSample} from './accounts';
import {namedCorridors,tripPlaces,type TripPlaces} from './corridors';
import {DIAGNOSTIC_QUEUE,availableFleet,validActiveLimit} from './types';

// Development dates are gameplay demand activation dates, independent of ghost rail geometry.
export const HUBS:[string,number,number,number][]=[['罗湖口岸',114.117,22.532,1998],['皇岗口岸',114.067,22.523,1998],['东门',114.119,22.55,1998],['华强北',114.084,22.548,1998],['福田中心区',114.055,22.543,1998],['南山科技园',113.944,22.545,2005],['华侨城',113.988,22.54,2005],['世界之窗',113.974,22.536,2005],['宝安中心',113.884,22.554,2009],['深圳北站',114.029,22.609,2011],['龙华',114.02,22.655,2008],['布吉',114.12,22.607,2005],['大运',114.218,22.695,2011],['车公庙',114.025,22.536,2016],['前海湾',113.897,22.539,2016],['后海',113.939,22.516,2016],['留仙洞',113.945,22.581,2016],['机场枢纽',113.814,22.64,2016],['光明科学城',113.948,22.766,2018],['坪山高新区',114.36,22.7,2018]];
// Keep landmark goals and simulated commuting destinations at the same point.
for(const hot of ALL_HOTSPOTS.filter(h=>h.year>=2024))HUBS.push([hot.name,...hot.position,hot.year]);
for(const hub of HUBS){const h=ALL_HOTSPOTS.find(h=>h.name===hub[0]);if(h){hub[1]=h.position[0];hub[2]=h.position[1];}}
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

const carLength=(line:Line)=>line.formation==='6B'?20:23.25;
const fits=(line:Line,cars:number)=>cars*carLength(line)<=Math.min(...line.stations.map(s=>s.platform))+1;

export function yJunctions(main:Line,branch:Line,mainCars=lineSchedule(main).cars,branchCars=lineSchedule(branch).cars){
 const cars=Math.max(mainCars,branchCars);
 if(main.id===branch.id||main.formation!==branch.formation||isLoop(main)||isLoop(branch)||
  main.stations.length<3||branch.stations.length<2||!fits(main,cars)||!fits(branch,cars))return [];
 const ends=[branch.stations[0],branch.stations.at(-1)!];
 return main.stations.slice(1,-1).flatMap(from=>ends.map(to=>({from,to,gap:distance(from.position,to.position)})))
  .filter(junction=>junction.gap<=260).sort((a,b)=>a.gap-b.gap);
}

export function yJunction(main:Line,branch:Line|undefined,service:YService,mainCars?:number,branchCars?:number){
 if(!branch||branch.id!==service.branchId)return;
 return yJunctions(main,branch,mainCars,branchCars).find(j=>
  j.from.id===service.mainStationId&&j.to.id===service.branchStationId);
}

export function yServiceStops(main:Line,branch:Line,service:YService){
 const fork=main.stations.findIndex(s=>s.id===service.mainStationId);
 const stem=service.mainEnd==='start'?main.stations.slice(0,fork+1):main.stations.slice(fork).reverse();
 const branchStops=branch.stations[0].id===service.branchStationId?branch.stations:[...branch.stations].reverse();
 return {stem,branchStops};
}

export function shortTurnBounds(line:Line,s:Schedule){
 return {start:s.shortTurnStart?line.stations.findIndex(x=>x.id===s.shortTurnStart):0,
  end:line.stations.findIndex(x=>x.id===s.shortTurn)};
}
export const hasTurnback=(station:Station)=>['turnback','double'].includes(station.trackwork);
export const lineStorageSlots=(bp:Blueprint,line:Line)=>10+bp.depots.reduce((n,d)=>
 n+(line.stations.some(s=>s.id===d.connection?.stationId)?depotCapacity(d.polygon):0),0);
export function timeFareFactor(cfg:Pick<Schedule,'peakFareFactor'|'offPeakDiscount'>,timeSeconds:number){
 const hour=(timeSeconds/3600)%24;
 return hour>=7&&hour<9||hour>=17&&hour<20?(cfg.peakFareFactor??1):(cfg.offPeakDiscount??1);
}
export function dwellTime(queue:number,capacity:number){return queue<=capacity?25:Math.min(90,50+40*(queue/capacity-1));}
export function scheduleError(bp:Blueprint,line:Line,s:Schedule,schedules:readonly Schedule[]=[]){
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
  if(!fits(peer,s.cars))return '贯通编组超过对端站台有效长度';
 }
 if(s.yService){
  const service=s.yService,peer=bp.lines.find(l=>l.id===service.branchId);
  const junction=yJunction(line,peer,service,s.cars,peer&&lineSchedule(peer,schedules).cars);
  if(!junction||junction.from.trackwork!=='link'||junction.to.trackwork!=='link')return 'Y 字交路需同制式站台和两端联络配线（260m 内）';
  if(s.through||s.shortTurn)return '请先取消干线的跨线贯通或小交路';
  if(!['start','end'].includes(service.mainEnd)||![1,2].includes(service.ratio))return 'Y 字直通端或发车比例无效';
 }
 if(![s.peak,s.normal,s.low].every(x=>Number.isFinite(x)&&x>=30&&x<=3600)||!Number.isInteger(s.purchased)||s.purchased<0||s.purchased>300||![4,6,8].includes(s.cars)||![s.fare,s.perKm].every(x=>Number.isFinite(x)&&x>=0&&x<=100))return '发车间隔 30–3600 秒，车辆 0–300 列，票价不可为负';
 if(!validActiveLimit(s.activeLimit))return '上线车辆上限须为 1–300 列';
 if(!fareFactorsValid(s))return '高峰票价倍率须在 1–2，低谷折扣须在 0.5–1';
 if(!fits(line,s.cars))return '编组长度超过本站台有效长度';
 return '';
}
interface Edge {a:number;b:number;seconds:number;length:number;line:number;points:Point[];limit:number;paid:boolean;designSpeed?:number;exposed?:boolean;segmentId?:string;yLink?:boolean;night?:boolean;closed?:boolean;workBlocked?:boolean;entryWait?:number}
const emptyLineAccount=():LineAccountSample=>({dailyBoardings:0,fareDemand:0,fareRevenue:0,energyYuan:0});
interface Pop {places?:TripPlaces;dailySpawnRate?:number;congestionPenalty?:number;congestionSampledAt?:number;origin:Point;destination:Point;district:string;weight:number;path:number[];access:number;egress:number;ground:number;rail:number;baseRail?:number;pulseWeight?:number;fare:number;covered:boolean}
interface Group {id:number;n:number;pop:number;phase:Phase;stage:number;remaining:number;born:number;missed:number;train:number;elapsed:number;legs:Leg[];path:number[];fare:number;fares:number[];nextFare:number;farePaid:boolean}
interface Train {id:number;line:number;route:number[];cursor:number;progress:number;velocity:number;dwell:number;passengers:number[];capacity:number;delay:number;express:boolean;departed:number;circulating:boolean;missedBoarding?:Set<number>}
export class Simulation {
 dailyRailBase=0;dailyGeneratedBase=0;
 private departures:number[]=[];
 private platformLimits:number[];
 private workRoutes=new Map<number,number[][]>();
 private workTurnbacks=new Map<number,string[]>();
 divertedToGround=0;
 private incident?:NetworkIncident;
 private incidentObs?:IncidentObservation;
 private incidentStops:number[]=[];
 private calendarMonth?:number;
 private splitGroupSeq=-1;
 private hasTimedFares=false;
 private growthEnd=0;
 private growthSequence=0;
 private lineAccounts:LineAccountSample[]=[];
 private yBranches=new Map<number,number>();
 private yConnections=new Map<number,number>();
 private yBoardingTurns=new Map<number,Set<number>>();
 private yIntoFork=new Map<number,number>();
 private yOutOfFork=new Map<number,number>();
 arrivalEvents:NonNullable<Snapshot['arrivals']>=[];
 stationBoardings=new Map<string,number>();maxTransferQueue=0;fareDemand=0;fareRevenue=0;energyYuan=0;time=7*3600;generated=0;arrived=0;ground=0;railChosen=0;sequence=0;trainSeq=0;stations:Station[]=[];stationLines:number[]=[];edges:Edge[]=[];offsets=new Uint32Array();targets=new Uint32Array();edgeIds=new Uint32Array();weights=new Float64Array();pops:Pop[]=[];groups:Group[]=[];trains:Train[]=[];schedules:Schedule[]=[];queues:number[][]=[];nextDepart:number[]=[];slots:number[]=[];coverageIds:string[]=[];buildingCoverage=0;populationCoverage=0;peakLoads:number[]=[];errors:string[]=[];sectionFlow:Float64Array;odFlow=new Map<number,number>();roadDistances=new Map<string,number>();
 constructor(public bp:Blueprint,buildings:BuildingBox[],public year:number,public revision=0,schedules:Schedule[]=[],public roads:EngineeringData['roads']=[],tod:(TodCatchment|Point)[]=[],pulseMonth?:number,private demandScale=1,hubs?:readonly string[],crossPlatforms?:readonly string[],works:readonly EngineeringWork[]=[],stationTenure?:Readonly<Record<string,number>>){
  bp.lines.forEach((l,i)=>l.stations.forEach(s=>{this.stations.push(s);this.stationLines.push(i);}));this.queues=this.stations.map(()=>[]);
  this.schedules=bp.lines.map(l=>lineSchedule(l,schedules));this.errors=bp.lines.map((l,i)=>scheduleError(bp,l,this.schedules[i],this.schedules));
  this.hasTimedFares=this.schedules.some(s=>(s.peakFareFactor??1)!==1||(s.offPeakDiscount??1)!==1);
  this.lineAccounts=bp.lines.map(emptyLineAccount);
  this.slots=bp.lines.map(l=>lineStorageSlots(bp,l));this.peakLoads=bp.lines.map(()=>0);this.nextDepart=bp.lines.map(()=>this.time);this.departures=bp.lines.map(()=>0);
  const index=new Map(this.stations.map((s,i)=>[s.id,i]));
  const add=(e:Edge)=>{this.edges.push(e,{...e,a:e.b,b:e.a,points:[...e.points].reverse()});};
  const workBySegment=new Map(works.filter(isActiveWork).flatMap(work=>work.segmentIds.map(id=>[id,work.mode] as const)));
  bp.lines.forEach((l,i)=>l.segments.forEach(s=>{
   const c=curve(l,s),method:Method=s.method==='auto'?evaluateSegment(l,s).method:s.method;
   add({a:index.get(s.from)!,b:index.get(s.to)!,seconds:runningTime(c.length,c.speed)+25,length:c.length,line:i,
    points:c.points,limit:c.speed/3.6,paid:true,designSpeed:c.speed,exposed:method==='elevated'||method==='surface',segmentId:s.id,night:workBySegment.get(s.id)==='night',closed:workBySegment.get(s.id)==='closure'});
  }));
  const transferLinks=paidTransfers(bp),atria=atriumGroups(bp,hubs,transferLinks);
  const samePlatform=crossPlatformSet(bp,crossPlatforms),platforms=crossPlatformStations(samePlatform);
  this.platformLimits=this.stations.map(station=>station.platform*2*(atria.has(station.id)?1.6:platforms.has(station.id)?1.35:1));
  for(let a=0;a<this.stations.length;a++)for(let b=a+1;b<this.stations.length;b++){
   if(this.stationLines[a]===this.stationLines[b])continue;
   const from=this.stations[a],to=this.stations[b],gap=distance(from.position,to.position);
   const link=transferLinks.get(transferKey(from.id,to.id)),paid=!!link;
   if(gap>900&&!link)continue;
   const length=link?.length??gap*1.35+120;
   const points=link?(distance(from.position,link.points[0])<=distance(to.position,link.points[0])?link.points:[...link.points].reverse()):[from.position,to.position];
   add({a,b,seconds:transferSeconds(length,from.id,to.id,paid,atria,samePlatform),length,line:-1,points,limit:1.25,paid});
  }
  bp.lines.forEach((l,i)=>{
   const cfg=this.schedules[i],service=cfg.yService;
   const peerIndex=bp.lines.findIndex(p=>p.id===(service?.branchId||cfg.through)),peer=bp.lines[peerIndex];
   const junction=service?yJunction(l,peer,service,cfg.cars,this.schedules[peerIndex]?.cars):throughJunction(l,peer);
   if(!junction||this.errors[i])return;
   const {from,to,gap}=junction,a=index.get(from.id)!,b=index.get(to.id)!,length=Math.max(10,gap);
   const connector=this.edges.length;
   add({a,b,seconds:runningTime(length,40),length,line:i,points:[from.position,to.position],limit:40/3.6,paid:true,yLink:!!service});
   if(!service)return;
   this.yBranches.set(peerIndex,i);
   this.yConnections.set(i,connector);
  });
  this.offsets=new Uint32Array(this.stations.length+1);for(const e of this.edges)this.offsets[e.a+1]++;for(let i=1;i<this.offsets.length;i++)this.offsets[i]+=this.offsets[i-1];const cursor=this.offsets.slice();this.targets=new Uint32Array(this.edges.length);this.edgeIds=new Uint32Array(this.edges.length);this.weights=new Float64Array(this.edges.length);this.edges.forEach((e,i)=>{const p=cursor[e.a]++;this.targets[p]=e.b;this.edgeIds[p]=i;this.weights[p]=e.seconds;});
  this.sectionFlow=new Float64Array(this.edges.length);
  for(const [main,connector] of this.yConnections){
   const outbound=this.trainRoute(main,false,false,true),inbound=this.trainRoute(main,false,true,true);
   const at=outbound.indexOf(connector),reverseAt=inbound.indexOf(connector^1);
   const intoFork=outbound[at-1],stemOut=inbound[reverseAt+1],branchIn=inbound[reverseAt-1];
   const normal=this.trainRoute(main,false,this.schedules[main].yService!.mainEnd==='end');
   this.yBoardingTurns.set(intoFork,new Set([connector,normal[normal.indexOf(intoFork)+1]]));
   this.yBoardingTurns.set(branchIn,new Set([connector^1]));
   this.yIntoFork.set(connector,intoFork);
   this.yOutOfFork.set(connector^1,stemOut);
  }
  if(workBySegment.size)this.planClosureService();
  this.setPulseMonth(pulseMonth);
  this.makePops(buildings,tod,stationTenure);
 }
 private planClosureService(){
  const rail=new Map(this.edges.flatMap((edge,i)=>edge.segmentId&&i%2===0?[[edge.segmentId,i] as const]:[]));
  const linked=new Set(this.edges.filter((e,i)=>i%2===0&&e.line>=0&&!e.segmentId&&this.schedules[e.line].purchased>0)
   .flatMap(e=>[e.a,e.b]));
  for(const [i,line] of this.bp.lines.entries()){
   const segments=line.segments.map(segment=>rail.get(segment.id)!);
   const firstClosure=segments.findIndex(id=>this.edges[id].closed);
   if(firstClosure<0)continue;
   const endpoints=new Set(segments.flatMap(id=>this.edges[id].closed?[this.edges[id].a,this.edges[id].b]:[]));
   const missing=new Set<string>(),routes:number[][]=[];
   let part:number[]=[];
   const endPart=()=>{
    if(!part.length)return;
    const first=this.edges[part[0]].a,last=this.edges[part.at(-1)!].b;
    const unavailable=[first,last].filter(at=>endpoints.has(at)&&!hasTurnback(this.stations[at])&&!linked.has(at));
    if(unavailable.length){
     for(const at of unavailable)missing.add(this.stations[at].id);
     for(const id of part)this.edges[id].workBlocked=this.edges[id^1].workBlocked=true;
    }else routes.push(part);
    part=[];
   };
   const ordered=isLoop(line)?[...segments.slice(firstClosure+1),...segments.slice(0,firstClosure+1)]:segments;
   for(const id of ordered){
    if(this.edges[id].closed)endPart();
    else part.push(id);
   }
   endPart();
   this.workRoutes.set(i,routes);
   this.workTurnbacks.set(i,[...missing]);
  }
 }
 private closureNotice(i:number){
  const parts=this.workRoutes.get(i);
  if(!parts)return;
  const missing=this.workTurnbacks.get(i)||[];
  const names=missing.map(id=>this.stations.find(s=>s.id===id)!.name);
  return (parts.length?'封闭施工 · '+parts.length+' 段折返运营':'封闭施工 · 暂停载客')+
   (names.length?' · '+names.join('、')+'缺折返配线':'');
 }
 private pulse?:CityPulse;
 private pulseObservation?:PulseObservation;
 private pulseStops:number[]=[];
 setPulseMonth(month?:number){
  if(month!==undefined&&this.calendarMonth===month)return;
  this.calendarMonth=month;
  const pulse=this.pulse=month===undefined?undefined:cityPulse(month),exposed=new Set<number>();
  const incident=this.incident=month===undefined?undefined:selectNetworkIncident(this.bp,this.schedules,month);
  let fault:Edge|undefined;
  for(const e of this.edges){
   if(e.designSpeed===undefined)continue;
   const failing=incident&&e.segmentId===incident.segmentId;
   if(failing)fault=e;
   const speed=Math.min(e.designSpeed*(e.night?.7:1),e.exposed?(pulse?.windLimit??Infinity):Infinity,
    failing?incident.speed:Infinity);
   e.limit=speed/3.6;
   e.entryWait=failing?incident.wait:0;
   e.seconds=runningTime(e.length,speed)+25+e.entryWait;
   if(e.exposed)exposed.add(e.a);
  }
  for(let i=0;i<this.weights.length;i++)this.weights[i]=this.edges[this.edgeIds[i]].seconds;
  this.observeIncident(incident,fault);
  for(const train of this.trains){
   const edge=this.edges[train.route[train.cursor]];
   train.velocity=Math.min(train.velocity,edge.limit);
  }
  this.pulseStops=pulse?this.stations.flatMap((s,i)=>{
   const line=this.stationLines[i];
   const affected=pulse.kind==='typhoon'?exposed.has(i):pulseStation(pulse,s);
   return affected&&!this.errors[line]&&this.schedules[line].purchased>0?[i]:[];
  }):[];
  this.pulseObservation=pulse?{month:month!,affectedStations:0,peakQueue:0}:undefined;
  // Refresh cached travel times immediately. Live route choice continues to refresh as cohorts spawn.
  for(const p of this.pops){
   p.baseRail??=p.rail;
   p.rail=p.baseRail+this.windDelay(p.path);
   p.pulseWeight=pulse?.demandFactor&&(inPulseZone(pulse,p.origin)||inPulseZone(pulse,p.destination))?pulse.demandFactor:1;
  }
 }
 restoreIncidentObservation(obs?:IncidentObservation){
  const live=this.incidentObs;
  if(!live||!obs||live.month!==obs.month||live.segmentId!==obs.segmentId)return;
  live.samples=Math.max(live.samples,obs.samples);
  live.peakQueue=Math.max(live.peakQueue,obs.peakQueue);
 }
 private observeIncident(incident:NetworkIncident|undefined,fault:Edge|undefined){
  this.incidentObs=undefined;
  this.incidentStops=[];
  if(!incident||!fault)return;
  this.incidentStops=[fault.a,fault.b];
  const line=this.bp.lines[fault.line],cfg=this.schedules[fault.line];
  const short=incidentShortTurn(this.bp,this.schedules,incident)&&this.trainRoute(fault.line,true,false)
   .every(id=>!this.edges[id].closed&&!this.edges[id].workBlocked);
  const linked=this.edges.some(e=>e.line>=0&&!e.segmentId);
  const escape=linked?this.route(fault.a,fault.b,false,incident.segmentId).path:[];
  const bypassed=short||escape.some(id=>this.edges[id].line>=0&&!this.edges[id].segmentId);
  const managed=cfg.peak<=120||this.bp.lines.some((peer,i)=>peer!==line&&this.schedules[i].purchased>0&&
   !this.errors[i]&&this.schedules[i].peak<=120&&this.incidentStops.every(at=>
    peer.stations.some(station=>distance(station.position,this.stations[at].position)<=750)));
  this.incidentObs={month:incident.month,lineId:incident.lineId,segmentId:incident.segmentId,peakQueue:0,samples:0,bypassed,managed};
 }
 private windDelay(path:number[]){
  return path.reduce((n,id)=>{
   const edge=this.edges[id];
   return n+(edge.designSpeed!==undefined&&(edge.limit<edge.designSpeed/3.6||edge.entryWait)?edge.seconds-25-runningTime(edge.length,edge.designSpeed):0);
  },0);
 }
 headway(i:number){const h=(this.time/3600)%24,s=this.schedules[i];return h>=7&&h<9||h>=17&&h<20?s.peak:h>=6&&h<23?s.normal:s.low;}
 exitCache=new Map<number,Point[]>();
 exits(i:number){if(this.exitCache.has(i))return this.exitCache.get(i)!;const value= [...this.stations[i].exits,...this.bp.passages.filter(p=>p.kind==='entrance'&&p.from===this.stations[i].id).map(p=>p.points.at(-1)!)];this.exitCache.set(i,value);return value;}
 nearest(p:Point){let best=-1,d=Infinity;this.stations.forEach((_,i)=>{const n=Math.min(...this.exits(i).map(q=>distance(p,q)*1.25));if(n<d){d=n;best=i;}});return {i:best,d};}
 route(a:number,b:number,physical=false,avoidSegment?:string){const n=this.stations.length,dist=new Float64Array(n).fill(Infinity),prev=new Int32Array(n).fill(-1),done=new Uint8Array(n);if(a<0||b<0)return {path:[],cost:Infinity};dist[a]=physical?60+(this.nextDepart[this.stationLines[a]]-this.time+this.headway(this.stationLines[a]))%this.headway(this.stationLines[a]):this.headway(this.stationLines[a])*.75+60;
  for(let k=0;k<n;k++){let u=-1;for(let i=0;i<n;i++)if(!done[i]&&(u<0||dist[i]<dist[u]))u=i;if(u<0||!Number.isFinite(dist[u])||u===b)break;done[u]=1;for(let p=this.offsets[u];p<this.offsets[u+1];p++){const e=this.edges[this.edgeIds[p]],v=this.targets[p];if(e.closed||e.workBlocked||avoidSegment&&e.segmentId===avoidSegment)continue;if(e.line>=0&&(this.schedules[e.line].purchased===0||this.errors[e.line])){
 const main=this.yBranches.get(e.line);if(main===undefined||!this.schedules[main].purchased)continue;
 }if(e.line===-2)continue;// Origin queuing is priced from the live platform by spawnCohort.
  const queue=u===a?0:this.queues[u].reduce((n,id)=>n+(this.groups.find(g=>g.id===id)?.n||0),0);const cost=dist[u]+this.weights[p]+(this.yConnections.size?this.yChangeWait(prev[u],this.edgeIds[p]):0)+(physical?(e.line<0?(this.nextDepart[this.stationLines[v]]-(this.time+dist[u]+e.seconds))%this.headway(this.stationLines[v])+this.headway(this.stationLines[v]):0):(e.line<0?this.headway(this.stationLines[v])*.75+(e.paid?0:180):Math.min(queue/100,300)));if(cost<dist[v]){dist[v]=cost;prev[v]=this.edgeIds[p];}}}
  const path:number[]=[];let v=b;while(v!==a&&prev[v]>=0){const id=prev[v];path.unshift(id);v=this.edges[id].a;}return {path,cost:dist[b]};
 }
 private yChangeWait(previous:number,next:number){
  if(previous<0)return 0;
  const intoStem=this.yOutOfFork.get(previous),fromStem=this.yIntoFork.get(next);
  const edge=intoStem!==undefined&&intoStem!==next?this.edges[previous]:
   fromStem!==undefined&&fromStem!==previous?this.edges[next]:undefined;
  return edge?this.headway(edge.line)*.75*(this.schedules[edge.line].yService!.ratio+1):0;
 }
 makePops(buildings:BuildingBox[],tod:(TodCatchment|Point)[]=[],tenure?:Readonly<Record<string,number>>){
  const mature=this.stations.flatMap((station,i)=>{
   const months=tenure?.[station.id]||0,line=this.stationLines[i];
   return months>6&&this.schedules[line].purchased>0&&!this.errors[line]?[{position:station.position,factor:inducedDemandMultiplier(months)}]:[];
  });
  const hubs=HUBS.filter(h=>h[3]<=this.year&&h[3]<2024),growth=HUBS.filter(h=>h[3]<=this.year&&h[3]>=2024),cells=new Map<string,{b:BuildingBox;weight:number;unboosted:number;hub:typeof HUBS[number]}>();let total=0,covered=0;
  // Spatial index makes city-wide building coverage linear in building count.
  const grid=new Map<string,Point[]>();this.stations.forEach((_,i)=>this.exits(i).forEach(p=>{const key=Math.floor(p[0]*100)+','+Math.floor(p[1]*100);grid.set(key,[...(grid.get(key)||[]),p]);}));
  for(const b of buildings){const p:Point=[(b[1]+b[3])/2,(b[2]+b[4])/2];let hub=hubs[0],near=Infinity;for(const h of hubs){const d=distance(p,[h[1],h[2]]);if(d<near){near=d;hub=h;}}if(!hub||near>16000)continue;const todFactor=tod.reduce((best,t)=>{
   if(Array.isArray(t))return best;
   return distance(p,t.position)<=750?Math.max(best,TOD_TIERS[t.tier].multiplier):best;
  },1);
  const induced=mature.reduce((best,station)=>distance(station.position,p)<=750?Math.max(best,station.factor):best,1);
  const multiplier=Math.min(2.25,todFactor*induced);
  const height=tod.some(t=>Array.isArray(t)&&Math.hypot(p[0]-t[0],p[1]-t[1])<.007)?b[5]*1.5:b[5];
  const weight=multiplier*Math.max(1,Math.min(5000,distance([b[1],b[2]],[b[3],b[2]])*distance([b[1],b[2]],[b[1],b[4]])*height/110));total+=weight;let hit=false;const x=Math.floor(p[0]*100),y=Math.floor(p[1]*100);for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++)if((grid.get((x+dx)+','+(y+dy))||[]).some(q=>distance(p,q)*1.25<=800))hit=true;if(hit){covered+=weight;this.coverageIds.push(b[0]);}const key=Math.floor(p[0]*150)+','+Math.floor(p[1]*150);const old=cells.get(key);if(old){old.weight+=weight;old.unboosted+=weight/multiplier;}else cells.set(key,{b,weight,unboosted:weight/multiplier,hub});}
  this.buildingCoverage=buildings.length?this.coverageIds.length/buildings.length*100:0;this.populationCoverage=total?covered/total*100:0;
  const destinations=new Map(hubs.map(h=>[h,buildings.reduce((best,b)=>{
  const nearest=Math.abs(b[1]-h[1])+Math.abs(b[2]-h[2]);
  return nearest<best.distance?{building:b,distance:nearest}:best;
 },{building:undefined as BuildingBox|undefined,distance:Infinity}).building]));
 const all=[...cells.values()].sort((a,b)=>b.weight-a.weight).slice(0,700);
  const buildingCenter=(b:BuildingBox):Point=>[(b[1]+b[3])/2,(b[2]+b[4])/2];
  all.forEach(({b,hub,weight,unboosted},i)=>{
   const target=hubs[(hubs.indexOf(hub)+1+i%Math.min(hubs.length,5))%hubs.length];
   this.addCohort(buildingCenter(b),buildingCenter(destinations.get(target)||b),hub[0],Math.min(unboosted/60,120)*weight/unboosted);
  });
  this.demandCount=this.pops.length;
  const origins=this.pops.slice();
  // New employment centres add trips without changing the original city-wide sampling sequence.
  for(const [name,x,y] of growth){
   const destination:Point=[x,y];
   const nearby=origins.map(pop=>({pop,gap:distance(pop.origin,destination)}))
    .filter(v=>v.gap>=1800&&isInsideShenzhenMainland(v.pop.origin)).sort((a,b)=>a.gap-b.gap);
   const selected=new Map<string,Pop>();
   for(const {pop,gap} of nearby){
    if(selected.size&&(gap>9000||selected.size>=3))break;
    if(!selected.has(pop.district))selected.set(pop.district,pop);
   }
   for(const pop of selected.values()){
    const weight=Math.max(4,Math.min(18,pop.weight*.18));
    this.addCohort(pop.origin,destination,pop.district,weight);
    this.addCohort(destination,pop.origin,name,weight);
   }
  }
  this.growthEnd=this.pops.length;
  const growthCount=this.growthEnd-this.demandCount;
  if(growthCount){
   for(let i=0;i<this.growthEnd;i++)this.pops[i].dailySpawnRate=i<this.demandCount?
    4*86400/15/this.demandCount:86400/120/growthCount;
  }
 }
 private addCohort(origin:Point,destination:Point,district:string,weight:number){
  const a=this.nearest(origin),z=this.nearest(destination),r=this.route(a.i,z.i);
  const fare=this.fare(r.path),rail=a.d/1.25+z.d/1.25+r.cost+fare*120,pulse=this.pulse;
  this.pops.push({origin,destination,places:tripPlaces(origin,destination,this.year),district,baseRail:rail-this.windDelay(r.path),
   pulseWeight:pulse?.demandFactor&&(inPulseZone(pulse,origin)||inPulseZone(pulse,destination))?pulse.demandFactor:1,
   weight,congestionPenalty:0,path:r.path,access:a.d/1.25+60,egress:z.d/1.25,ground:this.groundTime(origin,destination),rail,fare,
   covered:r.path.length>0&&a.d<1800&&z.d<1800});
 }
 fare(path:number[],fares?:number[],owners?:number[],time=this.time){
  let sum=0,rounded=0,ticket=-1,km=0;
  const settle=()=>{
   if(ticket<0)return;
   const cfg=this.schedules[ticket];
   sum+=(cfg.fare+(cfg.fareMode==='distance'?Math.ceil(km)*cfg.perKm:0))*timeFareFactor(cfg,time);
   const next=Math.ceil(sum*10-1e-9)/10;
   // Round the itinerary as a whole, as before, while charging each ticket at its gate.
   fares?.push(next-rounded);owners?.push(ticket);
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
 spawn(){
  const count=this.demandCount||this.pops.length;
  if(!count)return;
  for(let k=0;k<4;k++){
   const i=(this.sequence*17+k*113)%count,refresh=this.sequence%16===0;
   this.spawnCohort(i,++this.sequence,refresh);
  }
  const growthCount=this.growthEnd-this.demandCount;
  if(growthCount>0&&this.time%120===0){
   const i=this.demandCount+this.growthSequence%growthCount;
   this.spawnCohort(i,1_000_000_000+this.growthSequence++,true);
  }
 }
 private spawnCohort(i:number,id:number,refresh:boolean){
  const p=this.pops[i],n=Math.max(1,Math.round(p.weight*this.demandScale*(p.pulseWeight??1))),r=this.nearest(p.origin);
  if(refresh){
   const z=this.nearest(p.destination),route=this.route(r.i,z.i);
   p.path=route.path;p.fare=this.fare(p.path);
   p.rail=r.d/1.25+z.d/1.25+route.cost+p.fare*120;
   p.covered=p.path.length>0&&r.d<1800&&z.d<1800;
   p.baseRail=p.rail-this.windDelay(p.path);
  }else if(this.hasTimedFares&&p.covered){
   const fare=this.fare(p.path),change=(fare-p.fare)*120;
   p.rail+=change;
   if(p.baseRail!==undefined)p.baseRail+=change;
   p.fare=fare;
  }
  p.ground=this.groundTime(p.origin,p.destination);
  const threshold=p.ground*(1+(i%7)*.025);
  const wouldRide=p.covered&&p.rail<threshold;
  const queue=this.queues[r.i];
  // A corridor with an empty origin platform can recover riders after sustained relief.
  if(wouldRide&&!queue?.length&&p.congestionPenalty&&this.time-(p.congestionSampledAt??this.time)>=600){
   p.congestionPenalty*=.8;p.congestionSampledAt=this.time;
  }
  const waiting=wouldRide&&queue?.length?queue.reduce((sum,id)=>sum+(this.groups.find(group=>group.id===id)?.n||0),0):0;
  const platformLimit=this.platformLimits[r.i]||1;
  const queueWaitFactor=wouldRide?Math.max(0,waiting/platformLimit-1.5)*this.headway(this.stationLines[r.i])*.10:0;
  const effectiveRail=p.rail+(p.congestionPenalty??0)+Math.min(200,queueWaitFactor);
  this.generated+=n;
  if(!wouldRide||effectiveRail>=threshold){
   if(wouldRide)this.divertedToGround+=n;
   this.ground+=n;return;
  }this.railChosen+=n;const legs:Leg[]=[{label:'出发建筑 → '+this.stations[r.i].name+' · '+this.exitName(r.i,p.origin),seconds:0,kind:'walk',points:[p.origin,...this.accessPoints(r.i,p.origin)]}];const fares:number[]=[],owners:number[]=[];const fare=this.fare(p.path,fares,owners);this.fareDemand+=fare*n;
 for(const [ticket,line] of owners.entries())this.lineAccounts[line].fareDemand+=fares[ticket]*n;this.groups.push({id,n,pop:i,path:p.path,fare,fares,nextFare:0,farePaid:false,phase:'walk',stage:0,remaining:p.access,born:this.time,missed:0,train:-1,elapsed:0,legs});}
 exitName(i:number,p:Point){const exits=this.exits(i),best=exits.map(q=>distance(p,q));return String.fromCharCode(65+best.indexOf(Math.min(...best)))+' 出入口';}
 accessPoints(i:number,p:Point):Point[]{const exits=this.exits(i);return [exits.reduce((a,b)=>distance(p,a)<distance(p,b)?a:b),this.stations[i].position];}
 enqueue(g:Group){const p=this.pops[g.pop];if(g.stage>=g.path.length){g.phase='walk';g.remaining=p.egress;g.legs.push({label:'出站 → 目的地建筑',seconds:0,kind:'walk',points:[this.stations[this.edges[g.path.at(-1)!].b].position,p.destination]});return;}const e=this.edges[g.path[g.stage]];if(e.line<0){if(!e.paid)g.farePaid=false;g.phase='transfer';g.remaining=e.seconds;g.legs.push({label:e.paid?'站内付费区通道步行':'出闸步行 · 重新计费',seconds:0,kind:'transfer',points:e.points});}else{g.phase='queue';g.remaining=0;this.queues[e.a].push(g.id);g.legs.push({label:this.stations[e.a].name+' · 站台候车',seconds:0,kind:'queue',points:[this.stations[e.a].position]});}}
 continueFrom(previous:Simulation){
  this.time=previous.time;this.sequence=previous.sequence;this.growthSequence=previous.growthSequence;this.trainSeq=previous.trainSeq;this.splitGroupSeq=previous.splitGroupSeq;
  this.generated=previous.generated;this.railChosen=previous.railChosen;this.arrived=previous.arrived;
  this.dailyRailBase=previous.dailyRailBase;this.dailyGeneratedBase=previous.dailyGeneratedBase;
  this.ground=previous.ground;this.divertedToGround=previous.divertedToGround;this.fareDemand=previous.fareDemand;this.fareRevenue=previous.fareRevenue;this.energyYuan=previous.energyYuan;
  this.restoreIncidentObservation(previous.incidentObs);
  const penalties=new Map(previous.pops.filter(pop=>pop.congestionPenalty).map(pop=>[pop.origin.join(',')+'|'+pop.destination.join(','),pop]));
  if(penalties.size)for(const pop of this.pops){
   const previous=penalties.get(pop.origin.join(',')+'|'+pop.destination.join(','));
   if(previous){pop.congestionPenalty=previous.congestionPenalty;pop.congestionSampledAt=previous.congestionSampledAt;}
  }
  const activeStations=new Set(this.stations.map(s=>s.id));
  this.stationBoardings=new Map([...previous.stationBoardings].filter(([id])=>activeStations.has(id)));this.maxTransferQueue=previous.maxTransferQueue;
  const edgeKey=(sim:Simulation,e:Edge)=>[sim.stations[e.a].id,sim.stations[e.b].id,e.line>=0?sim.bp.lines[e.line].id:'transfer'].join('|');
  const edges=new Map(this.edges.map((e,i)=>[edgeKey(this,e),i]));
  const segmentKey=(edge:Edge,index:number)=>edge.segmentId+'|'+(index%2);
  const rail=new Map(this.edges.flatMap((edge,index)=>edge.segmentId?[[segmentKey(edge,index),index] as const]:[]));
  const priorOwners=new Map(previous.edges.flatMap(e=>e.segmentId?[[e.segmentId,e.line] as const]:[]));
  const stations=new Map(this.stations.map((s,i)=>[s.id,i]));
  const lines=new Map(this.bp.lines.map((l,i)=>[l.id,i]));
  const priorStations=new Set(previous.stations.map(s=>s.id));
  const splitLines=new Set<number>();
  for(const line of this.bp.lines){
   if(previous.bp.lines.some(old=>old.id===line.id))continue;
   const source=line.segments.map(s=>priorOwners.get(s.id)).find(i=>i!==undefined);
   if(source!==undefined)splitLines.add(source);
  }
  for(const [i,old] of previous.bp.lines.entries()){
   const same=lines.get(old.id),account=previous.lineAccounts[i];
   if(splitLines.has(i)){
    const counts=new Map<number,number>();
    for(const station of old.stations){
     const next=stations.get(station.id);
     if(next!==undefined){const owner=this.stationLines[next];counts.set(owner,(counts.get(owner)||0)+1);}
    }
    for(const [owner,count] of counts){
     const fraction=count/old.stations.length;
     for(const key of Object.keys(account) as (keyof LineAccountSample)[])this.lineAccounts[owner][key]+=account[key]*fraction;
    }
   }else if(same!==undefined){
    this.lineAccounts[same]={...account};
    this.peakLoads[same]=previous.peakLoads[i];
   }
  }
  const mapping=previous.edges.map((e,i)=>{
   const moved=e.segmentId?rail.get(segmentKey(e,i)):undefined;
   const same=moved??edges.get(edgeKey(previous,e));
   if(same!==undefined)return this.edges[same].closed||this.edges[same].workBlocked?undefined:[same];
   if(e.line<0||previous.stationLines[e.a]!==previous.stationLines[e.b])return;
   // A newly inserted station splits one directed edge into consecutive edges.
   const start=stations.get(previous.stations[e.a].id),end=stations.get(previous.stations[e.b].id);
   const line=lines.get(previous.bp.lines[e.line].id);
   if(start===undefined||end===undefined||line===undefined)return;
   const walk=(at:number,seen:Set<number>):number[]|undefined=>{
    for(let p=this.offsets[at];p<this.offsets[at+1];p++){
     const id=this.edgeIds[p],part=this.edges[id];
     if(part.closed||part.workBlocked||part.line!==line||this.stationLines[part.b]!==line||seen.has(part.b))continue;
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
   const parts=t.route.map(i=>mapping[i]),oldEdge=previous.edges[t.route[t.cursor]];
   const current=parts[t.cursor];
   if(!current)continue;
   const moved=splitLines.has(t.line)&&oldEdge.line===t.line;
   const line=moved?this.edges[current[0]].line:lines.get(previous.bp.lines[t.line].id);
   if(line===undefined||this.errors[line]||!moved&&fleet[line]>=availableFleet(this.slots[line],this.schedules[line]))continue;
   const connected=(before:number[]|undefined,after:number[]|undefined)=>
    !!before&&!!after&&this.edges[before.at(-1)!].b===this.edges[after[0]].a;
   let begin=t.cursor,end=t.cursor+1;
   while(begin>0&&connected(parts[begin-1],parts[begin]))begin--;
   while(end<parts.length&&connected(parts[end-1],parts[end]))end++;
   const route=parts.slice(begin,end).flatMap(p=>p!);
   if(this.schedules[line].through&&!previous.schedules[t.line].through&&begin===0&&end===parts.length){
    const extended=this.trainRoute(line,false,false);
    if(route.every((id,i)=>id===extended[i]))route.push(...extended.slice(route.length));
   }
   let progress=t.progress/oldEdge.length*current.reduce((n,id)=>n+this.edges[id].length,0);
   let split=0;
   while(split<current.length-1&&progress>=this.edges[current[split]].length)progress-=this.edges[current[split++]].length;
   const cursor=parts.slice(begin,t.cursor).reduce((n,p)=>n+p!.length,0)+split;
   fleet[line]++;surviving.set(t.id,split);
   this.trains.push({...t,line,route,cursor,passengers:[],progress,capacity:trainCapacity(this.bp.lines[line].formation,this.schedules[line].cars),
    velocity:Math.min(t.velocity,this.edges[route[cursor]].limit),circulating:t.circulating&&begin===0&&end===parts.length});
  }
  if(!this.growthEnd)this.demandCount=this.growthEnd=this.pops.length;
  const reused=new Map<number,number>();
  const queued=new Map<number,number>();
  for(const g of previous.groups){
   const old=previous.pops[g.pop],parts=g.path.map(i=>mapping[i]);
   if(parts.some(x=>x===undefined)||(g.phase==='ride'&&!surviving.has(g.train))){
    if(g.phase!=='ground'&&g.phase!=='arrived')this.ground+=g.n;
    continue;
   }
   let pop=reused.get(g.pop);
   const path:number[]=[],starts:number[]=[],bridges=new Set<number>();
   let valid=true;
   for(const [i,part] of parts.entries()){
    if(path.length&&this.edges[path.at(-1)!].b!==this.edges[part![0]].a){
     const from=this.stations[this.edges[path.at(-1)!].b].id,to=this.stations[this.edges[part![0]].a].id;
     const bridge=edges.get([from,to,'transfer'].join('|'));
     if(bridge===undefined||!this.edges[bridge].paid){valid=false;break;}
     bridges.add(i);path.push(bridge);
    }
    starts.push(path.length);
    path.push(...part!);
   }
   if(!valid){if(g.phase!=='ground'&&g.phase!=='arrived')this.ground+=g.n;continue;}
   const stage=(starts[g.stage]??path.length)+(g.phase==='ride'?surviving.get(g.train)!:0);
   if(pop===undefined){pop=this.pops.length;reused.set(g.pop,pop);this.pops.push({...old,path});}
   const group={...g,pop,path,stage,legs:[...g.legs]};
   this.groups.push(group);
   if(g.phase==='queue'){
    if(bridges.has(g.stage)){group.stage--;this.enqueue(group);}
    else queued.set(g.id,this.edges[path[stage]].a);
   }
  }
  for(const queue of previous.queues)for(const id of queue){
   const station=queued.get(id);
   if(station!==undefined)this.queues[station].push(id);
  }
  const restored=new Set(this.groups.map(g=>g.id));
  for(const t of this.trains)t.passengers=previous.trains.find(old=>old.id===t.id)!.passengers.filter(id=>restored.has(id));
  if(restored.has(previous.followId))this.followId=previous.followId;
 }
 private trainRoute(i:number,short:boolean,reverse:boolean,y=false){
  const line=this.bp.lines[i],s=this.schedules[i];
  let stops=line.stations;
  if(short){
   const {start,end}=shortTurnBounds(line,s);
   stops=stops.slice(start,end+1);
  }else if(y&&s.yService){
   const branch=this.bp.lines.find(l=>l.id===s.yService!.branchId)!;
   const {stem,branchStops}=yServiceStops(line,branch,s.yService);
   stops=[...stem,...branchStops];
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
 private canBoardY(t:Train,g:Group){
  // Wait for the train that actually takes the requested turn on a shared stem.
  for(let cursor=t.cursor,stage=g.stage;cursor<t.route.length&&stage+1<g.path.length;cursor++,stage++){
   if(t.route[cursor]!==g.path[stage])break;
   if(this.yBoardingTurns.get(g.path[stage])?.has(g.path[stage+1])&&t.route[cursor+1]!==g.path[stage+1])return false;
  }
  return true;
 }

 dispatch(i:number){
  const line=this.bp.lines[i],s=this.schedules[i];
  if(line.stations.length<2||this.errors[i])return;
  const cap=availableFleet(this.slots[i],s);
  if(this.trains.filter(t=>t.line===i).length>=cap)return;
  const departure=this.departures[i]++,pair=Math.floor(departure/2);
  const short=!!s.shortTurn&&pair%2===1;
  const branch=this.yConnections.has(i)&&pair%(s.yService!.ratio+1)===s.yService!.ratio;
  const sections=this.workRoutes.get(i),reverse=departure%2===1;
  let route:number[];
  if(sections){
   if(!sections.length)return;
   const section=sections[pair%sections.length];
   const quota=Math.max(1,Math.ceil(cap/sections.length));
   if(this.trains.filter(t=>t.line===i&&section.includes(t.route[t.cursor]&~1)).length>=quota)return;
   route=reverse?section.map(id=>id^1).reverse():section;
  }else{
   route=this.trainRoute(i,short,reverse,branch);
   const cut=route.findIndex(id=>this.edges[id].closed||this.edges[id].workBlocked);
   if(cut>=0)route=route.slice(0,cut);
  }
  const circulating=!sections&&!short&&isLoop(line)&&route.length===line.segments.length;
  if(!route.length)return;
  const train:Train={id:++this.trainSeq,line:i,route,cursor:0,progress:0,velocity:0,dwell:25,passengers:[],capacity:trainCapacity(line.formation,s.cars),delay:0,express:!sections&&!branch&&s.express&&departure%3===0,departed:this.time,circulating};const waiting=this.queues[this.edges[route[0]].a].reduce((n,id)=>n+(this.groups.find(g=>g.id===id)?.n||0),0);train.dwell=dwellTime(waiting,this.platformLimits[this.edges[route[0]].a])+(this.edges[route[0]].entryWait||0);train.delay=Math.max(0,train.dwell-25);this.trains.push(train);this.board(train);}
 // Populate newly commissioned routes immediately, spaced along both directions.
 launchBasicService(lineIds:string[]){for(let i=0;i<this.bp.lines.length;i++){
 if(!lineIds.includes(this.bp.lines[i].id))continue;const cap=Math.min(6,availableFleet(this.slots[i],this.schedules[i])),perDirection=Math.ceil(cap/2);
 for(let j=0;j<cap;j++){const before=this.trains.length;this.dispatch(i);if(this.trains.length===before)break;const t=this.trains.at(-1)!,length=t.route.reduce((n,id)=>n+this.edges[id].length,0);let position=length*Math.floor(j/2)/perDirection;
 while(t.cursor<t.route.length-1&&position>=this.edges[t.route[t.cursor]].length){position-=this.edges[t.route[t.cursor]].length;t.cursor++;}t.progress=position;if(position>0||t.cursor>0)t.dwell=0;
 }this.nextDepart[i]=this.time+this.headway(i);
 }}
 stopsAt(t:Train,cursor:number){if(t.circulating)cursor%=t.route.length;if(!t.express||cursor===0||cursor>=t.route.length)return true;const next=this.edges[t.route[cursor]],prior=this.edges[t.route[cursor-1]];
  const station=this.stations[next.a];
  if(this.stationLines[next.a]!==t.line||this.stationLines[prior.a]!==this.stationLines[prior.b]||
   this.stationLines[next.a]!==this.stationLines[next.b])return true;
  return scheduledExpressStop(this.schedules[t.line],station,cursor);}
 board(t:Train,map=new Map(this.groups.map(g=>[g.id,g]))){if(!this.stopsAt(t,t.cursor))return;const e=this.edges[t.route[t.cursor]],q=this.queues[e.a];let load=t.passengers.reduce((n,id)=>n+(map.get(id)?.n||0),0);const outcome=new Map<number,{group:Group;missed:number}>();for(const id of [...q]){let g=map.get(id);if(!g)continue;const path=g.path;if(path[g.stage]!==t.route[t.cursor]||this.yConnections.size&&!this.canBoardY(t,g))continue;if(t.express){let count=0;while(g.stage+count<path.length&&(t.circulating||t.cursor+count<t.route.length)&&path[g.stage+count]===t.route[(t.cursor+count)%t.route.length])count++;if(!this.stopsAt(t,t.cursor+count))continue;}const space=t.capacity-load;
  if(space>0){
   if(space<g.n){
    // A cohort represents individuals; fill the remaining seats and leave the rest in FIFO order.
    g.n-=space;
    if(!t.missedBoarding?.has(id)){
     (t.missedBoarding??=new Set()).add(id);g.missed++;
     if(g.missed>(outcome.get(g.pop)?.missed||0))outcome.set(g.pop,{group:g,missed:g.missed});
    }
    g={...g,id:--this.splitGroupSeq,n:space,legs:g.legs.map(leg=>({...leg}))};
    this.groups.push(g);map.set(g.id,g);
   }else{
    q.splice(q.indexOf(id),1);
    if(!outcome.has(g.pop))outcome.set(g.pop,{group:g,missed:0});
   }
   g.phase='ride';g.train=t.id;
    const account=this.lineAccounts[t.line];
    account.dailyBoardings+=g.n;
    if(!g.farePaid){const receipt=(g.fares[g.nextFare++]??0)*g.n;
     this.fareRevenue+=receipt;account.fareRevenue+=receipt;g.farePaid=true;
    }
    const sid=this.stations[e.a].id;this.stationBoardings.set(sid,(this.stationBoardings.get(sid)||0)+g.n);g.legs.push({label:this.bp.lines[e.line]?.name+' · '+this.stations[e.a].name+' → '+this.stations[e.b].name,seconds:0,kind:'ride',points:e.points});t.passengers.push(g.id);load+=g.n;}else if(!t.missedBoarding?.has(id)){
   (t.missedBoarding??=new Set()).add(id);
   g.missed++;
   if(g.missed>(outcome.get(g.pop)?.missed||0))outcome.set(g.pop,{group:g,missed:g.missed});
  }}
  for(const {group,missed} of outcome.values())this.updateCongestion(group,missed);
  this.peakLoads[t.line]=Math.max(this.peakLoads[t.line],load/t.capacity*100);}
 private updateCongestion(g:Group,missed:number){
  const pop=this.pops[g.pop];
  if(!pop)return;
  const before=pop.congestionPenalty||0,target=Math.min(420,missed*140);
  pop.congestionPenalty=before+(target-before)*(missed?.35:.2);
  pop.congestionSampledAt=this.time;
 }
 step(seconds=1){for(let step=0;step<seconds;step++){
  this.energyYuan+=this.trains.length*.08;
  for(const train of this.trains)this.lineAccounts[train.line].energyYuan+=.08;
  this.time++;if(this.time%86400===0){this.dailyRailBase=this.railChosen;this.dailyGeneratedBase=this.generated;for(const line of this.lineAccounts)line.dailyBoardings=0;}if(this.time%15===0)this.spawn();for(let i=0;i<this.bp.lines.length;i++)if(this.time>=this.nextDepart[i]){this.dispatch(i);this.nextDepart[i]=this.time+this.headway(i);}
  const groupMap=new Map(this.groups.map(g=>[g.id,g]));
  for(const g of this.groups){g.elapsed++;const leg=g.legs.at(-1)!;if(g.phase!=='walk'||g.stage>0)leg.seconds++;if(g.phase==='walk'||g.phase==='transfer'){if(g.phase==='walk'&&g.stage===0)leg.seconds=Math.min(this.pops[g.pop].access,leg.seconds+1);g.remaining--;if(g.remaining<=0){if(g.phase==='transfer')g.stage++;else if(g.stage>=g.path.length){g.phase='arrived';this.arrived+=g.n;continue;}this.enqueue(g);}}else if(g.phase==='queue'&&g.elapsed>this.pops[g.pop].ground*2){const e=this.edges[g.path[g.stage]];this.queues[e.a]=this.queues[e.a].filter(id=>id!==g.id);g.phase='ground';this.ground+=g.n;this.divertedToGround+=g.n;
   this.updateCongestion(g,Math.max(1,g.missed));
  }}
  for(const t of this.trains){if(t.cursor>=t.route.length)continue;const e=this.edges[t.route[t.cursor]],nextCursor=t.circulating?(t.cursor+1)%t.route.length:t.cursor+1,nextEdge=t.route[nextCursor];if(t.dwell>0){t.dwell--;if(t.dwell===0)this.board(t,groupMap);continue;}let gap=Infinity;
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
   if(t.progress>=e.length-.5){this.sectionFlow[t.route[t.cursor]]+=t.passengers.reduce((n,id)=>n+(groupMap.get(id)?.n||0),0);t.cursor=nextCursor;t.missedBoarding=undefined;t.progress=0;if(!canPass)t.velocity=0;for(const id of [...t.passengers]){const g=groupMap.get(id)!;g.stage++;const next=g.path[g.stage];if(next!==t.route[t.cursor]||t.cursor>=t.route.length){t.passengers.splice(t.passengers.indexOf(id),1);this.enqueue(g);}else{g.legs.push({label:this.stations[this.edges[next].a].name+' → '+this.stations[this.edges[next].b].name,seconds:0,kind:'ride',points:this.edges[next].points});}}
    if(!canPass){
     const id=this.stations[e.b].id,before=this.stationBoardings.get(id)||0,priorFare=this.fareRevenue;
     if(t.cursor<t.route.length)this.board(t,groupMap);
     const people=(this.stationBoardings.get(id)||0)-before;
     this.arrivalEvents.push({station:id,people,fare:this.fareRevenue-priorFare,line:this.bp.lines[t.line].id,time:this.time});
     if(this.arrivalEvents.length>120)this.arrivalEvents.shift();
    }
    if(t.cursor<t.route.length){const ne=this.edges[t.route[t.cursor]],queue=this.queues[ne.a].reduce((n,id)=>n+(groupMap.get(id)?.n||0),0),threshold=this.platformLimits[ne.a];const skip=canPass;t.dwell=(skip?0:dwellTime(queue,threshold))+(ne.entryWait||0);t.delay+=Math.max(0,t.dwell-25);}
   }
  }
  if(this.incidentObs){
   this.incidentObs.samples++;
   for(const station of this.incidentStops){
    const queue=this.queues[station].reduce((n,id)=>n+(groupMap.get(id)?.n||0),0);
    this.incidentObs.peakQueue=Math.max(this.incidentObs.peakQueue,queue);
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
 stats():Stats{const s:Stats={generated:this.generated,walk:0,queue:0,ride:0,transfer:0,arrived:this.arrived,ground:this.ground,divertedToGround:this.divertedToGround,railChosen:this.railChosen,share:this.generated?this.railChosen/this.generated*100:0,buildingCoverage:this.buildingCoverage,populationCoverage:this.populationCoverage};for(const g of this.groups)if(['walk','queue','ride','transfer'].includes(g.phase))s[g.phase as 'walk']+=g.n;return s;}
 snapshot(speed=0,buffer?:ArrayBuffer):Snapshot{
  const people=new Map(this.groups.map(g=>[g.id,g]));
  const edgeTraffic=new Map<Edge,{load:number;delay:number}>();
  const fleets=this.bp.lines.map(()=>[] as Train[]);
  const needed=this.trains.length*8;
  const trains=buffer&&buffer.byteLength>=needed*8?new Float64Array(buffer,0,needed):new Float64Array(needed);
  const trainLinks:NonNullable<Snapshot['trainLinks']>={};
  this.trains.forEach((t,i)=>{
   const p=this.trainPosition(t);
   const load=t.passengers.reduce((n,id)=>n+(people.get(id)?.n||0),0)/t.capacity;
   const edge=this.edges[t.route[t.cursor]];
   const old=edgeTraffic.get(edge);
   edgeTraffic.set(edge,{load:Math.max(load,old?.load||0),delay:Math.max(t.delay,old?.delay||0)});
   fleets[t.line].push(t);
   const sameLine=this.stationLines[edge.a]===this.stationLines[edge.b];
   if(!sameLine)trainLinks[t.id]=[edge.points[0],edge.points.at(-1)!];
   trains.set([t.id,...p,sameLine?edge.line:t.line,load,t.delay,t.velocity,t.express?1:0],i*8);
  });
  const queues=new Float64Array(this.stations.length*4),stationQueues:Record<string,number>={};
  const stationDiagnostics:NonNullable<Snapshot['stationDiagnostics']>={};
  const bottlenecks=this.bp.lines.map(()=>({id:undefined as string|undefined,name:'—',waiting:-1}));
  this.stations.forEach((s,i)=>{
   const count=this.queues[i].reduce((n,id)=>n+(people.get(id)?.n||0),0);
   stationQueues[s.id]=count;
   queues.set([...s.position,count,this.platformLimits[i]],i*4);
   const line=this.stationLines[i];
   if(count>bottlenecks[line].waiting)bottlenecks[line]={id:s.id,name:s.name,waiting:count};
   if(count>=DIAGNOSTIC_QUEUE){
    const destinations=new Map<string,StationDiagnostic['destinations'][number]>();
    let missed=0;
    for(const id of this.queues[i]){
     const g=people.get(id);if(!g)continue;
     if(g.missed>=1)missed+=g.n;
     let edge=this.edges[g.path.at(-1)!],transfer=false;
     for(let stage=g.stage+1;stage<g.path.length;stage++){
      const next=this.edges[g.path[stage]];
      if(next.line<0){edge=next;transfer=true;break;}
     }
     if(!edge)continue;
     const target=this.stations[transfer?edge.a:edge.b],kind=transfer?'transfer':'destination';
     const key=target.name+'|'+kind;
     const prior=destinations.get(key);
     destinations.set(key,{stationId:target.id,name:target.name,kind,share:(prior?.share||0)+g.n/count});
    }
    stationDiagnostics[s.id]={missedShare:missed/count,destinations:[...destinations.values()]
     .sort((a,b)=>b.share-a.share||a.name.localeCompare(b.name,'zh-CN')).slice(0,3)};
   }
  });
  const monthlyNet=monthlyLineNet(this,this.lineAccounts,this.bp.lines.map(line=>line.stations.length),this.year);
  return {
   stationDiagnostics,trainLinks,incident:this.incident,incidentObs:this.incidentObs&&{...this.incidentObs},pulse:this.pulseObservation&&{...this.pulseObservation},stationQueues,dailyRail:this.railChosen-this.dailyRailBase,dailyGenerated:this.generated-this.dailyGeneratedBase,
   arrivals:this.arrivalEvents.filter(e=>e.time>=this.time-30),
   announcements:Object.fromEntries(this.trains.map(t=>{const e=this.edges[t.route[t.cursor]];return [t.id,{station:this.stations[t.dwell>0?e.a:e.b].name,dwelling:t.dwell>0}];})),
   stationTraffic:Object.fromEntries([...this.stationBoardings].map(([id,n])=>[id,n*8])),
   fareDemand:this.fareDemand,fareRevenue:this.fareRevenue,energyYuan:this.energyYuan,
   time:this.time,revision:this.revision,speed,stats:this.stats(),trains,queues,
   lines:this.bp.lines.map((l,i)=>{
    const fleet=fleets[i],bottleneck=bottlenecks[i],account=this.lineAccounts[i];
    return {id:l.id,name:l.name,trains:fleet.length,slots:availableFleet(this.slots[i],this.schedules[i]),slotLimit:this.slots[i],
     punctuality:fleet.length?fleet.filter(t=>t.delay<60).length/fleet.length*100:100,peakLoad:this.peakLoads[i],
     dailyRiders:account.dailyBoardings*MACRO_RIDER_SCALE,fareRevenue:account.fareRevenue,energyYuan:account.energyYuan,monthlyNet:monthlyNet[i],
     bottleneck:bottleneck.name,bottleneckId:bottleneck.id,waiting:Math.max(0,bottleneck.waiting),delay:Math.max(0,...fleet.map(t=>t.delay)),headway:this.headway(i),error:this.errors[i]||(this.workRoutes.get(i)?.length===0?this.closureNotice(i)!:''),
     workNotice:this.closureNotice(i),workSections:this.workRoutes.get(i)?.length,turnbackNeeded:this.workTurnbacks.get(i)};
   }),
   sections:this.edges.flatMap((e,i)=>e.line>=0&&e.a<e.b?[{points:e.points,
    people:this.sectionFlow[i]+this.sectionFlow[i^1],delay:Math.max(edgeTraffic.get(e)?.delay||0,edgeTraffic.get(this.edges[i^1])?.delay||0),
    load:Math.max(edgeTraffic.get(e)?.load||0,edgeTraffic.get(this.edges[i^1])?.load||0),
    ...(e.segmentId&&{segmentId:e.segmentId,limitKmh:e.limit*3.6,workClosed:e.closed||e.workBlocked})}]:[]),
   corridors:namedCorridors(this.growthEnd?this.pops.slice(0,this.growthEnd):this.pops,this.year,this.demandScale),
   citizen:this.citizen(),computeMs:0,debt:0,
  };
 }
 isochrone(point:Point):IsoCircle[]{const start=this.nearest(point),circles:IsoCircle[]=[];for(const minutes of [45,30,15]){circles.push({center:point,radius:minutes*60*1.25,minutes});if(start.i<0)continue;this.stations.forEach((s,i)=>{const r=this.route(start.i,i,true),remain=minutes*60-start.d/1.25-r.cost-40;if(remain>0)for(const p of this.exits(i))circles.push({center:p,radius:remain*1.25,minutes});});}return circles;}
}
