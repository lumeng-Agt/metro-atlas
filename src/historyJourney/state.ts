import {create} from 'zustand';
import {buildFuture,FUTURE_KEY,readFuture,startFuture,type FutureDraft,type FutureSave} from './future';
import type {HistoryData,HistoryStation,Point} from '../types';
import {blindOptions,chapters,corridorMetrics,corridorVerdict,corridors,drawnCorridor,episodeView,isBattle,isOpen,lineKey,referenceCorridor,stationKey,visibleChapters,type ChapterView,type Corridor,type Episode,type SpatialContext} from './model';
import {canMerge,hasPeak,isFinalNetwork,journeyNetwork,peakScenario,phaseRecord,chapterSites,corridorRecords,reinforceLandmark,siteOutcome,stationSite,TRAIN_COST,RETROFIT_COST,STARTING_RESERVE,transferRisks,whitepapers,type Organization,type Overrides,type PeakProgress,type TransferRisk} from './decisions';

import {compileDispatch,type DispatchSettings} from './dispatch';
import {siteStoryById} from './stationSites';

type BudgetLog=Record<string,{date:string;amount:number}>;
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
 draft?:Overrides;
 routeDone?:string[];
 siteIndex?:number;
 siteOption?:number;
 tactics?:DispatchSettings;
 budgetLog?:BudgetLog;
 retrofitDates?:Record<string,string>;
}
interface JourneyState {
 mode:'menu'|'history'|'sandbox'|'future';
 future:FutureSave|null;
 futureDraft:FutureDraft|null;
 futureError:string;
 futureNotice:string;
 enterFuture:()=>void;
 backToHistory:()=>void;
 editFuture:(draft:FutureDraft|null)=>void;
 commissionFuture:()=>void;
 view:ChapterView;
 planning:boolean;
 fund:number;
 settlements:string[];
 fleetOrders:Record<string,number>;
 retrofits:string[];
 blueprints:Overrides;
 peakRun:number;
 draft:Overrides;
 routeDone:string[];
 siteIndex:number;
 siteOption:number;
 tactics:DispatchSettings;
 budgetLog:BudgetLog;
 retrofitDates:Record<string,string>;
 dispatchLine:string|null;
 dispatchStation:string|null;
 fastForward:()=>void;
 selectTactic:(line:string,settings:Partial<DispatchSettings[string]>)=>void;
 nextTour:()=>void;
 setView:(view:ChapterView)=>void;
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
const emptyStage={draft:{} as Overrides,routeDone:[] as string[],siteIndex:0,siteOption:1,dispatchLine:null,dispatchStation:null,tactics:{} as DispatchSettings};
const emptyStrategy={fund:STARTING_RESERVE,budgetLog:{} as BudgetLog,retrofitDates:{} as Record<string,string>,settlements:[] as string[],fleetOrders:{} as Record<string,number>,retrofits:[] as string[],blueprints:{} as Overrides};
export const peakKey=(e:Episode)=>e.id;
const routeKey=(id:string)=>'route:'+id;
const siteKey=(id:string,name:string)=>'site:'+id+':'+name;
const rewardKey=(e:Episode)=>'peak:'+peakKey(e);
const money=(value:number)=>Math.max(0,Math.round(value*10)/10);
const list=(value:unknown)=>Array.isArray(value)?[...new Set(value.filter((entry):entry is string=>typeof entry==='string'&&entry.length<180))].slice(0,500):[];
const validPoint=(p:unknown):p is Point=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&p[0]>=113.5&&p[0]<=115&&p[1]>=22.3&&p[1]<=23.1;
function cleanOverrides(value:Overrides|undefined,plans=false):Overrides {
 const allowed=new Map(history?.records.filter(r=>(plans?!isOpen(r):isOpen(r))&&r.date<='2026-10-01'&&!r.eventId.startsWith('shenzhen-network-reconciliation')).map(r=>[r.id,r])||[]);
 const edits:Overrides={};
 for(const [id,v] of Object.entries(value||{})){
  const r=allowed.get(id);
  if(!r||v?.recordId!==id)continue;
  const stations=Array.isArray(v.stations)&&v.stations.length>=2&&v.stations.length<=102&&v.stations.every(st=>typeof st?.id==='string'&&typeof st?.name==='string'&&validPoint(st.position))?v.stations:undefined;
  const station=v.station&&r.stations.some(st=>st.name===v.station?.name)&&validPoint(v.station.position)?v.station:undefined;
  const sites=Object.fromEntries(Object.entries(v.sites||{}).filter(([id,choice])=>{
   const story=siteStoryById.get(id);
   return story?.record===lineKey(r)&&story.date===r.date&&choice&&(story.options?choice.option===0||choice.option===1:validPoint(choice.position));
  }));
  const speed=Number.isFinite(v.speed)&&v.speed!>=500&&v.speed!<=1500?v.speed:undefined;
  const dwell=Number.isFinite(v.dwell)&&v.dwell!>=0&&v.dwell!<=2?v.dwell:undefined;
  if(station||stations||Object.keys(sites).length)edits[id]={recordId:id,stations,station,sites,speed,dwell};
 }
 return edits;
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
   fund:typeof s.fund==='number'&&Number.isFinite(s.fund)?money(s.fund):STARTING_RESERVE,settlements:list(s.settlements),
   fleetOrders:Object.fromEntries(Object.entries(s.fleetOrders||{}).filter(([id,n])=>episodes.some(e=>e.id===id.split('|')[0])&&Number.isSafeInteger(n)&&n>=0&&n%4===0)),
   retrofits:list(s.retrofits).filter(name=>history.records.some(r=>r.stations.some(st=>st.name===name))||name==='福田口岸'),
   draft:s.draft&&Object.fromEntries(Object.entries(cleanOverrides(s.draft)).filter(([id])=>episode.records.some(r=>r.id===id))),
   routeDone:list(s.routeDone).filter(id=>corridorRecords(episode).some(r=>r.id===id)),
   siteIndex:Number.isSafeInteger(s.siteIndex)?Math.max(0,Math.min(s.siteIndex!,5)):0,siteOption:s.siteOption===0?0:1,
   tactics:Object.fromEntries(Object.entries(s.tactics||{}).filter(([line,setting])=>/^\d+号线(支线)?$/.test(line)&&setting&&['local','short','express'].includes(setting.mode)&&Number.isFinite(setting.headway)&&setting.headway>=60&&setting.headway<=300)),
   budgetLog:Object.fromEntries(Object.entries(s.budgetLog||{}).filter(([id,entry])=>id.length<180&&entry&&episodes.some(e=>e.date===entry.date)&&Number.isFinite(entry.amount))),
   retrofitDates:Object.fromEntries(Object.entries(s.retrofitDates||{}).filter(([name,date])=>s.retrofits?.includes(name)&&episodes.some(e=>e.date===date))),
   blueprints:cleanOverrides(s.blueprints,true),historicalOnly:s.historicalOnly===true,anchor:validPoint(s.anchor)?s.anchor:null,overrides:cleanOverrides(s.overrides),
   organization:s.organization&&['local','short','express'].includes(s.organization)?s.organization:'local',
   grades:Object.fromEntries(Object.entries(s.grades||{}).filter(([id,grade])=>episodes.some(e=>e.id===id)&&['S','A','B'].includes(grade))),
   tourIndex:Number.isInteger(s.tourIndex)&&s.tourIndex!>=0?Math.min(110,s.tourIndex!):0};
 }catch{return null;}
}
export function decisionView(e:Episode,s:Pick<JourneyState,'recordId'|'phase'>):Episode{
 const episode=episodeView(e,s.recordId);
 if(corridorRecords(e).some(r=>r.id===s.recordId))return {...episode,archetype:'blind_corridor'};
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
export function currentSite(e:Episode,s:Pick<JourneyState,'historicalOnly'|'overrides'>&Partial<Pick<JourneyState,'choice'|'draw'|'draft'|'siteIndex'|'phase'>>){
 if(s.phase==='station')return chapterSites(e,history,{...liveOverrides(s),...s.draft})[s.siteIndex??0]||null;
 const site=stationSite(e,history,{...liveOverrides(s),...s.draft});
 if(!site||site.record.id!==phaseRecord(e).id||!s.choice||s.choice==='actual'||s.phase==='tour')return site;
 const route=chosenCorridor(e,{...s,choice:s.choice,draw:s.draw||[]});
 const station=route.stations.find(st=>stationKey(st.name)===stationKey(site.station.name));
 return station?{...site,station:{...site.station,position:station.position}}:null;
}
export function tourCorridor(e:Episode,s:Pick<JourneyState,'choice'|'draw'|'anchor'|'historicalOnly'|'overrides'|'draft'>):Corridor {
 const record=phaseRecord(e),edit=s.draft[record.id];
 const c=chosenCorridor(e,s);
 const stations=(edit?.stations??c.stations).map(st=>st.name===edit?.station?.name?{...st,position:edit.station.position}:st);
 return {...c,stations,points:stations.map(st=>st.position),speed:edit?.speed??c.speed,dwell:edit?.dwell??c.dwell,sections:undefined};
}
function initial(e:Episode) {
 return {phase:(isFinalNetwork(e)?'opened':'corridor') as JourneyPhase,choice:(e.archetype==='blind_corridor'?availableRoutes(e)[0].id:'actual') as Choice};
}
function tourRecords(e:Episode){
 const important=corridorRecords(e);
 return important.length?important:e.records.filter(r=>isOpen(r)&&r.stations.length>1);
}
function afterCorridors(e:Episode,s:JourneyState,draft:Overrides,routeDone:string[],siteIndex=0):Partial<JourneyState>{
 const site=chapterSites(e,history,{...liveOverrides(s),...draft})[siteIndex];
 return {draft,routeDone,siteIndex,siteOption:1,phase:site?'station':'tour',
  recordId:site?.record.id??tourRecords(e)[0]?.id??null,choice:'actual',draw:[],drawing:false,dragging:false,
  anchor:site?.station.position??null,tourIndex:0,tourPaused:false,selected:null,hovered:null,subtitle:''};
}
function routeDraft(e:Episode,s:JourneyState){
 const r=phaseRecord(e);
 if(s.choice==='actual')return s.draft;
 const route=chosenCorridor(e,s);
 let stations=route.stations;
 for(const site of chapterSites(e,history,liveOverrides(s)).filter(site=>site.record.id===r.id))stations=reinforceLandmark(stations,site);
 return {...s.draft,[r.id]:{recordId:r.id,stations,speed:route.speed??(route.express?900:620),dwell:route.dwell??.65}};
}
export function canAffordSite(s:JourneyState,site:NonNullable<ReturnType<typeof currentSite>>,context:SpatialContext){
 const outcome=siteOutcome(site,{option:s.siteOption,position:s.anchor??undefined},context);
 const sites=chapterSites(s.episodes[s.index],history,s.draft);
 let reserve=s.fund;
 for(const earlier of sites.slice(0,s.siteIndex)){
  const choice=s.draft[earlier.record.id]?.sites?.[earlier.story.id];
  if(choice)reserve+=siteOutcome(earlier,choice,context).fund-(s.budgetLog[siteKey(earlier.record.id,earlier.story.id)]?.amount??0);
 }
 return reserve+outcome.fund-(s.budgetLog[siteKey(site.record.id,site.story.id)]?.amount??0)>=-.001;
}

function cash(s:JourneyState,date:string,id:string,amount:number,replace=false){
 const old=s.budgetLog[id];
 const unit=replace?(old?.amount??0):0;
 const fund=money(s.fund+amount-unit);
 return {fund,budgetLog:{...s.budgetLog,[id]:{date,amount:Math.round((unit+fund-s.fund)*10)/10}}};
}
export const useJourney=create<JourneyState>((set,get)=>({
 ...emptyStrategy,...emptyStage,future:null,futureDraft:null,futureError:'',futureNotice:'',view:'campaign',planning:false,peakRun:0,mode:'menu',episodes:[],index:0,recordId:null,phase:'corridor',choice:'actual',draw:[],drawing:false,anchor:null,dragging:false,selected:null,hovered:null,
 headway:120,organization:'local',speed:1,tourIndex:0,tourJump:0,tourPaused:false,drawer:'none',line:'1号线',completed:[],grades:{},overrides:{},historicalOnly:false,whitepaper:false,subtitle:'',audio:false,set,
 enterFuture:()=>{
  const s=get(),progress=s.mode==='history'?s:readJourney(s.episodes);
  const completed=progress?.completed.some(id=>s.episodes.some(e=>e.id===id&&isFinalNetwork(e)));
  if(!s.future&&!completed)return;
  const future=s.future??startFuture(progress!.overrides,progress!.fund??STARTING_RESERVE,progress!.retrofits);
  try{
   localStorage.setItem(FUTURE_KEY,JSON.stringify(future));
   localStorage.setItem('sz-last-mode','future');
  }catch{set({futureError:'本机存储空间不足，暂时无法保存续建进度。'});return;}
  set({mode:'future',future,futureDraft:null,futureError:'',futureNotice:'',drawer:'none',whitepaper:false,drawing:false,selected:null,hovered:null,subtitle:'',dispatchLine:null,speed:1});
 },
 backToHistory:()=>{
  const s=get(),save=readJourney(s.episodes);
  set({futureDraft:null,futureError:'',futureNotice:'',drawing:false});
  if(save&&save.episodeId===s.episodes[s.index].id&&save.phase===s.phase)set({mode:'history',drawer:'none'});
  else if(save)s.begin(true);else s.jump(s.episodes.findIndex(isFinalNetwork));
  localStorage.setItem('sz-last-mode','history');
 },
 editFuture:draft=>set({futureDraft:draft,futureError:'',drawing:Boolean(draft?.editing)}),
 commissionFuture:()=>{
  const s=get();
  if(s.mode!=='future'||!s.future||!s.futureDraft||!spatial)return;
  const result=buildFuture(s.future,s.futureDraft,history,spatial);
  if('error' in result){set({futureError:result.error});return;}
  try{localStorage.setItem(FUTURE_KEY,JSON.stringify(result.save));}catch{
   set({futureError:'本机存储空间不足，线路尚未通车。清理空间后可重试。'});return;
  }
  set({future:result.save,futureDraft:null,drawing:false,futureError:'',
   futureNotice:result.line.key+'已通车 · 新增覆盖 '+(result.estimate.people/10000).toFixed(1)+' 万人'});
 },
 setView:view=>set({view,hovered:null}),
 selectTactic:(line,settings)=>{
  const s=get(),previous=s.tactics[line]??{mode:s.organization,headway:s.headway};
  set({tactics:{...s.tactics,[line]:{...previous,...settings}}});
 },
 buyTrains:()=>{
  const s=get(),e=s.episodes[s.index];
  if(s.phase!=='opened'||!hasPeak(e)||s.fund<TRAIN_COST)return;
  const id=s.dispatchLine?peakKey(e)+'|'+s.dispatchLine:peakKey(e);
  const count=(s.fleetOrders[id]||0)+4;
  set({...cash(s,e.date,'fleet:'+id+':'+count,-TRAIN_COST),fleetOrders:{...s.fleetOrders,[id]:count}});
 },
 retrofit:name=>{
  const s=get(),e=s.episodes[s.index];
  if(s.phase!=='opened'||!hasPeak(e)||s.fund<RETROFIT_COST||!journeyRisks(e,s).some(r=>r.name===name))return;
  set({...cash(s,e.date,'retrofit:'+name,-RETROFIT_COST),retrofits:[...s.retrofits,name],retrofitDates:{...s.retrofitDates,[name]:e.date}});
 },
 awardPeak:()=>{
  const s=get(),e=s.episodes[s.index],id=rewardKey(e);
  if(s.phase!=='opened'||!hasPeak(e)||s.settlements.includes(id))return;
  set({...cash(s,e.date,id,1.2),settlements:[...s.settlements,id]});
 },
 fastForward:()=>{
  const s=get(),e=s.episodes[s.index];
  if(!corridorRecords(e).length||!['corridor','reveal'].includes(s.phase))return;
  const draft=s.phase==='reveal'?routeDraft(decisionView(e,s),s):s.draft;
  set(afterCorridors(e,s,draft,corridorRecords(e).map(r=>r.id)));
 },
 nextTour:()=>{
  const s=get(),e=s.episodes[s.index],records=tourRecords(e);
  const next=records[records.findIndex(r=>r.id===s.recordId)+1];
  if(s.phase==='tour'&&next)set({recordId:next.id,tourIndex:0,tourPaused:false,subtitle:''});
 },
 jump:index=>{
  const e=get().episodes[Math.max(0,Math.min(get().episodes.length-1,index))];
  if(!e)return;
  const recordId=corridorRecords(e)[0]?.id??null, view=episodeView(e,recordId);
  set({...emptyStage,mode:'history',index:get().episodes.indexOf(e),recordId,...initial(view),planning:false,peakRun:get().peakRun+1,drawing:false,draw:[],anchor:null,dragging:false,selected:null,hovered:null,
   headway:180,organization:'local',tourIndex:0,tourJump:0,tourPaused:false,drawer:'none',whitepaper:false,subtitle:''});
  localStorage.setItem('sz-last-mode','history');
 },
 begin:resume=>{
  const saved=resume?readJourney(get().episodes):null;
  if(!saved){set({...emptyStrategy,view:'campaign',completed:[],grades:{},overrides:{},historicalOnly:false});get().jump(0);return;}
  get().jump(get().episodes.findIndex(e=>e.id===saved.episodeId));
  const s=get(),chapter=s.episodes[s.index],recordId=saved.recordId??s.recordId,e=episodeView(chapter,recordId);
  const vintage=saved.draft===undefined;
  const legacy={...s,...saved,recordId,draft:{}};
  const draft=saved.draft??(vintage&&['station','tour'].includes(saved.phase)&&canMerge(e)?routeDraft(e,legacy):{});
  const sites=chapterSites(e,history,{...saved.overrides,...draft});
  const siteIndex=vintage?Math.max(0,sites.findIndex(site=>site.record.id===saved.recordId)):saved.siteIndex??0;
  const site=sites[siteIndex];
  if(vintage&&saved.phase==='tour'&&site&&saved.anchor){
   draft[site.record.id]={...draft[site.record.id],recordId:site.record.id,station:{name:site.station.name,position:saved.anchor},sites:{[site.story.id]:{position:saved.anchor}}};
  }
  let phase=saved.phase;
  if(phase==='station'&&!site)phase=e.archetype==='evolution_beat'?'reveal':canMerge(e)?'tour':'reveal';
  if(phase==='tour'&&!canMerge(e))phase='reveal';
  set({...emptyStrategy,...emptyStage,...saved,draft,siteIndex,recordId:phase==='station'?site?.record.id??recordId:recordId,phase,anchor:saved.anchor||((phase==='station')?site?.station.position:null)||null});
 },
 next:()=>{
  const s=get(),e=s.episodes[s.index];
  if(!s.completed.includes(e.id)&&isFinalNetwork(e)){s.merge(false);return;}
  const next=visibleChapters(s.episodes,s.view).find(row=>row.index>s.index);
  if(next)s.jump(next.index);
  else set({drawer:'timeline'});
 },
 confirm:()=>{
  const s=get(),chapter=s.episodes[s.index],e=decisionView(chapter,s),records=corridorRecords(chapter);
  if(s.phase==='corridor'){
   if(e.archetype==='blind_corridor'){
    if(s.choice==='draw'&&s.draw.length<2)return;
    const pick=chosenCorridor(e,s),actual=referenceCorridor(e);
    const grade=spatial?corridorVerdict(corridorMetrics(pick,spatial),corridorMetrics(actual,spatial),s.choice==='actual').grade:(s.choice==='actual'?'S':'B');
    set({phase:'reveal',grades:{...s.grades,[e.id]:grade},drawing:false,hovered:null,selected:null});
   }else if(canMerge(e))set(afterCorridors(chapter,s,s.draft,s.routeDone));
   else s.merge(false);
  }else if(s.phase==='reveal'){
   if(!records.length){if(canMerge(e))set(afterCorridors(chapter,s,s.draft,s.routeDone));else s.merge(false);return;}
   const draft=routeDraft(e,s),routeDone=[...new Set([...s.routeDone,phaseRecord(e).id])];
   const next=records.find(r=>!routeDone.includes(r.id));
   if(next)set({...initial(episodeView(chapter,next.id)),draft,routeDone,recordId:next.id,draw:[],anchor:null});
   else set(afterCorridors(chapter,s,draft,routeDone));
  }else if(s.phase==='station'){
   const site=currentSite(e,s);
   if(!site||!s.anchor)return;
   if(spatial&&site.story.options&&!canAffordSite(s,site,spatial))return;
   const id=site.record.id,edit=s.draft[id],changed=site.station.position.some((v,i)=>v!==s.anchor![i]);
   const choice=site.story.options?{option:s.siteOption}:{position:s.anchor};
   const draft={...s.draft};
   if(site.story.options||changed)draft[id]={...edit,recordId:id,
    station:site.story.options?edit?.station:{name:site.station.name,position:s.anchor},
    sites:{...edit?.sites,[site.story.id]:choice}};
   set(afterCorridors(chapter,s,draft,s.routeDone,s.siteIndex+1));
  }else if(s.phase==='tour')s.merge(true);
 },
 merge:rewrite=>{
  const s=get(),chapter=s.episodes[s.index],e=decisionView(chapter,s),open=canMerge({...chapter,focus:chapter.records});
  if((corridorRecords(chapter).length&&s.phase!=='tour'&&s.phase!=='opened')||s.phase==='opened'&&!isFinalNetwork(e))return;
  if(s.phase==='corridor'&&e.archetype==='blind_corridor')return;
  const overrides={...s.overrides},blueprints={...s.blueprints},settlements=[...s.settlements];
  let balance=s;
  const settle=(id:string,delta:number)=>{
   if(settlements.includes(id)&&!balance.budgetLog[id])return;
   if(!settlements.includes(id))settlements.push(id);
   balance={...balance,...cash(balance,e.date,id,delta,true)};
  };
  if(open){
   const sites=chapterSites(chapter,history,s.draft);
   for(const record of chapter.records.filter(isOpen)){
    const edit=rewrite?s.draft[record.id]:undefined,previous=overrides[record.id];
    if(edit)overrides[record.id]=edit;
    else delete overrides[record.id];
    if(!spatial)continue;
    if(edit?.stations||previous?.stations){
     const view=episodeView(chapter,record.id),actual=referenceCorridor(view);
     const cost=edit?.stations?(corridorMetrics(actual,spatial).cost-corridorMetrics({...actual,stations:edit.stations,points:edit.stations.map(st=>st.position),sections:undefined},spatial).cost)*.035:0;
     settle(routeKey(record.id),Math.max(-1.5,Math.min(1.5,cost)));
    }
    for(const site of sites.filter(site=>site.record.id===record.id)){
     const choice=edit?.sites?.[site.story.id];
     if(choice||previous?.sites?.[site.story.id])settle(siteKey(record.id,site.story.id),choice?siteOutcome(site,choice,spatial).fund:0);
    }
   }
  }else if(rewrite&&s.phase==='reveal'&&s.choice!=='actual'){
   const r=phaseRecord(e),c=chosenCorridor(e,s);
   blueprints[r.id]={recordId:r.id,stations:c.stations};
   if(spatial)settle(routeKey(r.id),(corridorMetrics(referenceCorridor(e),spatial).cost-corridorMetrics(c,spatial).cost)*.035);
  }
  set({phase:'opened',overrides,blueprints,settlements,fund:balance.fund,budgetLog:balance.budgetLog,
   historicalOnly:rewrite?false:s.historicalOnly,completed:[...new Set([...s.completed,e.id])],
   whitepaper:Boolean(whitepapers[e.date]&&(e.date!=='2026-10-01'||isFinalNetwork(e))),selected:null,hovered:null,subtitle:'',drawing:false,dragging:false});
 }

}));
export function journeyRisks(e:Episode,s:Pick<JourneyState,'historicalOnly'|'overrides'|'retrofits'|'retrofitDates'>,network=journeyNetwork(history,e.date,true,liveOverrides(s))):TransferRisk[]{
 const retrofits=s.historicalOnly?[]:s.retrofits.filter(name=>!s.retrofitDates[name]||s.retrofitDates[name]<=e.date);
 return transferRisks(history,e,network,liveOverrides(s),retrofits);
}
export function journeyPeak(e:Episode,s:JourneyState,context:SpatialContext,network:ReturnType<typeof journeyNetwork>){
 const risks=journeyRisks(e,s,network);
 const scenario=peakScenario(e,network,context,0,risks);
 return compileDispatch(scenario,network,e,s.tactics,{mode:s.organization,headway:s.headway},s.fleetOrders,liveOverrides(s));
}

export function configureJourney(h:HistoryData,context?:SpatialContext){
 history=h;spatial=context;
 if(!useJourney.getState().episodes.length)useJourney.setState({episodes:chapters(h),future:readFuture(h)});
}
useJourney.subscribe((s,p)=>{
 if(s.mode!=='history'||!s.episodes.length||s.dragging)return;
 const keys=['mode','index','recordId','phase','choice','draw','headway','completed','anchor','overrides','historicalOnly','grades','organization','tourIndex','dragging','view','fund','planning','settlements','fleetOrders','retrofits','blueprints','draft','siteIndex','siteOption','routeDone','budgetLog','retrofitDates','tactics'] as const;
 if(keys.every(k=>s[k]===p[k]))return;
 const save:JourneySave={version:2,episodeId:s.episodes[s.index].id,recordId:s.recordId,phase:s.phase,choice:s.choice,draw:s.draw,headway:s.headway,
  completed:s.completed,anchor:s.anchor,overrides:s.overrides,historicalOnly:s.historicalOnly,grades:s.grades,organization:s.organization,tourIndex:s.tourIndex,view:s.view,planning:s.planning,fund:s.fund,settlements:s.settlements,fleetOrders:s.fleetOrders,retrofits:s.retrofits,blueprints:s.blueprints,draft:s.draft,routeDone:s.routeDone,siteIndex:s.siteIndex,siteOption:s.siteOption,tactics:s.tactics,budgetLog:s.budgetLog,retrofitDates:s.retrofitDates};
 try{localStorage.setItem(key,JSON.stringify(save));}catch{}
});
declare global {interface Window {__SZ_JOURNEY:{
 state:typeof useJourney.getState;
 jump:(index:number)=>void;
 network?:{lines:number;stations:number;trains:number;carriages:number;rewritten:number};
 render?:{cpu:number;drawnTrains:number;drawnCars:number;frames:number};
 paintedFrames?:{at:number;cpu:number}[];
 service?:PeakProgress;
 dispatch?:{stations:{name:string;x:number;y:number}[];express:number;overtakes:number;arrivals:number};
 coverage?:{records:number;events:number;stations:number};
 tour?:{x:number;y:number;name:string;cars:number};
 sketch?:{name:string;road:string;reason:string;position:Point;target?:string;buildings:number;rubber?:number;x:number;y:number};
 stationMarker?:{x:number;y:number};
}}}
if(typeof window!=='undefined')window.__SZ_JOURNEY={state:useJourney.getState,jump:i=>useJourney.getState().jump(i)};
