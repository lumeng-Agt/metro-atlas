import type {EngineeringWork} from './types';

export const isActiveWork=(work:EngineeringWork)=>work.elapsed<work.months;

export function workTerms(kind:EngineeringWork['kind'],mode:EngineeringWork['mode'],batch=false){
 const night=mode==='night';
 const months=kind==='realign'&&!batch?(night?2:1):
  kind==='expand6'||kind==='expand8'?(night?4:2):(night?3:2);
 return {months,multiplier:night?1:.85};
}

export const inducedDemandMultiplier=(months:number)=>1+.35*Math.min(1,Math.max(0,(months-6)/12));
