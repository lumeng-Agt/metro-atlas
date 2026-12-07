import type {Snapshot} from './types';

// Independent display and accounting scales for the full-density service sample.
export const MACRO_RIDER_SCALE=6;
export const LIVE_DEMAND_SCALE=1;
export const FARE_SETTLEMENT_SCALE=.45;
const OPENING_FORECAST_SHARE=.87;
const OPENING_FORECAST_FULL_SECONDS=45*60;
const OPENING_FORECAST_END_SECONDS=90*60;

// Newer fleets use less electricity per operating second.
const tractionScale=(year:number)=>year>=2026?3:year>=2022?3.1:year>=2016?3.3:3.55;
type AccountSample=Pick<Snapshot,'time'|'fareDemand'|'fareRevenue'|'energyYuan'>;
export function dailyAccountsFromSnapshot(s:AccountSample|null,stations:number,year=2026){
 const elapsed=Math.max(0,(s?.time??25200)-25200);
 const dayFactor=elapsed?18*3600/elapsed/1e8:0;
 const collected=s?.fareRevenue??0;
 // Passengers still walking to the platform would bias the opening forecast down.
 // Blend out the demand forecast as first-boardings replace it with actual receipts.
 const weight=Math.max(0,Math.min(1,(OPENING_FORECAST_END_SECONDS-elapsed)/
  (OPENING_FORECAST_END_SECONDS-OPENING_FORECAST_FULL_SECONDS)));
 const uncollectedForecast=Math.max(0,(s?.fareDemand??0)*OPENING_FORECAST_SHARE-collected);
 return {fare:(collected+weight*uncollectedForecast)*FARE_SETTLEMENT_SCALE*dayFactor,
  energy:(s?.energyYuan??0)*tractionScale(year)*dayFactor,maintenance:stations*750*18/1e8};
}
