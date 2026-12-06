import {distance,pathLength} from '../engine';
import type {HistoryData,HistoryStation,Point} from '../types';
import {CUTOFF,journeyNetwork,population,type Overrides} from './decisions';
import {lineKey,smoothTrack,stationKey,type JourneyLine,type SpatialContext} from './model';

export const FUTURE_KEY='sz-future-v24';
export const futureColors=['#ce635d','#007e9e','#937931','#7d59b9','#377f57','#b34280'];
export interface FutureLine {
 id:string;
 key:string;
 label?:string;
 color:string;
 stations:HistoryStation[];
 branches?:HistoryStation[][];
 loop?:boolean;
 speed:number;
}
export interface FutureSave {
 version:1;
 inherited:Overrides;
 retrofits:string[];
 fund:number;
 lines:FutureLine[];
}
export interface FutureDraft extends FutureLine {
 editing:boolean;
 replace:number|null;
}
const money=(value:number)=>Math.round(value*10)/10;
const validPoint=(v:unknown):v is Point=>Array.isArray(v)&&v.length===2&&v.every(Number.isFinite)&&v[0]>=113.5&&v[0]<=115&&v[1]>=22.3&&v[1]<=23.1;
const validStation=(s:HistoryStation)=>typeof s?.id==='string'&&typeof s.name==='string'&&validPoint(s.position);
const validStations=(s:HistoryStation[])=>Array.isArray(s)&&s.length>=2&&s.length<=102&&s.every(validStation);
const validColor=(color:string)=>/^#[a-f\d]{6}$/i.test(color);
const validName=(key:string)=>typeof key==='string'&&/^[\p{L}\p{N} ·（）、—-]{2,18}$/u.test(key);

export function readFuture(history:HistoryData):FutureSave|null{
 try{
  const save=JSON.parse(localStorage.getItem(FUTURE_KEY)??'null') as FutureSave|null;
  if(save?.version!==1||!Number.isFinite(save.fund)||save.fund<0||!Array.isArray(save.lines)||!save.inherited||typeof save.inherited!=='object')return null;
  if(!save.lines.every(l=>typeof l?.id==='string'&&validName(l.key)&&validColor(l.color)&&validStations(l.stations)&&
   Number.isFinite(l.speed)&&l.speed>=500&&l.speed<=1500&&(!l.branches||Array.isArray(l.branches)&&l.branches.every(validStations))))return null;
  const allowed=new Set(history.records.filter(r=>r.date<=CUTOFF).map(r=>r.id));
  for(const [id,edit] of Object.entries(save.inherited)){
   if(!allowed.has(id)||!edit||edit.recordId!==id||edit.stations&&!validStations(edit.stations)||edit.station&&!validPoint(edit.station.position))return null;
  }
  return {...save,retrofits:Array.isArray(save.retrofits)?save.retrofits.filter(name=>typeof name==='string'):[]};
 }catch{return null;}
}
export function startFuture(inherited:Overrides,fund:number,retrofits:string[]=[]):FutureSave{
 return {version:1,inherited:structuredClone(inherited),retrofits:[...retrofits],fund:money(Math.max(0,fund)),lines:[]};
}

export function futureBlueprints(history:HistoryData):FutureLine[]{
 return history.records.filter(r=>r.date>='2020'&&r.date<=CUTOFF&&r.stations.length>=2&&
  (r.status==='under_construction'&&!r.name.includes('独立段')||r.status==='corridor'))
  .map(r=>({id:r.id,key:lineKey(r),label:r.name,color:r.color,stations:r.stations,
   branches:r.id==='sz-line27-phase1-build:0'?history.records.filter(s=>s.eventId===r.eventId&&s.id!==r.id&&s.stations.length>=2).map(s=>s.stations):undefined,
   loop:r.eventId==='sz-line15-build',speed:['20号线','22号线'].includes(lineKey(r))?950:720}));
}

export function futureDraft(lines:JourneyLine[]):FutureDraft{
 const used=new Set(lines.map(l=>l.key));
 let n=28;
 while(used.has(n+'号线'))n++;
 return {id:'free',key:n+'号线',color:futureColors[lines.length%futureColors.length],stations:[],speed:720,editing:true,replace:null};
}
export function futureTrack(stations:HistoryStation[],loop=false){
 const points=stations.map(st=>st.position);
 return smoothTrack(loop&&points.length>2?[...points,points[0]]:points);
}

export function futureNetwork(history:HistoryData,save:FutureSave):JourneyLine[]{
 const network=new Map(journeyNetwork(history,CUTOFF,true,save.inherited).map(l=>[l.key,l]));
 for(const l of save.lines){
  const previous=network.get(l.key);
  let stations=l.stations,branches=l.branches?.slice()??[];
  if(previous){
   const joins=(a:HistoryStation,b:HistoryStation)=>stationKey(a.name)===stationKey(b.name)||distance(a.position,b.position)<170;
   const existing=previous.stations;
   if(!previous.loop&&!l.loop&&joins(existing.at(-1)!,stations[0]))stations=[...existing,...stations.slice(1)];
   else if(!previous.loop&&!l.loop&&joins(existing.at(-1)!,stations.at(-1)!))stations=[...existing,...stations.slice(0,-1).reverse()];
   else if(!previous.loop&&!l.loop&&joins(existing[0],stations.at(-1)!))stations=[...stations.slice(0,-1),...existing];
   else if(!previous.loop&&!l.loop&&joins(existing[0],stations[0]))stations=[...stations.slice(1).reverse(),...existing];
   else{branches.unshift(stations);stations=existing;}
  }
  const loop=previous?.loop??l.loop;
  network.set(l.key,{...l,stations,loop,color:previous?.color??l.color,points:futureTrack(stations,loop),
   branches:[...previous?.branches??[],...branches.map(stops=>({stations:stops,points:futureTrack(stops)}))]});
 }
 return [...network.values()];
}

const cityPopulation=18_248_499;
const cityWeights=new WeakMap<SpatialContext,number>();
function weight(spatial:SpatialContext){
 let total=cityWeights.get(spatial);
 if(total===undefined){
  total=[...new Map(spatial.engineering.buildings.map(b=>[b[0],b])).values()].reduce((sum,b)=>sum+population(b),0);
  cityWeights.set(spatial,total);
 }
 return total;
}
const operatingSegments=(lines:JourneyLine[])=>lines.flatMap(l=>[l,...(l.branches??[]).map(branch=>({...l,...branch,loop:false}))]);
const stationPositions=(lines:JourneyLine[])=>operatingSegments(lines).flatMap(l=>l.stations.map(s=>s.position));

export function futureMetrics(lines:JourneyLine[],spatial:SpatialContext,inherited:Overrides={},retrofits:string[]=[]){
 const reachable=spatial.covered(stationPositions(lines),600);
 const people=Math.round(reachable.reduce((total,b)=>total+population(b),0)/Math.max(1,weight(spatial))*cityPopulation);
 const timings=new Map(Object.values(inherited).flatMap(edit=>(edit.stations??[]).map(st=>[st.id,edit] as const)));
 const hubs=new Map<string,{line:string;point:Point}[]>();
 for(const line of operatingSegments(lines))for(const st of line.stations){
  const name=stationKey(st.name).replace(/^深圳北站$/,'深圳北'),group=hubs.get(name)??[];
  group.push({line:line.key,point:st.position});hubs.set(name,group);
 }
 let weightedMinutes=0,totalWeight=0;
 for(const line of operatingSegments(lines)){
  const speed=line.speed??(['11号线','14号线'].includes(line.key)?900:620);
  const travel=[0];
  for(let i=1;i<line.stations.length;i++){
   const edit=timings.get(line.stations[i].id)??timings.get(line.stations[i-1].id);
   travel.push(travel[i-1]+pathLength(line.points.slice((i-1)*12,i*12+1))/(edit?.speed??speed)+(edit?.dwell??.45));
  }
  for(const [i,st] of line.stations.entries()){
   const demand=spatial.nearby(st.position,600).reduce((sum,b)=>sum+population(b),0);
   if(!demand)continue;
   const name=stationKey(st.name).replace(/^深圳北站$/,'深圳北');
   const connections=(hubs.get(name)??[]).filter(ref=>ref.line!==line.key);
   const minutes=travel.reduce((sum,t)=>sum+Math.abs(t-travel[i]),0)/Math.max(1,travel.length-1);
   const walk=connections.length?Math.min(600,...connections.map(ref=>Math.max(60,distance(ref.point,st.position)))):0;
   weightedMinutes+=demand*(minutes+6+(retrofits.includes(name)?Math.min(75,walk):walk)/72);
   totalWeight+=demand;
  }
 }
 return {people,coverage:100*people/cityPopulation,minutes:weightedMinutes/Math.max(1,totalWeight)};
}

export function estimateFuture(draft:FutureDraft,lines:JourneyLine[],spatial:SpatialContext){
 if(draft.stations.length<2)return null;
 const existing=new Set(spatial.covered(stationPositions(lines),600).map(b=>b[0]));
 const groups=[draft.stations,...draft.branches??[]];
 const addedWeight=spatial.covered(groups.flatMap(group=>group.map(s=>s.position)),600)
  .filter(b=>!existing.has(b[0])).reduce((n,b)=>n+population(b),0);
 const people=Math.round(addedWeight/Math.max(1,weight(spatial))*cityPopulation);
 const length=groups.reduce((n,group,i)=>n+pathLength(futureTrack(group,i===0&&draft.loop)),0);
 const cost=money(Math.max(.5,Math.min(3.6,.4+length/15000+draft.stations.length*.035)));
 const incentive=money(Math.min(4.2,people/65000));
 return {people,length,cost,incentive,net:money(incentive-cost)};
}

export function buildFuture(save:FutureSave,draft:FutureDraft,history:HistoryData,spatial:SpatialContext){
 const key=draft.key.trim().replace(/^(\d+)$/,'$1号线');
 const network=futureNetwork(history,save),blueprint=futureBlueprints(history).find(l=>l.id===draft.id);
 if(!validName(key))return {error:'输入 2–18 个字的线路名，或直接输入线路编号。'} as const;
 if(!validColor(draft.color))return {error:'请选择线路颜色。'} as const;
 if(save.lines.some(l=>l.id===draft.id&&l.id!=='free')||!blueprint&&network.some(l=>l.key===key))return {error:'这个线路编号已在网，请换一个编号。'} as const;
 if(!validStations(draft.stations)||draft.stations.slice(1).some((s,i)=>distance(s.position,draft.stations[i].position)<350))return {error:'至少落两座车站，相邻站间距须达到 350 米。'} as const;
 const estimate=estimateFuture(draft,network,spatial)!;
 if(save.fund+estimate.net<-.001)return {error:'机动金不足。可缩短走廊，或把站点移到尚未覆盖的街区。'} as const;
 const {id,color,stations,branches,loop,speed}=draft;
 const line={id,key,color,stations,branches,loop,speed};
 const updated:FutureSave={...save,fund:money(Math.max(0,save.fund+estimate.net)),lines:[...save.lines,line]};
 return {save:updated,line,estimate} as const;
}
