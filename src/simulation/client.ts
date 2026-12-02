import {create} from 'zustand';
import {useStore} from '../store';
import type {Blueprint,BuildingBox,Point,EngineeringData} from '../types';
import {defaultSchedule,type Schedule,type Snapshot,type Output,type IsoCircle,type Input} from './types';
interface Operations {enabled:boolean;speed:number;layer:'none'|'od'|'iso'|'coverage';panel:boolean;followMode:boolean;cameraFollow:boolean;schedules:Schedule[];snapshot:Snapshot|null;iso:IsoCircle[];bands:{minutes:number;rings:Point[][]}[];isoPoint:Point|null;coverage:Set<string>;error:string;set:(p:Partial<Operations>)=>void}
function saved():Schedule[]{try{return JSON.parse(localStorage.getItem('sz-operations-v2')||'[]');}catch{return [];}}
export const useOperations=create<Operations>(set=>({enabled:false,speed:0,layer:'none',panel:false,followMode:false,cameraFollow:true,schedules:saved(),snapshot:null,iso:[],bands:[],isoPoint:null,coverage:new Set(),error:'',set:p=>set(p)}));
let worker:Worker|null=null,buildings:BuildingBox[]=[],revision=0,roads:EngineeringData['roads']=[];
export let previousSnapshot:Snapshot|null=null,currentSnapshot:Snapshot|null=null,snapshotAt=0;
export function send(message:Input){worker?.postMessage(message);}
export function startSimulation(data:BuildingBox[],roadData:EngineeringData['roads']=[]){buildings=data;roads=roadData;if(worker)return;worker=new Worker(new URL('./worker.ts',import.meta.url),{type:'module'});worker.onmessage=(event:MessageEvent<Output>)=>{const m=event.data;if(m.type==='snapshot'){if(m.snapshot.revision!==revision)return;if(previousSnapshot?.trains.buffer.byteLength)worker!.postMessage({type:'recycle',buffer:previousSnapshot.trains.buffer},[previousSnapshot.trains.buffer]);previousSnapshot=currentSnapshot;currentSnapshot=m.snapshot;snapshotAt=performance.now();useOperations.setState({snapshot:m.snapshot});}else if(m.type==='coverage')useOperations.setState({coverage:new Set(m.ids)});else if(m.type==='iso')useOperations.setState({iso:m.circles,bands:m.bands,isoPoint:m.point});else useOperations.setState({error:m.message});};reset();}
let resetTimer:ReturnType<typeof setTimeout>;
function reset(){if(!worker)return;const s=useStore.getState();revision++;useOperations.setState({snapshot:null});previousSnapshot=null;currentSnapshot=null;send({type:'init',blueprint:s.blueprint,buildings,roads,year:Math.max(1998,s.year),schedules:useOperations.getState().schedules,revision});const p=useOperations.getState().isoPoint;if(p)send({type:'iso',point:p});}
useStore.subscribe((s,p)=>{if(s.blueprint!==p.blueprint||s.year!==p.year){clearTimeout(resetTimer);resetTimer=setTimeout(reset,300);}});
useOperations.subscribe((s,p)=>{if(s.speed!==p.speed)send({type:'speed',speed:s.speed});if(s.schedules!==p.schedules){localStorage.setItem('sz-operations-v2',JSON.stringify(s.schedules));reset();}});
export function updateSchedule(lineId:string,patch:Partial<Schedule>){const state=useOperations.getState(),old=state.schedules.find(s=>s.lineId===lineId)||defaultSchedule(lineId);state.set({schedules:[...state.schedules.filter(s=>s.lineId!==lineId),{...old,...patch}]});}
export function follow(point?:Point,station?:string){useOperations.setState({followMode:true,cameraFollow:true,enabled:true});send({type:'follow',point,station});}
// Acceptance bridge uses the same commands as the UI, without replacing snapshots.
declare global {interface Window {__SZ_OPS?:{state:()=>Operations;set:(p:Partial<Operations>)=>void;send:typeof send;load:(b:Blueprint)=>void;follow:typeof follow};}}
window.__SZ_OPS={state:useOperations.getState,set:useOperations.setState,send,load:b=>useStore.getState().load(b),follow};
