import fs from 'node:fs';
import {afterEach,beforeAll,describe,expect,it,vi} from 'vitest';
import type {FeatureCollection,LineString} from 'geojson';
import type {EngineeringData,HistoryData,Point} from '../src/types';
import {offset,pathLength,setEngineering,setRoadCorridors,setStationWaters} from '../src/engine';
import {setPlaces} from '../src/places';
import {chapterMission} from '../src/historyJourney/chapterMissions';
import {commuterStory,commuterTrip} from '../src/historyJourney/commuterStories';
import {CUTOFF,corridorRecords,hasPeak,journeyNetwork,peakScenario,transferRisks,type Overrides} from '../src/historyJourney/decisions';
import {arrivalsBetween,compileDispatch,startDispatch,stepDispatch} from '../src/historyJourney/dispatch';
import {buildFuture,FUTURE_KEY,futureBlueprints,futureDraft,futureMetrics,futureNetwork,readFuture,startFuture} from '../src/historyJourney/future';
import {chapters,drawnCorridor,episodeView,SpatialContext,visibleChapters} from '../src/historyJourney/model';
import {probeStation} from '../src/historyJourney/sketch';

const json=(name:string)=>JSON.parse(fs.readFileSync('public/data/'+name+'.json','utf8'));
const history:HistoryData=json('history'),engineering:EngineeringData=json('engineering'),spatial=new SpatialContext(engineering);
const episodes=chapters(history),at=(date:string)=>episodes.find(e=>e.date===date)!;
const final=episodes.find(e=>e.id==='shenzhen-network-reconciliation-2026-10-01')!;
const eastRecord=at('2011-06-28').records.find(r=>r.name.startsWith('3号线'))!;
const formation=(option:number):Overrides=>({[eastRecord.id]:{recordId:eastRecord.id,sites:{'caopu-buji':{option}}}});
beforeAll(()=>{
 const roads:FeatureCollection<LineString>=json('roads'),geography:FeatureCollection=json('geography');
 setEngineering(engineering);setPlaces(history,geography);
 setRoadCorridors(roads.features.filter(f=>f.geometry.type==='LineString'&&['road_major','road_primary','road_secondary','road_trunk','road_motorway'].includes(f.properties?.kind)).map(f=>({name:f.properties?.name||'',points:f.geometry.coordinates as Point[]})));
 setStationWaters(geography.features.filter(f=>f.properties?.kind==='water_area').flatMap(f=>f.geometry.type==='Polygon'?[f.geometry.coordinates]:f.geometry.type==='MultiPolygon'?f.geometry.coordinates:[]) as Point[][][]);
});
afterEach(()=>vi.unstubAllGlobals());

describe('v2.4 large corridors and chapter writing',()=>{
 it('authors unique missions and a representative commuter for all 23 battles',()=>{
  const main=visibleChapters(episodes,'campaign').map(row=>row.episode);
  const missions=main.map(chapterMission);
  expect(new Set(missions).size).toBe(23);
  expect(missions.join(' ')).not.toMatch(/接起[^。]{1,20}与[^。]{1,20}，让沿途街区/);
  for(const e of main)expect(commuterStory(e),e.id).toBeDefined();
  expect(chapterMission(episodeView(at('2020-08-18'),corridorRecords(at('2020-08-18'))[1].id))).toContain('梅林关');
 });
});
describe('v2.4 dispatch and lived trips',()=>{
 function compilation(date:string,overrides:Overrides={},settings:Parameters<typeof compileDispatch>[3]={},orders:Record<string,number>={}){
  const e=at(date),network=journeyNetwork(history,e.date,true,overrides);
  return compileDispatch(peakScenario(e,network,spatial,0,transferRisks(history,e,network,overrides,[])),network,e,settings,{mode:'local',headway:180},orders,overrides);
 }
 it.each(['2016-10-28','2022-10-28'])('retains the 2011 formation and dispatches real 20%% capacity differences in %s',date=>{
  const a=compilation(date,formation(0)),b=compilation(date,formation(1));
  const trains=(p:typeof a)=>p.arrivals.filter(t=>t.line==='3号线');
  expect(a.lines.find(l=>l.key==='3号线')?.formation).toBe('6A');
  expect(b.lines.find(l=>l.key==='3号线')?.formation).toBe('6B');
  expect(trains(a).length).toBeGreaterThan(0);
  expect(trains(b)[0].capacity).toBeCloseTo(trains(a)[0].capacity*.8);
  expect(compilation('2011-06-28',formation(1)).lines.find(l=>l.key==='3号线')?.formation).toBeUndefined();
 });
 it.each([['2022-10-28','14号线','3号线','布吉'],['2020-08-18','10号线','4号线','福田口岸']])('redistributes actual demand in %s', (date,newer,older,hub)=>{
  const plain=compilation(date),i=plain.scenario.stations.findIndex(s=>s.name===hub);
  const fast=compilation(date,{}, {[newer]:{mode:'express',headway:60}});
  const accelerated=compilation(date,{}, {[newer]:{mode:'local',headway:60}},{[at(date).id+'|'+newer]:4});
  const pair=fast.relief.find(x=>x.from===newer&&x.to===older);
  expect(pair?.fraction).toBeGreaterThan(.1);
  expect(pair?.fraction).toBeLessThanOrEqual(.35);
  expect(arrivalsBetween(fast,i,20,180)).toBeLessThan(arrivalsBetween(plain,i,20,180));
  expect(accelerated.demand[i]).toBeLessThan(plain.demand[i]);
 });
 it('has distinct time-varying waveforms and affordable base tactics',()=>{
  const chapters=episodes.filter(e=>hasPeak(e)&&e.date!==CUTOFF);
  const waves=chapters.map(e=>compilation(e.date,formation(1)).wave);
  expect(new Set(waves.map(w=>w.label)).size).toBe(chapters.length);
  const p=compilation('2022-10-28'),i=p.wave.stations[0];
  expect(arrivalsBetween(p,i,p.wave.crest-10,p.wave.crest+10)).toBeGreaterThan(20*p.demand[i]);
  for(const episode of chapters){
   const network=journeyNetwork(history,episode.date,true,formation(1));
   const base=peakScenario(episode,network,spatial,0,transferRisks(history,episode,network,formation(1),[]));
   const plan=compileDispatch(base,network,episode,{}, {mode:'short',headway:60},{},formation(1));
   let progress=startDispatch(plan);
   while(!progress.passed&&!progress.failed)progress=stepDispatch(progress,1,plan);
   expect(progress.passed,episode.id+' '+progress.queues).toBe(true);
  }
 });
 it('computes corridor mileage, speed and actual engineering walk time',()=>{
  const e=at('2016-06-28'),r=e.records[0];
  const before=commuterTrip(history,e,spatial,{})!;
  const midpoint=r.stations[3].position;
  const c=drawnCorridor(e,[offset(midpoint,0,2100),offset(midpoint,-3000,2800),r.stations[7].position])!;
  const after=commuterTrip(history,e,spatial,{[r.id]:{recordId:r.id,stations:c.stations,speed:620}})!;
  expect(after.minutes).not.toBe(before.minutes);
  expect(after.endpoints).toEqual(before.endpoints);
  const e2=at('2011-06-28');
  const edit=(option:number)=>({[eastRecord.id]:{recordId:eastRecord.id,sites:{laojie:{option}}}});
  expect(commuterTrip(history,e2,spatial,edit(0))!.minutes).toBeGreaterThan(commuterTrip(history,e2,spatial,edit(1))!.minutes);
 });
});
describe('v2.4 future commissioning',()=>{
 it('rejects route duplication and unpaid plans without mutating the saved network',()=>{
  const base=startFuture({},0),network=futureNetwork(history,base);
  const draft=futureDraft(network);
  const duplicate={...draft,key:'1',stations:network[0].stations.slice(0,2)};
  expect(buildFuture(base,duplicate,history,spatial)).toHaveProperty('error');
  expect(buildFuture(base,{...duplicate,key:'跨湾快线'},history,spatial)).toHaveProperty('error');
  expect(base.lines).toHaveLength(0);
 });
});
