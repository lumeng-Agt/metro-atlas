import {evaluateObjectives} from '../campaign/objectives';
import {dailyAccountsFromSnapshot} from './accounts';
export {MACRO_RIDER_SCALE} from './accounts';
import {computeCivicSatisfaction} from '../campaign/civic';
import {isActiveWork} from '../engineeringWork';
import {clockStep} from '../intuitive';
import {useCampaign,operativeBlueprint,settleMandateTraffic,isAtlasCampaign} from '../campaign/state';
import {create} from 'zustand';
import {evaluateSegment} from '../engine';
import {useStore} from '../store';
import type {Blueprint,BuildingBox,Point,EngineeringData} from '../types';
import {defaultSchedule,lineSchedule,type Schedule,type Snapshot,type Output,type IsoCircle,type Input} from './types';
interface Operations {enabled:boolean;speed:number;layer:'none'|'od'|'load'|'iso30'|'iso'|'coverage';panel:boolean;followMode:boolean;cameraFollow:boolean;schedules:Schedule[];snapshot:Snapshot|null;iso:IsoCircle[];bands:{minutes:number;rings:Point[][]}[];isoPoint:Point|null;coverage:Set<string>;error:string;set:(p:Partial<Operations>)=>void}
function saved():Schedule[]{try{return JSON.parse(localStorage.getItem('sz-operations-v2')||'[]');}catch{return [];}}
export const useOperations=create<Operations>(set=>({enabled:false,speed:0,layer:'none',panel:false,followMode:false,cameraFollow:true,schedules:saved(),snapshot:null,iso:[],bands:[],isoPoint:null,coverage:new Set(),error:'',set:p=>set(p)}));
let worker:Worker|null=null,buildings:BuildingBox[]=[],revision=0,roads:EngineeringData['roads']=[];
const alignments=new WeakMap<Blueprint,Blueprint>();
function resolvedAlignments(bp:Blueprint){
 const previous=alignments.get(bp);
 if(previous)return previous;
 const ready={...bp,lines:bp.lines.map(line=>({...line,segments:line.segments.map(segment=>
  segment.method==='auto'?{...segment,method:evaluateSegment(line,segment).method}:segment)}))};
 alignments.set(bp,ready);
 return ready;
}
let runningBlueprint:Blueprint|null=null,clockRevision=-1,clockTime=25200,keepServiceTime=false;
function settleWorld(s:Snapshot){const delta=Math.max(0,s.time-((s.revision===clockRevision||keepServiceTime)?clockTime:25200));clockRevision=s.revision;clockTime=s.time;const g=useCampaign.getState();if(!g.game||g.menu||!useOperations.getState().speed||g.game.network!==runningBlueprint||!delta)return;const c=g.game,month=c.year*12+c.month,pulse=s.pulse,observed=c.pulse;
 if(pulse?.month===month&&pulse.affectedStations&&(!observed||
  pulse.peakQueue>observed.peakQueue||pulse.affectedStations>observed.affectedStations)){
  useCampaign.setState({game:{...c,pulse:{...pulse,
   peakQueue:Math.max(pulse.peakQueue,observed?.peakQueue??0),
   affectedStations:Math.max(pulse.affectedStations,observed?.affectedStations??0)}}});
 }
 const incident=s.incidentObs,prior=c.incidentObs;
 if(incident?.month===month&&incident.samples>0&&(prior?.segmentId!==incident.segmentId||prior.samples!==incident.samples||
    prior.peakQueue!==incident.peakQueue||prior.bypassed!==incident.bypassed||prior.managed!==incident.managed)){
  const latest=useCampaign.getState().game!;
  useCampaign.setState({game:{...latest,incidentObs:incident}});
 }
 if(isAtlasCampaign()&&s.stats.generated>0&&s.lines.some(line=>line.trains>0&&!line.error)){
  const latest=useCampaign.getState().game!,score=computeCivicSatisfaction(latest,s).score;
  if(latest.civicScore!==score)useCampaign.setState({game:{...latest,civicScore:score}});
 }
 const next=clockStep(g.clockProgress,delta);for(let i=0;i<next.months;i++)g.advance();if(next.months){const current=useCampaign.getState().game!;useCampaign.setState({game:{...current,clockProgress:next.progress},clockProgress:next.progress});}else useCampaign.setState({clockProgress:next.progress});}
export let previousSnapshot:Snapshot|null=null,currentSnapshot:Snapshot|null=null,currentSnapshotBlueprint:Blueprint|null=null,snapshotAt=0,snapshotInterval=160;
export function send(message:Input){worker?.postMessage(message);}
export function startSimulation(data:BuildingBox[],roadData:EngineeringData['roads']=[]){buildings=data;roads=roadData;if(worker){send({type:'world',buildings,roads});reset();return;}worker=new Worker(new URL('./worker.ts',import.meta.url),{type:'module'});worker.onmessage=(event:MessageEvent<Output>)=>{const m=event.data;if(m.type==='snapshot'){if(m.snapshot.revision!==revision)return;if(previousSnapshot?.trains.buffer.byteLength)worker!.postMessage({type:'recycle',buffer:previousSnapshot.trains.buffer},[previousSnapshot.trains.buffer]);previousSnapshot=currentSnapshot;currentSnapshot=m.snapshot;currentSnapshotBlueprint=runningBlueprint;const arrived=performance.now();if(snapshotAt&&previousSnapshot?.revision===m.snapshot.revision)snapshotInterval=Math.max(50,Math.min(500,snapshotInterval*.8+(arrived-snapshotAt)*.2));else snapshotInterval=160;snapshotAt=arrived;useOperations.setState({snapshot:m.snapshot});settleWorld(m.snapshot);const g=useCampaign.getState();if(g.game?.mandates&&g.game.network===runningBlueprint)settleMandateTraffic(m.snapshot.stationTraffic||{},new Set(m.snapshot.lines.filter(l=>l.error||!l.slots).map(l=>l.id)),m.snapshot.stationQueues||{});else if(g.game&&!isAtlasCampaign()&&m.snapshot.time<=32400){const stats=m.snapshot.stats;if(stats.railChosen>g.game.objectives.rail||stats.share>g.game.objectives.share){const c={...g.game,objectives:{...g.game.objectives,claimed:[...g.game.objectives.claimed]},entries:[...g.game.entries]};const awards=evaluateObjectives(c,stats);if(!awards.length){c.objectives.claimed=g.game.objectives.claimed;c.entries=g.game.entries;}useCampaign.setState({game:c});}}}else if(m.type==='coverage')useOperations.setState({coverage:new Set(m.ids)});else if(m.type==='iso')useOperations.setState({iso:m.circles,bands:m.bands,isoPoint:m.point});else useOperations.setState({error:m.message});};send({type:'world',buildings,roads});reset();}
let resetTimer:ReturnType<typeof setTimeout>;
let newWorld=true;
window.addEventListener?.('sz-city-start',()=>{newWorld=true;clearTimeout(resetTimer);resetTimer=setTimeout(reset,0);});
function reset(){if(!worker)return;const s=useStore.getState(),previous=runningBlueprint;runningBlueprint=operativeBlueprint();const priorSegments=new Set(previous?.lines.flatMap(l=>l.segments.map(segment=>segment.id)));const openingLines=runningBlueprint.lines.filter(l=>newWorld||!previous?.lines.some(v=>v.id===l.id)&&!l.segments.some(segment=>priorSegments.has(segment.id))).map(l=>l.id);const continueService=!newWorld&&isAtlasCampaign();keepServiceTime=continueService;newWorld=false;revision++;if(!continueService){useOperations.setState({snapshot:null});previousSnapshot=null;currentSnapshot=null;currentSnapshotBlueprint=null;}send({type:'speed',speed:[0,60,120,180,240][useOperations.getState().speed]??useOperations.getState().speed});const c=useCampaign.getState().game;send({type:'init',openingLines,continueService,blueprint:c&&isAtlasCampaign()?resolvedAlignments(runningBlueprint):runningBlueprint,tod:(c?.tod||[]).map(t=>({position:t.position,tier:t.tier})),hubs:c?.hubs,crossPlatforms:c?.crossPlatforms,works:c?.works,stationTenure:c?.stationTenure,incidentObs:c?.incidentObs,year:c?.year||Math.max(1998,s.year),pulseMonth:c&&isAtlasCampaign()?c.year*12+c.month:undefined,schedules:useOperations.getState().schedules,revision});const p=useOperations.getState().isoPoint;if(p)send({type:'iso',point:p});}
useStore.subscribe((s,p)=>{if(!useCampaign.getState().game&&(s.blueprint!==p.blueprint||s.year!==p.year)){clearTimeout(resetTimer);resetTimer=setTimeout(reset,300);}});
useOperations.subscribe((s,p)=>{if(s.speed!==p.speed)send({type:'speed',speed:useCampaign.getState().menu?0:([0,60,120,180,240][s.speed]??s.speed)});if(s.schedules!==p.schedules){localStorage.setItem('sz-operations-v2',JSON.stringify(s.schedules));clearTimeout(resetTimer);reset();}});
export function updateSchedule(lineId:string,patch:Partial<Schedule>){
 const state=useOperations.getState(),line=operativeBlueprint().lines.find(l=>l.id===lineId);
 const old=line?lineSchedule(line,state.schedules):state.schedules.find(s=>s.lineId===lineId)||defaultSchedule(lineId);
 state.set({schedules:[...state.schedules.filter(s=>s.lineId!==lineId),{...old,...patch}]});
}
export function follow(point?:Point,station?:string){useOperations.setState({followMode:true,cameraFollow:true,enabled:true});send({type:'follow',point,station});}
// Acceptance bridge uses the same commands as the UI, without replacing snapshots.
declare global {interface Window {__SZ_OPS?:{state:()=>Operations;set:(p:Partial<Operations>)=>void;send:typeof send;load:(b:Blueprint)=>void;follow:typeof follow};}}
window.__SZ_OPS={state:useOperations.getState,set:useOperations.setState,send,load:b=>useStore.getState().load(b),follow};

const workSignature=(c:ReturnType<typeof useCampaign.getState>['game'])=>JSON.stringify(c?.works?.filter(isActiveWork).map(work=>work.id)||[]);
const tenureSignature=(c:ReturnType<typeof useCampaign.getState>['game'])=>JSON.stringify(Object.entries(c?.stationTenure||{})
 .filter(([,months])=>months>6).map(([id,months])=>[id,Math.min(months,18)]));

setTimeout(()=>useCampaign.subscribe((s,p)=>{
 if(isAtlasCampaign()&&s.game&&(s.game.year!==p.game?.year||s.game.month!==p.game?.month))
  send({type:'pulse',month:s.game.year*12+s.game.month});
 if(s.menu!==p.menu)send({type:'speed',speed:s.menu?0:([0,60,120,180,240][useOperations.getState().speed]??0)});if(s.game?.network!==p.game?.network||s.game?.works!==p.game?.works&&workSignature(s.game)!==workSignature(p.game)||
    s.game?.stationTenure!==p.game?.stationTenure&&tenureSignature(s.game)!==tenureSignature(p.game)||JSON.stringify(s.game?.hubs)!==JSON.stringify(p.game?.hubs)||JSON.stringify(s.game?.crossPlatforms)!==JSON.stringify(p.game?.crossPlatforms)||JSON.stringify(s.game?.tod.map(t=>t.id+':'+t.tier))!==JSON.stringify(p.game?.tod.map(t=>t.id+':'+t.tier))||isAtlasCampaign()&&s.game?.year!==p.game?.year){clearTimeout(resetTimer);resetTimer=setTimeout(reset,300);}}));

export function estimatedDailyAccounts(){
 const c=useCampaign.getState().game;
 return dailyAccountsFromSnapshot(c?useOperations.getState().snapshot:null,
  c?.network.lines.reduce((n,l)=>n+l.stations.length,0)??0,c?.year);
}
export function estimatedDailyNet(){const a=estimatedDailyAccounts();return a.fare-a.energy-a.maintenance;}

if(typeof document!=='undefined')document.addEventListener('visibilitychange',()=>send({type:'speed',speed:document.hidden||useCampaign.getState().menu?0:([0,60,120,180,240][useOperations.getState().speed]??0)}));
