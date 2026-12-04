import {create} from 'zustand';
import type {HistoryData,HistoryStation,Point} from '../types';
import {blindOptions,chapters,corridorMetrics,corridorVerdict,corridors,drawnCorridor,episodeView,isOpen,type Corridor,type Episode,type SpatialContext} from './model';
import {canMerge,isFinalNetwork,phaseRecord,stationSite,whitepapers,type Organization,type Overrides,type PeakProgress} from './decisions';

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
}
interface JourneyState {
 mode:'menu'|'history'|'sandbox';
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
const validPoint=(p:unknown):p is Point=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&p[0]>=113.5&&p[0]<=115&&p[1]>=22.3&&p[1]<=23.1;
function cleanOverrides(value:Overrides|undefined):Overrides {
 const allowed=new Map(history?.records.filter(r=>isOpen(r)&&r.date<='2026-10-01'&&!r.eventId.startsWith('shenzhen-network-reconciliation')).map(r=>[r.id,r])||[]);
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
  return {...s,historicalOnly:s.historicalOnly===true,anchor:validPoint(s.anchor)?s.anchor:null,overrides:cleanOverrides(s.overrides),
   organization:s.organization&&['local','short','express'].includes(s.organization)?s.organization:'local',
   grades:Object.fromEntries(Object.entries(s.grades||{}).filter(([id,grade])=>episodes.some(e=>e.id===id)&&['S','A','B'].includes(grade))),
   tourIndex:Number.isInteger(s.tourIndex)&&s.tourIndex!>=0?Math.min(110,s.tourIndex!):0};
 }catch{return null;}
}
export const chosenCorridor=(e:Episode,s:Pick<JourneyState,'draw'|'choice'>)=>
 (s.choice==='draw'?drawnCorridor(e,s.draw):corridors(e).find(c=>c.id===s.choice))||corridors(e)[0];
export function liveOverrides(s: Pick<JourneyState,'historicalOnly'|'overrides'>){return s.historicalOnly?{}:s.overrides;}
export function currentSite(e:Episode,s:Pick<JourneyState,'historicalOnly'|'overrides'>){return stationSite(e,history,liveOverrides(s));}
export function isRewrite(e:Episode,s:Pick<JourneyState,'choice'|'draw'|'anchor'|'historicalOnly'|'overrides'>){
 const site=currentSite(e,s);
 return canMerge(e)&&((s.choice!=='actual'&&(s.choice!=='draw'||s.draw.length>=2))||Boolean(site&&s.anchor&&(site.station.position[0]!==s.anchor[0]||site.station.position[1]!==s.anchor[1])));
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
 return {phase:(isFinalNetwork(e)?'opened':'corridor') as JourneyPhase,choice:e.archetype==='blind_corridor'?blindOptions(e)[0].id:'actual' as Choice};
}
export const useJourney=create<JourneyState>((set,get)=>({
 mode:'menu',episodes:[],index:0,recordId:null,phase:'corridor',choice:'actual',draw:[],drawing:false,anchor:null,dragging:false,selected:null,hovered:null,
 headway:180,organization:'local',speed:1,tourIndex:0,tourJump:0,tourPaused:false,drawer:'none',line:'1号线',completed:[],grades:{},overrides:{},historicalOnly:false,whitepaper:false,subtitle:'',audio:false,set,
 jump:index=>{
  const e=get().episodes[Math.max(0,Math.min(get().episodes.length-1,index))];
  if(!e)return;
  const recordId=defaultRecord(e), view=episodeView(e,recordId);
  set({mode:'history',index:get().episodes.indexOf(e),recordId,...initial(view),drawing:false,draw:[],anchor:null,dragging:false,selected:null,hovered:null,
   headway:180,organization:'local',tourIndex:0,tourJump:0,tourPaused:false,drawer:'none',whitepaper:false,subtitle:''});
  localStorage.setItem('sz-last-mode','history');
 },
 begin:resume=>{
  const saved=resume?readJourney(get().episodes):null;
  if(!saved){set({completed:[],grades:{},overrides:{},historicalOnly:false});get().jump(0);return;}
  get().jump(get().episodes.findIndex(e=>e.id===saved.episodeId));
  const s=get(),recordId=saved.recordId||null,e=episodeView(s.episodes[s.index],recordId);
  const site=currentSite(e,{overrides:saved.overrides,historicalOnly:saved.historicalOnly||false});
  let phase=saved.phase;
  if(phase==='station'&&!site)phase=e.archetype==='evolution_beat'?'reveal':canMerge(e)?'tour':'reveal';
  if(phase==='tour'&&!canMerge(e))phase='reveal';
  set({...saved,recordId,phase,anchor:saved.anchor||((phase==='station')?site?.station.position:null)||null});
 },
 next:()=>{
  const s=get(),e=s.episodes[s.index];
  if(!s.completed.includes(e.id)&&isFinalNetwork(e)){s.merge(false);return;}
  if(s.index<s.episodes.length-1)s.jump(s.index+1);
  else set({drawer:'timeline'});
 },
 confirm:()=>{
  const s=get(),e=episodeView(s.episodes[s.index],s.recordId);
  if(s.phase==='corridor'){
   if(e.archetype==='blind_corridor'){
    if(s.choice==='draw'&&s.draw.length<2)return;
    const pick=chosenCorridor(e,s),actual=corridors(e)[0];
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
  const s=get(),e=episodeView(s.episodes[s.index],s.recordId);
  if(s.phase==='corridor'&&e.archetype==='blind_corridor')return;
  const overrides={...s.overrides};
  if(canMerge(e)){
   const r=phaseRecord(e),site=currentSite(e,s);
   if(rewrite&&isRewrite(e,s)){
    const c=tourCorridor(e,s);
    if(s.choice!=='actual')overrides[r.id]={recordId:r.id,stations:c.stations};
    if(site&&s.anchor){
     const id=site.record.id;
     const existing=overrides[id];
     overrides[id]={...existing,recordId:id,station:{name:site.station.name,position:s.anchor}};
    }
   }else for(const r of e.focus)delete overrides[r.id];
  }
  set({phase:'opened',overrides,historicalOnly:rewrite?false:s.historicalOnly,completed:[...new Set([...s.completed,e.id])],
   whitepaper:Boolean(whitepapers[e.date]&&(e.date!=='2026-10-01'||isFinalNetwork(e))),selected:null,hovered:null,subtitle:'',drawing:false,dragging:false});
 }
}));
export function configureJourney(h:HistoryData,context?:SpatialContext){
 history=h;spatial=context;
 if(!useJourney.getState().episodes.length)useJourney.setState({episodes:chapters(h)});
}
useJourney.subscribe((s,p)=>{
 if(s.mode!=='history'||!s.episodes.length||s.dragging)return;
 const keys=['mode','index','recordId','phase','choice','draw','headway','completed','anchor','overrides','historicalOnly','grades','organization','tourIndex','dragging'] as const;
 if(keys.every(k=>s[k]===p[k]))return;
 const save:JourneySave={version:2,episodeId:s.episodes[s.index].id,recordId:s.recordId,phase:s.phase,choice:s.choice,draw:s.draw,headway:s.headway,
  completed:s.completed,anchor:s.anchor,overrides:s.overrides,historicalOnly:s.historicalOnly,grades:s.grades,organization:s.organization,tourIndex:s.tourIndex};
 try{localStorage.setItem(key,JSON.stringify(save));}catch{}
});
declare global {interface Window {__SZ_JOURNEY:{
 state:typeof useJourney.getState;
 jump:(index:number)=>void;
 network?:{lines:number;stations:number;trains:number;carriages:number;rewritten:number};
 render?:{cpu:number;drawnTrains:number;drawnCars:number};
 service?:PeakProgress;
 coverage?:{records:number;events:number;stations:number};
 tour?:{x:number;y:number;name:string;cars:number};
 stationMarker?:{x:number;y:number};
}}}
if(typeof window!=='undefined')window.__SZ_JOURNEY={state:useJourney.getState,jump:i=>useJourney.getState().jump(i)};
