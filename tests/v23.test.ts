import fs from 'node:fs';
import {beforeEach,afterEach,describe,expect,it,vi} from 'vitest';
import type {EngineeringData,HistoryData} from '../src/types';
import {offset,setEngineering} from '../src/engine';
import {chapterSites,corridorRecords,hasPeak,journeyNetwork,peakScenario,siteOutcome,transferRisks,type Overrides} from '../src/historyJourney/decisions';
import {compileDispatch,PEAK_CLOCK_RATE,servicePosition,startDispatch,stepDispatch} from '../src/historyJourney/dispatch';
import {chapters,networkAt,SpatialContext,uniqueStations} from '../src/historyJourney/model';
import {configureJourney,currentSite,decisionView,readJourney,useJourney} from '../src/historyJourney/state';
import {whitepaperComparison} from '../src/historyJourney/whitepaper';

const json=(name:string)=>JSON.parse(fs.readFileSync('public/data/'+name+'.json','utf8'));
const history:HistoryData=json('history'),engineering:EngineeringData=json('engineering');
const episodes=chapters(history),spatial=new SpatialContext(engineering),at=(date:string)=>episodes.find(e=>e.date===date)!;
const get=useJourney.getState;
const jump=(date:string)=>get().jump(episodes.indexOf(at(date)));
const chooseActual=()=>{get().set({choice:'actual'});get().confirm();expect(get().phase).toBe('reveal');get().confirm();};
const storage=new Map<string,string>();
beforeEach(()=>{
 storage.clear();
 vi.stubGlobal('localStorage',{getItem:(key:string)=>storage.get(key)??null,setItem:(key:string,value:string)=>storage.set(key,value)});
 setEngineering(engineering);configureJourney(history,spatial);get().begin(false);
});
afterEach(()=>vi.unstubAllGlobals());

describe('v2.3 complete opening chapters',()=>{
 it.each(['2004-12-28','2009-09-28','2010-12-28','2011-06-28','2016-06-28','2016-10-28','2020-08-18','2022-10-28','2022-11-28','2022-12-28','2023-12-27','2024-12-28','2025-12-28'])('%s reveals each corridor before puzzles and the first train',date=>{
  const episode=at(date),records=corridorRecords(episode);
  jump(date);
  for(const r of records){
   expect(get().phase).toBe('corridor');
   expect(get().recordId).toBe(r.id);
   expect(decisionView(episode,get()).archetype).toBe('blind_corridor');
   chooseActual();
  }
  expect(get().routeDone).toEqual(records.map(r=>r.id));
  for(const site of chapterSites(episode,history)){
   expect(get().phase).toBe('station');
   expect(currentSite(decisionView(episode,get()),get())?.story.id).toBe(site.story.id);
   get().confirm();
  }
  expect(get().phase).toBe('tour');
  get().merge(true);
  expect(get().phase).toBe('opened');
  expect(hasPeak(episode)).toBe(true);
 });
 it('resumes between same-day routes and retains an earlier line when skipping the rest',()=>{
  jump('2020-08-18');
  const [six,ten]=corridorRecords(at('2020-08-18'));
  get().set({choice:'alternative'});get().confirm();get().confirm();
  expect(readJourney(episodes)).toMatchObject({recordId:ten.id,phase:'corridor',routeDone:[six.id]});
  const chosen=get().draft[six.id].stations;
  get().begin(true);get().fastForward();
  expect(get().phase).toBe('station');
  expect(get().draft[six.id].stations).toEqual(chosen);
  expect(get().draft[ten.id]).toBeUndefined();
  get().confirm();
  get().nextTour();
  expect(get().recordId).toBe(ten.id);
  get().merge(true);
  expect(get().overrides[six.id].stations).toEqual(chosen);
 });
 it('loads a v2.2 in-progress first train with its unmerged station position',()=>{
  const e=at('2004-12-28'),site=chapterSites(e,history)[0],anchor=offset(site.station.position,121,80);
  storage.set('sz-journey-v2',JSON.stringify({version:2,episodeId:e.id,phase:'tour',choice:'actual',draw:[],headway:180,completed:[],overrides:{},anchor}));
  get().begin(true);get().merge(true);
  expect(get().overrides[site.record.id].station?.position).toEqual(anchor);
 });
 it('keeps all historical rows and excludes unopened plans from the cutoff',()=>{
  expect(episodes).toHaveLength(78);expect(history.records).toHaveLength(109);expect(uniqueStations(history)).toHaveLength(540);
  const network=networkAt(history,'2026-10-01');
  expect(network).toHaveLength(17);
  expect(network.some(l=>/^(15|17|19|22|25|27|29|32)号线$/.test(l.key))).toBe(false);
 });
});

describe('v2.3 station stories and planning',()=>{
 const all=episodes.flatMap(e=>chapterSites(e,history));
 it('provides distinct maps, walking coverage, transfers and budget outcomes',()=>{
  expect(all.length).toBeGreaterThanOrEqual(12);
  expect(new Set(all.map(s=>s.story.name)).size).toBe(all.length);
  expect(all.filter(s=>s.story.name==='车公庙')).toHaveLength(1);
  for(const site of all){
   const a=siteOutcome(site,{option:0},spatial);
   const b=siteOutcome(site,site.story.options?{option:1}:{position:offset(site.station.position,345,160)},spatial);
   expect(a.people,site.story.name).toBeGreaterThan(0);
   expect(b.meters,site.story.name).not.toBe(a.meters);
   expect(b.people,site.story.name).not.toBe(a.people);
   expect(b.fund,site.story.name).not.toBe(a.fund);
  }
 });
 it('changes 215 m at Laojie to 18 m, changes Buji track cost and applies the North Station repair',()=>{
  const e=at('2011-06-28'),[laojie,buji]=chapterSites(e,history),north=all.find(s=>s.story.id==='north')!;
  expect(siteOutcome(laojie,{option:0},spatial)).toMatchObject({meters:215,fund:.9});
  expect(siteOutcome(laojie,{option:1},spatial)).toMatchObject({meters:18});
  expect(siteOutcome(buji,{option:0},spatial).fund).toBeLessThan(siteOutcome(buji,{option:1},spatial).fund-8);
  expect(siteOutcome(north,{option:1},spatial).meters).toBeLessThan(50);
  jump(e.date);chooseActual();chooseActual();
  get().set({siteOption:0});get().confirm();get().set({siteOption:0});get().confirm();get().merge(true);
  expect(get().overrides[laojie.record.id].sites).toEqual({laojie:{option:0},'caopu-buji':{option:0}});
  expect(get().fund).toBeCloseTo(3.8);
  const edited=journeyNetwork(history,e.date,true,get().overrides);
  const risks=transferRisks(history,e,edited,get().overrides,[]);
  expect(risks.map(r=>r.name)).toEqual(expect.arrayContaining(['老街','布吉']));
  expect(transferRisks(history,e,edited,get().overrides,['老街']).some(r=>r.name==='老街')).toBe(false);
 });
 it('computes independent cutoff baselines and four comparable outcomes from actual decisions',()=>{
  const e=at('2011-06-28'),[laojie,buji]=chapterSites(e,history);
  const older=at('2004-12-28'),old=whitepaperComparison(history,older,spatial,{},[],12);
  expect(old).toMatchObject({people:0,minutes:0,fund:12,resolved:[]});
  const edit:Overrides={[laojie.record.id]:{recordId:laojie.record.id,sites:{[laojie.story.id]:{option:0},[buji.story.id]:{option:0}}}};
  const current=whitepaperComparison(history,e,spatial,edit,[],3.8);
  expect(current).toMatchObject({fund:3.8,baseFund:8.5});
  expect(current.fundDelta).toBeCloseTo(-4.7);
  expect(current.people).not.toBe(0);expect(current.minutes).toBeGreaterThan(0);
  expect(current.parallel.fastRate).toBeLessThan(current.baseline.fastRate);
  expect(current.summary).toContain('老街');
  const final=at('2026-10-01');
  const repaired=whitepaperComparison(history,final,spatial,{},['湖贝'],10.2,{'湖贝':'2025-12-28'});
  expect(repaired.baseline.coverage).toBeGreaterThan(10);
  expect(repaired.parallel.coverage).toBeLessThanOrEqual(100);
  expect(repaired.resolved).toContain('湖贝');
  expect(repaired.parallel.fastRate).toBeGreaterThan(repaired.baseline.fastRate);
  expect(repaired.minutes).toBeLessThan(0);
  expect(whitepaperComparison(history,older,spatial,edit,['湖贝'],12,{'湖贝':'2025-12-28'})).toEqual(old);
 });
});

describe('v2.3 dispatch',()=>{
 it('offers a viable dispatch plan on every representative operating day',()=>{
  const failures:string[]=[];
  for(const episode of episodes.filter(hasPeak)){
   const network=networkAt(history,episode.date);
   const base=peakScenario(episode,network,spatial,0,transferRisks(history,episode,network,{},[]));
   const fallback={mode:'short',headway:60} as const;
   const plan=compileDispatch(base,network,episode,{},fallback,{});
   let service=startDispatch(plan);
   while(!service.passed&&!service.failed)service=stepDispatch(service,1,plan);
   if(!service.passed)failures.push(episode.id+' '+service.queues.map(q=>Math.round(q)));
  }
  expect(failures).toEqual([]);
 });
 it('runs per-line fast and short services without exceeding assigned fleet, and boards on arrivals',()=>{
  const episode=at('2022-10-28'),network=networkAt(history,episode.date);
  const base=peakScenario(episode,network,spatial);
  const fallback={mode:'local',headway:180} as const;
  const settings=Object.fromEntries(network.map(line=>[line.key,{mode:['11号线','14号线'].includes(line.key)?'express':'short',headway:60}])) as Parameters<typeof compileDispatch>[3];
  const plan=compileDispatch(base,network,episode,settings,fallback,{});
  expect(plan.lines.find(l=>l.key==='14号线')?.mode).toBe('express');
  expect(plan.lines.find(l=>l.key==='3号线')?.mode).toBe('short');
  for(const line of plan.lines){
   expect(line.services.reduce((n,s)=>n+s.count,0)).toBeLessThanOrEqual(line.fleet);
   expect(line.actual).toBeGreaterThanOrEqual(line.headway);
  }
  const fast=plan.lines.find(l=>l.key==='14号线')!.services.find(s=>s.mode==='express')!;
  expect(fast.indices.length).toBeLessThan(network.find(l=>l.key==='14号线')!.stations.length);
  expect(servicePosition(fast,0,1)).not.toEqual(servicePosition(fast,0,60));
  const run=(config:typeof plan)=>{
   let p=startDispatch(config),boarded=false;
   while(!p.passed&&!p.failed){
    const next=stepDispatch(p,1,config);
    if(next.queues.some((q,i)=>q<p.queues[i])){expect(next.arrivalCount).toBeGreaterThan(p.arrivalCount);boarded=true;}
    p=next;
   }
   expect(boarded).toBe(true);
   return p;
  };
  const good=run(plan);
  expect(good.passed,JSON.stringify({elapsed:good.elapsed,queues:good.queues,onTime:good.onTime})).toBe(true);
  expect(good.queues.every(q=>q===0)).toBe(true);
  expect(good.elapsed/PEAK_CLOCK_RATE).toBeGreaterThanOrEqual(3.45);
  expect(good.elapsed/PEAK_CLOCK_RATE).toBeLessThanOrEqual(5);
  expect(run(compileDispatch(base,network,episode,{}, {...fallback,headway:300},{})).failed).toBe(true);
  const boosted=compileDispatch(base,network,episode,settings,fallback,{[episode.id+'|14号线']:4});
  const prior=plan.lines.find(line=>line.key==='14号线')!;
  expect(boosted.lines.find(line=>line.key===prior.key)!.fleet).toBe(prior.fleet+4);
  expect(boosted.lines.find(line=>line.key==='3号线')).toEqual(plan.lines.find(line=>line.key==='3号线'));
 });
});
