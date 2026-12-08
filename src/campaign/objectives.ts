import type {Point,Blueprint} from '../types';
import {book,type Campaign} from './model';
import {distance,pathLength} from '../engine';
import {HOTSPOTS,ALL_HOTSPOTS} from '../cityData';
export {HOTSPOTS} from '../cityData';
export const covered=(bp:Blueprint,p:Point)=>bp.lines.some(l=>l.stations.length>1&&l.stations.some(s=>distance(s.position,p)<=800));
export const OBJECTIVES=[
 {id:'breakthrough',year:1998,title:'特区破局',targets:['罗湖口岸','华强北','福田中心区'],rail:0,share:0,reward:35},
 {id:'port',year:1998,title:'接通皇岗口岸',targets:['皇岗口岸'],rail:0,share:0,reward:20},
 {id:'peak',year:1998,title:'早高峰轨道选乘突破',targets:['罗湖口岸','华强北'],rail:8000,share:0,reward:45},
 {id:'west',year:2005,title:'西进跨关',targets:['南山科技园','宝安中心','龙华','布吉'],rail:0,share:15,reward:90},
 {id:'games',year:2011,title:'北站大运成网',targets:['深圳北站','大运','布吉'],rail:16000,share:20,reward:110},
 {id:'express',year:2016,title:'快线与枢纽减压',targets:['机场枢纽','车公庙','前海湾','后海'],rail:24000,share:25,reward:140},
 {id:'phase5',year:2022,title:'五期攻坚',targets:['光明科学城','坪山高新区'],rail:30000,share:30,reward:180},
 {id:'transfer',year:2026,title:'打通湖贝 / 红岭南换乘痛点',targets:['湖贝','红岭南'],rail:0,share:0,reward:100,transfer:true}
];
export interface ObjectiveProgress {claimed:string[];rail:number;share:number;lastReward:string}
export const emptyProgress=():ObjectiveProgress=>({claimed:[],rail:0,share:0,lastReward:''});
export function currentObjective(c:Campaign){return OBJECTIVES.find(o=>!c.objectives.claimed.includes(o.id));}
export function targetComplete(c:Campaign,name:string,transfer=false){const h=ALL_HOTSPOTS.find(h=>h.name===name);if(!h||!covered(c.network,h.position))return false;if(name==='皇岗口岸')return portConnected(c.network);if(!transfer)return true;
 const lines=c.network.lines,near=new Set(lines.flatMap(l=>l.stations.filter(s=>distance(s.position,h.position)<=800&&(!['湖贝','红岭南'].includes(name)||s.name===name)).map(s=>s.id)));
 return c.network.passages.some(p=>p.kind==='transfer'&&pathLength(p.points)<=600&&near.has(p.from)&&near.has(p.to||'')&&lines.find(l=>l.stations.some(s=>s.id===p.from))?.id!==lines.find(l=>l.stations.some(s=>s.id===p.to))?.id);
}
export function evaluateObjectives(c:Campaign,stats?:{railChosen:number;share:number}){if(stats){c.objectives.rail=Math.max(c.objectives.rail,stats.railChosen);c.objectives.share=Math.max(c.objectives.share,stats.share);}const awarded:string[]=[];
 for(const o of OBJECTIVES){if(c.objectives.claimed.includes(o.id))continue;if(c.year<o.year||!o.targets.every(n=>targetComplete(c,n,o.transfer))||c.objectives.rail<o.rail||c.objectives.share<o.share)break;
  book(c,'融资','阶段目标 · '+o.title+' 专项奖金',o.reward);c.objectives.claimed.push(o.id);c.objectives.lastReward=o.title+' · +¥'+o.reward+' 亿';awarded.push(o.id);
 }return awarded;
}

// Reachability follows commissioned rail edges and real paid transfer passages.
export function portConnected(bp:Blueprint){
 const stations=bp.lines.filter(l=>l.stations.length>1).flatMap(l=>l.stations),ids=new Set(stations.map(s=>s.id)),edges=new Map<string,Set<string>>();
 const join=(a:string,b:string)=>{if(!ids.has(a)||!ids.has(b))return;for(const [x,y] of [[a,b],[b,a]]){if(!edges.has(x))edges.set(x,new Set());edges.get(x)!.add(y);}};
 for(const l of bp.lines)for(const s of l.segments)join(s.from,s.to);
 for(const p of bp.passages)if(p.kind==='transfer'&&p.to&&pathLength(p.points)<=600)join(p.from,p.to);
 const port=HOTSPOTS.find(h=>h.name==='皇岗口岸')!;
 return stations.filter(s=>distance(s.position,port.position)<=800).some(start=>{const seen=new Set([start.id]),queue=[start.id];for(let i=0;i<queue.length;i++)for(const id of edges.get(queue[i])||[])if(!seen.has(id)){seen.add(id);queue.push(id);}
 return ['罗湖口岸','华强北','福田中心区'].every(name=>{const h=HOTSPOTS.find(h=>h.name===name)!;return stations.some(s=>seen.has(s.id)&&distance(s.position,h.position)<=800);});});
}
