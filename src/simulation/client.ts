import {evaluateObjectives} from '../campaign/objectives';
import {clockStep} from '../intuitive';
import {useCampaign,operativeBlueprint} from '../campaign/state';
import {create} from 'zustand';
import {useStore} from '../store';
import type {Blueprint,BuildingBox,Point,EngineeringData} from '../types';
import {defaultSchedule,type Schedule,type Snapshot,type Output,type IsoCircle,type Input} from './types';
interface Operations {enabled:boolean;speed:number;layer:'none'|'od'|'iso'|'coverage';panel:boolean;followMode:boolean;cameraFollow:boolean;schedules:Schedule[];snapshot:Snapshot|null;iso:IsoCircle[];bands:{minutes:number;rings:Point[][]}[];isoPoint:Point|null;coverage:Set<string>;error:string;set:(p:Partial<Operations>)=>void}
function saved():Schedule[]{try{return JSON.parse(localStorage.getItem('sz-operations-v2')||'[]');}catch{return [];}}
export const useOperations=create<Operations>(set=>({enabled:false,speed:0,layer:'none',panel:false,followMode:false,cameraFollow:true,schedules:saved(),snapshot:null,iso:[],bands:[],isoPoint:null,coverage:new Set(),error:'',set:p=>set(p)}));
let worker:Worker|null=null,buildings:BuildingBox[]=[],revision=0,roads:EngineeringData['roads']=[];
let runningBlueprint:Blueprint|null=null,clockRevision=-1,clockTime=25200;
function settleWorld(s:Snapshot){const delta=Math.max(0,s.time-(s.revision===clockRevision?clockTime:25200));clockRevision=s.revision;clockTime=s.time;const g=useCampaign.getState();if(!g.game||g.menu||!useOperations.getState().speed||g.game.network!==runningBlueprint||!delta)return;const next=clockStep(g.game.clockProgress||0,delta);for(let i=0;i<next.months;i++)g.advance();const current=useCampaign.getState().game!;useCampaign.setState({game:{...current,clockProgress:next.progress}});}
export let previousSnapshot:Snapshot|null=null,currentSnapshot:Snapshot|null=null,snapshotAt=0;
export function send(message:Input){worker?.postMessage(message);}
export function startSimulation(data:BuildingBox[],roadData:EngineeringData['roads']=[]){buildings=data;roads=roadData;if(worker)return;worker=new Worker(new URL('./worker.ts',import.meta.url),{type:'module'});worker.onmessage=(event:MessageEvent<Output>)=>{const m=event.data;if(m.type==='snapshot'){if(m.snapshot.revision!==revision)return;if(previousSnapshot?.trains.buffer.byteLength)worker!.postMessage({type:'recycle',buffer:previousSnapshot.trains.buffer},[previousSnapshot.trains.buffer]);previousSnapshot=currentSnapshot;currentSnapshot=m.snapshot;snapshotAt=performance.now();useOperations.setState({snapshot:m.snapshot});settleWorld(m.snapshot);const g=useCampaign.getState();if(g.game&&m.snapshot.time<=32400){const stats=m.snapshot.stats;if(stats.railChosen>g.game.objectives.rail||stats.share>g.game.objectives.share)g.mutate(c=>{evaluateObjectives(c,stats);});}}else if(m.type==='coverage')useOperations.setState({coverage:new Set(m.ids)});else if(m.type==='iso')useOperations.setState({iso:m.circles,bands:m.bands,isoPoint:m.point});else useOperations.setState({error:m.message});};reset();}
let resetTimer:ReturnType<typeof setTimeout>;
function reset(){if(!worker)return;const s=useStore.getState(),previous=runningBlueprint;runningBlueprint=operativeBlueprint();const openingLines=previous?runningBlueprint.lines.filter(l=>{const old=previous.lines.find(v=>v.id===l.id);return !old||old.stations.length!==l.stations.length;}).map(l=>l.id):[];revision++;useOperations.setState({snapshot:null});previousSnapshot=null;currentSnapshot=null;send({type:'speed',speed:[0,60,120,180,240][useOperations.getState().speed]??useOperations.getState().speed});send({type:'init',openingLines,blueprint:runningBlueprint,buildings:buildings.map(b=>{const c=useCampaign.getState().game;return c?.tod.some(t=>Math.hypot((b[1]+b[3])/2-t.position[0],(b[2]+b[4])/2-t.position[1])<.007)?[b[0],b[1],b[2],b[3],b[4],b[5]*1.5] as BuildingBox:b;}),roads,year:useCampaign.getState().game?.year||Math.max(1998,s.year),schedules:useOperations.getState().schedules,revision});const p=useOperations.getState().isoPoint;if(p)send({type:'iso',point:p});}
useStore.subscribe((s,p)=>{if(!useCampaign.getState().game&&(s.blueprint!==p.blueprint||s.year!==p.year)){clearTimeout(resetTimer);resetTimer=setTimeout(reset,300);}});
useOperations.subscribe((s,p)=>{if(s.speed!==p.speed)send({type:'speed',speed:useCampaign.getState().menu?0:([0,60,120,180,240][s.speed]??s.speed)});if(s.schedules!==p.schedules){localStorage.setItem('sz-operations-v2',JSON.stringify(s.schedules));reset();}});
export function updateSchedule(lineId:string,patch:Partial<Schedule>){const state=useOperations.getState(),old=state.schedules.find(s=>s.lineId===lineId)||defaultSchedule(lineId);state.set({schedules:[...state.schedules.filter(s=>s.lineId!==lineId),{...old,...patch}]});}
export function follow(point?:Point,station?:string){useOperations.setState({followMode:true,cameraFollow:true,enabled:true});send({type:'follow',point,station});}
// Acceptance bridge uses the same commands as the UI, without replacing snapshots.
declare global {interface Window {__SZ_OPS?:{state:()=>Operations;set:(p:Partial<Operations>)=>void;send:typeof send;load:(b:Blueprint)=>void;follow:typeof follow};}}
window.__SZ_OPS={state:useOperations.getState,set:useOperations.setState,send,load:b=>useStore.getState().load(b),follow};

setTimeout(()=>useCampaign.subscribe((s,p)=>{if(s.menu!==p.menu)send({type:'speed',speed:s.menu?0:([0,60,120,180,240][useOperations.getState().speed]??0)});if(s.game?.network!==p.game?.network||s.game?.tod.length!==p.game?.tod.length){clearTimeout(resetTimer);resetTimer=setTimeout(reset,300);}}));

// Snapshot counters are cumulative since 07:00; annualise only elapsed service.
export function estimatedDailyAccounts(){const s=useOperations.getState().snapshot,c=useCampaign.getState().game;if(!s||!c||s.time<=25200)return {fare:0,energy:0,maintenance:0};const hours=(s.time-25200)/3600;return {fare:(s.fareRevenue||0)/hours*18/1e8,energy:(s.energyYuan||0)/hours*18/1e8,maintenance:c.network.lines.reduce((n,l)=>n+l.stations.length,0)*750*18/1e8};}
export function estimatedDailyNet(){const a=estimatedDailyAccounts();return a.fare-a.energy-a.maintenance;}
