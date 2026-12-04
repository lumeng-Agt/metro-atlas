import {distance} from '../engine';
import {initialPeak,PEAK_LIMIT,type Organization,type PeakProgress,type PeakScenario} from './decisions';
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
interface DispatchLine extends Setting {
 key:string;
 fleet:number;
 required:number;
 actual:number;
 services:Service[];
}
export interface DispatchPlan {
 lines: DispatchLine[];
 scenario: PeakScenario;
 arrivals: {station:number;at:number;capacity:number;mode:Organization}[];
 demand: number[];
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

export function compileDispatch(base:PeakScenario,network:JourneyLine[],episode:Episode,settings:DispatchSettings,fallback:Setting,orders:Record<string,number>):DispatchPlan{
 const names=base.stations.map(st=>nameOf(st.name));
 const relevant=network.filter(l=>l.stations.some(st=>names.includes(nameOf(st.name))));
 const featured=new Set(episode.records.map(lineKey));
 const focus=relevant.find(l=>featured.has(l.key))||relevant[0];
 const arrivals:DispatchPlan['arrivals']=[];
 const nominal=names.map(()=>0);
 const lines=relevant.map(line=>{
  const {mode,headway}=settings[line.key]??fallback;
  const indices=line.stations.map((_,i)=>i);
  const core=indices.filter(i=>names.includes(nameOf(line.stations[i].name)));
  const local=timetable(line,indices,'local');
  const baseFleet=Math.max(4,Math.round(local.cycle/176));
  const fleet=baseFleet+(orders[episode.id+'|'+line.key]||0)+(line===focus?(orders[episode.id]||0):0);
  const special=mode==='short'?timetable(line,indices.slice(Math.max(0,core[0]-2),Math.min(indices.length,core.at(-1)!+3)),mode):
   mode==='express'?timetable(line,indices.filter(i=>i===0||i===indices.length-1||core.includes(i)||i%4===0),mode):null;
  const templates=special?[local,special]:[local];
  const wanted=templates.map(t=>Math.max(1,Math.ceil(t.cycle/headway/templates.length)));
  const required=wanted.reduce((n,v)=>n+v,0);
  const localCount= special?Math.min(wanted[0],Math.max(1,Math.round(fleet*.43))):Math.min(wanted[0],fleet);
  const specialCount=special?Math.min(wanted[1],fleet-localCount):0;
  const services:Service[]=templates.map((template,i)=>({...template,count:i===0?localCount:specialCount,offset:i===0?19:55})).filter(s=>s.count>0);
  const actual=Math.max(headway,Math.ceil(1/services.reduce((rate,s)=>rate+s.count/s.cycle,0)));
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
     const capacity=CAPACITY*(service.mode==='express'?1.2:service.mode==='short'?1.13:1)*(terminal?1.18:1);
     for(;at<=PEAK_LIMIT;at+=interval)arrivals.push({station,at,mode:service.mode,capacity});
    }
   }
  }
  return {key:line.key,mode,headway,fleet,required,actual,services};
 });
 const demand=base.stations.map((station,i)=>nominal[i]*CAPACITY*(station.risk?1.17:1.04)+(station.risk?1.8:0));
 return {lines,arrivals:arrivals.sort((a,b)=>a.at-b.at),demand,scenario:{...base,goal:base.stations.length*1650}};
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
  queues[i]+=(demandTime(at)-demandTime(clocks[i]))*plan.demand[i];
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
 for(let i=0;i<queues.length;i++)queues[i]+=(demandTime(elapsed)-demandTime(clocks[i]))*plan.demand[i];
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
