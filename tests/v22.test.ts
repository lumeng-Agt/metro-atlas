import fs from 'node:fs';
import {beforeAll,describe,expect,it,vi} from 'vitest';
import type {FeatureCollection,LineString} from 'geojson';
import type {EngineeringData,HistoryData,Point} from '../src/types';
import {distance,offset,pathLength,setEngineering,setRoadCorridors,setStationWaters,snapRoad} from '../src/engine';
import {setPlaces} from '../src/places';
import {blindOptions,chapterPrelude,chapters,corridorAreas,corridorMetrics,drawnCorridor,episodeView,networkAt,SpatialContext,uniqueStations,visibleChapters} from '../src/historyJourney/model';
import {hasPeak,initialPeak,journeyNetwork,peakCosts,peakScenario,peakStep,PEAK_LIMIT,transferRisks,type Organization} from '../src/historyJourney/decisions';
import {configureJourney,currentSite,readJourney,useJourney} from '../src/historyJourney/state';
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
 it('compares three full alignments across every blind chapter and its selectable phases',()=>{
  const blind=episodes.filter(e=>e.archetype==='blind_corridor').flatMap(e=>[e,...e.records.map(r=>episodeView(e,r.id))]).filter(e=>e.archetype==='blind_corridor');
  expect(blind.length).toBeGreaterThan(25);
  for(const e of blind){
   const choices=blindOptions(e,spatial);
   const [actual,rapid,district]=['actual','alternative','district'].map(id=>choices.find(c=>c.id===id)!);
   const label=e.id+' '+actual?.stations[0]?.name;
   expect(choices,label).toHaveLength(3);
   expect(new Set(choices.map(c=>JSON.stringify(c.points))).size,label).toBe(3);
   for(const c of choices){
    expect(c.stations.length,label).toBeGreaterThanOrEqual(c===actual?3:4);
    expect(new Set(c.stations.map(st=>st.name)).size,label).toBe(c.stations.length);
    expect(c.stations.map(st=>st.name).join(' '),label).not.toMatch(/捷径中间站|邻侧片区站|试演中间站|试画站/);
    expect(corridorAreas(c).length,label).toBeGreaterThanOrEqual(3);
    expect(corridorAreas(c).length,label).toBeLessThanOrEqual(4);
    if(c!==actual&&actual.stations.length>=4){
     expect(c.stations.length,label).toBeGreaterThanOrEqual(Math.ceil(actual.stations.length*.75));
     expect(c.stations.length,label).toBeLessThanOrEqual(Math.floor(actual.stations.length*1.2));
     const mean=pathLength(c.points)/(c.points.length-1);
     const archiveMean=pathLength(actual.points)/(actual.points.length-1);
     expect(mean,label).toBeGreaterThan(500);
     expect(mean,label).toBeLessThanOrEqual(Math.max(pathLength(actual.points)>=10000?2900:1650,archiveMean*1.2));
    }
   }
   const a=corridorMetrics(actual,spatial),b=corridorMetrics(rapid,spatial),c=corridorMetrics(district,spatial);
   expect(b.cost,label).toBeLessThan(a.cost*.9);
   expect(b.minutes,label).toBeLessThan(a.minutes);
   if(a.length<10000){
    expect(b.people/a.people,label).toBeGreaterThanOrEqual(.7);
    expect(b.people/a.people,label).toBeLessThanOrEqual(.92);
    expect(c.people/a.people,label).toBeGreaterThanOrEqual(.75);
    expect(c.people/a.people,label).toBeLessThanOrEqual(1.05);
   }else{
    expect(Math.min(b.people,c.people),label).toBeGreaterThan(0);
   }
  }
 },15000);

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

 it('retains archives, fund receipts, project fleets and repaired transfer costs after a reload',()=>{
  const get=useJourney.getState;
  const storage=new Map<string,string>();
  vi.stubGlobal('localStorage',{getItem:(k:string)=>storage.get(k)||null,setItem:(k:string,v:string)=>storage.set(k,v)});
  try{
   expect(visibleChapters(episodes,'campaign')).toHaveLength(23);
   const chronicle=visibleChapters(episodes,'chronicle');
   expect(chronicle).toHaveLength(78);
   expect(chronicle.flatMap(row=>row.episode.records)).toHaveLength(109);
   expect(uniqueStations(history)).toHaveLength(540);
   expect(chapterPrelude(at('2004-12-28'),episodes)).toContain('2002');
   const starter=at('1998-05'),opening=at('2004-12-28'),later=at('2007-06');
   configureJourney(history,spatial);get().begin(false);get().jump(episodes.indexOf(starter));
   get().set({choice:'alternative'});get().confirm();get().merge(true);
   const reserve=get().fund;
   expect(reserve).toBeGreaterThan(8.5);
   expect(get().blueprints[starter.records[0].id].stations!.length).toBeGreaterThanOrEqual(8);
   expect(networkAt(history,starter.date)).toHaveLength(0);
   get().merge(true);expect(get().fund).toBe(reserve);
   get().next();expect(get().episodes[get().index].id).toBe(opening.id);
   expect(currentSite(opening,{...get(),choice:'draw',draw:[[114.106,22.556],[114.044,22.523]]})).toBeNull();
   get().set({choice:'actual'});get().confirm();get().fastForward();
   const anchor=offset(get().anchor!,360,120);
   get().set({anchor});get().confirm();get().merge(true);
   const before=get().fund;
   get().buyTrains();
   expect(get().fund).toBeCloseTo(before-1.6);
   expect(get().fleetOrders[opening.id]).toBe(4);
   get().awardPeak();get().awardPeak();
   expect(get().fund).toBeCloseTo(before-.4);
   get().next();expect(get().episodes[get().index].id).toBe(later.id);
   get().confirm();get().confirm();get().merge(false);
   const edited=journeyNetwork(history,later.date,true,get().overrides);
   const risks=transferRisks(history,later,edited,get().overrides,[]);
   expect(risks.find(r=>r.name==='会展中心')?.meters).toBeGreaterThan(220);
   const overloaded=peakScenario(later,edited,spatial,0,risks);
   get().retrofit('会展中心');
   const fixed=peakScenario(later,edited,spatial,0,transferRisks(history,later,edited,get().overrides,get().retrofits));
   expect(fixed.stations.find(r=>r.name==='会展中心')!.arrival).toBeLessThan(overloaded.stations.find(r=>r.name==='会展中心')!.arrival);
   const balance=get().fund;
   get().retrofit('会展中心');expect(get().fund).toBe(balance);
   get().setView('chronicle');
   get().begin(true);
   expect(readJourney(get().episodes)).toMatchObject({view:'chronicle',fund:balance,fleetOrders:{[opening.id]:4},retrofits:['会展中心']});
   expect(get().overrides[opening.records[0].id].station?.position).toEqual(anchor);
   get().set({fund:0});get().buyTrains();expect(get().fleetOrders[later.id]).toBeUndefined();
   const final=networkAt(history,cutoff);
   expect(final).toHaveLength(17);
   expect(final.some(l=>/^(15|17|19|22|25|27|29|32)号线$/.test(l.key))).toBe(false);

   storage.set('sz-journey-v2',JSON.stringify({version:2,episodeId:at('2000-05').id,phase:'opened',choice:'actual',draw:[],headway:180,completed:[],overrides:{}}));
   get().begin(true);
   expect(get()).toMatchObject({view:'chronicle',fund:8.5,retrofits:[],fleetOrders:{}});
   expect(get().episodes[get().index].date).toBe('2000-05');
   get().jump(episodes.indexOf(starter));
   get().set({choice:'draw',fund:.2,draw:[[114.112,22.587],[114.026,22.663],[114.037,22.525]]});
   get().confirm();get().merge(true);
   expect(get().fund).toBe(0);
  }finally{vi.unstubAllGlobals();}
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
