import {ALL_HOTSPOTS} from '../cityData';
import {distance} from '../engine';
import {scheduleError} from '../simulation/kernel';
import {lineSchedule,type Snapshot} from '../simulation/types';
import type {Blueprint} from '../types';
import type {Campaign} from './model';

export function civicRating(score:number){
 if(score>=75)return {rating:'民生典范',creditMultiplier:1.15};
 if(score>=50)return {rating:'均衡运行',creditMultiplier:1};
 return {rating:'体验预警',creditMultiplier:.9};
}

const coverageCache=new WeakMap<Blueprint,{key:string;covered:number;total:number}>();
function civicCoverage(c:Campaign){
 const live=c.network.lines.filter(line=>{
  const cfg=lineSchedule(line,c.schedules);
  return line.stations.length>=2&&cfg.purchased>0&&!scheduleError(c.network,line,cfg,c.schedules);
 });
 const connected=new Set(live.flatMap(line=>{
  const cfg=lineSchedule(line,c.schedules);
  return [line.id,cfg.through,cfg.yService?.branchId].filter(Boolean);
 }));
 const key=JSON.stringify([c.year,[...connected]]);
 const cached=coverageCache.get(c.network);
 if(cached?.key===key)return cached;
 const stations=c.network.lines.filter(line=>connected.has(line.id)).flatMap(line=>line.stations);
 const hotspots=ALL_HOTSPOTS.filter(hotspot=>hotspot.year<=c.year);
 const covered=hotspots.filter(hotspot=>stations.some(station=>distance(station.position,hotspot.position)<=800)).length;
 const result={key,covered,total:hotspots.length};
 coverageCache.set(c.network,result);
 return result;
}

export function computeCivicSatisfaction(c:Campaign,snapshot?:Pick<Snapshot,'stats'|'lines'>|null){
 const {covered,total}=civicCoverage(c);
 const coverage=total?100*covered/total:0;
 const operating=snapshot?.lines.filter(line=>!line.error&&line.trains>0)||[];
 const trains=operating.reduce((n,line)=>n+line.trains,0);
 const punctuality=trains?operating.reduce((n,line)=>n+line.punctuality*line.trains,0)/trains:undefined;
 const diverted=snapshot?.stats.divertedToGround??0;
 const railInterest=(snapshot?.stats.railChosen??0)+diverted;
 const retention=railInterest?100*(1-diverted/railInterest):undefined;
 const provisional=50;
 const computed=Math.round(coverage*.5+(punctuality??provisional)*.25+(retention??provisional)*.25);
 const score=punctuality===undefined&&retention===undefined?c.civicScore??computed:computed;
 return {score,coverage,covered,total,punctuality,retention,...civicRating(score)};
}
