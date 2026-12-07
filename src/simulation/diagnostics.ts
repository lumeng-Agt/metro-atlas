import type {Line} from '../types';
import type {LineStats,Schedule,StationDiagnostic} from './types';

export const DIAGNOSTIC_QUEUE=120;

export function congestionCause(diagnostic:StationDiagnostic,line:LineStats,cfg:Schedule,unpaidTransfer:boolean){
 if(diagnostic.missedShare>=.2)return '列车满载留乘';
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
