import {create} from 'zustand';
import type {HistoryData,HistoryStation,Point} from '../types';
import {blindOptions,chapters,corridorMetrics,corridorVerdict,corridors,drawnCorridor,episodeView,isBattle,isOpen,referenceCorridor,stationKey,visibleChapters,type ChapterView,type Corridor,type Episode,type SpatialContext} from './model';
import {canMerge,hasPeak,isFinalNetwork,journeyNetwork,peakScenario,phaseRecord,stationMetrics,stationSite,TRAIN_COST,RETROFIT_COST,transferRisks,whitepapers,type Organization,type Overrides,type PeakProgress,type TransferRisk} from './decisions';

export type JourneyPhase = 'corridor'|'reveal'|'station'|'tour'|'opened';
type Choice = Corridor['id'];
export interface JourneySave {
 version:2;
 episodeId:string;
 recordId?:string|null;
 phase:JourneyPhase;
 choice:Choice;
 draw:Point[];
 headway:number;
 completed:string[];
 anchor?:Point|null;
 overrides:Overrides;
 historicalOnly?:boolean;
 grades?:Record<string,string>;
 organization?:Organization;
 tourIndex?:number;
 view?:ChapterView;
 planning?:boolean;
 fund?:number;
 settlements?:string[];
 fleetOrders?:Record<string,number>;
 retrofits?:string[];
 blueprints?:Overrides;
}
interface JourneyState {
 mode:'menu'|'history'|'sandbox';
 view:ChapterView;
 planning:boolean;
 fund:number;
 settlements:string[];
 fleetOrders:Record<string,number>;
 retrofits:string[];
 blueprints:Overrides;
 peakRun:number;
 setView:(view:ChapterView)=>void;
 startPlanning:()=>void;
 buyTrains:()=>void;
 retrofit:(name:string)=>void;
 awardPeak:()=>void;
 episodes:Episode[];
 index:number;
 recordId:string|null;
 phase:JourneyPhase;
 choice:Choice;
 draw:Point[];
 drawing:boolean;
 anchor:Point|null;
 dragging:boolean;
 selected:HistoryStation|null;
 hovered:HistoryStation|null;
 headway:number;
 organization:Organization;
 speed:number;
 tourIndex:number;
 tourJump:number;
 tourPaused:boolean;
 drawer:'none'|'timeline'|'archive'|'growth';
 line:string;
 completed:string[];
 grades:Record<string,string>;
 overrides:Overrides;
 historicalOnly:boolean;
 whitepaper:boolean;
 subtitle:string;
 audio:boolean;
 set:(p:Partial<JourneyState>)=>void;
 jump:(index:number)=>void;
 next:()=>void;
 begin:(resume?:boolean)=>void;
 confirm:()=>void;
 merge:(rewrite:boolean)=>void;
}
let history:HistoryData;
let spatial:SpatialContext|undefined;
const key='sz-journey-v2';
const emptyStrategy={fund:12,settlements:[] as string[],fleetOrders:{} as Record<string,number>,retrofits:[] as string[],blueprints:{} as Overrides};
export const peakKey=(e:Episode)=>e.id;
const routeKey=(id:string)=>'route:'+id;
const siteKey=(id:string,name:string)=>'site:'+id+':'+name;
const rewardKey=(e:Episode)=>'peak:'+peakKey(e);
const money=(value:number)=>Math.max(0,Math.round(value*10)/10);
const list=(value:unknown)=>Array.isArray(value)?[...new Set(value.filter((entry):entry is string=>typeof entry==='string'&&entry.length<180))].slice(0,500):[];
const validPoint=(p:unknown):p is Point=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&p[0]>=113.5&&p[0]<=115&&p[1]>=22.3&&p[1]<=23.1;
function cleanOverrides(value:Overrides|undefined,plans=false):Overrides {
 const allowed=new Map(history?.records.filter(r=>(plans?!isOpen(r):isOpen(r))&&r.date<='2026-10-01'&&!r.eventId.startsWith('shenzhen-network-reconciliation')).map(r=>[r.id,r])||[]);
 return Object.fromEntries(Object.entries(value||{}).filter(([id,v])=>{
  const r=allowed.get(id);
  return r&&v?.recordId===id&&(v.stations===undefined||Array.isArray(v.stations)&&v.stations.length>=2&&v.stations.length<=102&&v.stations.every(st=>typeof st?.id==='string'&&typeof st?.name==='string'&&validPoint(st.position)))&&(v.station===undefined||r.stations.some(st=>st.name===v.station?.name)&&validPoint(v.station.position));
 }));
}
export function readJourney(episodes:Episode[]):JourneySave|null {
 try {
  const s=JSON.parse(localStorage.getItem(key)||'null') as JourneySave;
  const episode=episodes.find(e=>e.id===s?.episodeId);
  if(s?.version!==2||!episode||(s.recordId!=null&&!episode.records.some(r=>r.id===s.recordId))||
   !['corridor','reveal','station','tour','opened'].includes(s.phase)||!['actual','alternative','district','draw'].includes(s.choice)||
   !Array.isArray(s.completed)||s.completed.some(id=>!episodes.some(e=>e.id===id))||!Array.isArray(s.draw)||s.draw.length>100||!s.draw.every(validPoint)||
   !Number.isFinite(s.headway)||s.headway<60||s.headway>300)return null;
  return {...s,view:s.view==='chronicle'||!isBattle(episode)?'chronicle':'campaign',planning:s.planning===true,
   fund:typeof s.fund==='number'&&Number.isFinite(s.fund)?money(s.fund):12,settlements:list(s.settlements),
   fleetOrders:Object.fromEntries(Object.entries(s.fleetOrders||{}).filter(([id,n])=>episodes.some(e=>e.id===id)&&Number.isSafeInteger(n)&&n>=0&&n%4===0)),
   retrofits:list(s.retrofits).filter(name=>history.records.some(r=>r.stations.some(st=>st.name===name))||name==='福田口岸'),
   blueprints:cleanOverrides(s.blueprints,true),historicalOnly:s.historicalOnly===true,anchor:validPoint(s.anchor)?s.anchor:null,overrides:cleanOverrides(s.overrides),
   organization:s.organization&&['local','short','express'].includes(s.organization)?s.organization:'local',
   grades:Object.fromEntries(Object.entries(s.grades||{}).filter(([id,grade])=>episodes.some(e=>e.id===id)&&['S','A','B'].includes(grade))),
   tourIndex:Number.isInteger(s.tourIndex)&&s.tourIndex!>=0?Math.min(110,s.tourIndex!):0};
 }catch{return null;}
}
export function decisionView(e:Episode,s:Pick<JourneyState,'recordId'|'planning'|'phase'>):Episode{
 const episode=episodeView(e,s.recordId);
 if(s.planning&&(s.phase==='corridor'||s.phase==='reveal')&&phaseRecord(episode).stations.length>=3)return {...episode,archetype:'blind_corridor'};
 return episode;
}
export const availableRoutes=(e:Episode)=>blindOptions(e,spatial);
export function chosenCorridor(e:Episode,s:Pick<JourneyState,'draw'|'choice'>&Partial<Pick<JourneyState,'historicalOnly'|'overrides'>>){
 if(s.choice==='actual')return referenceCorridor(e);
 if(s.choice==='draw'){
  if(s.draw.length<2)return referenceCorridor(e);
  const targets=journeyNetwork(history,e.date,false,s.historicalOnly?{}:s.overrides).flatMap(l=>l.stations);
  return drawnCorridor(e,s.draw,targets)||referenceCorridor(e);
 }
 return corridors(e,spatial).find(c=>c.id===s.choice)||referenceCorridor(e);
}
export function liveOverrides(s: Pick<JourneyState,'historicalOnly'|'overrides'>){return s.historicalOnly?{}:s.overrides;}
export function currentSite(e:Episode,s:Pick<JourneyState,'historicalOnly'|'overrides'>&Partial<Pick<JourneyState,'choice'|'draw'>>){
 const site=stationSite(e,history,liveOverrides(s));
 if(!site||site.record.id!==phaseRecord(e).id||!s.choice||s.choice==='actual'||(s.choice==='draw'&&(s.draw?.length||0)<2))return site;
 const route=chosenCorridor(e,{...s,choice:s.choice,draw:s.draw||[]});
 const station=route.stations.find(st=>stationKey(st.name)===stationKey(site.station.name));
 return station?{...site,station:{...site.station,position:station.position}}:null;
}
export function isRewrite(e:Episode,s:Pick<JourneyState,'choice'|'draw'|'anchor'|'historicalOnly'|'overrides'|'phase'>){
 const site=currentSite(e,s);
 return ((e.archetype==='blind_corridor'||s.phase==='tour'&&canMerge(e))&&s.choice!=='actual'&&(s.choice!=='draw'||s.draw.length>=2))||(canMerge(e)&&Boolean(site&&s.anchor&&(site.station.position[0]!==s.anchor[0]||site.station.position[1]!==s.anchor[1])));
}
export function tourCorridor(e:Episode,s:Pick<JourneyState,'choice'|'draw'|'anchor'|'historicalOnly'|'overrides'>):Corridor {
 const c=chosenCorridor(e,s),site=currentSite(e,s);
 if(!site||!s.anchor||site.record.id!==phaseRecord(e).id)return c;
 const index=c.stations.findIndex(st=>st.name===site.station.name);
 if(index<0)return c;
 const stations=c.stations.map((st,i)=>i===index?{...st,position:s.anchor!}:st);
 return {...c,stations,points:c.points.map(p=>p===c.stations[index].position?s.anchor!:p)};
}
function defaultRecord(e:Episode) {
 return e.date==='2024-12-28'?e.records.find(r=>r.name.startsWith('13号线'))?.id||null:null;
}
function initial(e:Episode) {
 return {phase:(isFinalNetwork(e)?'opened':'corridor') as JourneyPhase,choice:e.archetype==='blind_corridor'?availableRoutes(e)[0].id:'actual' as Choice};
}
export const useJourney=create<JourneyState>((set,get)=>({
 ...emptyStrategy,view:'campaign',planning:false,peakRun:0,mode:'menu',episodes:[],index:0,recordId:null,phase:'corridor',choice:'actual',draw:[],drawing:false,anchor:null,dragging:false,selected:null,hovered:null,
 headway:180,organization:'local',speed:1,tourIndex:0,tourJump:0,tourPaused:false,drawer:'none',line:'1号线',completed:[],grades:{},overrides:{},historicalOnly:false,whitepaper:false,subtitle:'',audio:false,set,
 setView:view=>set({view,hovered:null}),
 startPlanning:()=>{
  const s=get(),e=episodeView(s.episodes[s.index],s.recordId);
  if(s.phase!=='corridor'||phaseRecord(e).stations.length<3)return;
  set({planning:true,choice:availableRoutes(e)[0].id,draw:[]});
 },
 buyTrains:()=>{
  const s=get(),e=episodeView(s.episodes[s.index],s.recordId),id=peakKey(e);
  if(s.phase!=='opened'||!hasPeak(e)||s.fund<TRAIN_COST)return;
  set({fund:money(s.fund-TRAIN_COST),fleetOrders:{...s.fleetOrders,[id]:(s.fleetOrders[id]||0)+4}});
 },
 retrofit:name=>{
  const s=get(),e=episodeView(s.episodes[s.index],s.recordId);
  if(s.phase!=='opened'||!hasPeak(e)||s.fund<RETROFIT_COST||!journeyRisks(e,s).some(r=>r.name===name))return;
  set({fund:money(s.fund-RETROFIT_COST),retrofits:[...s.retrofits,name]});
 },
 awardPeak:()=>{
  const s=get(),e=episodeView(s.episodes[s.index],s.recordId),id=rewardKey(e);
  if(s.phase!=='opened'||!hasPeak(e)||s.settlements.includes(id))return;
  set({fund:money(s.fund+2.4),settlements:[...s.settlements,id]});
 },
 jump:index=>{
  const e=get().episodes[Math.max(0,Math.min(get().episodes.length-1,index))];
  if(!e)return;
  const recordId=defaultRecord(e), view=episodeView(e,recordId);
  set({mode:'history',index:get().episodes.indexOf(e),recordId,...initial(view),planning:false,peakRun:get().peakRun+1,drawing:false,draw:[],anchor:null,dragging:false,selected:null,hovered:null,
   headway:180,organization:'local',tourIndex:0,tourJump:0,tourPaused:false,drawer:'none',whitepaper:false,subtitle:''});
  localStorage.setItem('sz-last-mode','history');
 },
 begin:resume=>{
  const saved=resume?readJourney(get().episodes):null;
  if(!saved){set({...emptyStrategy,view:'campaign',completed:[],grades:{},overrides:{},historicalOnly:false});get().jump(0);return;}
  get().jump(get().episodes.findIndex(e=>e.id===saved.episodeId));
  const s=get(),recordId=saved.recordId||null,e=episodeView(s.episodes[s.index],recordId);
  const site=currentSite(e,{overrides:saved.overrides,historicalOnly:saved.historicalOnly||false,choice:saved.choice,draw:saved.draw});
  let phase=saved.phase;
  if(phase==='station'&&!site)phase=e.archetype==='evolution_beat'?'reveal':canMerge(e)?'tour':'reveal';
  if(phase==='tour'&&!canMerge(e))phase='reveal';
  set({...emptyStrategy,...saved,recordId,phase,anchor:saved.anchor||((phase==='station')?site?.station.position:null)||null});
 },
 next:()=>{
  const s=get(),e=s.episodes[s.index];
  if(!s.completed.includes(e.id)&&isFinalNetwork(e)){s.merge(false);return;}
  const next=visibleChapters(s.episodes,s.view).find(row=>row.index>s.index);
  if(next)s.jump(next.index);
  else set({drawer:'timeline'});
 },
 confirm:()=>{
  const s=get(),e=decisionView(s.episodes[s.index],s);
  if(s.phase==='corridor'){
   if(e.archetype==='blind_corridor'){
    if(s.choice==='draw'&&s.draw.length<2)return;
    const pick=chosenCorridor(e,s),actual=referenceCorridor(e);
    const grade=spatial?corridorVerdict(corridorMetrics(pick,spatial),corridorMetrics(actual,spatial),s.choice==='actual').grade:(s.choice==='actual'?'S':'B');
    set({phase:'reveal',grades:{...s.grades,[e.id]:grade},drawing:false,hovered:null,selected:null});
   }else if(e.archetype==='evolution_beat')s.merge(false);
   else {
    const site=currentSite(e,s);
    set({phase:site?'station':'tour',anchor:site?.station.position||null,selected:null,hovered:null});
   }
  }else if(s.phase==='reveal'){
   const site=currentSite(e,s);
   if(site)set({phase:'station',anchor:site.station.position});
   else if(canMerge(e))set({phase:'tour',selected:null,hovered:null});
   else s.merge(false);
  }else if(s.phase==='station')set({phase:'tour',dragging:false,selected:null,hovered:null,tourIndex:0,subtitle:''});
  else if(s.phase==='tour')s.merge(false);
 },
 merge:rewrite=>{
  const s=get(),e=decisionView(s.episodes[s.index],s);
  if(s.phase==='corridor'&&e.archetype==='blind_corridor')return;
  const overrides={...s.overrides},blueprints={...s.blueprints};
  const settlements=[...s.settlements];
  let adjustment=0;
  const settle=(receipt:string,delta:number)=>{
   if(settlements.includes(receipt))return;
   settlements.push(receipt);adjustment+=delta;
  };
  const r=phaseRecord(e),site=canMerge(e)?currentSite(e,s):null;
  if(rewrite&&isRewrite(e,s)){
   if(s.choice!=='actual'){
    const c=chosenCorridor(e,s);
    const ledger=canMerge(e)?overrides:blueprints;
    ledger[r.id]={...ledger[r.id],recordId:r.id,stations:c.stations};
    if(spatial)settle(routeKey(r.id),(corridorMetrics(referenceCorridor(e),spatial).cost-corridorMetrics(c,spatial).cost)*.035);
   }
   if(site&&s.anchor){
    const id=site.record.id;
    if(spatial)settle(siteKey(id,site.station.name),(stationMetrics(site,site.station.position,spatial).cost-stationMetrics(site,s.anchor,spatial).cost)*.6);
    overrides[id]={...overrides[id],recordId:id,station:{name:site.station.name,position:s.anchor}};
   }
  }else if(canMerge(e))for(const record of e.focus)delete overrides[record.id];
  set({phase:'opened',overrides,blueprints,settlements,fund:money(s.fund+adjustment),historicalOnly:rewrite?false:s.historicalOnly,completed:[...new Set([...s.completed,e.id])],
   whitepaper:Boolean(whitepapers[e.date]&&(e.date!=='2026-10-01'||isFinalNetwork(e))),selected:null,hovered:null,subtitle:'',drawing:false,dragging:false});
 }
}));
export function journeyRisks(e:Episode,s:Pick<JourneyState,'historicalOnly'|'overrides'|'retrofits'>,network=journeyNetwork(history,e.date,true,liveOverrides(s))):TransferRisk[]{
 return transferRisks(history,e,network,liveOverrides(s),s.retrofits);
}
export function journeyPeak(e:Episode,s:JourneyState,context:SpatialContext,network:ReturnType<typeof journeyNetwork>){
 return peakScenario(e,network,context,s.fleetOrders[peakKey(e)]||0,journeyRisks(e,s,network));
}

export function configureJourney(h:HistoryData,context?:SpatialContext){
 history=h;spatial=context;
 if(!useJourney.getState().episodes.length)useJourney.setState({episodes:chapters(h)});
}
useJourney.subscribe((s,p)=>{
 if(s.mode!=='history'||!s.episodes.length||s.dragging)return;
 const keys=['mode','index','recordId','phase','choice','draw','headway','completed','anchor','overrides','historicalOnly','grades','organization','tourIndex','dragging','view','fund','planning','settlements','fleetOrders','retrofits','blueprints'] as const;
 if(keys.every(k=>s[k]===p[k]))return;
 const save:JourneySave={version:2,episodeId:s.episodes[s.index].id,recordId:s.recordId,phase:s.phase,choice:s.choice,draw:s.draw,headway:s.headway,
  completed:s.completed,anchor:s.anchor,overrides:s.overrides,historicalOnly:s.historicalOnly,grades:s.grades,organization:s.organization,tourIndex:s.tourIndex,view:s.view,planning:s.planning,fund:s.fund,settlements:s.settlements,fleetOrders:s.fleetOrders,retrofits:s.retrofits,blueprints:s.blueprints};
 try{localStorage.setItem(key,JSON.stringify(save));}catch{}
});
declare global {interface Window {__SZ_JOURNEY:{
 state:typeof useJourney.getState;
 jump:(index:number)=>void;
 network?:{lines:number;stations:number;trains:number;carriages:number;rewritten:number};
 render?:{cpu:number;drawnTrains:number;drawnCars:number;frames:number};
 paintedFrames?:{at:number;cpu:number}[];
 service?:PeakProgress;
 coverage?:{records:number;events:number;stations:number};
 tour?:{x:number;y:number;name:string;cars:number};
 sketch?:{name:string;road:string;reason:string;position:Point;target?:string;buildings:number;rubber?:number;x:number;y:number};
 stationMarker?:{x:number;y:number};
}}}
if(typeof window!=='undefined')window.__SZ_JOURNEY={state:useJourney.getState,jump:i=>useJourney.getState().jump(i)};
