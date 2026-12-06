import {distance, local, offset, pointSegment, roadCandidates} from '../engine';
import type {BuildingBox, HistoryData, HistoryRecord, HistoryStation, Point} from '../types';
import {isBattle, isOpen, lineKey, networkAt, smoothTrack, stationKey, type Episode, type JourneyLine, type SpatialContext} from './model';

import {sitePoint,siteStoryById,stationStories,type SiteChoice,type SiteStory} from './stationSites';

export const CUTOFF='2026-10-01';

const peakHubs: Record<string, string[]> = {
 '2004-12-28':['会展中心','老街','罗湖'],
 '2007-06':['福田口岸','福民','会展中心'],
 '2009-09-28':['深大','高新园','世界之窗'],
 '2011-06-28':['老街','深圳北','布吉'],
 '2016-06-28':['车公庙','福田','后海'],
 '2016-10-28':['车公庙','福民','黄贝岭','布吉'],
 '2020-08-18':['深圳北','五和','福田口岸'],
 '2022-10-28':['岗厦北','大运','布吉'],
 '2022-12-28':['大运','龙城广场','双龙'],
 '2024-12-28':['深圳湾口岸','深大','后海'],
 '2025-12-28':['湖贝','红岭南','黄贝岭'],
 '2026-06-28':['李松蓢','上屋','深大'],
 [CUTOFF]:['深圳北','车公庙','岗厦北','五和'],
};
export type EpisodeArchetype = 'evolution_beat' | 'blind_corridor' | 'peak_challenge';
export function episodeArchetype(date: string, id: string, records: HistoryRecord[]): EpisodeArchetype {
 if (!id.startsWith('shenzhen-network-reconciliation') && records.some(r=>isOpen(r)&&r.stations.length>=3)) return 'blind_corridor';
 if (peakHubs[date] && (date !== CUTOFF || id.startsWith('shenzhen-network-reconciliation')) && records.some(isOpen)) return 'peak_challenge';
 if (records.every(r=>r.status==='corridor') || date === '1992-07' || date === '2000-05' || date === '2002-05' || /richu|response|review|study|transition|consultation-2022$|approved-scope|2035|shortturn|access-2015/.test(id)) return 'evolution_beat';
 return records.some(r => r.stations.length >= 3) ? 'blind_corridor' : 'evolution_beat';
}

export const isFinalNetwork = (e: Episode) => e.id.startsWith('shenzhen-network-reconciliation');
export const canMerge = (e: Episode) => !isFinalNetwork(e) && e.date <= CUTOFF && e.focus.some(r => e.records.some(record=>record.id===r.id) && isOpen(r) && r.date <= CUTOFF);
export const phaseRecord = (e: Episode) => e.focus.find(r => isOpen(r) && r.stations.length > 1 && (e.date!=='2022-11-28'||r.name.startsWith('12号线'))) || e.focus.find(r => r.stations.length) || e.focus[0];

export const hasPeak=(e:Episode)=>Boolean(peakHubs[e.date]&&(e.date!==CUTOFF||isFinalNetwork(e))&&e.records.some(isOpen))||(isBattle(e)&&canMerge({...e,focus:e.records}));

export function corridorRecords(e:Episode){
 if(isFinalNetwork(e)||e.date>CUTOFF)return [];
 const records=e.records.filter(r=>isOpen(r)&&r.stations.length>=3);
 const priority: Record<string,string[]> = {'2016-10-28':['7号线','9号线'],'2022-11-28':['12号线'],'2024-12-28':['13号线']};
 const preferred=priority[e.date]||[];
 const order=(r:HistoryRecord)=>preferred.includes(lineKey(r))?preferred.indexOf(lineKey(r)):preferred.length;
 return records.sort((a,b)=>order(a)-order(b));
}

export function corridorLabel(record:HistoryRecord){
 const labels:Record<string,string>={'6号线':'6号线光明','10号线':'10号线坂田','6号线支线':'6号线支线'};
 return labels[record.name]||lineKey(record);
}

export interface Rewrite {
 recordId: string;
 stations?: HistoryStation[];
 speed?: number;
 dwell?: number;
 station?: {name: string; position: Point};
 sites?: Record<string,SiteChoice>;
}
export type Overrides = Record<string, Rewrite>;

export function journeyNetwork(h: HistoryData, date: string, inclusive: boolean, overrides: Overrides = {}): JourneyLine[] {
 const baseline = networkAt(h, date, inclusive);
 if (!Object.keys(overrides).length) return baseline;
 const eligible = h.records.filter(r => overrides[r.id] && isOpen(r) && r.date <= CUTOFF && (inclusive ? r.date <= date : r.date < date) && !r.eventId.startsWith('shenzhen-network-reconciliation'));
 return baseline.map(line => {
  let stations = line.stations;
  for (const r of eligible.filter(r => lineKey(r) === line.key)) {
   const edit = overrides[r.id];
   if (edit.stations?.length) {
    const segment = new Set(r.stations.map(st => stationKey(st.name)));
    const first = stations.findIndex(st => segment.has(stationKey(st.name)));
    const last = stations.length - 1 - [...stations].reverse().findIndex(st => segment.has(stationKey(st.name)));
    if (first >= 0) {
     const forward = stationKey(stations[first].name) === stationKey(r.stations[0].name);
     const replacement = forward ? edit.stations : [...edit.stations].reverse();
     const between = stations.slice(first, last + 1).filter(st => !segment.has(stationKey(st.name)));
     stations = [...stations.slice(0, first), ...replacement, ...between, ...stations.slice(last + 1)];
    }
   }
   if (edit.station) {
    const {name,position} = edit.station;
    stations = stations.map(st => stationKey(st.name) === stationKey(name) ? {...st, position} : st);
   }
  }
  return stations === line.stations ? line : {...line, stations, points:smoothTrack(stations.map(st => st.position))};
 });
}

export function lineFormation(date:string,line:string,overrides:Overrides){
 if(line!=='3号线'||date<'2016')return undefined;
 const story=siteStoryById.get('caopu-buji')!;
 const choice=Object.values(overrides).find(edit=>edit.sites?.[story.id])?.sites?.[story.id];
 return choice?story.options?.[choice.option??1]?.formation:undefined;
}

export interface StationSite {
 story: SiteStory;
 station: HistoryStation;
 sceneStation: HistoryStation;
 record: HistoryRecord;
 connections: {name:string; position:Point; surface?:boolean; crossing?:number}[];
}
export function chapterSites(e:Episode,h:HistoryData,overrides:Overrides={}):StationSite[]{
 const stories=stationStories.filter(story=>story.date===e.date);
 if(!stories.length)return [];
 const network=journeyNetwork(h,e.date,true,overrides);
 return stories.flatMap(story=>{
  const record=e.records.find(r=>isOpen(r)&&lineKey(r)===story.record&&r.stations.some(st=>stationKey(st.name)===story.station));
  const archived=record?.stations.find(st=>stationKey(st.name)===story.station);
  if(!record||!archived)return [];
  const draftPosition=overrides[record.id]?.stations?.find(st=>stationKey(st.name)===story.station)?.position;
  const station=draftPosition?{...archived,position:draftPosition}:archived;
  const connections:StationSite['connections']=network.filter(l=>l.key!==story.record)
   .flatMap(l=>l.stations.filter(st=>stationKey(st.name)===story.station).map(st=>({
    name:l.key,position:st.position,surface:story.layout==='offset',crossing:surfaceDetour(story.station),
   })));
  if(story.id==='futian-port')connections.push({name:'福田口岸联检 / 落马洲',position:[114.06412,22.51763],surface:true,crossing:240});
  if(!connections.length)connections.push(...story.links.map(link=>({name:link.name,position:sitePoint(archived.position,link),surface:true})));
  return [{story,station,sceneStation:archived,record,connections}];
 });
}
export function stationSite(e:Episode,h:HistoryData,overrides:Overrides={}):StationSite|null{
 return chapterSites(e,h,overrides).find(site=>e.focus.some(r=>r.id===site.record.id))||null;
}
export function siteOutcome(site:StationSite,choice:SiteChoice,spatial:SpatialContext){
 const option=site.story.options?.[choice.option??1];
 const anchor=choice.position??site.station.position;
 const base=stationMetrics(site,anchor,spatial);
 const exits=option?.exits.map(link=>sitePoint(site.sceneStation.position,link))||[];
 const people=option?spatial.covered([anchor,...exits]).reduce((n,b)=>n+population(b),0):base.people;
 const initial=stationMetrics(site,site.station.position,spatial);
 return {people,meters:option?.meters??base.primary.meters,fund:option?.fund??Math.round((initial.cost-base.cost)*6)/10,
  exits,rideSeconds:option?.rideSeconds??0,accessMinutes:(option?.meters??base.primary.meters)/72};
}
export function reinforceLandmark(stations:HistoryStation[],site:StationSite):HistoryStation[]{
 if(stations.some(st=>stationKey(st.name)===site.story.station))return stations;
 const before=stations.slice(0,-1);
 const index=before.reduce((best,st,i)=>pointSegment(site.station.position,st.position,stations[i+1].position).distance<
  pointSegment(site.station.position,before[best].position,stations[best+1].position).distance?i:best,0);
 return [...stations.slice(0,index+1),site.station,...stations.slice(index+1)];
}

// Station coordinates can coincide in the archive even when riders must exit
// and re-enter. These pedestrian distances are the scenario's surface detours.
function surfaceDetour(name:string){
 return name==='红岭南'?245:name==='湖贝'?52:undefined;
}

const center = (b: BuildingBox): Point => [(b[1]+b[3])/2,(b[2]+b[4])/2];
const area = (b: BuildingBox) => Math.max(30,(b[3]-b[1])*102700*(b[4]-b[2])*111320)*Math.max(1,b[5]/3);
export const population = (b: BuildingBox) => area(b)/42;
export function constrainStation(origin: Point, p: Point): Point {
 const [x,y] = local(p,origin), d = Math.hypot(x,y);
 return d > 450 ? offset(origin,x*450/d,y*450/d) : p;
}
function streetAt(p: Point) {
 let distance = 240, angle = 0, name = '', position = p;
 for (const road of roadCandidates(p)) {
  const hit = pointSegment(p,road.a,road.b);
  if (hit.distance >= distance) continue;
  const [x,y] = local(road.b,road.a);
  ({distance,point:position} = hit);
  angle = Math.atan2(y,x);
  name = road.name;
 }
 return {distance,angle,name,position};
}
export function transferClass(meters: number) {
 return meters < 110 ? '站内十字/同台换乘' : meters <= 260 ? '付费区长通道步行' : '出闸地面绕行痛点';
}
export function transferMetrics(site: StationSite, position: Point) {
 const links = site.connections.map(link => {
  const direct = distance(position,link.position);
  const street = link.surface ? streetAt(position) : null;
  const walk = street && street.distance < 150 ? street.distance + distance(street.position,link.position) : direct;
  const meters = Math.round(walk + (link.crossing || 0));
  return {...link,meters,seconds:Math.round(meters/1.2),kind:transferClass(meters)};
 });
 return {links, primary:links.reduce((a,b) => a.meters > b.meters ? a : b)};
}
export function stationMetrics(site: StationSite, position: Point, spatial: SpatialContext) {
 const boxes = spatial.nearby(position,635);
 const street = streetAt(position), cos = Math.cos(street.angle), sin = Math.sin(street.angle);
 let people = 0, clearance = 0;
 const landmarks: {position:Point; weight:number}[] = [];
 for (const box of boxes) {
  const p = center(box), d = distance(position,p), residents = population(box);
  const weight = residents * Math.max(0,Math.min(1,(600-d)/85));
  people += weight;
  if (weight > 80) landmarks.push({position:p,weight});
  if (d > 145) continue;
  const [x,y] = local(p,position), half = distance([box[1],box[2]],[box[3],box[4]])/2;
  const along = Math.abs(x*cos+y*sin), cross = Math.abs(y*cos-x*sin);
  const impact = Math.max(0,1-along/(100+half))*Math.max(0,1-cross/(22+half));
  clearance += impact * Math.min(5,area(box)/5000);
 }
 const cost = +(.17*clearance + Math.max(0,street.distance-20)*.008).toFixed(1);
 return {people:Math.round(people), cost, street, landmarks:landmarks.sort((a,b)=>b.weight-a.weight).slice(0,5), ...transferMetrics(site,position)};
}
export function stationAnchors(site: StationSite, spatial: SpatialContext) {
 const p = site.station.position, road = streetAt(p), {angle} = road;
 const points = [road.position, ...[-1,1].flatMap(sign => [180,320].map(m => constrainStation(p,offset(road.position,sign*m*Math.cos(angle),sign*m*Math.sin(angle)))))];
 const ranked = points.slice(1).map(position => ({position,...stationMetrics(site,position,spatial)}));
 const commercial = ranked.sort((a,b)=>b.people-a.people)[0];
 const shallow = ranked.filter(a=>a!==commercial).sort((a,b)=>a.cost-b.cost||b.people-a.people)[0];
 return [{label:'路口核心共站位',position:points[0]},{label:'偏重毗邻商圈口',position:commercial.position},{label:'避让密集楼群浅埋位',position:shallow.position}];
}

export const ORGANIZATIONS = {
 local:{label:'全程站站停',speed:1,cycle:1,eligibleStride:1,capacity:1,energy:1},
 short:{label:'核心段小交路加密',speed:1,cycle:.68,eligibleStride:1,capacity:1.18,energy:.87},
 express:{label:'大站快车越行',speed:1.42,cycle:.72,eligibleStride:3,capacity:1.24,energy:1.18},
} as const;
export type Organization = keyof typeof ORGANIZATIONS;
export const PEAK_LIMIT=750;
export const STARTING_RESERVE=8.5;
export const TRAIN_COST=1.6;
export const RETROFIT_COST=1.8;

export interface TransferRisk {name:string;recordId:string;meters:number;line:string;connection:string;date:string}

export function transferRisks(history:HistoryData,edition:Episode,network:JourneyLine[],overrides:Overrides,retrofits:string[]){
 const known=new Set(retrofits);
 const refs=new Map<string,{key:string;position:Point}[]>();
 for(const line of network)for(const st of line.stations){
  const name=stationKey(st.name);
  const all=refs.get(name)||[];
  all.push({key:line.key,position:st.position});refs.set(name,all);
 }
 const risks=new Map<string,TransferRisk>();
 const register=(risk:TransferRisk,threshold=220)=>{
  if(risk.meters>threshold&&!known.has(risk.name)&&(risks.get(risk.name)?.meters||0)<risk.meters)risks.set(risk.name,risk);
 };
 for(const record of history.records){
  if(record.date>edition.date||!isOpen(record))continue;
  const edit=overrides[record.id]?.station;
  if(!edit)continue;
  const name=stationKey(edit.name),line=lineKey(record),positions=refs.get(name)||[];
  if(!positions.some(ref=>ref.key===line))continue;
  for(const ref of positions.filter(ref=>ref.key!==line)){
   const meters=Math.round(distance(edit.position,ref.position)+(surfaceDetour(name)||0));
   register({name,recordId:record.id,line,connection:ref.key,meters,date:record.date});
  }
 }
 for(const name of ['湖贝','红岭南']){
  const refsHere=refs.get(name)||[];
  const pairs=refsHere.flatMap((a,i)=>refsHere.slice(i+1).map(b=>({a,b,meters:Math.round(distance(a.position,b.position)+(surfaceDetour(name)||0))})));
  const worst=pairs.sort((a,b)=>b.meters-a.meters)[0];
  if(worst&&edition.date>='2025-12-28'){
   const record=history.records.find(r=>r.date==='2025-12-28'&&r.stations.some(st=>st.name===name));
   if(record&&!overrides[record.id]?.station)register({name,recordId:record.id,line:worst.a.key,connection:worst.b.key,meters:worst.meters,date:record.date});
  }
 }
 for(const record of history.records){
  if(!isOpen(record)||record.date>edition.date)continue;
  for(const [id,choice] of Object.entries(overrides[record.id]?.sites||{})){
   const story=siteStoryById.get(id);
   if(!story||story.date>edition.date)continue;
   const name=id==='caopu-buji'?'布吉':stationKey(story.station);
   const refsHere=refs.get(name)||[];
   const line=lineKey(record);
   if(!refsHere.some(ref=>ref.key===line))continue;
   const other=refsHere.find(ref=>ref.key!==line);
   const option=story.options?.[choice.option??1];
   if(!option&&!choice.position)continue;
   const scene=record.stations.find(st=>stationKey(st.name)===story.station);
   if(!scene)continue;
   const link=story.links[0];
   const meters=option?.meters??Math.round(distance(choice.position!,other?.position??sitePoint(scene.position,link))+(story.layout==='offset'?35:0));
   if(story.layout==='offset'&&other)risks.delete(name);
   register({name,recordId:record.id,line,connection:other?.key??link.name,meters,date:story.date},option?180:220);
  }
 }
 return [...risks.values()].filter(r=>!known.has(r.name)).sort((a,b)=>b.meters-a.meters);
}

export interface Bottleneck {name:string;position:Point;arrival:number;initial:number;capacity:number;travel:number;key:boolean;risk?:TransferRisk}
export interface PeakScenario {stations:Bottleneck[];goal:number;roundTrip:number;baseFleet:number;fleetCap:number}
export function peakScenario(e: Episode, lines: JourneyLine[], spatial: SpatialContext, availableBonus=0, risks:TransferRisk[]=[]): PeakScenario {
 const all=lines.flatMap(l=>l.stations.map(s=>({s,key:l.key})));
 const hubs=peakHubs[e.date]||phaseRecord(e).stations.slice(0,3).map(st=>stationKey(st.name));
 const featured=new Set(e.records.filter(isOpen).map(lineKey));
 const operating=all.filter(ref=>featured.has(ref.key));
 const candidates=hubs.map(name=>{
  if(all.some(ref=>stationKey(ref.s.name)===name||(name==='深圳北'&&ref.s.name==='深圳北站')))return name;
  const archived=e.records.flatMap(r=>r.stations).find(st=>stationKey(st.name)===name);
  if(!archived||!operating.length)return name;
  const nearest=operating.reduce((a,b)=>distance(a.s.position,archived.position)<distance(b.s.position,archived.position)?a:b);
  return stationKey(nearest.s.name);
 });
 const names=[...new Set([...candidates,...risks.slice(0,4).map(r=>r.name)])];
 const roundTrip=Math.max(2680,...(e.records.length?e.records:e.focus).filter(r=>r.stations.length>2&&r.stations.length<70).map(r=>r.stations.slice(1).reduce((sum,st,i)=>sum+distance(st.position,r.stations[i].position)/15+26,0)*2+180));
 const baseFleet=e.date==='2004-12-28'?22:Math.max(19,Math.round(roundTrip/145));
 const cycle=e.date==='2004-12-28'?3100:roundTrip;
 const stations=names.flatMap((name,i)=>{
  const refs=all.filter(v=>stationKey(v.s.name)===name||(name==='深圳北'&&v.s.name==='深圳北站'));
  if(!refs.length)return [];
  const {position}=refs[0].s,coverage=spatial.nearby(position).reduce((sum,b)=>sum+population(b),0);
  const risk=risks.find(r=>r.name===name);
  const pressure=risk?1.19+Math.min(.10,(risk.meters-220)/2800):1;
  const capacity=795+i*20;
  const arrival=capacity/(cycle/baseFleet)*(.995+Math.min(.09,coverage/2600000));
  return [{name,position,arrival:arrival*pressure,initial:Math.max(950,1550-i*100)+(risk?460:0),capacity,
   travel:88+Math.min(4,i)*26+(risk?Math.min(65,(risk.meters-180)/4):0),key:i<2,risk}];
 });
 return {stations,goal:stations.length*1820,roundTrip:cycle,baseFleet,fleetCap:baseFleet+availableBonus};
}
type Trip = {at:number; people:number; onTime:number};
export interface PeakProgress {elapsed:number;queues:number[];delivered:number;onTime:number;pending:Trip[];departure:number;passed:boolean;failed:boolean}
export const initialPeak = (scenario:PeakScenario):PeakProgress => ({elapsed:0,queues:scenario.stations.map(s=>s.initial),delivered:0,onTime:0,pending:[],departure:0,passed:false,failed:false});
export function peakCosts(scenario: PeakScenario, headway: number, mode: Organization) {
 const pattern=ORGANIZATIONS[mode],cycle=scenario.roundTrip*pattern.cycle;
 const requiredTrains=Math.ceil(cycle/headway),availableFleet=scenario.fleetCap;
 const actualHeadway=Math.max(headway,Math.ceil(cycle/availableFleet));
 const trains=Math.ceil(cycle/actualHeadway);
 return {requiredTrains,availableFleet,actualHeadway,trains,energy:Math.round(trains*95*pattern.energy)};
}
export function peakStep(p: PeakProgress, seconds: number, headway: number, mode: Organization, scenario: PeakScenario): PeakProgress {
 if(p.failed)return p;
 const pattern=ORGANIZATIONS[mode], budget=p.passed?seconds:Math.min(seconds,PEAK_LIMIT-p.elapsed);
 const {actualHeadway}=peakCosts(scenario,headway,mode);
 const elapsed=p.elapsed+budget, departure=p.departure+budget/actualHeadway, departures=Math.floor(departure)-Math.floor(p.departure);
 const trips=[...p.pending];
 const queues=scenario.stations.map((s,i)=>{
  const capacity=s.capacity*(mode==='express'&&!s.key?1.06:pattern.capacity);
  const waiting=p.queues[i]+s.arrival*budget, boarded=Math.min(waiting,departures*capacity);
  if(boarded){
   const travel=s.travel/(mode==='express'&&!s.key?1:pattern.speed);
   const late=Math.min(boarded,Math.max(0,waiting-s.arrival*Math.max(0,540-travel)));
   trips.push({people:boarded,onTime:boarded-late,at:elapsed+travel});
  }
  return waiting-boarded;
 });
 const delivered=p.delivered+trips.reduce((sum,t)=>sum+(t.at<=elapsed?t.people:0),0);
 const onTime=p.onTime+trips.reduce((sum,t)=>sum+(t.at<=elapsed?t.onTime:0),0);
 const passed=p.passed||(queues.every(q=>q<600)&&onTime>=scenario.goal);
 return {elapsed,queues,delivered,onTime,departure,pending:trips.filter(t=>t.at>elapsed),passed,failed:!passed&&elapsed>=PEAK_LIMIT};
}

export function evolutionDecision(e:Episode){
 const choices:Record<string,[string,string]>={
  '1992-07':['先论证口岸至中心区','先把研究铺到全市'],
  '2000-05':['向西接入福田中心区','先保留初期范围'],
  '2002-05':['继续西延至世界之窗','先保留上版终点'],
  '2013-04-17':['把加班车投在核心段','维持全程等间隔'],
  '2015-02-28':['把步行接入纳入站区设计','先保留地面接驳'],
  '2025-10-30':['用工作井分段始发','先腾出整段施工面'],
  '2026-01-06':['盾构贯通后继续系统联调','优先检查剩余土建区间'],
  '2026-09-22':['先留换乘接口','随下一版线网一并细化'],
 };
 return choices[e.date]||(e.kind==='opening'?['先接入现有线网','先核对新增服务片区']:e.kind==='plan'?['保留此版走廊','为相邻片区预留接入']:['锁定本次研究范围','延续上一轮研究范围']);
}
export const whitepapers = {
 '2004-12-28':'一期破局','2011-06-28':'大运成网','2016-10-28':'三期快线',
 '2022-12-28':'四期成网',[CUTOFF]:'全域收官',
} as Record<string,string>;
