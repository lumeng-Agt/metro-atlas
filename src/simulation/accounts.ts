import type {Snapshot} from './types';

// The simulation samples trips. Convert its counters to an 18-hour city service day.
export const MACRO_RIDER_SCALE=120;
// Live building cohorts sample roughly one in 120 city trips; trial cohorts keep their original density.
export const LIVE_DEMAND_SCALE=.08;
// Newer fleets use less electricity per operating second.
const tractionScale=(year:number)=>year>=2026?285:year>=2022?295:year>=2016?330:355;
export function dailyAccountsFromSnapshot(s:Pick<Snapshot,'time'|'fareRevenue'|'energyYuan'>|null,stations:number,year=2026){
 const hours=s&&s.time>25200?(s.time-25200)/3600:0;
 const dayFactor=hours?18/hours/1e8:0;
 return {fare:(s?.fareRevenue??0)*MACRO_RIDER_SCALE*dayFactor,
  energy:(s?.energyYuan??0)*tractionScale(year)*dayFactor,maintenance:stations*750*18/1e8};
}
