import fs from 'node:fs';
import {beforeAll,describe,expect,it,vi} from 'vitest';
import type {EngineeringData,HistoryData,Point} from '../src/types';
import {distance,offset,setRoadCorridors} from '../src/engine';
import {blindOptions,chapters,corridorMetrics,corridorVerdict,corridors,episodeView,networkAt,SpatialContext} from '../src/historyJourney/model';
import {canMerge,constrainStation,hasPeak,initialPeak,journeyNetwork,peakCosts,peakScenario,peakStep,stationAnchors,stationMetrics,stationSite,transferClass,whitepapers} from '../src/historyJourney/decisions';
import {hasNearbyStationName,indexStationNames} from '../src/labelCollision';
import {configureJourney,liveOverrides,readJourney,useJourney} from '../src/historyJourney/state';

const history=JSON.parse(fs.readFileSync('public/data/history.json','utf8')) as HistoryData;
const engineering=JSON.parse(fs.readFileSync('public/data/engineering.json','utf8')) as EngineeringData;
const spatial=new SpatialContext(engineering), episodes=chapters(history);
const byDate=(date:string)=>episodes.find(e=>e.date===date)!;

beforeAll(()=>{
 const roads=JSON.parse(fs.readFileSync('public/data/roads.json','utf8')).features as {properties:{kind:string;name:string};geometry:{type:string;coordinates:Point[]}}[];
 setRoadCorridors(roads.filter(p=>p.geometry.type==='LineString'&&['road_primary','road_major','road_secondary','road_trunk','road_motorway'].includes(p.properties.kind)).map(p=>({name:p.properties.name,points:p.geometry.coordinates})));
});

describe('v2.1 episode archetypes',()=>{
 it('keeps the early revision beats brief and assigns every requested operating milestone a peak scenario',()=>{
  for(const date of ['1992-07','2000-05','2002-05','2026-01-06'])expect(byDate(date).archetype).toBe('evolution_beat');
  for(const date of ['2004-12-28','2007-06','2009-09-28','2011-06-28','2016-10-28','2020-08-18','2022-10-28','2024-12-28','2025-12-28','2026-10-01']){
   const e=byDate(date);
   expect(hasPeak(e),date).toBe(true);
   expect(peakScenario(e,networkAt(history,date),spatial).stations.length,date).toBeGreaterThanOrEqual(2);
  }
  expect(Object.keys(whitepapers)).toHaveLength(5);
 });
 it('offers three anonymous routes in a repeatable order and reveals cost, time, demand and rating',()=>{
  const e=byDate('1998-05');
  expect(e.archetype).toBe('blind_corridor');
  const candidates=blindOptions(e);
  expect(candidates.map(c=>c.label)).toEqual(['方案甲','方案乙','方案丙']);
  expect(candidates).toEqual(blindOptions(e));
  expect(new Set(episodes.filter(e=>e.archetype==='blind_corridor').map(e=>blindOptions(e).findIndex(c=>c.id==='actual'))).size).toBe(3);
  const [actual,shortcut,side]=corridors(e), a=corridorMetrics(actual,spatial), b=corridorMetrics(shortcut,spatial), c=corridorMetrics(side,spatial);
  expect(new Set([JSON.stringify(actual.points),JSON.stringify(shortcut.points),JSON.stringify(side.points)]).size).toBe(3);
  expect(b.cost).toBeLessThan(a.cost);
  expect(c.people).not.toBe(a.people);
  expect(corridorVerdict(a,a,true).grade).toBe('S');
  const verdict=corridorVerdict(b,a,false);
  expect(verdict.grade).toMatch(/^[AB]$/);
  expect(verdict.summary).toMatch(/人.*分钟.*亿/);
 });
});

describe('v2.1 station and representative service simulation',()=>{
 it('uses local station geometry, building footprints and main roads across multiple hub blocks',()=>{
  const sites=['2004-12-28','2007-06','2016-10-28','2025-12-28'].map(date=>stationSite(byDate(date),history)!);
  const late=byDate('2025-12-28');
  sites.push(stationSite(episodeView(late,late.records.find(r=>r.name.includes('红岭南'))!.id),history)!);
  expect(sites.map(s=>s.station.name)).toEqual(['会展中心','皇岗（今福田口岸）','车公庙','湖贝','红岭南']);
  expect(distance(sites[3].connections[0].position,sites[3].station.position)).toBeGreaterThan(180);
  expect(stationSite(byDate('2009-09-28'),history)).toBeNull();
  for(const site of sites){
   const start=site.station.position,anchors=stationAnchors(site,spatial);
   expect(new Set(anchors.map(a=>JSON.stringify(a.position))).size).toBe(3);
   expect(distance(start,constrainStation(start,offset(start,1000,600)))).toBeCloseTo(450,0);
   const readings=Array.from({length:21},(_,i)=>stationMetrics(site,offset(start,(i-10)*25,(i-10)*17),spatial));
   expect(new Set(readings.map(r=>r.people)).size).toBeGreaterThan(10);
   expect(new Set(readings.map(r=>r.primary.meters)).size).toBeGreaterThan(8);
   expect(readings.some(r=>r.cost>=.6)).toBe(true);
   expect(new Set(readings.map(r=>r.cost)).size).toBeGreaterThan(2);
  }
  expect([109,110,260,261].map(transferClass)).toEqual(['站内十字/同台换乘','付费区长通道步行','付费区长通道步行','出闸地面绕行痛点']);
 });
 it('combines mode and headway, conserves riders and counts only punctual trips toward the goal',()=>{
  const e=byDate('2022-10-28'),scenario=peakScenario(e,networkAt(history,e.date),spatial);
  const run=(headway:number,mode:'local'|'short'|'express',steps=75)=>{
   let value=initialPeak(scenario);
   for(let i=0;i<steps;i++)value=peakStep(value,10,headway,mode,scenario);
   return value;
  };
  const sparse=run(300,'local'),dense=run(90,'local'),short=run(90,'short'),express=run(90,'express');
  expect(Math.max(...dense.queues)).toBeLessThan(Math.max(...sparse.queues));
  expect(short.delivered).toBeGreaterThan(dense.delivered);
  expect(run(90,'express',35).onTime).toBeGreaterThan(run(90,'local',35).onTime);
  expect(run(60,'short').passed).toBe(true);
  expect(sparse.passed).toBe(false);
  expect(express.delivered).toBeGreaterThanOrEqual(express.onTime);
  expect(dense.delivered+dense.queues.reduce((a,b)=>a+b,0)+dense.pending.reduce((n,t)=>n+t.people,0)).toBeCloseTo(scenario.stations.reduce((n,b)=>n+b.initial+b.arrival*dense.elapsed,0));
  expect(peakCosts(scenario,60,'short').trains).toBeGreaterThan(peakCosts(scenario,300,'short').trains);
 });
});

describe('v2.1 parallel continuity and map text',()=>{
 it('persists only opened phases and restores pure history without discarding rewrites',()=>{
  const storage=new Map<string,string>();
  vi.stubGlobal('localStorage',{getItem:(k:string)=>storage.get(k)||null,setItem:(k:string,v:string)=>storage.set(k,v)});
  try{
   configureJourney(history,spatial);
   const state=useJourney.getState(),e=byDate('2004-12-28'),index=episodes.indexOf(e),site=stationSite(e,history)!;
   state.jump(index); state.set({choice:'actual'}); state.confirm(); state.fastForward();
   const anchor=offset(site.station.position,125,85);
   state.set({anchor}); state.confirm(); state.merge(true);
   state.next();
   const s=useJourney.getState(),save=readJourney(s.episodes)!;
   expect(save.overrides[site.record.id].station?.position).toEqual(anchor);
   state.begin(true);
   const current=useJourney.getState(),date=current.episodes[current.index].date;
   const network=journeyNetwork(history,date,false,liveOverrides(current));
   expect(network.find(l=>l.key==='1号线')?.stations.find(st=>st.name==='会展中心')?.position).toEqual(anchor);
   expect(network.find(l=>l.key==='4号线')?.stations.find(st=>st.name==='会展中心')?.position).toEqual(site.connections[0].position);
   current.set({historicalOnly:true});
   const historic=useJourney.getState();
   expect(journeyNetwork(history,date,false,liveOverrides(historic))).toEqual(networkAt(history,date,false));
   expect(Object.keys(historic.overrides)).toHaveLength(1);
   const unopened=episodes.find(e=>e.id==='sz-line15-build')!;
   expect(canMerge(unopened)).toBe(false);
   state.jump(episodes.indexOf(unopened));state.set({choice:'district'});state.confirm();state.merge(true);
   expect(Object.keys(useJourney.getState().overrides)).toHaveLength(1);
   const final=journeyNetwork(history,'2026-10-01',true,useJourney.getState().overrides);
   expect(final).toHaveLength(17);
   expect(final.some(l=>/^(15|17|19|22|25|27|29|32)号线$/.test(l.key))).toBe(false);
   expect(networkAt(history,'2027-12-31')).toEqual(networkAt(history,'2026-10-01'));
  }finally{vi.unstubAllGlobals();}
 });
 it('also replaces the running corridor geometry while preserving the cutoff extension',()=>{
  const e=byDate('1998-05'),r=byDate('2004-12-28').records[0],base=networkAt(history,'2026-10-01').find(l=>l.key==='1号线')!;
  const future=corridors(e)[1].stations,mid={name:'我的商圈站',id:'trial',position:offset(r.stations[4].position,170,110)};
  const rewrite={recordId:r.id,stations:[r.stations[0],mid,r.stations.at(-1)!]};
  expect(journeyNetwork(history,'1998-05',true,{[r.id]:rewrite})).toHaveLength(0);
  const result=journeyNetwork(history,'2026-10-01',true,{[r.id]:rewrite,[e.records[0].id]:{recordId:e.records[0].id,stations:future}}).find(l=>l.key==='1号线')!;
  expect(result.stations).toContainEqual(mid);
  expect(result.stations.some(s=>s.name==='机场东')).toBe(true);
  expect(result.points).not.toEqual(base.points);
 });
 it('suppresses only nearby, same-name base labels',()=>{
  const p:Point=[114.1,22.55],index=indexStationNames([{name:'湖贝',position:p},{name:'湖贝',position:offset(p,800,0)}]);
  expect(hasNearbyStationName(index,'湖贝',offset(p,279,0))).toBe(true);
  expect(hasNearbyStationName(index,'湖贝',offset(p,281,0))).toBe(false);
  expect(hasNearbyStationName(index,'湖贝',offset(p,740,0))).toBe(true);
  expect(hasNearbyStationName(index,'红岭南',p)).toBe(false);
 });
});
