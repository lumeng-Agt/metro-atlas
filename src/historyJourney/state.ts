import {create} from 'zustand';
import type {HistoryData,HistoryStation,Point} from '../types';
import {chapters,keyStation,stationAnchors,episodeView,type Episode} from './model';

export type JourneyPhase='corridor'|'station'|'tour'|'opened';
export interface JourneySave {version:2;episodeId:string;recordId?:string|null;phase:JourneyPhase;choice:'actual'|'alternative'|'draw';draw:Point[];headway:number;completed:string[]}
interface JourneyState {mode:'menu'|'history'|'sandbox';episodes:Episode[];index:number;recordId:string|null;phase:JourneyPhase;choice:JourneySave['choice'];draw:Point[];drawing:boolean;anchor:Point|null;selected:HistoryStation|null;hovered:HistoryStation|null;headway:number;speed:number;drawer:'none'|'timeline'|'archive'|'growth';line:string;completed:string[];subtitle:string;audio:boolean;set:(p:Partial<JourneyState>)=>void;jump:(index:number)=>void;next:()=>void;begin:(resume?:boolean)=>void;confirm:()=>void}
export function readJourney(episodes:Episode[]):JourneySave|null {
 try {const s=JSON.parse(localStorage.getItem('sz-journey-v2')||'null') as JourneySave;if(s?.version!==2||!episodes.some(e=>e.id===s.episodeId)||s.recordId!=null&&!episodes.find(e=>e.id===s.episodeId)!.records.some(r=>r.id===s.recordId)||!['corridor','station','tour','opened'].includes(s.phase)||!['actual','alternative','draw'].includes(s.choice)||!Array.isArray(s.completed)||s.completed.some(id=>!episodes.some(e=>e.id===id))||!Array.isArray(s.draw)||s.draw.length>100||s.draw.some(p=>!Array.isArray(p)||p.length!==2||!p.every(Number.isFinite)||p[0]<113.6||p[0]>114.8||p[1]<22.4||p[1]>23)||!Number.isFinite(s.headway)||s.headway<60||s.headway>300)return null;return s;}catch{return null;}
}
export const useJourney=create<JourneyState>((set,get)=>({
 mode:'menu',episodes:[],index:0,recordId:null,phase:'corridor',choice:'actual',draw:[],drawing:false,anchor:null,selected:null,hovered:null,headway:180,speed:1,drawer:'none',line:'1号线',completed:[],subtitle:'',audio:false,set:p=>set(p),
 jump:index=>{const e=get().episodes[Math.max(0,Math.min(get().episodes.length-1,index))];if(!e)return;set({mode:'history',index:get().episodes.indexOf(e),recordId:null,phase:'corridor',choice:'actual',drawing:false,draw:[],anchor:keyStation(e)?.position||null,selected:null,hovered:null,drawer:'none',subtitle:''});localStorage.setItem('sz-last-mode','history');},
 begin:resume=>{const saved=resume?readJourney(get().episodes):null;if(saved){get().jump(get().episodes.findIndex(e=>e.id===saved.episodeId));set({...saved,recordId:saved.recordId||null,phase:saved.phase,anchor:keyStation(episodeView(get().episodes[get().index],saved.recordId||null))?.position||null});}else{set({completed:[]});get().jump(0);}},
 next:()=>{const s=get();if(s.index<s.episodes.length-1)s.jump(s.index+1);else set({drawer:'timeline'});},
 confirm:()=>{const s=get();if(s.phase==='corridor'){const hub=keyStation(episodeView(s.episodes[s.index],s.recordId));set({phase:'station',drawing:false,anchor:hub?stationAnchors(hub)[0].position:null});}else if(s.phase==='station')set({phase:'tour',choice:'actual',selected:null});else if(s.phase==='tour')set({phase:'opened',completed:[...new Set([...s.completed,s.episodes[s.index].id])]});}
}));
export function configureJourney(h:HistoryData){if(!useJourney.getState().episodes.length)useJourney.setState({episodes:chapters(h)});}
useJourney.subscribe((s,p)=>{
 if(s.mode!=='history'||!s.episodes.length||s.index===p.index&&s.recordId===p.recordId&&s.phase===p.phase&&s.choice===p.choice&&s.draw===p.draw&&s.headway===p.headway&&s.completed===p.completed)return;
 const save:JourneySave={version:2,episodeId:s.episodes[s.index].id,recordId:s.recordId,phase:s.phase,choice:s.choice,draw:s.draw,headway:s.headway,completed:s.completed};
 localStorage.setItem('sz-journey-v2',JSON.stringify(save));
});
declare global {interface Window {__SZ_JOURNEY: {state:typeof useJourney.getState;jump:(index:number)=>void;network?:{lines:number;stations:number;trains:number;carriages:number};render?:{cpu:number;drawnTrains:number;drawnCars:number};service?:{queue:number;delivered:number;elapsed:number};coverage?:{records:number;events:number;stations:number}}}}
window.__SZ_JOURNEY={state:useJourney.getState,jump:i=>useJourney.getState().jump(i)};
