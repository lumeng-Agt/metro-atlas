import type {HistoryData,HistoryRecord,HistoryStation,Point,EngineeringData,BuildingBox,Evidence} from '../types';
import {distance,offset,pointSegment} from '../engine';

export const CUTOFF='2026-10-01';
export const lineKey=(r:Pick<HistoryRecord,'name'>)=>r.name.includes('6号线支线')?'6号线支线':r.name.match(/\d+号线/)?.[0]||r.name;
export const isOpen=(r:Pick<HistoryRecord,'status'>)=>['operated','opened_or_completed'].includes(r.status);
export const stationKey=(name:string)=>name.replace('皇岗（今福田口岸）','福田口岸');
export interface Episode {id:string;date:string;title:string;opening:string;outcome:string;source:string;sourceTitle:string;records:HistoryRecord[];focus:HistoryRecord[];kind:'opening'|'plan'|'context';representative:boolean;corridorPoints?:Point[]}
export interface JourneyLine {key:string;color:string;stations:HistoryStation[];points:Point[]}
export function episodeView(e:Episode,recordId:string|null){const record=e.records.find(r=>r.id===recordId);return record?{...e,focus:[record],corridorPoints:undefined}:e;}
export function chapters(h:HistoryData):Episode[]{
 const linesByStation=new Map<string,Set<string>>();
 for(const r of h.records)for(const st of r.stations){const lines=linesByStation.get(stationKey(st.name))||new Set<string>();lines.add(lineKey(r));linesByStation.set(stationKey(st.name),lines);}
 for(const [name,lines] of linesByStation)if(lines.size>1)registeredHubs.add(name);
 const episodes=h.events.filter(e=>e.date<=CUTOFF).map(e=>{
  const records=h.records.filter(r=>r.eventId===e.id);
  return {...e,records,focus:records,kind:records.some(isOpen)?'opening':records.length?'plan':'context',representative:records.some(isOpen)&&/^(2004|2011-06-28|2016|2022-10)/.test(e.date)} as Episode;
 });
 const covered=new Set(episodes.flatMap(e=>e.records.map(r=>r.id)));
 for(const r of h.records.filter(r=>r.date<=CUTOFF&&!covered.has(r.id)))episodes.push({id:r.eventId||r.id,date:r.date,title:r.title,opening:r.opening,outcome:r.outcome,source:r.source,sourceTitle:r.sourceTitle,records:[r],focus:[r],kind:isOpen(r)?'opening':'plan',representative:false});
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
// Date precision is retained: June 2011's openings never leak into the 2010 chapter.
export function networkAt(h:HistoryData,date:string,inclusive=true):JourneyLine[]{
 const records=h.records.filter(r=>isOpen(r)&&(inclusive?r.date<=date:r.date<date));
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
 nearby(p:Point,meters=600){const x=Math.floor(p[0]*200),y=Math.floor(p[1]*200),n=Math.ceil(meters/510),boxes:BuildingBox[]=[];for(let a=x-n;a<=x+n;a++)for(let b=y-n;b<=y+n;b++)for(const box of this.grid.get(a+':'+b)||[])if(distance(p,[(box[1]+box[3])/2,(box[2]+box[4])/2])<=meters)boxes.push(box);return boxes;}
 covered(points:Point[]){const boxes=new Map<string,BuildingBox>();for(const p of points)for(const b of this.nearby(p))boxes.set(b[0],b);return [...boxes.values()];}
}
export interface Corridor {id:'actual'|'alternative'|'draw';label:string;description:string;points:Point[];sections?:Point[][];stations:HistoryStation[];color:string;express:boolean;engineering?:string}
export function corridors(e:Episode):Corridor[]{
 const r=e.focus.find(r=>r.stations.length>0)!,stations=r.stations,points=e.corridorPoints||stations.map(s=>s.position),n=parseInt(lineKey(r));
 if(n===15&&points.length>2&&points[0]!==points.at(-1))points.push(points[0]);
 let alternative=[points[0],points.at(-1)!],description='直走端点之间，少绕行；也会错过中途的生活与就业片区。';
 if(n===1&&e.date<='2004-12-28'){
  if(e.date<'2002'){alternative=points.filter((_,i)=>i!==2);description='沿嘉宾路直取中轴，比较东门与老街的步行覆盖。';}
  else {alternative=points.slice(0,Math.max(2,points.length-2));description='止于侨城东，世界之窗与华侨城西部仍需地面接驳。';}
 }else if(n===15){alternative=[points[0],points[Math.floor(points.length/3)],points[Math.floor(points.length*2/3)],points[0]];description='收紧成前海核心小环，比较宝安与西乡沿线的接入机会。';}
 else if(n===2){alternative=[points[0],offset(points[Math.floor(points.length/2)],0,-2200),points.at(-1)!];description='贴近滨海走廊，比较景田与华强北的分流机会。';}
 else if(n===5){alternative=[points[0],[114.061,22.549],points.at(-1)!];description='穿过中心区，比较外环串联三关与跨线换乘的价值。';}
 else if(n===11&&points.length>5){alternative=points;description='沿原走廊加密中间停站，比较街区覆盖与机场快线速度。';}
 else if(n===14){alternative=[points[0],offset(points[Math.floor(points.length/2)],-2200,1800),points.at(-1)!];description='绕经旧镇逐站服务，比较东部远距离通勤的时间。';}
 if(points.length===2&&distance(points[0],points[1])<1200)alternative=[points[0],offset(points[0],400,340),points[1]];
 const alternativeStations=n===11&&points.length>5?stations.flatMap((st,i)=>i===stations.length-1?[st]:[st,{id:'trial-infill-'+i,name:'试演加站 '+(i+1),position:[(st.position[0]+stations[i+1].position[0])/2,(st.position[1]+stations[i+1].position[1])/2] as Point}]):alternative.map((p,i)=>({id:'alternative-'+i,name:i===0?stations[0].name:i===alternative.length-1?stations.at(-1)!.name:'试演中间站',position:p}));
 const sections=r.id==='sz-line10-east-build:0'?[[points[0],offset(points[0],1350,370)],[offset(points.at(-1)!,-1480,244),points.at(-1)!]] as Point[][]:undefined;
 return [{id:'actual',label:'当年定案',description:sections?'先建设深圳境内的两个独立区段，为未来跨界衔接留下接口。':n===11?'大站距快线，把机场、前海与福田放在一条快速通道上。':'沿具名站区串起客流，把线路接入当时的城市。',points,sections,stations,color:r.color,express:[11,14].includes(n),engineering:[3,6].includes(n)?'地下 / 高架':'地下为主'},
 {id:'alternative',label:'对比试演',description,points:alternative,stations:alternativeStations,color:'#c58450',express:false,engineering:'地下捷径'}];
}
export function corridorMetrics(c:Corridor,spatial:SpatialContext){
 const boxes=spatial.covered(c.stations.map(s=>s.position));
 const floorArea=boxes.reduce((n,b)=>n+Math.max(30,(b[3]-b[1])*102700*(b[4]-b[2])*111320)*Math.max(1,b[5]/3),0);
 const length=(c.sections||[c.points]).reduce((sum,points)=>sum+points.slice(1).reduce((n,p,i)=>n+distance(points[i],p),0),0);
 return {buildings:boxes.length,people:Math.round(floorArea/42),minutes:Math.round((length/(c.express?900:620)+Math.max(0,c.stations.length-2)*.65)*10)/10,length,method:length>26000?'地下为主 · 外围高架对比':'地下走廊 · 避让密集街区',boxes};
}
export const HUBS=['会展中心','车公庙','岗厦北','湖贝','红岭南','罗湖','老街','大剧院','世界之窗','福田口岸','深圳北站','布吉','前海湾','五和','大运'];
const registeredHubs=new Set(HUBS);
export function keyStation(e:Episode){const stations=e.focus.flatMap(r=>r.stations);const name=e.date.startsWith('2016-10')?'车公庙':e.date.startsWith('2025-12')?'湖贝':undefined;return stations.find(s=>s.name===name)||HUBS.map(name=>stations.find(s=>s.name===name)).find(Boolean)||stations.find(s=>registeredHubs.has(stationKey(s.name))||/口岸|机场|火车站|高铁/.test(s.name))||stations[Math.floor(stations.length/2)];}
export function stationAnchors(s:HistoryStation):{label:string;position:Point}[]{return [{label:'枢纽共站',position:s.position},{label:'街区另一侧',position:offset(s.position,310,180)}];}
export function transferMetrics(s:HistoryStation,position:Point){const meters=Math.round(distance(s.position,position)*1.25+(['湖贝','红岭南'].includes(s.name)?180:48));return {meters,seconds:Math.round(meters/1.2+(['湖贝','红岭南'].includes(s.name)?60:0)),entrance:offset(s.position,-120,160)};}
export function corridorHit(p:Point,c:Corridor,tolerance=350){return (c.sections||[c.points]).some(points=>points.slice(1).some((b,i)=>pointSegment(p,points[i],b).distance<tolerance));}
export interface ServiceState {queue:number;delivered:number;elapsed:number}
// A representative platform: arrivals and train capacity are conserved in people.
export function serviceStep(s:ServiceState,seconds:number,headway:number):ServiceState {
 const elapsed=s.elapsed+seconds,arrivals=seconds*9,departures=Math.floor(elapsed/headway)-Math.floor(s.elapsed/headway),boarded=Math.min(s.queue+arrivals,departures*900);
 return {queue:Math.max(0,s.queue+arrivals-boarded),delivered:s.delivered+boarded,elapsed};
}
