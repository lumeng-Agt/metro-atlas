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
import {blindOptions,chapters,corridorAreas,drawnCorridor,episodeView,middleSeparation,SpatialContext,visibleChapters} from '../src/historyJourney/model';
import {probeStation} from '../src/historyJourney/sketch';
import {configureJourney,useJourney} from '../src/historyJourney/state';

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
 it('assigns distinct areas across blind plans and separates all long pairs in both directions',()=>{
  const blind=episodes.flatMap(e=>[e,...e.records.map(r=>episodeView(e,r.id))]).filter(e=>e.archetype==='blind_corridor');
  const failed:string[]=[],core:string[]=[];
  for(const e of blind){
   const options=blindOptions(e,spatial);
   expect(options,e.id).toHaveLength(3);
   const signatures=options.map(o=>corridorAreas(o).slice().sort().join('|'));
   expect(new Set(signatures).size,e.id).toBe(3);
   if(pathLength(options.find(o=>o.id==='actual')!.points)<10000)continue;
   const separations=options.flatMap((a,i)=>options.filter((_,j)=>i!==j).map(b=>middleSeparation(a,b)));
   if(Math.min(...separations)<900)failed.push(e.id+': '+separations.map(n=>Math.round(n)));
   if(['2016-06-28','2020-08-18','2022-10-28','2011-06-22'].includes(e.date))core.push(e.focus[0].name+' '+signatures.join(' / '));
  }
  console.log(core.join('\n'));
  expect(failed).toEqual([]);
 },30000);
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
 it('carries in the historical network and fund, builds an actual loop and a magnet-snapped free line, then preserves the historical save',()=>{
  const storage=new Map<string,string>();
  vi.stubGlobal('localStorage',{getItem:(key:string)=>storage.get(key)??null,setItem:(key:string,v:string)=>storage.set(key,v)});
  configureJourney(history,spatial);
  const get=useJourney.getState;get().begin(false);
  get().set({future:null,overrides:formation(1),fund:8.1,retrofits:['湖贝']});
  get().jump(episodes.indexOf(final));
  get().enterFuture();expect(get().mode).toBe('history');
  get().next();expect(get().completed).toContain(final.id);
  const historySave=storage.get('sz-journey-v2');
  get().enterFuture();expect(get().mode).toBe('future');
  const inherited=get().future!;
  expect(inherited).toMatchObject({fund:8.1,inherited:formation(1),retrofits:['湖贝']});
  const base=futureNetwork(history,inherited);
  expect(base).toEqual(journeyNetwork(history,CUTOFF,true,formation(1)));
  expect(base.length).toBe(17);
  const blues=futureBlueprints(history);
  for(const n of [15,17,19,20,22,25,27,29,32])expect(blues.some(b=>b.key===n+'号线')).toBe(true);
  get().editFuture({...blues.find(b=>b.key==='15号线')!,editing:false,replace:null});
  get().commissionFuture();
  const newNetwork=futureNetwork(history,get().future!);
  const loop=newNetwork.find(l=>l.key==='15号线')!;
  expect(loop.points[0]).toEqual(loop.points.at(-1));
  const draft=futureDraft(newNetwork);
  const [a,b]=loop.stations;
  const allStops=newNetwork.flatMap(l=>l.stations);
  const first=probeStation(offset(a.position,28,0),[],allStops,[],spatial);
  const second=probeStation(b.position,[first.position],allStops,[a],spatial);
  expect(first.target?.name).toBe(a.name);
  expect(first.position).toEqual(a.position);
  get().editFuture({...draft,key:'跨湾快线',stations:[{...a,position:first.position},{...b,position:second.position}]});
  get().commissionFuture();
  const expanded=futureNetwork(history,readFuture(history)!);
  expect(expanded.length).toBe(19);
  expect(expanded.at(-1)?.stations[0].position).toEqual(a.position);
  expect(futureMetrics(expanded,spatial).coverage).toBeGreaterThan(futureMetrics(base,spatial).coverage);
  expect(storage.get('sz-journey-v2')).toBe(historySave);
  get().backToHistory();
  expect(get().mode).toBe('history');expect(get().episodes[get().index].date).toBe(CUTOFF);
  expect(journeyNetwork(history,CUTOFF,true,get().overrides)).toHaveLength(17);
  expect(readFuture(history)?.lines).toHaveLength(2);
  expect(storage.has(FUTURE_KEY)).toBe(true);
 });
 it('rejects route duplication and unpaid plans without mutating the saved network',()=>{
  const base=startFuture({},0),network=futureNetwork(history,base);
  const draft=futureDraft(network);
  const duplicate={...draft,key:'1',stations:network[0].stations.slice(0,2)};
  expect(buildFuture(base,duplicate,history,spatial)).toHaveProperty('error');
  expect(buildFuture(base,{...duplicate,key:'跨湾快线'},history,spatial)).toHaveProperty('error');
  expect(base.lines).toHaveLength(0);
 });
});
