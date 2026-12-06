import fs from 'node:fs';
import {beforeAll,describe,expect,it} from 'vitest';
import {isInsideShenzhenMainland,isBuildableRoadName,trackInsideShenzhen} from '../src/shenzhenBorder';
import {blank,defaultExits,distance,offset,roadCandidates,setEngineering,setRoadCorridors,setStationWaters,snapRoad,stationBoundary,transferStatus} from '../src/engine';
import {advance,addTod,beginOpening,book,completeProject,newAtlasCampaign,quote,recordLine,snapshot,validateNewRail,validateSave} from '../src/campaign/model';
import {connectionProgress,currentMandate,MANDATES,mandateTargets,nextMandateMonth,referenceRecords,updateMandates} from '../src/campaign/mandates';
import {Simulation,scheduleError} from '../src/simulation/kernel';
import {defaultSchedule} from '../src/simulation/types';
import {connectMagnet,magneticStation} from '../src/intuitive';
import {createStationStories} from '../src/historyJourney/stationStory';
import {SpatialContext,uniqueStations} from '../src/historyJourney/model';
import type {Blueprint,EngineeringData,HistoryData,Point} from '../src/types';
import type {FeatureCollection} from 'geojson';

const read=(name:string)=>JSON.parse(fs.readFileSync('public/data/'+name+'.json','utf8'));
const history:HistoryData=read('history'),engineering:EngineeringData=read('engineering'),geography:FeatureCollection=read('geography');
const south:[string,Point][]=[
 ['米埔鱼塘',[114.0408,22.4987]],['落马洲',[114.0665,22.5098]],['马草垄',[114.0968,22.5219]],['上水',[114.1284,22.5021]],
 ['沙岭',[114.1297,22.5241]],['打鼓岭',[114.157,22.5013]],['深圳湾',[113.998,22.489]],['珠江口',[113.771,22.564]],
 ['跨海沿江高速',[113.8322,22.5542]],['伶仃洋',[113.785,22.484]],
];
const north:[string,Point][]=[
 ['罗湖口岸',[114.1132515,22.5333096]],['鹿丹村',[114.1069,22.5366]],['皇岗口岸',[114.0731,22.5276]],['福田口岸',[114.066,22.5184]],
 ['深圳湾口岸',[113.9453264,22.5059678]],['蛇口',[113.9164,22.4862]],['莲塘',[114.1613,22.5629]],['沙头角',[114.2189,22.5588]],
 ['盐田港',[114.251,22.578]],['大梅沙',[114.3103,22.6019]],['小梅沙',[114.3210436,22.604534]],['大鹏',[114.4791,22.5992]],
];

beforeAll(()=>{
 setEngineering(engineering);
 setStationWaters(geography.features.filter(f=>f.properties?.kind==='water_area').flatMap(f=>f.geometry.type==='Polygon'?[f.geometry.coordinates as Point[][]]:f.geometry.type==='MultiPolygon'?f.geometry.coordinates as Point[][][]:[]));
});
describe('城市工程围栏',()=>{
 it.each(south)('拒绝 %s',(_,point)=>{expect(isInsideShenzhenMainland(point)).toBe(false);expect(stationBoundary(point)).not.toBe('');expect(snapRoad(point).name).toBe('');});
 it.each(north)('放行 %s',(_,point)=>{expect(isInsideShenzhenMainland(point)).toBe(true);expect(stationBoundary(point)).toBe('');});
 it('四周坐标与跨水曲线硬围栏',()=>{
   for(const p of [[113.7,22.7],[114.65,22.72],[114.1,22.95],[114.13,22.45]] as Point[])expect(isInsideShenzhenMainland(p)).toBe(false);
   expect(trackInsideShenzhen([[113.932,22.487],[114.027,22.526]])).toBe(false);
   expect(trackInsideShenzhen([[114.061,22.541],[114.086,22.543]])).toBe(true);
 });
 it('拦截名称黑名单和地理越界道路',()=>{
   const p:Point=[114.085,22.547],q=offset(p,500,0);
   const names=['邊界路','馬草壟路','料壆路','快景路','稔灣路','落馬洲路','打鼓嶺路','沙嶺路','新屋嶺路','沿江高速','深岑高速','沈海高速','外环高速','盐坝高速','深圳湾大桥','后海大桥','三层立交'];
   setRoadCorridors([...names.map(name=>({name,points:[p,q]})),{name:'华强北路',points:[p,q]},{name:'无名港方路',points:[south[0][1],offset(south[0][1],500,0)]}]);
   expect(names.every(name=>!isBuildableRoadName(name))).toBe(true);
   expect(roadCandidates(p).map(r=>r.name)).toEqual(['华强北路']);
   expect(roadCandidates(south[0][1])).toEqual([]);
   expect(distance(p,snapRoad(offset(p,20,98)).point)).toBeLessThan(24);
   setRoadCorridors(engineering.roads);
 });
});

describe('一局连续建设',()=>{
 it('22 项使命的所有目标、拨款、期限和档案引用可用',()=>{
   expect(MANDATES).toHaveLength(22);
   for(const m of MANDATES){
     expect(referenceRecords(history,m)).toHaveLength(m.referenceIds.length);
     expect(mandateTargets(history,m).flat().length).toBeGreaterThan(1);
     expect(m.grant).toBeGreaterThan(m.reward);
     expect(m.date<m.deadline).toBe(true);
   }
 });
 it('真图落站、通车、实际乘客领款，快进到 2026+ 保留线网和列车 ID',()=>{
   const c=newAtlasCampaign(history,1998);
   const m=currentMandate(c)!;
   const reference=referenceRecords(history,m)[0];
   const route=recordLine(reference,'player-first');
   const draft:Blueprint={...blank(),lines:[route]};
   validateNewRail(draft);
   const p=beginOpening(c,draft,100);
   completeProject(c,p.id);
   const apply=(traffic?:Record<string,number>)=>updateMandates(c,history,(label,amount)=>book(c,'融资',label,amount),traffic);
   apply({});expect(c.mandates?.completed[m.id]).toBeUndefined();
   const sim=new Simulation(c.network,engineering.buildings,1998);
   sim.launchBasicService(['player-first']);
   expect(sim.trains).toHaveLength(6);
   sim.step(1200);
   const ids=sim.trains.map(t=>t.id);
   const {stationTraffic}=sim.snapshot();
   expect(connectionProgress(c.network,mandateTargets(history,m),stationTraffic).connected).toBe(4);
   expect(Object.values(stationTraffic||{}).reduce((a,b)=>a+b,0)).toBeGreaterThan(0);
   apply(stationTraffic);
   expect(c.mandates?.completed[m.id]).toBeDefined();
   expect(currentMandate(c)?.id).toBe('axis');
   const money=c.cash;apply(stationTraffic);expect(c.cash).toBe(money);
   const original=c.network.lines[0].id;
   while(nextMandateMonth(c)!==undefined){
     const date=nextMandateMonth(c)!;
     while(c.year*12+c.month<date)advance(c,0);
     apply();
   }
   expect([c.year,c.month]).toEqual([2026,9]);
   expect(c.mandates?.granted.next).toBeDefined();
   expect(c.network.lines[0].id).toBe(original);
   const next=new Simulation(c.network,[],2026);next.continueFrom(sim);
   expect(next.trains.map(t=>t.id)).toEqual(ids);
   expect(next.time).toBe(sim.time);
   expect(next.fareRevenue).toBe(sim.fareRevenue);
   expect(validateSave(c).cash).toBeCloseTo(c.openingCash+c.entries.reduce((n,e)=>n+e.amount,0));
 });
 it.each([[1998,0],[2004,2],[2011,5],[2016,8],[2022,16],[2026,17]])('%s 断面加载 %s 组运营线路',(year,count)=>{
    expect(snapshot(history,year).lines).toHaveLength(count);
    if(year===2026)expect(snapshot(history,year).lines.map(l=>l.name)).not.toContain('15号线');
 });
 it('109 份分期与 540 个具名站区保留解读',()=>{
   const story=createStationStories(history,new SpatialContext(engineering));
   expect(history.records).toHaveLength(109);
   expect(uniqueStations(history)).toHaveLength(540);
   for(const station of uniqueStations(history))expect(story(station).text.length).toBeGreaterThan(18);
 });
 it('高架造价、磁吸换乘、运力、小交路、越行与 TOD 记账',()=>{
   const c=newAtlasCampaign(history,1998,true);
   const r=history.records.find(r=>r.id==='sz-initial-cross-2004:0')!;
   const a=recordLine(r,'line-1'), b=recordLine(history.records.find(r=>r.id==='sz-initial-cross-2004:1')!,'line-4');
   const d={...blank(),lines:[a]};a.segments.forEach(s=>s.method='tunnel');const tunnel=quote(d).total;
   a.segments.forEach(s=>s.method='elevated');expect(quote(d).total).toBeLessThan(tunnel*.8);
   const from=b.stations.find(s=>s.name==='会展中心')!,target=magneticStation(d,offset(from.position,30,0),null)!;
   c.network.lines=[a,b];connectMagnet(c.network,from,target);expect(transferStatus(c.network,from).find(v=>v.station.id===target.id)?.paid).toBe(true);
   const f=a.stations[2],p=a.stations[4];f.trackwork='turnback';p.trackwork='passing';
   const dispatch={...defaultSchedule(a.id),peak:90,purchased:9,shortTurn:f.id,express:true};
   expect(scheduleError(c.network,a,dispatch)).toBe('');
   const sim=new Simulation(c.network,[],2026,1,[dispatch]);sim.step(1000);expect(sim.snapshot().lines[0].slots).toBe(9);
   expect(sim.trains.some(t=>t.line===0&&t.express)).toBe(true);
   expect(sim.trains.some(t=>t.line===0&&t.route.length<a.segments.length)).toBe(true);
   addTod(c,from.id);expect(c.cash).toBe(c.openingCash-2);advance(c,0,{[from.id]:5000});expect(c.tod[0].income).toBeGreaterThan(0);
   expect(validateSave(c).cash).toBeCloseTo(c.openingCash+c.entries.reduce((n,e)=>n+e.amount,0));
 });
});
