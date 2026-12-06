import {distance} from '../engine';
import {initialPeak,lineFormation,PEAK_LIMIT,type Overrides,type Organization,type PeakProgress,type PeakScenario} from './decisions';
import {lineKey,stationKey,type Episode,type JourneyLine} from './model';

export const PEAK_CLOCK_RATE = 132;
const FIRST_STAMP = 460;
const WAVE_TAIL = 55;
const WAVE_END = FIRST_STAMP;
function demandTime(time:number){
 const start=WAVE_END-WAVE_TAIL;
 if(time<=start)return time;
 const tail=Math.min(WAVE_TAIL,time-start);
 return start+tail-tail*tail/(2*WAVE_TAIL);
}
const CAPACITY = 790;
const nameOf=(name:string)=>stationKey(name).replace(/^深圳北站$/,'深圳北');

type Setting = {mode:Organization;headway:number};
export type DispatchSettings = Record<string,Setting>;
export interface Service {
 mode: Organization;
 indices: number[];
 times: number[];
 cycle: number;
 count: number;
 offset: number;
 dwell: number;
}
const reliefCorridors=[
 {from:'14号线',to:'3号线',hubs:['布吉','大运','双龙','龙城广场'],zone:'东部客流',max:.35},
 {from:'10号线',to:'4号线',hubs:['深圳北','福田口岸','福民','清湖'],zone:'梅林关客流',max:.32},
 {from:'11号线',to:'1号线',hubs:['前海湾','车公庙','福田','深大','高新园'],zone:'西部客流',max:.30},
 {from:'2号线',to:'1号线',hubs:['大剧院','华强路','世界之窗','车公庙','老街'],zone:'深南中轴客流',max:.24},
 {from:'5号线',to:'3号线',hubs:['布吉','草埔'],zone:'布吉进关客流',max:.25},
 {from:'5号线',to:'4号线',hubs:['深圳北','白石龙','清湖'],zone:'龙华进关客流',max:.22},
];

interface EraWave {label:string;hubs:string[];start:number;crest:number;end:number;gain:number}
const wave=(label:string,hubs:string[],start:number,crest:number,end:number,gain:number):EraWave=>({label,hubs,start,crest,end,gain});
const eraWaves:Record<string,EraWave>={
 '2004-12-28':wave('罗湖口岸首通尝鲜潮',['罗湖','老街'],12,64,145,.65),
 '2007-06':wave('福田口岸集中通关',['福田口岸'],35,84,172,.82),
 '2009-09-28':wave('科技园高新南上班潮',['深大','高新园'],45,127,215,.62),
 '2010-12-28':wave('龙岗大道公交换乘潮',['草埔','布吉','双龙'],15,108,192,.47),
 '2011-06-15':wave('宝安机场候机客流',['机场东','后瑞'],48,108,190,.52),
 '2011-06-16':wave('梅林关进城潮',['深圳北','福田口岸','清湖'],15,80,203,.63),
 '2011-06-22':wave('深圳北站高铁到达潮',['深圳北','前海湾'],68,105,158,.84),
 '2011-06-28':wave('大运散场叠加北站到达潮',['深圳北','布吉','大运'],66,106,205,.76),
 '2016-06-28':wave('机场 T3 陆侧接驳高峰',['机场','车公庙','后海'],40,125,220,.82),
 '2016-10-28':wave('台风天 · 深南滨海公交转入地铁',['车公庙','福民','黄贝岭','布吉'],15,116,238,.73),
 '2020-08-18':wave('坂田与光明产业园通勤潮',['五和','深圳北','福田口岸'],36,127,236,.72),
 '2020-10-28':wave('莲塘与观澜跨区上班潮',['莲塘','牛湖','清湖'],28,138,234,.58),
 '2022-10-28':wave('龙岗—坪山跨区长距离早高峰',['大运','布吉','岗厦北'],18,112,232,.79),
 '2022-11-28':wave('宝安园区与会展早班客流',['海上田园东','左炮台东','光明'],44,116,199,.68),
 '2022-12-28':wave('龙岗中心城换乘潮',['大运','龙城广场','双龙'],60,147,250,.73),
 '2023-12-27':wave('梅沙周末首轮海滩客流',['盐田路','大梅沙','小梅沙'],60,159,252,.8),
 '2024-12-28':wave('深圳湾口岸通关潮',['深圳湾口岸','后海'],45,95,204,.53),
 '2025-12-28':wave('湖贝老城多线换乘大考',['湖贝','红岭南','黄贝岭'],33,142,240,.79),
 '2026-06-28':wave('光明科研走廊早班潮',['李松蓢','上屋','深大'],15,97,188,.67),
 '2026-10-01':wave('全城多线换乘大考',['深圳北','车公庙','岗厦北','五和'],30,110,248,.7),
};
export interface Relief {from:string;to:string;zone:string;fraction:number;stations:number[];start:JourneyLine['points'][number];end:JourneyLine['points'][number]}
interface DispatchLine extends Setting {
 key:string;
 fleet:number;
 required:number;
 actual:number;
 services:Service[];
 capacityPerTrain:number;
 formation?:string;
}
export interface DispatchPlan {
 lines: DispatchLine[];
 scenario: PeakScenario;
 arrivals: {line:string;station:number;at:number;capacity:number;mode:Organization}[];
 demand: number[];
 unrelievedDemand:number[];
 relief:Relief[];
 wave:EraWave&{stations:number[]};
}
type ServiceTemplate = Omit<Service,'count'|'offset'>;

function timetable(line:JourneyLine,indices:number[],mode:Organization):ServiceTemplate{
 const dwell=mode==='express'?17:23;
 const cumulative=[0];
 for(let i=1;i<line.stations.length;i++)cumulative.push(cumulative[i-1]+distance(line.stations[i-1].position,line.stations[i].position));
 const times=[0], speed=mode==='express'?27:16;
 for(let i=1;i<indices.length;i++)times.push(times[i-1]+dwell+(cumulative[indices[i]]-cumulative[indices[i-1]])/speed);
 return {mode,indices,times,dwell,cycle:(times.at(-1)!+dwell)*2};
}

export function compileDispatch(base:PeakScenario,network:JourneyLine[],episode:Episode,settings:DispatchSettings,fallback:Setting,orders:Record<string,number>,overrides:Overrides={}):DispatchPlan{
 const names=base.stations.map(st=>nameOf(st.name));
 const nominalLines=network.filter(l=>l.stations.length>1&&l.stations.some(st=>names.includes(nameOf(st.name))));
 const links=reliefCorridors.filter(link=>network.some(l=>l.key===link.from&&l.stations.length>1)&&
  nominalLines.some(l=>l.key===link.to&&l.stations.some(st=>link.hubs.includes(nameOf(st.name))&&names.includes(nameOf(st.name)))));
 const relevant=network.filter(l=>nominalLines.includes(l)||links.some(link=>link.from===l.key));
 const featured=new Set(episode.records.map(lineKey));
 const focus=relevant.find(l=>featured.has(l.key))||relevant[0];
 const arrivals:DispatchPlan['arrivals']=[];
 const nominal=names.map(()=>0);
 const rateByLine=new Map<string,{base:number;effective:number}>();
 const lines=relevant.map(line=>{
  const {mode,headway}=settings[line.key]??fallback;
  const indices=line.stations.map((_,i)=>i);
  const core=indices.filter(i=>names.includes(nameOf(line.stations[i].name)));
  const reliefStops=indices.filter(i=>links.some(link=>link.from===line.key&&link.hubs.includes(nameOf(line.stations[i].name))));
  const stops=[...new Set([...core,...reliefStops])].sort((a,b)=>a-b);
  const segment=stops.length?stops:[0,indices.length-1];
  const formation=lineFormation(episode.date,line.key,overrides);
  const capacityPerTrain=CAPACITY*(formation?.capacityFactor??1);
  const local=timetable(line,indices,'local');
  const baseFleet=Math.max(4,Math.round(local.cycle/176));
  const fleet=baseFleet+(orders[episode.id+'|'+line.key]||0)+(line===focus?(orders[episode.id]||0):0);
  const special=mode==='short'?timetable(line,indices.slice(Math.max(0,segment[0]-2),Math.min(indices.length,segment.at(-1)!+3)),mode):
   mode==='express'?timetable(line,indices.filter(i=>i===0||i===indices.length-1||stops.includes(i)||i%4===0),mode):null;
  const templates=special?[local,special]:[local];
  const wanted=templates.map(t=>Math.max(1,Math.ceil(t.cycle/headway/templates.length)));
  const required=wanted.reduce((n,v)=>n+v,0);
  const localCount= special?Math.min(wanted[0],Math.max(1,Math.round(fleet*.43))):Math.min(wanted[0],fleet);
  const specialCount=special?Math.min(wanted[1],fleet-localCount):0;
  const services:Service[]=templates.map((template,i)=>({...template,count:i===0?localCount:specialCount,offset:i===0?19:55})).filter(s=>s.count>0);
  const actual=Math.max(headway,Math.ceil(1/services.reduce((rate,s)=>rate+s.count/s.cycle,0)));
  // Throughput weights the stops served, and faster trips attract longer-distance riders.
  const effective=services.reduce((rate,s)=>rate+s.count/s.cycle*(s.mode==='express'?1.45:s.mode==='short'?1.14:1)*
   (reliefStops.length?s.indices.filter(i=>reliefStops.includes(i)).length/reliefStops.length:1),0);
  rateByLine.set(line.key,{base:Math.min(baseFleet,Math.ceil(local.cycle/180))/local.cycle,effective});
  for(const idx of core){
   const station=names.indexOf(nameOf(line.stations[idx].name));
   nominal[station]+=(idx===0||idx===indices.length-1?1:2)*baseFleet/local.cycle;
   for(const service of services){
    const stop=service.indices.indexOf(idx);
    if(stop<0)continue;
    const interval=service.cycle/service.count;
    let outbound=service.times[stop],inbound=service.cycle-service.dwell-outbound;
    if(stop===0)outbound=inbound;
    if(stop===service.indices.length-1)inbound=outbound;
    for(const phase of new Set([outbound,inbound])){
     let at=((phase-service.offset)%interval+interval)%interval;
     const terminal=stop===0||stop===service.indices.length-1;
     const capacity=capacityPerTrain*(service.mode==='express'?1.2:service.mode==='short'?1.13:1)*(terminal?1.18:1);
     for(;at<=PEAK_LIMIT;at+=interval)arrivals.push({line:line.key,station,at,mode:service.mode,capacity});
    }
   }
  }
  return {key:line.key,mode,headway,fleet,required,actual,services,capacityPerTrain,formation:formation?.label};
 });
 const unrelievedDemand=base.stations.map((station,i)=>nominal[i]*CAPACITY*(station.risk?1.17:1.04)+(station.risk?1.8:0));
 const fractions=names.map(()=>0);
 const relief=links.flatMap(link=>{
  const rate=rateByLine.get(link.from)!;
  const requested=Math.min(link.max,Math.max(0,rate.effective/rate.base-1)*.33);
  if(requested<.01)return [];
  const older=network.find(l=>l.key===link.to)!;
  const stations=names.flatMap((name,i)=>link.hubs.includes(name)&&older.stations.some(st=>nameOf(st.name)===name)&&fractions[i]<.34?[i]:[]);
  if(!stations.length)return [];
  const fraction=Math.min(requested,...stations.map(i=>.35-fractions[i]));
  for(const i of stations)fractions[i]+=fraction;
  const end=base.stations[stations[0]].position;
  const newer=network.find(l=>l.key===link.from)!;
  const near=newer.stations.reduce((a,b)=>distance(a.position,end)<distance(b.position,end)?a:b);
  const start=distance(near.position,end)<180?newer.stations[Math.min(newer.stations.length-1,newer.stations.indexOf(near)+1)].position:near.position;
  return [{...link,fraction,stations,start,end}];
 });
 const event=eraWaves[episode.date]??wave('新站开通 · 首轮到站客流',names.slice(0,2),35,100,185,.42);
 const impacted=names.flatMap((name,i)=>event.hubs.includes(name)?[i]:[]);
 const active={...event,stations:impacted.length?impacted:names.length?[0]:[]};
 return {lines,arrivals:arrivals.sort((a,b)=>a.at-b.at),relief,wave:active,unrelievedDemand,
  demand:unrelievedDemand.map((rate,i)=>rate*(1-fractions[i])),
  scenario:{...base,stations:base.stations.map((st,i)=>({...st,initial:st.initial*(1-fractions[i])})),goal:base.stations.length*1650}};
}

function waveIntegral(w:EraWave,t:number){
 const rise=w.crest-w.start,fall=w.end-w.crest;
 const up=Math.min(rise,Math.max(0,t-w.start)),down=Math.min(fall,Math.max(0,t-w.crest));
 return (up*up/(2*rise)+down-down*down/(2*fall))*w.gain;
}

export function arrivalsBetween(plan:DispatchPlan,station:number,from:number,to:number){
 const wave=plan.wave.stations.includes(station)?waveIntegral(plan.wave,to)-waveIntegral(plan.wave,from):0;
 return (demandTime(to)-demandTime(from)+wave)*plan.demand[station];
}

export interface DispatchProgress extends PeakProgress {
 arrivalIndex:number;
 lastBoarded:number[];
 arrivalCount:number;
}
export const startDispatch=(plan:DispatchPlan):DispatchProgress=>({...initialPeak(plan.scenario),arrivalIndex:0,lastBoarded:plan.scenario.stations.map(()=>-1000),arrivalCount:0});

export function stepDispatch(previous:DispatchProgress,seconds:number,plan:DispatchPlan):DispatchProgress{
 if(previous.failed||previous.passed)return previous;
 const elapsed=Math.min(PEAK_LIMIT,previous.elapsed+seconds);
 const queues=previous.queues.slice(),lastBoarded=previous.lastBoarded.slice(),pending=previous.pending.slice();
 const clocks=queues.map(()=>previous.elapsed);
 let {arrivalIndex,arrivalCount}=previous;
 for(;arrivalIndex<plan.arrivals.length&&plan.arrivals[arrivalIndex].at<=elapsed;arrivalIndex++){
  const {station:i,at,capacity,mode}=plan.arrivals[arrivalIndex];
  queues[i]+=arrivalsBetween(plan,i,clocks[i],at);
  clocks[i]=at;
  const people=Math.min(queues[i],capacity), travel=plan.scenario.stations[i].travel/(mode==='express'?1.42:1);
  const late=Math.min(people,Math.max(0,queues[i]-plan.demand[i]*(540-travel)));
  if(people>0){
   queues[i]-=people;
   pending.push({at:at+travel,people,onTime:people-late});
   lastBoarded[i]=at;
   arrivalCount++;
  }
 }
 let {delivered,onTime}=previous;
 for(const trip of pending)if(trip.at<=elapsed){delivered+=trip.people;onTime+=trip.onTime;}
 for(let i=0;i<queues.length;i++)queues[i]+=arrivalsBetween(plan,i,clocks[i],elapsed);
 const passed=queues.length>0&&elapsed>=FIRST_STAMP&&queues.every(q=>q===0)&&onTime>=plan.scenario.goal;
 return {elapsed,queues,delivered,onTime,pending:pending.filter(t=>t.at>elapsed),departure:arrivalIndex,
  arrivalIndex,lastBoarded,arrivalCount,passed,failed:!passed&&elapsed>=PEAK_LIMIT};
}

export function servicePosition(service:Service,index:number,time:number){
 const {cycle,times,indices,dwell}=service;
 const t=(time+service.offset+index*cycle/service.count)%cycle;
 const upper=times.at(-1)!;
 const direction=t<upper+dwell?1:-1;
 const progress=direction===1?t:cycle-t;
 let next=1;
 while(next<times.length-1&&times[next]<progress)next++;
 const scheduledStart=times[next-1]+dwell;
 const length=times[next]-scheduledStart;
 const fraction=Math.max(0,Math.min(1,(progress-scheduledStart)/Math.max(1,length)));
 return {from:indices[next-1],to:indices[next],fraction,direction};
}
