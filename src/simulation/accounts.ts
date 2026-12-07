import type {Snapshot} from './types';

export interface LineAccountSample {dailyBoardings:number;fareDemand:number;fareRevenue:number;energyYuan:number}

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

export function monthlyLineNet(sample:AccountSample,lines:LineAccountSample[],stationCounts:number[],year:number){
 const stations=stationCounts.reduce((sum,n)=>sum+n,0);
 const city=dailyAccountsFromSnapshot(sample,stations,year);
 const realized=dailyAccountsFromSnapshot({...sample,fareDemand:0},stations,year).fare;
 const revenue=lines.reduce((sum,line)=>sum+line.fareRevenue,0);
 const energy=lines.reduce((sum,line)=>sum+line.energyYuan,0);
 const deficits=lines.map(line=>Math.max(0,line.fareDemand*OPENING_FORECAST_SHARE-line.fareRevenue));
 const deficit=deficits.reduce((sum,n)=>sum+n,0);
 return lines.map((line,i)=>{
  const stationShare=stations?stationCounts[i]/stations:0;
  const fare=realized*(revenue?line.fareRevenue/revenue:stationShare)+
   (city.fare-realized)*(deficit?deficits[i]/deficit:stationShare);
  const traction=city.energy*(energy?line.energyYuan/energy:stationShare);
  return 30*(fare-traction-city.maintenance*stationShare);
 });
}
