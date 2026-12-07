import {distance} from '../engine';
import type {Station,Point} from '../types';

export interface PulseObservation {month:number;affectedStations:number;peakQueue:number}
interface Zone {name:string;position:Point;since:number}
export interface CityPulse {
 kind:'typhoon'|'border'|'event';label:string;description:string;reward:number;
 windLimit?:number;groundFactor?:number;demandFactor?:number;zones:Zone[];
}
const ports:Zone[]=[
 {name:'罗湖口岸',position:[114.1132515,22.5333096],since:1998},
 {name:'福田口岸',position:[114.0641051,22.5184704],since:2007},
 {name:'皇岗口岸',position:[114.0689798,22.5241735],since:1998},
 {name:'深圳湾口岸',position:[113.9453264,22.5059678],since:2007},
 {name:'莲塘',position:[114.1692661,22.5667878],since:2020},
];
const events:Zone[]=[
 {name:'大运',position:[114.2233702,22.6885339],since:2011},
 {name:'大运中心',position:[114.2156129,22.6983229],since:2011},
 {name:'后海',position:[113.9354394,22.520367],since:2011},
 {name:'国展',position:[113.7730334,22.6983864],since:2021},
 {name:'会展城',position:[113.7646291,22.714961],since:2021},
];
const spring:Zone[]=[{name:'深圳北站',position:[114.0252952,22.6131652],since:2011}];

export function cityPulse(month:number):CityPulse|undefined {
 const year=Math.floor(month/12),calendar=month%12;
 if(calendar===7||calendar===8){
  const windLimit=calendar===7?45:25;
  return {kind:'typhoon',label:windLimit===45?'台风预警':'强台风预警',
   description:'高架、地面限速 '+windLimit+' km/h · 公交阻抗 ×1.55 · 地下区间照常运行',
   windLimit,groundFactor:1.55,reward:windLimit===45?18:25,zones:[]};
 }
 if([1,6,9].includes(calendar))return {kind:'border',label:'深港通关潮',
  description:'罗湖、福田、皇岗、深圳湾及莲塘等已开放口岸 · 客流需求 ×1.8',
  demandFactor:1.8,reward:12,zones:ports.filter(z=>year>=z.since)};
 if(year>=2011&&(calendar===0||calendar===10))return {kind:'event',
  label:calendar===0?'深圳北站春运':'赛事与会展散场',
  description:(calendar===0?'深圳北站':'大运、后海及已启用的国展会展片区')+' · 客流需求 ×1.9',
  demandFactor:1.9,reward:calendar===0?15:20,zones:(calendar===0?spring:events).filter(z=>year>=z.since)};
}
export const inPulseZone=(pulse:CityPulse,point:Point)=>pulse.zones.some(z=>distance(z.position,point)<=1500);
export const pulseStation=(pulse:CityPulse,station:Station)=>
 pulse.zones.some(z=>station.name===z.name)||inPulseZone(pulse,station.position);
export function pulseReward(month:number,result?:PulseObservation){
 const pulse=cityPulse(month);
 if(!pulse||result?.month!==month||!result.affectedStations||result.peakQueue>=900)return;
 return {label:pulse.label+' · '+(pulse.kind==='typhoon'?'抗台保通嘉奖':'疏运嘉奖'),amount:pulse.reward};
}
