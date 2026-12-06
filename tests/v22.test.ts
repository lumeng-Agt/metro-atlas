import fs from 'node:fs';
import {beforeAll,describe,expect,it,vi} from 'vitest';
import type {FeatureCollection,LineString} from 'geojson';
import type {EngineeringData,HistoryData,Point} from '../src/types';
import {distance,offset,pathLength,setEngineering,setRoadCorridors,setStationWaters,snapRoad} from '../src/engine';
import {setPlaces} from '../src/places';
import {chapterPrelude,chapters,corridorMetrics,drawnCorridor,episodeView,networkAt,SpatialContext,uniqueStations,visibleChapters} from '../src/historyJourney/model';
import {hasPeak,initialPeak,journeyNetwork,peakCosts,peakScenario,peakStep,PEAK_LIMIT,transferRisks,type Organization} from '../src/historyJourney/decisions';
import {sketchPreview} from '../src/historyJourney/sketch';

const load=(name:string)=>JSON.parse(fs.readFileSync('public/data/'+name+'.json','utf8'));
const history:HistoryData=load('history'),engineering:EngineeringData=load('engineering');
const spatial=new SpatialContext(engineering),episodes=chapters(history);
const at=(date:string)=>episodes.find(e=>e.date===date)!;
const cutoff='2026-10-01';
beforeAll(()=>{
 const roads:FeatureCollection<LineString>=load('roads'),geography:FeatureCollection=load('geography');
 setEngineering(engineering);
 setPlaces(history,geography);
 setRoadCorridors(roads.features.filter(f=>f.geometry.type==='LineString'&&['road_major','road_primary','road_secondary','road_trunk','road_motorway'].includes(f.properties?.kind)).map(f=>({name:f.properties?.name||'',points:f.geometry.coordinates as Point[]})));
 setStationWaters(geography.features.filter(f=>f.properties?.kind==='water_area').flatMap(f=>f.geometry.type==='Polygon'?[f.geometry.coordinates]:f.geometry.type==='MultiPolygon'?f.geometry.coordinates:[]) as Point[][][]);
});

describe('v2.2 corridors and sketching',()=>{

 it('shares the 140 m road snap, 220 m interchange magnet, geographic names and automatic endpoints',()=>{
  const e=at('1998-05');
  const p:Point=[114.101,22.5401],q:Point=[114.085,22.5386];
  const a=sketchPreview(e,p,[],[],spatial),b=sketchPreview(e,q,[a.position],[],spatial);
  expect(a.reason).toBe('');
  expect(a.road).toBeTruthy();
  expect(a.position).toEqual(snapRoad(p).point);
  expect(distance(p,a.position)).toBeLessThan(140);
  expect(a.buildings.length).toBeGreaterThan(30);
  expect(a.name).toMatch(/[\u4e00-\u9fff]/);
  expect(b.name).not.toBe(a.name);
  expect(b.rubber.length).toBeGreaterThan(350);
  expect(sketchPreview(e,p,[a.position],[],spatial).reason).toContain('350');
  expect(sketchPreview(e,[114.38,22.47],[],[],spatial).reason).toMatch(/海域/);
  const target={id:'current',name:'华强南',position:b.position};
  const magnet=sketchPreview(e,offset(b.position,190,0),[a.position],[target],spatial);
  expect(magnet.position).toEqual(target.position);
  expect(magnet.name).toBe(target.name);
  const corridor=drawnCorridor(e,[a.position,b.position],[target])!;
  expect(corridor.stations.map(st=>st.name)).toEqual(['罗湖',a.name,target.name,'香蜜湖']);
 });
});

describe('v2.2 dispatch and cross-chapter strategy',()=>{
 const run=(scenario:ReturnType<typeof peakScenario>,mode:Organization)=>{
  let progress=initialPeak(scenario);
  while(!progress.passed&&!progress.failed)progress=peakStep(progress,5,60,mode,scenario);
  return progress;
 };
 it('enforces fleet limits and permits multiple strategies within the representative shift',()=>{
  const e=at('2004-12-28'),lines=networkAt(history,e.date),base=peakScenario(e,lines,spatial);
  expect(base.baseFleet).toBe(22);
  const local=peakCosts(base,60,'local'),short=peakCosts(base,60,'short');
  expect(local.requiredTrains).toBeGreaterThan(22);
  expect(local.trains).toBeLessThanOrEqual(22);
  expect(local.actualHeadway).toBe(141);
  expect(short.actualHeadway).toBeGreaterThanOrEqual(90);
  expect(short.actualHeadway).toBeLessThanOrEqual(105);
  expect(run(base,'local')).toMatchObject({passed:false,failed:true,elapsed:PEAK_LIMIT});
  expect(run(base,'short').passed).toBe(true);
  expect(run(base,'express').passed).toBe(true);
  const expanded=peakScenario(e,lines,spatial,12);
  expect(expanded.fleetCap).toBe(34);
  expect(run(expanded,'local').passed).toBe(true);
  for(const battle of episodes.filter(hasPeak)){
   const network=networkAt(history,battle.date);
   const scenario=peakScenario(battle,network,spatial,0,transferRisks(history,battle,network,{},[]));
   expect(run(scenario,'local').failed,battle.id).toBe(true);
   expect(run(scenario,'short').passed,battle.id).toBe(true);
  }
 });

 it('activates the actual Hubei and Hongling South transfer bottlenecks only once both lines operate',()=>{
  const e=at('2025-12-28'),first=networkAt(history,e.date,false),second=networkAt(history,e.date,true);
  expect(transferRisks(history,e,first,{},[])).toHaveLength(0);
  expect(transferRisks(history,e,second,{},[]).map(r=>r.name)).toEqual(['湖贝','红岭南']);
  const historical=history.records.find(r=>r.date==='2016-10-28'&&r.stations.some(s=>s.name==='红岭南'))!;
  const position=offset(historical.stations.find(s=>s.name==='红岭南')!.position,260,95);
  const overrides={[historical.id]:{recordId:historical.id,station:{name:'红岭南',position}}};
  expect(transferRisks(history,at('2016-10-28'),journeyNetwork(history,'2016-10-28',true,overrides),overrides,[])).toHaveLength(0);
  const edited=transferRisks(history,e,journeyNetwork(history,e.date,true,overrides),overrides,[]);
  expect(edited.find(r=>r.name==='红岭南')).toMatchObject({recordId:historical.id,connection:'11号线'});
  expect(edited.find(r=>r.name==='红岭南')!.meters).toBeGreaterThan(480);
 });
});
