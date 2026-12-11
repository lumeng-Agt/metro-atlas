import {atriumGroups,transferSeconds,crossPlatformSet} from '../interchanges';
import {curve,distance,paidTransfers,transferKey,isLoop} from '../engine';
import {scheduledExpressStop,runningTime,scheduleError,throughJunction,yJunction,yServiceStops} from '../simulation/kernel';
import {lineSchedule,type Schedule} from '../simulation/types';
import type {Blueprint,HistoryStation,Line,Station} from '../types';

interface Edge {to:number;via:number[];seconds:number;transfer?:boolean;paid?:boolean;endpointOnly?:boolean}
interface Journey {seconds:number;stations:Set<number>;paid:boolean}
interface RailGraph {stations:Station[];lines:number[];edges:Edge[][];loops:{indices:number[];seconds:number}[];paidJoints:Map<number,number>}
export interface MandateJourney {minutes:number[];paid:boolean;stationIds:string[]}

function service(line:Line,reverse:boolean,express:boolean,schedule:Schedule){
 const loop=isLoop(line);
 const count=line.stations.length;
 const order=Array.from({length:count},(_,i)=>reverse?count-1-i:i);
 if(loop)order.push(order[0]);
 const sections=order.slice(1).map((to,i)=>curve(line,line.segments[reverse?
  (order[i]+count-1)%count:order[i]]));
 const stops=order.map((index,i)=>!express||i===0||i===order.length-1||scheduledExpressStop(schedule,line.stations[index],i));
 const speeds=order.map((_,i)=>stops[i]?0:Math.min(sections[i-1].speed,sections[i].speed)/3.6);
 // A short block can limit the speed into the next one, even with no stop.
 for(let i=1;i<speeds.length;i++)speeds[i]=Math.min(speeds[i],Math.sqrt(speeds[i-1]**2+1.8*sections[i-1].length));
 for(let i=speeds.length-2;i>=0;i--)speeds[i]=Math.min(speeds[i],Math.sqrt(speeds[i+1]**2+1.8*sections[i].length));
 const arcs:{from:number;via:number[];seconds:number}[]=[];
 let start=0,seconds=0;
 for(const [i,section] of sections.entries()){
  seconds+=runningTime(section.length,section.speed,speeds[i],speeds[i+1]);
  if(!stops[i+1])continue;
  arcs.push({from:order[start],via:order.slice(start+1,i+2),seconds:seconds+25});
  start=i+1;
  seconds=0;
 }
 return {arcs,seconds:arcs.reduce((sum,arc)=>sum+arc.seconds,0)};
}

function makeGraph(bp:Blueprint,schedules:readonly Schedule[],inactive:ReadonlySet<string>,hubs?:readonly string[],crossPlatforms?:readonly string[]):RailGraph{
 const graph:RailGraph={stations:[],lines:[],edges:[],loops:[],paidJoints:new Map()};
 const yServices=bp.lines.flatMap(main=>{
  const cfg=lineSchedule(main,schedules),service=cfg.yService;
  const branch=bp.lines.find(line=>line.id===service?.branchId);
  if(!service||!branch||!cfg.purchased||inactive.has(main.id)||scheduleError(bp,main,cfg,schedules))return [];
  return [{main,branch,service}];
 });
 for(const [i,line] of bp.lines.entries()){
  const schedule=lineSchedule(line,schedules);
  const carried=yServices.some(service=>service.branch===line);
  if(line.stations.length<2||!carried&&(inactive.has(line.id)||!schedule.purchased||scheduleError(bp,line,schedule,schedules)))continue;
  const start=graph.stations.length;
  graph.stations.push(...line.stations);
  graph.lines.push(...line.stations.map(()=>i));
  graph.edges.push(...line.stations.map(()=>[] as Edge[]));
  let best=Infinity;
  for(const reverse of [false,true])for(const express of schedule.express?[false,true]:[false]){
   const run=service(line,reverse,express,schedule);
   for(const arc of run.arcs){
    const via=arc.via.map(index=>start+index);
    graph.edges[start+arc.from].push({to:via.at(-1)!,via,seconds:arc.seconds});
   }
   best=Math.min(best,run.seconds);
  }
  if(isLoop(line))graph.loops.push({indices:line.stations.map((_,i)=>start+i),seconds:best});
 }
 for(const cfg of schedules){
  if(!cfg.through)continue;
  const line=bp.lines.find(l=>l.id===cfg.lineId),peer=bp.lines.find(l=>l.id===cfg.through);
  if(!line||scheduleError(bp,line,cfg))continue;
  const junction=throughJunction(line,peer);
  if(!junction)continue;
  const from=graph.stations.indexOf(junction.from),to=graph.stations.indexOf(junction.to);
  if(from<0||to<0)continue;
  const seconds=runningTime(Math.max(10,junction.gap),40)+25;
  graph.edges[from].push({to,via:[to],seconds});
  graph.edges[to].push({to:from,via:[from],seconds});
 }
 for(const {main,branch,service} of yServices){
  const {stem,branchStops}=yServiceStops(main,branch,service);
  const junction=yJunction(main,branch,service,lineSchedule(main,schedules).cars,lineSchedule(branch,schedules).cars)!;
  const fork=graph.stations.indexOf(stem.at(-1)!),near=graph.stations.indexOf(stem.at(-2)!);
  const end=graph.stations.indexOf(branchStops[0]);
  if(fork<0||near<0||end<0)continue;
  const connector=runningTime(Math.max(10,junction.gap),40)+25;
  const rail=main.segments.find(s=>[s.from,s.to].includes(graph.stations[near].id)&&[s.from,s.to].includes(junction.from.id))!;
  const design=curve(main,rail);
  const time=connector+runningTime(design.length,design.speed)+25;
  // A direct train can cross the fork only from the selected main-line arm.
  graph.edges[near].push({to:end,via:[fork,end],seconds:time});
  graph.edges[end].push({to:near,via:[fork,near],seconds:time});
  graph.edges[fork].push({to:end,via:[end],seconds:connector,endpointOnly:true});
  graph.edges[end].push({to:fork,via:[fork],seconds:connector,endpointOnly:true});
  graph.paidJoints.set(fork,end);graph.paidJoints.set(end,fork);
 }
 const paidLinks=paidTransfers(bp),atria=atriumGroups(bp,hubs,paidLinks),samePlatform=crossPlatformSet(bp,crossPlatforms);
 for(const [from,a] of graph.stations.entries())for(let to=from+1;to<graph.stations.length;to++){
  if(graph.lines[from]===graph.lines[to])continue;
  const b=graph.stations[to],gap=distance(a.position,b.position);
  const paidLength=paidLinks.get(transferKey(a.id,b.id))?.length,paid=paidLength!==undefined;
  if(gap>900&&!paid)continue;
  const length=paidLength??gap*1.35+120;
  const seconds=transferSeconds(length,a.id,b.id,paid,atria,samePlatform);
  graph.edges[from].push({to,via:[to],seconds,transfer:true,paid});
  graph.edges[to].push({to:from,via:[from],seconds,transfer:true,paid});
 }
 return graph;
}

const reachCache=new WeakMap<Blueprint,{signature:string;counts:Map<string,number>}>();
/** Running and transfer times from each operating station, bounded at 30 minutes. */
export function reachableStationsIn30Min(bp:Blueprint,schedules:readonly Schedule[]=[],hubs?:readonly string[],
 crossPlatforms?:readonly string[]):Map<string,number>{
 const signature=JSON.stringify([schedules.map(({lineId,cars,purchased,express,expressStops,through,yService,shortTurn,shortTurnStart,peak,normal,low})=>
  [lineId,cars,purchased>0,express,expressStops,through,yService,shortTurn,shortTurnStart,peak,normal,low]),hubs,crossPlatforms]);
 const cached=reachCache.get(bp);
 if(cached?.signature===signature)return cached.counts;
 const graph=makeGraph(bp,schedules,new Set(),hubs,crossPlatforms),n=graph.stations.length;
 const counts=new Map<string,number>();
 for(const [start,station] of graph.stations.entries()){
  const costs=new Float64Array(n*2).fill(Infinity);
  const pending=new Set([start*2]),reached=new Set<number>();
  costs[start*2]=0;
  while(pending.size){
   let best=-1;
   for(const state of pending)if(best<0||costs[state]<costs[best])best=state;
   pending.delete(best);
   const from=Math.floor(best/2);
   for(const edge of graph.edges[from]){
    const seconds=costs[best]+edge.seconds;
    if(seconds>1800)continue;
    const onRail=best%2===1||!edge.transfer||!!edge.paid;
    if(onRail&&edge.to!==start)reached.add(edge.to);
    if(edge.endpointOnly&&best!==start*2)continue;
    const next=edge.to*2+Number(onRail);
    if(seconds>=costs[next])continue;
    costs[next]=seconds;pending.add(next);
   }
  }
  counts.set(station.id,reached.size);
 }
 reachCache.set(bp,{signature,counts});
 return counts;
}

function targetZones(graph:RailGraph,targets:HistoryStation[]){
 return targets.map(target=>{
  const nearby=graph.stations.flatMap((s,i)=>distance(s.position,target.position)<=650?[i]:[]);
  const named=nearby.filter(i=>graph.stations[i].name===target.name.replace('皇岗（今福田口岸）','福田口岸'));
  return new Set(named.length?named:nearby);
 });
}

function railJourney(graph:RailGraph,zones:Set<number>[]):Journey|undefined{
 const n=graph.stations.length,full=zones.length;
 if(zones.some(zone=>!zone.size))return;
 const size=full*n*2,cost=new Float64Array(size).fill(Infinity),previous=new Int32Array(size).fill(-1);
 const done=new Uint8Array(size),incoming:Edge[]=[];
 const pending=new Set<number>();
 const id=(stop:number,stage:number,rail:number)=>(stage-1)*n*2+stop*2+rail;
 for(const stop of zones[0]){const state=id(stop,1,0);cost[state]=0;pending.add(state);}
 while(pending.size){
  let state=-1;
  for(const candidate of pending)if(state<0||cost[candidate]<cost[state])state=candidate;
  pending.delete(state);
  done[state]=1;
  const stage=Math.floor(state/(n*2))+1,stop=Math.floor(state/2)%n,railed=state%2;
  if(stage===full&&railed){
   const stations=new Set<number>([stop]);
   let paid=true;
   for(let i=state;previous[i]>=0;i=previous[i]){
    const edge=incoming[i];
    edge.via.forEach(v=>stations.add(v));
    stations.add(Math.floor(previous[i]/2)%n);
    if(edge.transfer&&!edge.paid)paid=false;
   }
   return {seconds:Math.max(0,cost[state]-25),stations,paid};
  }
  for(const edge of graph.edges[stop]){
   let nextStage=stage;
   for(const node of edge.via){
    if(nextStage>=full||!zones[nextStage].has(node))continue;
    // Endpoints require a passenger stop. A fast train may pass a waypoint.
    if(nextStage<full-1||node===edge.to)nextStage++;
   }
   if(edge.endpointOnly&&previous[state]>=0&&nextStage<full)continue;
   const next=id(edge.to,nextStage,edge.transfer?railed:1);
   const seconds=cost[state]+edge.seconds;
   if(done[next]||seconds>=cost[next])continue;
   cost[next]=seconds;previous[next]=state;incoming[next]=edge;pending.add(next);
  }
 }
}

function paidHub(graph:RailGraph,zone:Set<number>,used:Set<number>){
 const byName=new Map<string,number[]>();
 for(const node of zone){
  const name=graph.stations[node].name;
  byName.set(name,[...(byName.get(name)||[]),node]);
 }
 for(const members of byName.values()){
  if(new Set(members.map(i=>graph.lines[i])).size<2||!members.some(i=>used.has(i)))continue;
  const connected=new Set<number>(),frontier=[members[0]];
  for(const node of frontier){
   if(connected.has(node))continue;
   connected.add(node);
   for(const edge of graph.edges[node])if(edge.transfer&&edge.paid&&members.includes(edge.to))frontier.push(edge.to);
   const joint=graph.paidJoints.get(node);
   if(joint!==undefined&&members.includes(joint))frontier.push(joint);
  }
  if(!members.every(node=>connected.has(node)))return false;
  members.forEach(node=>used.add(node));
 }
 return true;
}

interface CachedRoutes {graph:RailGraph;routes:Map<string,MandateJourney>}
const cache=new WeakMap<Blueprint,Map<string,CachedRoutes>>();
export function assessMandateTravel(bp:Blueprint,key:string,targets:HistoryStation[][],
 schedules:Schedule[]=[],inactive:ReadonlySet<string>=new Set(),ring=false,hubs?:readonly string[],crossPlatforms?:readonly string[]):MandateJourney{
 const mode=JSON.stringify([schedules,[...inactive].sort(),hubs,crossPlatforms]);
 let modes=cache.get(bp);
 if(!modes){modes=new Map();cache.set(bp,modes);}
 let cached=modes.get(mode);
 if(!cached){
  cached={graph:makeGraph(bp,schedules,inactive,hubs,crossPlatforms),routes:new Map()};
  // A dispatch edit only needs the current service graph.
  modes.clear();modes.set(mode,cached);
 }
 const previous=cached.routes.get(key);
 if(previous)return previous;
 const {graph}=cached,minutes:number[]=[],used=new Set<number>();
 let paid=true;
 for(const targetsOfCorridor of targets){
  const zones=targetZones(graph,targetsOfCorridor);
  const loop=ring?graph.loops.filter(loop=>zones.every(zone=>loop.indices.some(i=>zone.has(i))))
   .sort((a,b)=>a.seconds-b.seconds)[0]:undefined;
  const journey=ring?(loop&&{seconds:loop.seconds,stations:new Set(loop.indices),paid:true}):railJourney(graph,zones);
  minutes.push(journey?journey.seconds/60:Infinity);
  if(!journey){paid=false;continue;}
  if(!journey.paid)paid=false;
  for(const zone of zones)if(!paidHub(graph,zone,journey.stations))paid=false;
  journey.stations.forEach(i=>used.add(i));
 }
 const result={minutes,paid,stationIds:[...used].map(i=>graph.stations[i].id)};
 cached.routes.set(key,result);
 return result;
}
