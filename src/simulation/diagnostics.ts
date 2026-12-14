import {curve,isLoop} from '../engine';
import {lineStorageSlots,runningTime,scheduleError,throughJunction} from './kernel';
import type {Blueprint,Line} from '../types';
import type {LineStats,Schedule,StationDiagnostic} from './types';

import {availableFleet} from './types';
export {DIAGNOSTIC_QUEUE} from './types';

function routeSeconds(line:Line){
 return line.segments.reduce((sum,segment)=>{
  const {length,speed}=curve(line,segment);
  return sum+runningTime(length,speed)+25;
 },0);
}

export function serviceFleetPlan(bp:Blueprint,line:Line,cfg:Schedule,schedules:readonly Schedule[]=[],previewHeadway=cfg.peak){
 let oneWay=routeSeconds(line);
 if(cfg.through&&!scheduleError(bp,line,cfg,schedules)){
  const peer=bp.lines.find(other=>other.id===cfg.through)!;
  const junction=throughJunction(line,peer)!;
  oneWay+=routeSeconds(peer)+runningTime(Math.max(10,junction.gap),40);
 }
 const cycleSeconds=2*oneWay+(isLoop(line)?0:120);
 const target=Math.max(30,previewHeadway);
 const needed=Math.min(300,Math.ceil(cycleSeconds/target));
 const slotLimit=lineStorageSlots(bp,line),activeCap=availableFleet(slotLimit,cfg);
 const effectiveHeadway=activeCap?Math.max(target,Math.ceil(cycleSeconds/activeCap)):Infinity;
 const buyShortfall=Math.max(0,Math.min(needed,slotLimit)-cfg.purchased);
 return {cycleSeconds,needed,slotLimit,activeCap,effectiveHeadway,buyShortfall};
}

export function congestionCause(diagnostic:StationDiagnostic,line:LineStats,cfg:Schedule,unpaidTransfer:boolean,neededFleet?:number){
 if(diagnostic.missedShare>=.2)return '列车满载留乘';
 if(neededFleet!==undefined&&cfg.purchased<Math.min(neededFleet,line.slotLimit))return '配车不足以支撑目标间隔';
 if(line.trains>=line.slotLimit&&cfg.purchased>=line.slotLimit)return '存车位已满无法增发';
 if(unpaidTransfer)return '邻近异线未接通付费区换乘';
 return '高峰发车间隔过疏';
}

export type LineOrder='number'|'peakLoad'|'dailyRiders'|'monthlyNet';
const lineNames=new Intl.Collator('zh-CN',{numeric:true});
export function rankLines(lines:readonly Line[],stats:ReadonlyMap<string,LineStats>,order:LineOrder){
 return [...lines].sort((a,b)=>{
  if(order!=='number'){
   const first=stats.get(a.id)?.[order]??-Infinity,second=stats.get(b.id)?.[order]??-Infinity;
   if(first!==second)return first>second?-1:1;
  }
  return lineNames.compare(a.name,b.name)||lineNames.compare(a.id,b.id);
 });
}
