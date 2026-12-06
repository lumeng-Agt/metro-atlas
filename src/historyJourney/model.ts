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

export const corridorColors=['#21856f','#b1682c','#7764a9'];
// Lateral search offsets follow each line's station order. Magnitudes seed the
// search in parallel street grids before the local road and catchment checks.
const corridorOffsets:Record<number,[number,number]> = {
 1:[430,-580],2:[-420,670],3:[360,-540],4:[-410,620],5:[430,-540],
 6:[-360,560],7:[445,-530],9:[-415,605],10:[-460,610],11:[510,-650],
 12:[-350,540],13:[390,-610],14:[-450,650],15:[-420,470],16:[380,-580],
};

export function referenceCorridor(e:Episode):Corridor{
 const r=phaseRecord(e),stations=r.stations,points=e.corridorPoints||stations.map(s=>s.position),n=parseInt(lineKey(r));
 const loop=n===15&&points.length>3;
 const sections=r.id==='sz-line10-east-build:0'?[[points[0],offset(points[0],1350,370)],[offset(points.at(-1)!,-1480,244),points.at(-1)!]] as Point[][]:undefined;
 return {id:'actual',label:'当年定案',description:'档案所载的站区与换乘节点',points:loop?[...points,points[0]]:points,sections,stations,color:r.color,costBasis:referenceRate(e.date),express:[11,13,14].includes(n),engineering:[3,6].includes(n)?'地下与高架':'地下为主',trackRate:[3,6].includes(n)?.79:.94,loop};
}

function sampleAlignment(points:Point[],count:number,loop:boolean):Point[]{
 const spans=[0];
 for(let i=1;i<points.length;i++)spans.push(spans[i-1]+distance(points[i],points[i-1]));
 let j=1;
 return Array.from({length:count},(_,i)=>{
  const meters=spans.at(-1)!*i/(loop?count:count-1);
  while(j<spans.length-1&&spans[j]<meters)j++;
  const a=points[j-1], [x,y]=local(points[j],a);
  const t=(meters-spans[j-1])/Math.max(1,spans[j]-spans[j-1]);
  return offset(a,x*t,y*t);
 });
}

function parallelRoad(p:Point,preferred:Point,direction:Point):Point{
 const [x,y]=direction, length=Math.hypot(x,y)||1;
 let best=Infinity, position:Point|undefined;
 for(const road of roadCandidates(preferred)){
  const hit=pointSegment(preferred,road.a,road.b);
  if(hit.distance>360)continue;
  const [dx,dy]=local(road.b,road.a);
  const alignment=Math.abs(dx*x+dy*y)/(Math.hypot(dx,dy)*length||1);
  const score=hit.distance+(1-alignment)*150;
  if(score>=best||stationBoundary(hit.point))continue;
  best=score;position=hit.point;
 }
 return position||(!stationBoundary(preferred)?snapRoad(preferred).point:p);
}

export function namedStation(p:Point,used:Pick<HistoryStation,'name'|'position'>[],target?:string){
 return target&&!used.some(s=>stationKey(s.name)===stationKey(target))
  ?target
  :stationName(p,used,nearbyCrossing(p,roadCandidates(p))||snapRoad(p).name);
}

interface CorridorGuide {clues:[string,Point][]}
const guide=(clues:[string,Point][]):CorridorGuide=>({clues});
const longCorridorGuides:Record<string,[CorridorGuide,CorridorGuide,CorridorGuide]>={
 '10号线':[
  guide([['坂田',[114.0583,22.6376]],['坂雪岗华为',[114.0621,22.6531]],['华南城',[114.1173,22.6786]]]),
  guide([['梅林',[114.041,22.570]],['梅观民治',[114.033,22.623]],['清湖',[114.039,22.667]],['观澜南',[114.071,22.689]]]),
  guide([['泥岗',[114.094,22.570]],['清平清水河',[114.100,22.595]],['布吉吉华',[114.111,22.628]],['上李朗',[114.139,22.664]]]),
 ],
 '11号线':[
  guide([['前海湾',[113.8932,22.5404]],['机场 T3',[113.809,22.6264]],['福海',[113.802,22.696]]]),
  guide([['宝安大道',[113.889,22.554]],['西乡',[113.865,22.590]],['老机场',[113.832,22.650]],['沙井东',[113.837,22.731]]]),
  guide([['南头',[113.927,22.550]],['西乡腹地',[113.893,22.587]],['航城',[113.866,22.623]],['福永东',[113.856,22.678]],['新桥',[113.858,22.741]]]),
 ],
 '6号线':[
  guide([['石岩',[113.927,22.686]],['阳台山东',[113.9866,22.6707]],['龙华红山',[114.0185,22.6246]]]),
  guide([['光明东',[113.952,22.766]],['福城',[114.032,22.709]],['观澜南',[114.042,22.681]],['民治',[114.040,22.621]],['梅林',[114.063,22.575]]]),
  guide([['茅洲河南',[113.87,22.759]],['玉塘',[113.900,22.731]],['石岩南',[113.914,22.660]],['西丽湖',[113.963,22.614]],['梅林西',[114.022,22.575]]]),
 ],
 '14号线':[
  guide([['布吉',[114.1165,22.6044]],['龙岗大道·大运',[114.2234,22.6885]],['坪山中心',[114.3474,22.7114]]]),
  guide([['清水河',[114.109,22.598]],['布龙路',[114.130,22.654]],['水官北',[114.189,22.684]],['龙岗中心城',[114.246,22.729]],['坪山站北',[114.323,22.735]]]),
  guide([['南湾',[114.152,22.597]],['横岗南',[114.196,22.622]],['园山',[114.234,22.646]],['碧岭',[114.291,22.664]],['坪山南',[114.350,22.674]],['坑梓东',[114.385,22.735]]]),
 ],
 '5号线':[
  guide([['西丽',[113.9489,22.5836]],['深圳北站',[114.0253,22.6132]],['布吉',[114.1165,22.6044]]]),
  guide([['南头',[113.922,22.553]],['深大北',[113.957,22.558]],['侨香',[114.003,22.567]],['梅林',[114.057,22.578]],['泥岗',[114.103,22.567]]]),
  guide([['宝安西乡',[113.862,22.586]],['流塘',[113.904,22.604]],['大浪南',[113.986,22.632]],['龙华中心',[114.018,22.654]],['坂田北',[114.068,22.650]],['吉华',[114.117,22.631]]]),
 ],
};

function candidatePositions(base:Corridor,count:number,lateral:number,straighten:number,stagger=false):Point[]{
 const {loop,points}=base;
 const guides=sampleAlignment(points,count,!!loop);
 return guides.map((p,i)=>{
  if(i===0||(!loop&&i===count-1))return p;
  const before=guides[i-1],after=guides[(i+1)%count];
  const [dx,dy]=local(after,before),length=Math.hypot(dx,dy)||1;
  const [ax,ay]=local(before,p),[bx,by]=local(after,p);
  const taper=loop?1:Math.min(1,i*.7,(count-1-i)*.7);
  const side=lateral*taper*(stagger&&i%3===0?.2:1);
  const nx=-dy/length,ny=dx/length;
  const guided=side;
  const preferred=offset(p,nx*guided+(ax+bx)*straighten,ny*guided+(ay+by)*straighten);
  let road=parallelRoad(p,preferred,[dx,dy]);
  // Road snapping near the shore can fall back to the original corridor.
  if(road===p&&Math.abs(lateral)>1000){
   for(const ratio of [.85,.7,.55,.4]){
    const near=offset(p,nx*guided*ratio,ny*guided*ratio);
    if(!stationBoundary(near)){road=parallelRoad(p,near,[dx,dy]);break;}
   }
  }
  return distance(road,before)>=420&&distance(road,after)>=420?road:p;
 });
}

function candidate(base:Corridor,id:'alternative'|'district',positions:Point[],walkRadius:number):Corridor{
 const end=base.stations.at(-1)!;
 const used=[base.stations[0],...(!base.loop&&end.name!==base.stations[0].name?[end]:[])];
 const stations=positions.map((position,i)=>{
  if(i===0)return used[0];
  if(i===positions.length-1&&!base.loop)return end;
  const st={id:id+'-'+i,name:namedStation(position,used),position};used.push(st);
  return st;
 });
 const rapid=id==='alternative';
 return {...base,id,label:rapid?'干道快线':'邻区接驳',description:rapid?'主干道浅埋与快跑':'街区接驳与换乘分流',
  points:base.loop?[...positions,positions[0]]:positions,stations,sections:undefined,express:rapid||base.express,
  engineering:rapid?'干道顺直 · 浅埋':'邻区接驳 · 地下',trackRate:rapid?(base.stations.length===3?.48:.59):.88,stationRate:rapid?.12:.2,walkRadius,
  speed:rapid?(base.express?1250:1100):base.express?835:620,dwell:rapid?.4:.65};
}

export function middleSeparation(a:Corridor,b:Corridor){
 const guides=sampleAlignment(a.points,25,Boolean(a.loop)).slice(5,20);
 return guides.reduce((sum,p)=>sum+Math.min(...b.points.slice(1).map((q,i)=>pointSegment(p,b.points[i],q).distance)),0)/guides.length;
}

const corridorCache=new WeakMap<HistoryRecord,WeakMap<SpatialContext,Corridor[]>>();
export function corridors(e:Episode,spatial?:SpatialContext):Corridor[]{
 const r=phaseRecord(e),cached=spatial&&corridorCache.get(r)?.get(spatial);
 if(cached)return cached;
 const base=referenceCorridor(e);
 if(base.stations.length<3||base.sections)return [base];
 const [fastSide,districtSide]=corridorOffsets[parseInt(lineKey(r))]||[370,-560];
 const count=base.stations.length;
 const min=Math.max(4,Math.ceil(count*.75)), max=Math.max(min,Math.floor(count*1.2));
 const guideLength=pathLength(base.points);
 const fastCount=Math.max(min,Math.min(max,Math.round(guideLength/1350)+(base.loop?0:1)));
 const districtCount=Math.max(min,Math.min(max,Math.round(guideLength/1140)+(base.loop?0:1)));
 const basePeople=spatial?corridorMetrics(base,spatial).people:0;
 const long=guideLength>=10000;
 const guides=long&&/^(5号线一期|6号线$|10号线$|11号线一期|14号线$)/.test(r.name)?longCorridorGuides[lineKey(r)]:undefined;
 function select(id:'alternative'|'district',side:number,preferredCount:number,other?:Corridor){
  const rapid=id==='alternative', target=rapid?.83:.94, low=rapid?.7:.75,high=rapid?.92:1.05;
  const walkRadius=rapid?(count===3?525:lineKey(r)==='6号线支线'?450:560):(count===3?580:600);
  if(long)side=Math.sign(side)*Math.max(1450,Math.min(3300,guideLength*.092));
  const authored=guides?.[rapid?1:2];
  const guideRoute=authored?{...base,points:[base.points[0],...authored.clues.map(([,p])=>p),base.points.at(-1)!]}:base;
  if(authored)side=Math.sign(side)*260;
  if(!long&&(!spatial||!basePeople))return candidate(base,id,candidatePositions(base,preferredCount,side,rapid?.23:.06),walkRadius);
  let best:Point[]|undefined,bestRadius=walkRadius,bestScore=Infinity;
  const counts=new Set([preferredCount,Math.max(min,Math.min(max,count)),min,max]);
  const offsets=authored?[0,1,-1,1.7]:long?[1,.85,1.18,1.36,.7,1.55]:[1,.68,1.35,.42,1.75,-.85,2.35,-1.65,3,-2.45,.18,0];
  const baseCost=(base.trackRate??.94)*guideLength/1000+count*.2;
  const baseMinutes=guideLength/(base.express?900:620)+Math.max(0,count-2)*.65;
  const trials=[...counts].flatMap(n=>offsets.flatMap(multiplier=>(long?[false]:[false,true]).map(stagger=>{
   const positions=candidatePositions(guideRoute,n,side*multiplier,rapid?.23:.06,stagger);
   const line=base.loop?[...positions,positions[0]]:positions;
   const separation=long?Math.min(...[base,...other?[other]:[]].flatMap(route=>{
    const trial={...base,points:line};
    return [middleSeparation(trial,route),middleSeparation(route,trial)];
   })):0;
   return {n,multiplier,stagger,positions,length:pathLength(line),separation};
  })));
  for(const radius of (long?[walkRadius,walkRadius+90,walkRadius+180,walkRadius+300,walkRadius-65]:[walkRadius,walkRadius-35,walkRadius-70,walkRadius+20])){
   for(const {n,multiplier,stagger,positions,length,separation} of trials){
     const spacing=length/(positions.length-(base.loop?0:1));
     const separationPenalty=long?Math.max(0,1050-separation)*.35+Math.max(0,1450-separation)*.003:0;
     const ratio=spatial&&basePeople?catchment(positions,spatial,radius).people/basePeople:target;
     const outside=Math.max(0,low-ratio,ratio-high);
     const crowded=positions.slice(1).filter((p,i)=>distance(p,positions[i])<450).length;
     const fastCost=(base.stations.length===3?.48:.59)*length/1000+n*.12;
     const fastMinutes=length/(base.express?1250:1100)+Math.max(0,n-2)*.4;
     const detour=rapid?(Math.max(0,fastCost/baseCost-.86)+Math.max(0,fastMinutes/baseMinutes-.95))*14:0;
     const valid=!outside&&(!rapid||(fastCost<baseCost*.9&&fastMinutes<baseMinutes));
     const score=separationPenalty+(valid?0:6)+detour+outside*45+Math.abs(ratio-target)*2+Math.max(0,890-spacing,spacing-1610)/750+
      crowded*.4+Math.abs(spacing-1250)/16000+Math.abs(1-multiplier)*.08+Number(stagger)*.035+
      Math.max(0,length/guideLength-1.12)*3;
     if(score<bestScore){best=positions;bestRadius=radius;bestScore=score;}
   }
   if(bestScore<6)break;
  }
  return candidate(base,id,best!,bestRadius);
 }
 const rapid=select('alternative',fastSide,fastCount);
 const options=[base,rapid,select('district',districtSide,districtCount,rapid)];
 const clues=options.map((route,i)=>(guides?.[i].clues??[])
  .filter(([,point])=>route.points.slice(1).some((p,j)=>pointSegment(point,route.points[j],p).distance<=1400))
  .map(([name])=>name));
 const names=options.map((route,i)=>[...new Set([...clues[i],...routeAreaNames(route)])]);
 const assigned=new Set<string>();
 options.forEach((route,i)=>{
  const candidates=names[i];
  const unique=candidates.filter(name=>names.every((other,j)=>i===j||!other.includes(name)));
  const ordered=[...new Set([...clues[i],...unique,...candidates,...route.stations.slice(1,-1).map(st=>st.name)])];
  const chosen=ordered.slice(0,3);
  if(!chosen.length)chosen.push(route.stations[0].name);
  let signature=[...chosen].sort().join('|');
  for(const name of ordered.slice(3)){
   if(!assigned.has(signature))break;
   chosen[chosen.length-1]=name;signature=[...chosen].sort().join('|');
  }
  if(assigned.has(signature)){
   const anchor=route.stations[Math.floor(route.stations.length/2)];
   const [east,north]=local(anchor.position,base.stations[0].position);
   const bearing=Math.abs(east)>Math.abs(north)?(east>0?'东':'西'):(north>0?'北':'南');
   chosen.push(anchor.name+' '+bearing+'段 '+(distance(anchor.position,base.stations[0].position)/1000).toFixed(1)+' km');
   signature=[...chosen].sort().join('|');
  }
  route.areas=chosen;
  assigned.add(signature);
 });
 if(spatial){
  let bySpatial=corridorCache.get(r);
  if(!bySpatial){bySpatial=new WeakMap();corridorCache.set(r,bySpatial);}
  bySpatial.set(spatial,options);
 }
 return options;
}

function routeAreaNames(c:Corridor):string[]{
 const stations=c.stations.length>4?c.stations.slice(1,-1):c.stations;
 const areas=[...new Set(stations.map(s=>areaAt(s.position).name))];
 const distinct=areas.length>=3?areas:[...new Set([...areas,...c.stations.map(s=>areaAt(s.position).name)])];
 if(distinct.length<3){
  for(const st of stations){
   const nearby=microPlaces().map(place=>({place,meters:distance(st.position,place.position)}))
    .filter(p=>p.meters<=730&&!distinct.includes(p.place.name)).sort((a,b)=>a.meters-b.meters);
   const name=nearby[0]?.place.name||roadCandidates(st.position)
    .map(r=>({name:r.name,meters:pointSegment(st.position,r.a,r.b).distance}))
    .filter(r=>r.name&&r.name!=='道路走廊'&&r.meters<=140&&!distinct.includes(r.name)).sort((a,b)=>a.meters-b.meters)[0]?.name;
   if(name)distinct.push(name);
   if(distinct.length>=3)break;
  }
 }
 return distinct;
}

export const corridorAreas=(c:Corridor)=>c.areas??routeAreaNames(c).slice(0,4);

export function blindOptions(e:Episode,spatial?:SpatialContext):Corridor[]{
 const seed=Array.from(e.id).reduce((n,c)=>Math.imul(n^c.charCodeAt(0),16777619)>>>0,2166136261);
 const choices=corridors(e,spatial);
 if(choices.length<3)return choices;
 const order=[[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]][seed%6];
 return order.map((i,index)=>({...choices[i],label:'方案'+'甲乙丙'[index],color:corridorColors[index]}));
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
