import type {HistoryData,HistoryRecord,HistoryStation,Point,EngineeringData,BuildingBox,Evidence} from '../types';
import {distance,offset,pointSegment,local,pathLength,roadCandidates,snapRoad,stationBoundary} from '../engine';
import {areaAt,microPlaces,nearbyCrossing,stationName} from '../places';
import {CUTOFF,episodeArchetype,phaseRecord,population,type EpisodeArchetype} from './decisions';
export {CUTOFF,stationAnchors,transferMetrics,type EpisodeArchetype} from './decisions';

export const lineKey=(r:Pick<HistoryRecord,'name'>)=>r.name.includes('6号线支线')?'6号线支线':r.name.match(/\d+号线/)?.[0]||r.name;
export const isOpen=(r:Pick<HistoryRecord,'status'>)=>['operated','opened_or_completed'].includes(r.status);
export const stationKey=(name:string)=>name.replace('皇岗（今福田口岸）','福田口岸');
export interface Episode {id:string;date:string;title:string;opening:string;outcome:string;source:string;sourceTitle:string;records:HistoryRecord[];focus:HistoryRecord[];kind:'opening'|'plan'|'context';archetype:EpisodeArchetype;corridorPoints?:Point[]}
export interface JourneyLine {
 key:string;color:string;stations:HistoryStation[];points:Point[];
 loop?:boolean;speed?:number;branches?:Pick<JourneyLine,'stations'|'points'>[];
}
export function episodeView(e:Episode,recordId:string|null):Episode{
 const record=e.records.find(r=>r.id===recordId);
 if(!record)return e;
 const archetype=e.archetype==='blind_corridor'&&record.stations.length<3?'evolution_beat':e.archetype;
 return {...e,archetype,focus:[record],corridorPoints:undefined};
}
export function chapters(h:HistoryData):Episode[]{
 const linesByStation=new Map<string,Set<string>>();
 for(const r of h.records)for(const st of r.stations){const lines=linesByStation.get(stationKey(st.name))||new Set<string>();lines.add(lineKey(r));linesByStation.set(stationKey(st.name),lines);}
 for(const [name,lines] of linesByStation)if(lines.size>1)registeredHubs.add(name);
 const episodes=h.events.filter(e=>e.date<=CUTOFF).map(e=>{
  const records=h.records.filter(r=>r.eventId===e.id);
  return {...e,records,focus:records,kind:records.some(isOpen)?'opening':records.length?'plan':'context',archetype:episodeArchetype(e.date,e.id,records)} as Episode;
 });
 const covered=new Set(episodes.flatMap(e=>e.records.map(r=>r.id)));
 for(const r of h.records.filter(r=>r.date<=CUTOFF&&!covered.has(r.id)))episodes.push({id:r.eventId||r.id,date:r.date,title:r.title,opening:r.opening,outcome:r.outcome,source:r.source,sourceTitle:r.sourceTitle,records:[r],focus:[r],kind:isOpen(r)?'opening':'plan',archetype:episodeArchetype(r.date,r.eventId,[r])});
 episodes.sort((a,b)=>a.date.localeCompare(b.date));
 for(const e of episodes)if(!e.focus.some(r=>r.stations.length>1)){
  const related=e.title.match(/\d+(?=\s*号线)/)?.[0]||e.id.match(/line(\d+)/)?.[1];
  const candidates=h.records.filter(r=>r.stations.length>1&&(!related||lineKey(r)===related+'号线'));
  const record=candidates.filter(r=>r.date<=e.date).at(-1)||candidates[0]||h.records[0];
  e.focus=[record];
  if(e.id==='sz-line11-north-build'){
   const terminal=h.records.find(r=>lineKey(r)==='11号线'&&isOpen(r))!.stations.find(st=>st.name==='碧头')!;
   e.focus=[{...record,name:'11号线北延深圳段',stations:[terminal]}];
   e.corridorPoints=[terminal.position,offset(terminal.position,0,800)];
  }
  if(e.id.includes('richu')){
   const southern=h.records.find(r=>r.name.startsWith('13号线二期南延'));
   if(southern)e.focus=[southern];
  }
 }
 return episodes;
}
export type ChapterView='campaign'|'chronicle';
const battleDates=new Set([
 '1992-07','1998-05','2004-12-28','2007-06','2009-09-28','2010-12-28',
 '2011-06-15','2011-06-16','2011-06-22','2011-06-28','2016-06-28','2016-10-28',
 '2020-08-18','2020-10-28','2022-10-28','2022-11-28','2022-12-28','2023-12-27',
 '2024-12-28','2025-12-28','2026-06-28',
]);
const battleIds=new Set(['sz-line15-build','shenzhen-network-reconciliation-2026-10-01']);
export const isBattle=(e:Episode)=>battleDates.has(e.date)||battleIds.has(e.id);
export function visibleChapters(episodes:Episode[],view:ChapterView){
 return episodes.map((episode,index)=>({episode,index})).filter(({episode})=>view==='chronicle'||isBattle(episode));
}
export function chapterPrelude(e:Episode,episodes:Episode[]){
 if(e.date==='2004-12-28')return '2000 年西延至会展中心，2002 年再延至世界之窗，两轮修编接起福田与华侨城。';
 if(e.id==='sz-line15-build')return '2022 年五期环评提出走廊，2023 年获批范围收敛，前海环线率先开工。';
 if(e.date==='2026-06-28')return '日出剧场段经历工作井始发和区间贯通，沿 13 号线全线逐步推进联调。';
 if(e.date==='2016-10-28')return '早期站区研究已把 7 号线末端的街巷步行接入纳入选址。';
 if(e.date==='2022-10-28')return '四期快线建设先贯通东部走廊，再在岗厦北组织四线换乘。';
 const keys=new Set(e.records.map(lineKey));
 const related=episodes.filter(p=>p.date<e.date&&!isBattle(p)&&p.records.some(r=>keys.has(lineKey(r))&&!isOpen(r))).at(-1);
 return related?related.date.slice(0,4)+' 年 · '+related.title:null;
}

// Date precision is retained: June 2011's openings never leak into the 2010 chapter.
export function networkAt(h:HistoryData,date:string,inclusive=true):JourneyLine[]{
 const records=h.records.filter(r=>isOpen(r)&&r.date<=CUTOFF&&(inclusive?r.date<=date:r.date<date));
 const groups=new Map<string,HistoryRecord[]>();for(const r of records)groups.set(lineKey(r),[...(groups.get(lineKey(r))||[]),r]);
 return [...groups].map(([key,rs])=>{
  const full=h.records.find(r=>r.date===CUTOFF&&lineKey(r)===key&&isOpen(r));
  const seen=new Map<string,HistoryStation>();for(const r of rs)for(const s of r.stations)seen.set(stationKey(s.name),s);
  const ordered=full?full.stations.filter(s=>seen.has(stationKey(s.name))):[...seen.values()];
  return {key,color:rs.at(-1)!.color,stations:ordered,points:smoothTrack(ordered.map(s=>s.position))};
 }).filter(l=>l.stations.length>1);
}
export function smoothTrack(points:Point[]):Point[]{
 const out:Point[]=[];
 for(let i=0;i<points.length-1;i++){
  const a=points[Math.max(0,i-1)],b=points[i],c=points[i+1],d=points[Math.min(points.length-1,i+2)];
  for(let k=0;k<12;k++){const t=k/12,t2=t*t,t3=t2*t;out.push([0,1].map(j=>.5*((2*b[j])+(-a[j]+c[j])*t+(2*a[j]-5*b[j]+4*c[j]-d[j])*t2+(-a[j]+3*b[j]-3*c[j]+d[j])*t3)) as Point);}
 }
 if(points.length)out.push(points.at(-1)!);return out;
}
export function uniqueStations(h:HistoryData){return [...new Map(h.records.flatMap(r=>r.stations).map(s=>[s.name,s])).values()];}
export function growth(h:HistoryData,key:string){return h.records.filter(r=>lineKey(r)===key).sort((a,b)=>a.date.localeCompare(b.date));}
export function lineTransfers(h:HistoryData,key:string){
 const rows=new Map<string,{station:string;date:string;lines:string[];source:string;walk:boolean}>();
 const lineName=(name:string)=>/6.*支|6s/i.test(name)?'6号线支线':name.includes('号线')?name:name+'号线';
 const add=(station:string,e:Evidence)=>{const lines=e.lines.map(lineName);if(!lines.includes(key)||!/^\d{4}(-\d{2})?(-\d{2})?$/.test(e.date)||e.date>CUTOFF)return;const id=station+'|'+e.date+'|'+[...lines].sort().join(',');rows.set(id,{station,date:e.date,lines,source:e.source||'',walk:e.open===false||['湖贝','红岭南','福田口岸'].includes(station)});};
 for(const t of h.transfers.transferAccessions){for(const e of t.officialPairOpenings)add(t.station,e);for(const pair of (t as typeof t&{pairEvidence?:{evidence?:Evidence}[]}).pairEvidence||[])if(pair.evidence)add(t.station,pair.evidence);}
 for(const t of h.transfers.crossReferenceIdTransferSupplement)for(const e of t.pairEvidence)add(t.station,e);
 return [...rows.values()].sort((a,b)=>a.date.localeCompare(b.date)||a.station.localeCompare(b.station));
}
export const statusLabel=(r:HistoryRecord)=>isOpen(r)?'已通车':r.status==='under_construction'?'在建':r.status==='corridor'?'走廊试演':r.status.includes('historical')?'历版方案':'公开规划';

// A spatial grid is constructed once. No city-wide building scan is performed per frame.
export class SpatialContext {
 private grid=new Map<string,BuildingBox[]>();
 constructor(public engineering:EngineeringData){for(const b of engineering.buildings){const key=this.cell([(b[1]+b[3])/2,(b[2]+b[4])/2]);const group=this.grid.get(key)||[];group.push(b);this.grid.set(key,group);}}
 private cell(p:Point){return Math.floor(p[0]*200)+':'+Math.floor(p[1]*200);}
 nearby(p:Point,meters=600){const x=Math.floor(p[0]*200),y=Math.floor(p[1]*200),n=Math.ceil(meters/500),boxes:BuildingBox[]=[];for(let a=x-n;a<=x+n;a++)for(let b=y-n;b<=y+n;b++)for(const box of this.grid.get(a+':'+b)||[])if(distance(p,[(box[1]+box[3])/2,(box[2]+box[4])/2])<=meters)boxes.push(box);return boxes;}
 covered(points:Point[],radius=600){const boxes=new Map<string,BuildingBox>();for(const p of points)for(const b of this.nearby(p,radius))boxes.set(b[0],b);return [...boxes.values()];}
}
export interface Corridor {
 id:'actual'|'alternative'|'district'|'draw';
 label:string;
 description:string;
 points:Point[];
 sections?:Point[][];
 stations:HistoryStation[];
 color:string;
 express:boolean;
 engineering?:string;
 costBasis?:number;
 speed?:number;
 dwell?:number;
 trackRate?:number;
 stationRate?:number;
 walkRadius?:number;
 areas?:string[];
 loop?:boolean;
}

export function referenceCorridor(e:Episode):Corridor{
 const r=phaseRecord(e),stations=r.stations,points=e.corridorPoints||stations.map(s=>s.position),n=parseInt(lineKey(r));
 const loop=n===15&&points.length>3;
 const sections=r.id==='sz-line10-east-build:0'?[[points[0],offset(points[0],1350,370)],[offset(points.at(-1)!,-1480,244),points.at(-1)!]] as Point[][]:undefined;
 return {id:'actual',label:'当年定案',description:'档案所载的站区与换乘节点',points:loop?[...points,points[0]]:points,sections,stations,color:r.color,costBasis:referenceRate(e.date),express:[11,13,14].includes(n),engineering:[3,6].includes(n)?'地下与高架':'地下为主',trackRate:[3,6].includes(n)?.79:.94,loop};
}

export function namedStation(p:Point,used:Pick<HistoryStation,'name'|'position'>[],target?:string){
 return target&&!used.some(s=>stationKey(s.name)===stationKey(target))
  ?target
  :stationName(p,used,nearbyCrossing(p,roadCandidates(p))||snapRoad(p).name);
}

export function drawnStations(base:Corridor,draw:Point[],targets:HistoryStation[]=[]){
 const first=base.stations[0],last=base.stations.at(-1)!;
 const anchors=base.loop?[first]:[first,last];
 const stops:HistoryStation[]=[];
 for(const [i,p] of draw.entries()){
  if([...anchors,...stops].some(st=>distance(st.position,p)<350))continue;
  const transfer=targets.find(st=>distance(st.position,p)<2);
  stops.push({id:'draw-'+i,name:namedStation(p,[...anchors,...stops],transfer?.name),position:p});
 }
 if(!base.loop&&stops.length>1&&distance(stops[0].position,first.position)+distance(stops.at(-1)!.position,last.position)>
  distance(stops[0].position,last.position)+distance(stops.at(-1)!.position,first.position))stops.reverse();
 return [first,...stops,...(!base.loop?[last]:[])];
}
export function drawnCorridor(e:Episode,draw:Point[],targets:HistoryStation[]=[]):Corridor|null{
 if(draw.length<2)return null;
 const base=referenceCorridor(e),stations=drawnStations(base,draw,targets);
 const points=stations.map(s=>s.position);
 if(base.loop)points.push(points[0]);
 return {...base,id:'draw',label:'亲手试画',description:'按你的落点铺设走廊',color:'#a575b8',points,stations,sections:undefined,express:false,engineering:'地下为主',trackRate:.94};
}
export function corridorVerdict(pick: ReturnType<typeof corridorMetrics>, actual: ReturnType<typeof corridorMetrics>, same:boolean){
 const benefit=pick.people/Math.max(1,actual.people)*.64+Math.min(1.6,actual.minutes/Math.max(1,pick.minutes))*.17+Math.min(1.6,actual.cost/Math.max(1,pick.cost))*.19;
 const grade=same?'S':benefit>=.72?'A':'B';
 const people=pick.people-actual.people, time=pick.minutes-actual.minutes, cost=pick.cost-actual.cost;
 const delta=(v:number,unit:string,precision=0)=>Math.abs(v).toFixed(precision)+unit;
 return {grade,summary:same?'你选中了档案中的走廊，沿线站区的覆盖与接驳共同支撑了这条线路。':
  '你的走廊'+(people<0?'少覆盖 ':'多覆盖 ')+delta(people,' 人')+'，'+(time<=0?'少用 ':'多用 ')+delta(time,' 分钟',1)+'，'+(cost<=0?'少投入 ':'多投入 ')+delta(cost,' 亿',1)+'。'};
}
export const referenceRate=(date:string)=>date<'2005'?5.4:date<'2012'?5.5:date<'2021'?7.3:10.5;
function catchment(points:Point[],spatial:SpatialContext,radius=600){
 const boxes=spatial.covered(points,radius);
 return {boxes,people:Math.round(boxes.reduce((n,b)=>n+population(b),0))};
}
const metricsCache=new WeakMap<Corridor,WeakMap<SpatialContext,ReturnType<typeof calculateMetrics>>>();
function calculateMetrics(c:Corridor,spatial:SpatialContext){
 const {boxes,people}=catchment(c.stations.map(s=>s.position),spatial,c.walkRadius);
 const length=(c.sections||[c.points]).reduce((sum,points)=>sum+pathLength(points),0);
 const unit=c.costBasis??10.5;
 const cost=+(length/1000*unit*(c.trackRate??.94)+c.stations.length*unit*(c.stationRate??.2)).toFixed(1);
 const minutes=+(length/(c.speed??(c.express?900:620))+Math.max(0,c.stations.length-2)*(c.dwell??.65)).toFixed(1);
 return {cost,buildings:boxes.length,people,minutes,length,method:c.engineering||'地下为主',boxes};
}
export function corridorMetrics(c:Corridor,spatial:SpatialContext){
 let cached=metricsCache.get(c);
 if(!cached){cached=new WeakMap();metricsCache.set(c,cached);}
 let metrics=cached.get(spatial);
 if(!metrics){metrics=calculateMetrics(c,spatial);cached.set(spatial,metrics);}
 return metrics;
}
export const HUBS=['会展中心','车公庙','岗厦北','湖贝','红岭南','罗湖','老街','大剧院','世界之窗','福田口岸','深圳北站','布吉','前海湾','五和','大运'];
const registeredHubs=new Set(HUBS);
export function keyStation(e:Episode){const stations=e.focus.flatMap(r=>r.stations);const name=e.date.startsWith('2016-10')?'车公庙':e.date.startsWith('2025-12')?'湖贝':undefined;return stations.find(s=>s.name===name)||HUBS.map(name=>stations.find(s=>s.name===name)).find(Boolean)||stations.find(s=>registeredHubs.has(stationKey(s.name))||/口岸|机场|火车站|高铁/.test(s.name))||stations[Math.floor(stations.length/2)];}
export function corridorHit(p:Point,c:Corridor,tolerance=350){return (c.sections||[c.points]).some(points=>points.slice(1).some((b,i)=>pointSegment(p,points[i],b).distance<tolerance));}
export interface ServiceState {queue:number;delivered:number;elapsed:number}
// A representative platform: arrivals and train capacity are conserved in people.
export function serviceStep(s:ServiceState,seconds:number,headway:number):ServiceState {
 const elapsed=s.elapsed+seconds,arrivals=seconds*9,departures=Math.floor(elapsed/headway)-Math.floor(s.elapsed/headway),boarded=Math.min(s.queue+arrivals,departures*900);
 return {queue:Math.max(0,s.queue+arrivals-boarded),delivered:s.delivered+boarded,elapsed};
}
