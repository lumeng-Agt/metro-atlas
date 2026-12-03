import {describe,it,expect,vi} from 'vitest';
import fs from 'node:fs';
import type {HistoryData,EngineeringData} from '../src/types';
import {chapters,networkAt,uniqueStations,corridors,corridorMetrics,keyStation,stationAnchors,transferMetrics,serviceStep,SpatialContext,growth,lineTransfers,lineKey,isOpen,CUTOFF} from '../src/historyJourney/model';
import {createStationStories} from '../src/historyJourney/stationStory';
import {setPlaces} from '../src/places';
import {newCampaign,validateSave,snapshot} from '../src/campaign/model';
const history=JSON.parse(fs.readFileSync('public/data/history.json','utf8')) as HistoryData;
const engineering=JSON.parse(fs.readFileSync('public/data/engineering.json','utf8')) as EngineeringData;
const episodes=chapters(history),spatial=new SpatialContext(engineering);

describe('v2.0 全市建设史的完整性与日期边界',()=>{
 it('covers every event and all 109 records exactly once in chronological order',()=>{
  expect(episodes).toHaveLength(78);expect(episodes[0].date).toBe('1992-07');expect(episodes.at(-1)!.date).toBe(CUTOFF);
  expect(new Set(episodes.map(e=>e.id))).toEqual(new Set(history.events.map(e=>e.id)));
  const records=episodes.flatMap(e=>e.records.map(r=>r.id));expect(records).toHaveLength(109);expect(new Set(records)).toEqual(new Set(history.records.map(r=>r.id)));
  expect(episodes.map(e=>e.date)).toEqual(episodes.map(e=>e.date).sort());
  expect(episodes.every(e=>e.focus.some(r=>r.stations.length>1)||Boolean(e.corridorPoints?.length))).toBe(true);
 });
 it('covers all 540 named stations / station areas including published plan versions',()=>{
  expect(uniqueStations(history)).toHaveLength(540);
  expect(new Set(episodes.flatMap(e=>e.records.flatMap(r=>r.stations.map(s=>s.id))))).toEqual(new Set(history.records.flatMap(r=>r.stations.map(s=>s.id))));
  for(const line of ['15号线','17号线','19号线','20号线','22号线','25号线','27号线','29号线','32号线','33号线'])expect(episodes.some(e=>e.records.some(r=>lineKey(r)===line))).toBe(true);
 });
 it('starts with an empty network; each opening grows without moving future lines into the past',()=>{
  expect(networkAt(history,'1992-07')).toHaveLength(0);expect(networkAt(history,'2004-12-27')).toHaveLength(0);
  expect(networkAt(history,'2004-12-28')).toHaveLength(2);expect(networkAt(history,'2011-06-28')).toHaveLength(5);
  expect(networkAt(history,'2016-10-28')).toHaveLength(8);expect(networkAt(history,CUTOFF)).toHaveLength(17);
  expect(networkAt(history,'2010-12-28').some(l=>l.key==='5号线')).toBe(false);
  expect(networkAt(history,'2026-06-27').find(l=>l.key==='13号线')!.stations.some(s=>s.name==='李松蓢')).toBe(false);
  expect(networkAt(history,'2026-06-28').find(l=>l.key==='13号线')!.stations.some(s=>s.name==='李松蓢')).toBe(true);
  let prior=new Set<string>();for(const e of episodes){const names=new Set(networkAt(history,e.date).flatMap(l=>l.stations.map(s=>s.name)));for(const name of prior)expect(names.has(name),e.date+' preserves '+name).toBe(true);prior=names;}
 });
 it('planned and under-construction episodes never open additional services',()=>{
  const keys=new Set(networkAt(history,CUTOFF).map(l=>l.key));for(const k of ['15号线','17号线','19号线','22号线','25号线','27号线','29号线','32号线','33号线'])expect(keys.has(k)).toBe(false);
  const final=networkAt(history,CUTOFF);for(const e of episodes.filter(e=>e.date===CUTOFF&&!e.records.some(isOpen)))expect(networkAt(history,e.date)).toEqual(final);
 });
 it('includes pair-specific transfer accessions and preserves out-of-gate exceptions',()=>{const first=lineTransfers(history,'1号线');expect(first.some(t=>t.station==='车公庙'&&t.date==='2016-10-28')).toBe(true);expect(first.some(t=>t.station==='老街'&&t.lines.includes('3号线'))).toBe(true);expect(lineTransfers(history,'11号线').some(t=>t.station==='红岭南'&&t.walk)).toBe(true);});
 it('retains every line phase in its growth history',()=>{for(const r of history.records)expect(growth(history,lineKey(r)).some(v=>v.id===r.id)).toBe(true);expect(growth(history,'1号线').filter(isOpen).map(r=>r.date)).toEqual(expect.arrayContaining(['2004-12-28','2009-09-28','2011-06-15']));});
});
describe('v2.0 站点语义与可解释决策',()=>{
 it('every episode exposes finite playable corridors, including independent cross-border interfaces',()=>{
  for(const e of episodes)for(const c of corridors(e)){expect(c.points.length,e.id).toBeGreaterThan(1);expect(c.points.flat().every(Number.isFinite),e.id).toBe(true);const m=corridorMetrics(c,spatial);expect(Number.isFinite(m.minutes),e.id).toBe(true);expect(m.people,e.id).toBeGreaterThanOrEqual(0);}
  const cross=corridors(episodes.find(e=>e.id==='sz-line10-east-build')!)[0];expect(cross.sections).toHaveLength(2);expect(corridorMetrics(cross,spatial).length).toBeGreaterThan(2700);expect(corridorMetrics(cross,spatial).length).toBeLessThan(3100);
  const north=episodes.find(e=>e.id==='sz-line11-north-build')!;expect(north.focus[0].stations).toHaveLength(1);expect(north.corridorPoints).toHaveLength(2);
  const ring=corridors(episodes.find(e=>e.id==='sz-line15-build')!)[0];expect(ring.points[0]).toEqual(ring.points.at(-1));
 },12000);
 it('all 540 stations have specific service geography with zero mechanical spacing text',()=>{
  setPlaces(history);const generate=createStationStories(history,spatial),stories=uniqueStations(history).map(generate);
  expect(stories.every(s=>s.text.length>25)).toBe(true);expect(new Set(stories.map(s=>s.text)).size).toBe(540);
  for(const s of stories){expect(s.text).not.toMatch(/距前站|相邻站距|属于.+线站区|站间距.+米/);expect(s.text).toMatch(/路|口岸|街|片区|枢纽|中心|海滨|居住|岗|公园|商圈|景区|航空|产业/);expect(s.source).toMatch(/^https:/);}
  expect(generate(uniqueStations(history).find(s=>s.name==='车公庙')!).text).toContain('1、7、9、11');
  expect(generate(uniqueStations(history).find(s=>s.name==='湖贝')!).text).toContain('东门');
 },12000);
 it('compares actual building footprints, route length and station dwell cost',()=>{
  const e=episodes.find(e=>e.date==='2004-12-28')!,[actual,alternative]=corridors(e),a=corridorMetrics(actual,spatial),b=corridorMetrics(alternative,spatial);
  expect(a.people).toBeGreaterThan(1000);expect(a.people).toBeGreaterThan(b.people);expect(a.buildings).toBeGreaterThan(b.buildings);
  expect(Math.abs(a.minutes-b.minutes)).toBeGreaterThan(.5);expect(a.boxes.length).toBe(new Set(a.boxes.map(b=>b[0])).size);
  expect(corridors(episodes.find(e=>e.date==='2022-10-28')!)[0].express).toBe(true);
 });
 it('street-side station alternatives make a meaningful walk-time difference',()=>{
  for(const name of ['会展中心','车公庙','湖贝','红岭南']){const st=uniqueStations(history).find(s=>s.name===name)!;const [a,b]=stationAnchors(st),near=transferMetrics(st,a.position),far=transferMetrics(st,b.position);expect(far.meters-near.meters).toBeGreaterThan(350);expect(far.seconds-near.seconds).toBeGreaterThan(300);expect(far.meters).toBeLessThan(1000);}
  expect(keyStation(episodes.find(e=>e.date==='2016-10-28')!)?.name).toBe('车公庙');
 });
 it('denser service conserves passengers and reduces waiting in 15 seconds',()=>{
  const initial={queue:2100,delivered:0,elapsed:0};let dense=initial,sparse=initial;for(let i=0;i<150;i++){dense=serviceStep(dense,6,60);sparse=serviceStep(sparse,6,300);}
  expect(dense.queue).toBeLessThan(sparse.queue);expect(dense.delivered).toBeGreaterThan(sparse.delivered);expect(dense.queue+dense.delivered).toBeCloseTo(2100+900*9);expect(dense.queue).toBeLessThan(600);
 });
});
describe('v2.0 sandbox saves and journey progress stay separate',()=>{
 it('keeps v1.0–v1.4 blueprint and campaign schemas intact',()=>{const c=newCampaign(history,2016),before=JSON.stringify(c);expect(validateSave(c)).toEqual(c);for(const e of episodes)networkAt(history,e.date);expect(JSON.stringify(c)).toBe(before);expect(snapshot(history,2004).version).toBe(1);expect(validateSave({...c,objectives:undefined}).version).toBe(3);});
 it('persists phase, chapter and choices without writing any legacy storage key',async()=>{
  const storage=new Map<string,string>(),writes:string[]=[];vi.stubGlobal('window',{});vi.stubGlobal('localStorage',{getItem:(k:string)=>storage.get(k)||null,setItem:(k:string,v:string)=>{storage.set(k,v);writes.push(k);}});
  const {configureJourney,useJourney,readJourney}=await import('../src/historyJourney/state');configureJourney(history);const s=useJourney.getState();s.begin();s.confirm();expect(useJourney.getState().phase).toBe('station');expect(readJourney(episodes)!.phase).toBe('station');s.next();expect(useJourney.getState().index).toBe(1);useJourney.getState().set({mode:'sandbox'});expect(writes.every(k=>['sz-journey-v2','sz-last-mode'].includes(k))).toBe(true);useJourney.getState().begin(true);expect(useJourney.getState().index).toBe(1);
  storage.set('sz-journey-v2','{"version":2,"episodeId":"invalid"}');expect(readJourney(episodes)).toBeNull();vi.unstubAllGlobals();
 });
});
