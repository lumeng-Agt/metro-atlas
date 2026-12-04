import type {HistoryData,HistoryRecord,HistoryStation,Point,EngineeringData,BuildingBox,Evidence} from '../types';
import {distance,offset,pointSegment,local} from '../engine';
import {CUTOFF,episodeArchetype,phaseRecord,population,type EpisodeArchetype} from './decisions';
export {CUTOFF,stationAnchors,transferMetrics,type EpisodeArchetype} from './decisions';

export const lineKey=(r:Pick<HistoryRecord,'name'>)=>r.name.includes('6号线支线')?'6号线支线':r.name.match(/\d+号线/)?.[0]||r.name;
export const isOpen=(r:Pick<HistoryRecord,'status'>)=>['operated','opened_or_completed'].includes(r.status);
export const stationKey=(name:string)=>name.replace('皇岗（今福田口岸）','福田口岸');
export interface Episode {id:string;date:string;title:string;opening:string;outcome:string;source:string;sourceTitle:string;records:HistoryRecord[];focus:HistoryRecord[];kind:'opening'|'plan'|'context';archetype:EpisodeArchetype;corridorPoints?:Point[]}
export interface JourneyLine {key:string;color:string;stations:HistoryStation[];points:Point[]}
export function episodeView(e:Episode,recordId:string|null){const record=e.records.find(r=>r.id===recordId);return record?{...e,focus:[record],corridorPoints:undefined}:e;}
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
 nearby(p:Point,meters=600){const x=Math.floor(p[0]*200),y=Math.floor(p[1]*200),n=Math.ceil(meters/510),boxes:BuildingBox[]=[];for(let a=x-n;a<=x+n;a++)for(let b=y-n;b<=y+n;b++)for(const box of this.grid.get(a+':'+b)||[])if(distance(p,[(box[1]+box[3])/2,(box[2]+box[4])/2])<=meters)boxes.push(box);return boxes;}
 covered(points:Point[]){const boxes=new Map<string,BuildingBox>();for(const p of points)for(const b of this.nearby(p))boxes.set(b[0],b);return [...boxes.values()];}
}
export interface Corridor {id:'actual'|'alternative'|'district'|'draw';label:string;description:string;points:Point[];sections?:Point[][];stations:HistoryStation[];color:string;express:boolean;engineering?:string;costBasis?:number}
export function corridors(e:Episode):Corridor[]{
 const r=phaseRecord(e),stations=r.stations,points=[...(e.corridorPoints||stations.map(s=>s.position))],n=parseInt(lineKey(r));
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
 const pivot=points[Math.floor(points.length/2)], [dx,dy]=local(points.at(-1)!,points[0]);
 const side=Math.min(1800,Math.max(420,Math.hypot(dx,dy)*.18)), direction=Math.atan2(dy,dx)+Math.PI/2;
 const districtPoint=offset(pivot,side*Math.cos(direction),side*Math.sin(direction));
 const district=[points[0],districtPoint,points.at(-1)!];
 const trialStation=(p:Point,i:number,length:number,id:string):HistoryStation=>i===0?{...stations[0],position:p}:i===length-1?{...stations.at(-1)!,position:p}:{id:id+'-'+i,name:id==='district'?'邻侧片区站':'捷径中间站',position:p};
 // Reference unit costs in 亿元/km, rounded from the original Phase I feasibility
 // report and the Phase III / Phase V published project totals.
 const costBasis=referenceRate(e.date);
 const actual:Corridor={id:'actual',label:'当年定案',description:'串联档案所载的站区和换乘节点。',points,sections,stations,color:r.color,costBasis,express:[11,13,14].includes(n),engineering:[3,6].includes(n)?'地下 / 高架':'地下为主'};
 const shortcut=sections?sections.map(segment=>[segment[0],offset(segment[0],...local(segment[1],segment[0]).map(x=>x*.8) as [number,number])]):undefined;
 const sideSections=sections?.map(segment=>[segment[0],offset(segment[1],-180,190)]);
 const lowPoints=e.archetype==='blind_corridor'&&n!==15?[points[0],points.at(-1)!]:alternative;
 return [actual,
  {id:'alternative',label:'捷径走廊',description,points:lowPoints,sections:shortcut,stations:lowPoints===alternative?alternativeStations:lowPoints.map((p,i)=>trialStation(p,i,lowPoints.length,'shortcut')),color:'#b67c43',costBasis,express:false,engineering:'少站浅埋'},
  {id:'district',label:'邻侧片区走廊',description:'向一侧街区挪动中间站，比较新覆盖、施工方式与绕行代价。',points:district,sections:sideSections,stations:district.map((p,i)=>trialStation(p,i,district.length,'district')),color:'#79699b',costBasis,express:false,engineering:'外围高架 / 地下接入'},
 ];
}
export function blindOptions(e:Episode):Corridor[]{
 const seed=Array.from(e.id).reduce((n,c)=>Math.imul(n^c.charCodeAt(0),16777619)>>>0,2166136261);
 const choices=corridors(e);
 const order=[[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]][seed%6];
 return order.map((i,index)=>({...choices[i],label:'方案'+'甲乙丙'[index],color:'#337a67'}));
}
export function drawnCorridor(e:Episode,draw:Point[]):Corridor|null {
 if(draw.length<2)return null;
 const base=corridors(e)[0], first=base.stations[0], last=base.stations.at(-1)!;
 const reverse=distance(draw[0],first.position)+distance(draw.at(-1)!,last.position)>distance(draw[0],last.position)+distance(draw.at(-1)!,first.position);
 const points=reverse?[...draw].reverse():[...draw];
 const trial=points.map((p,i)=>({id:'draw-'+i,name:'试画站 '+(i+1),position:p}));
 if(isOpen(phaseRecord(e))){
  if(distance(first.position,points[0])<25){trial[0]=first;points[0]=first.position;}else{trial.unshift(first);points.unshift(first.position);}
  if(distance(last.position,points.at(-1)!)<25){trial[trial.length-1]=last;points[points.length-1]=last.position;}else if(first.name!==last.name){trial.push(last);points.push(last.position);}
 }
 return {id:'draw',label:'亲手试画',description:'按你的落点铺设走廊。',color:'#79699b',points,stations:trial,costBasis:base.costBasis,express:false,engineering:'地下为主'};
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
export function corridorMetrics(c:Corridor,spatial:SpatialContext){
 const boxes=spatial.covered(c.stations.map(s=>s.position));
 const people=boxes.reduce((n,b)=>n+population(b),0);
 const length=(c.sections||[c.points]).reduce((sum,points)=>sum+points.slice(1).reduce((n,p,i)=>n+distance(points[i],p),0),0);
 const unit=c.costBasis??10.5, trackRate=c.engineering?.includes('高架') ? .62 : c.engineering?.includes('浅埋') ? .68 : .91;
 const cost=+(length/1000*unit*trackRate+c.stations.length*unit*.2).toFixed(1);
 return {cost,buildings:boxes.length,people:Math.round(people),minutes:Math.round((length/(c.express?900:620)+Math.max(0,c.stations.length-2)*.65)*10)/10,length,method:length>26000?'地下为主 · 外围高架对比':'地下走廊 · 避让密集街区',boxes};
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
