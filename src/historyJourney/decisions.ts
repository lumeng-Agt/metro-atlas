import {distance, local, offset, pointSegment, roadCandidates} from '../engine';
import type {BuildingBox, HistoryData, HistoryRecord, HistoryStation, Point} from '../types';
import {isOpen, lineKey, networkAt, smoothTrack, stationKey, type Episode, type JourneyLine, type SpatialContext} from './model';

export const CUTOFF='2026-10-01';

const peakHubs: Record<string, string[]> = {
 '2004-12-28':['会展中心','老街','罗湖'],
 '2007-06':['福田口岸','福民','会展中心'],
 '2009-09-28':['深大','高新园','世界之窗'],
 '2011-06-28':['老街','深圳北','布吉'],
 '2016-06-28':['车公庙','福田','后海'],
 '2016-10-28':['车公庙','福民','黄贝岭'],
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
 if (peakHubs[date] && (date !== CUTOFF || id.startsWith('shenzhen-network-reconciliation')) && records.some(isOpen)) return 'peak_challenge';
 if (date === '1992-07' || date === '2000-05' || date === '2002-05' || /richu|response|review|study|transition|consultation-2022$|approved-scope|2035|shortturn|access-2015/.test(id)) return 'evolution_beat';
 return records.some(r => r.stations.length >= 3) ? 'blind_corridor' : 'evolution_beat';
}

export const isFinalNetwork = (e: Episode) => e.id.startsWith('shenzhen-network-reconciliation');
export const canMerge = (e: Episode) => !isFinalNetwork(e) && e.date <= CUTOFF && e.focus.some(r => e.records.some(record=>record.id===r.id) && isOpen(r) && r.date <= CUTOFF);
export const phaseRecord = (e: Episode) => e.focus.find(r => isOpen(r) && r.stations.length > 1) || e.focus.find(r => r.stations.length) || e.focus[0];

export interface Rewrite {
 recordId: string;
 stations?: HistoryStation[];
 station?: {name: string; position: Point};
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

const streetHubs: Record<string, string[]> = {
 '2004-12-28':['会展中心'], '2007-06':['福田口岸','皇岗（今福田口岸）'],
 '2016-06-28':['车公庙'], '2016-10-28':['车公庙'],
 '2022-10-28':['岗厦北'], '2025-12-28':['湖贝','红岭南'],
};
export interface StationSite {
 station: HistoryStation;
 record: HistoryRecord;
 connections: {name:string; position:Point; surface?:boolean; crossing?:number}[];
}
export function stationSite(e: Episode, h: HistoryData, overrides: Overrides = {}): StationSite | null {
 const names = streetHubs[e.date] || [];
 for (const name of names) {
  const record = e.focus.find(r => isOpen(r) && r.stations.some(st => st.name === name));
  const station = record?.stations.find(st => st.name === name);
  if (!record || !station) continue;
  const connections: StationSite['connections'] = journeyNetwork(h, e.date, true, overrides)
   .filter(l => l.key !== lineKey(record))
   .flatMap(l => l.stations.filter(st => stationKey(st.name) === stationKey(name)).map(st => ({
    name:l.key, position:st.position, surface:name === '湖贝' || name === '红岭南', crossing:name==='红岭南'?150:undefined,
   })));
  if (stationKey(name) === '福田口岸') connections.push({name:'福田口岸联检 / 落马洲',position:[114.06412,22.51763],surface:true,crossing:240});
  if (connections.length) return {station,record,connections};
 }
 return null;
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
 local:{label:'全程站站停',speed:1, cycle:1, eligibleStride:1, capacity:1, energy:1},
 short:{label:'高峰核心段小交路加密',speed:1,cycle:.68,eligibleStride:1,capacity:1.55,energy:.87},
 express:{label:'大站快车越行提速',speed:1.42,cycle:.72,eligibleStride:3,capacity:1.22,energy:1.18},
} as const;
export type Organization = keyof typeof ORGANIZATIONS;
export interface Bottleneck {name:string;position:Point;arrival:number;initial:number;capacity:number;travel:number;key:boolean}
export interface PeakScenario {stations:Bottleneck[];goal:number;roundTrip:number}
export function peakScenario(e: Episode, lines: JourneyLine[], spatial: SpatialContext): PeakScenario {
 const all = lines.flatMap(l=>l.stations.map(s=>({s,key:l.key})));
 const stations = (peakHubs[e.date] || []).flatMap((name,i) => {
  const refs = all.filter(v=>stationKey(v.s.name)===name || (name==='深圳北'&&v.s.name==='深圳北站'));
  if (!refs.length) return [];
  const {position} = refs[0].s, coverage = spatial.nearby(position).reduce((sum,b)=>sum+population(b),0);
  const access = refs.slice(1).reduce((sum,r)=>sum+Math.min(1,distance(position,r.s.position)/450),0);
  return [{name,position,arrival:4.5+Math.min(2,coverage/33000)+access*.5,initial:1700-i*190,capacity:780+i*25,travel:92+i*40+access*18,key:i<2}];
 });
 return {stations,goal:stations.length*1950,roundTrip:Math.max(1900,...e.focus.filter(r=>r.stations.length<70).map(r=>r.stations.slice(1).reduce((sum,st,i)=>sum+distance(st.position,r.stations[i].position)/13+30,0)*2))};
}
type Trip = {at:number; people:number; onTime:number};
export interface PeakProgress {elapsed:number;queues:number[];delivered:number;onTime:number;pending:Trip[];departure:number;passed:boolean}
export const initialPeak = (scenario:PeakScenario):PeakProgress => ({elapsed:0,queues:scenario.stations.map(s=>s.initial),delivered:0,onTime:0,pending:[],departure:0,passed:false});
export function peakStep(p: PeakProgress, seconds: number, headway: number, mode: Organization, scenario: PeakScenario): PeakProgress {
 const pattern = ORGANIZATIONS[mode], elapsed = p.elapsed+seconds;
 const departure = p.departure+seconds/headway, departures = Math.floor(departure)-Math.floor(p.departure);
 const trips = [...p.pending];
 const queues = scenario.stations.map((s,i)=>{
  const capacity = s.capacity * (mode==='express' && !s.key ? .68 : pattern.capacity);
  const waiting = p.queues[i]+s.arrival*seconds;
  const boarded = Math.min(waiting,departures*capacity);
  if (boarded) {
   const travel=s.travel/(mode==='express' && !s.key ? 1 : pattern.speed);
   const late=Math.min(boarded,Math.max(0,waiting-s.arrival*Math.max(0,540-travel)));
   trips.push({people:boarded,onTime:boarded-late,at:elapsed+travel});
  }
  return waiting-boarded;
 });
 const delivered = p.delivered + trips.reduce((sum,t)=>sum+(t.at<=elapsed?t.people:0),0);
 const onTime=p.onTime+trips.reduce((sum,t)=>sum+(t.at<=elapsed?t.onTime:0),0);
 return {elapsed,queues,delivered,onTime,departure,pending:trips.filter(t=>t.at>elapsed),passed:p.passed || (queues.every(q=>q<600) && onTime>=scenario.goal)};
}
export function peakCosts(scenario: PeakScenario, headway: number, mode: Organization) {
 const pattern = ORGANIZATIONS[mode], trains = Math.ceil(scenario.roundTrip*pattern.cycle/headway);
 return {trains,energy:Math.round(trains*95*pattern.energy)};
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
