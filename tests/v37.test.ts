import {beforeAll,describe,expect,it,vi} from 'vitest';
import engineeringJson from '../public/data/engineering.json';
import historyJson from '../public/data/history.json';
import {ALL_HOTSPOTS,HOTSPOTS,PHASE5_HOTSPOTS,futureHotspots,upcomingHotspots} from '../src/cityData';
import {blank,curve,defaultExits,isCurveBottleneck,makeStation,midpoint,offset,paidTransfers,setEngineering,trackBoundary,transferKey,validateBlueprint} from '../src/engine';
import {stationPreview} from '../src/smartPreview';
import {isInsideShenzhenMainland} from '../src/shenzhenBorder';
import {crossPlatformPeers,crossPlatformSet} from '../src/interchanges';
import {assessMandateTravel} from '../src/campaign/mandateTravel';
import {activePhasedProjects,adopt,advance,advanceCampaignTime,book,completeProject,newAtlasCampaign,
 projectInstallment,quote,realignLineCurves,realignQuote,realignSegment,removeRail,splitLine,upgradeCrossPlatform,upgradeHub,validateSave} from '../src/campaign/model';
import {HUBS,Simulation} from '../src/simulation/kernel';
import {namedCorridors,tripPlaces} from '../src/simulation/corridors';
import type {Blueprint,EngineeringData,HistoryData,Line,Point} from '../src/types';

const history=historyJson as unknown as HistoryData;
const center:Point=[114.051,22.566];
const city=()=>newAtlasCampaign(history,2026,true);
const bp=(...lines:Line[]):Blueprint=>({...blank(),lines});
const annualAccounts={fare:0,energy:0,maintenance:0};
function line(id:string,points:Point[],name=id):Line{
 const stations=points.map((point,i)=>({...makeStation(point,'6A',i+1),id:id+'-s'+i,name:name+'站'+i,position:point,exits:defaultExits(point,0)}));
 return {id,name,formation:'6A',color:'#327d68',stations,segments:stations.slice(1).map((to,i)=>({
  id:id+'-e'+i,from:stations[i].id,to:to.id,control:midpoint(stations[i].position,to.position),method:'tunnel',
 }))};
}
const restored=(c:ReturnType<typeof city>)=>validateSave(JSON.parse(JSON.stringify(c)));

beforeAll(()=>setEngineering(engineeringJson as unknown as EngineeringData));

describe('城市增长极',()=>{
 it('新七极在目标年份激活且可在深圳陆域落站，旧版查询保留 2026 空结果',()=>{
  expect(ALL_HOTSPOTS.slice(-7).map(h=>[h.name,h.year,h.kind,h.heat])).toEqual([
   ['河套科创区',2024,'产业',136000],['香蜜湖金融城',2025,'就业',148000],['九龙山科技城',2026,'产业',124000],
   ['西丽高铁新城',2028,'枢纽',176000],['坪山燕子湖',2028,'就业',122000],['海洋新城',2029,'产业',134000],
   ['葵涌生物谷',2030,'产业',112000],
  ]);
  for(const h of ALL_HOTSPOTS.slice(-7)){
   expect(isInsideShenzhenMainland(h.position),h.name).toBe(true);
   expect(stationPreview(blank(),h.position,undefined,'6A').reason,h.name).toBe('');
   expect(stationPreview(blank(),h.position,undefined,'6A',h.year).people,h.name)
    .toBeGreaterThan(stationPreview(blank(),h.position,undefined,'6A',h.year-1).people);
   expect(HUBS.find(hub=>hub[0]===h.name)).toEqual([h.name,...h.position,h.year]);
   expect(upcomingHotspots(h.year-1)).toContain(h);
   expect(upcomingHotspots(h.year)).not.toContain(h);
  }
  const buildings=[['home',114.092,22.545,114.093,22.546,28]] as [string,number,number,number,number,number][];
  const destinations=(year:number)=>new Simulation(blank(),buildings,year).pops.map(pop=>pop.destination);
  expect(destinations(2026)).not.toContainEqual(PHASE5_HOTSPOTS[0].position);
  for(const hotspot of ALL_HOTSPOTS.slice(-7))expect(destinations(2030)).toContainEqual(hotspot.position);
  expect(HUBS.filter(h=>h[3]<=1998)).toHaveLength(5);
  expect(HOTSPOTS.every(h=>h.year<=2026)).toBe(true);
  expect(futureHotspots(2026)).toEqual([]);
  expect(upcomingHotspots(2026)).toEqual(PHASE5_HOTSPOTS);
 });
});

describe('分期施工',()=>{
 const newLine=()=>line('tunnel',[center,offset(center,2200,0),offset(center,6300,0)],'15号线');
 it('首次只验首期能力，逐月付款，资金告罄暂停，加款后竣工熔断',()=>{
  const c=city(),draft=bp(newLine()),q=quote(draft),monthly=q.total/q.months;
  c.infinite=false;c.cash=c.openingCash=monthly-.05;c.entries=[];c.drafts.A=draft;
  expect(()=>adopt(c,draft)).toThrow('首期');
  expect(c.drafts.A).toBe(draft);
  book(c,'融资','首期款',.05);
  adopt(c,draft);
  const p=c.projects[0];
  expect(p).toMatchObject({name:'15号线',elapsed:0,paid:0});
  expect(c.network.lines).toHaveLength(0);
  expect(projectInstallment(p)).toBeCloseTo(monthly);
  expect(c.cash).toBeCloseTo(monthly);
  advance(c);
  expect(p.elapsed).toBe(1);
  expect(p.paid).toBeCloseTo(monthly);
  advance(c);
  expect(p.elapsed).toBe(1);
  book(c,'融资','续建款',q.total);
  while(p.elapsed<p.months-1)advance(c);
  const stop=advanceCampaignTime(c,12,history,annualAccounts);
  expect(stop).toMatchObject({paused:true,notice:expect.stringContaining('新线竣工 · 15号线')});
  expect(c.network.lines[0].id).toBe('tunnel');
  expect(p.paid).toBe(p.cost);
  expect(activePhasedProjects(c)).toEqual([]);
  expect(restored(c).cash).toBeCloseTo(c.openingCash+c.entries.reduce((sum,e)=>sum+e.amount,0));
 });
 it('通过状态层动工并切回实景，一键结清剩余造价，重复调用没有二次扣款',async()=>{
  const storage=new Map<string,string>();
  vi.stubGlobal('window',{dispatchEvent:()=>true});
  vi.stubGlobal('localStorage',{getItem:(key:string)=>storage.get(key)??null,setItem:(key:string,v:string)=>storage.set(key,v)});
  vi.useFakeTimers();
  try{
   const {configureAtlasCampaign,useCampaign}=await import('../src/campaign/state');
   configureAtlasCampaign(history);
   const fixture=city();fixture.drafts.A=bp(newLine());
   const get=useCampaign.getState;
   get().restore(fixture);
   expect(get().planning).toBe(true);
   expect(get().startProject('A')).toMatch(/已分期动工.*月付/);
   expect(get().planning).toBe(false);
   expect(get().game!.cash).toBe(fixture.cash);
   expect(get().game!.drafts.A).toEqual(blank());
   get().advanceTime(1);
   const p=get().game!.projects[0],cash=get().game!.cash;
   expect(p.elapsed).toBe(1);
   get().complete(p.id);
   expect(get().game!.cash).toBeCloseTo(cash-(p.cost-p.paid));
   expect(restored(get().game!).network.lines[0].name).toBe('15号线');
   get().complete(p.id);
   expect(get().game!.cash).toBeCloseTo(cash-(p.cost-p.paid));
  }finally{vi.clearAllTimers();vi.useRealTimers();vi.unstubAllGlobals();}
 });
 it.each([true,false])('争用同一端时拒绝立项，拆分安全拦截，两端可分别延伸（prepend=%s）',prepend=>{
  const c=city(),main=line('old',[center,offset(center,1300,0),offset(center,2600,0),offset(center,3900,0)]);
  c.network=bp(main);
  const extension=(id:string,front:boolean)=>{
   const end=front?main.stations[0]:main.stations.at(-1)!;
   return {...line(id,[end.position,offset(end.position,front?-1500:1500,0)]),
    extension:{lineId:main.id,stationId:end.id,prepend:front}};
  };
  adopt(c,bp(extension('first',prepend)));
  expect(()=>adopt(c,bp(extension('duplicate',prepend)))).toThrow('已有在建延伸');
  expect(()=>splitLine(c,main.id,main.stations[1].id)).toThrow('未竣工延伸');
  adopt(c,bp(extension('opposite',!prepend)));
  completeProject(c,c.projects[0].id);completeProject(c,c.projects[1].id);
  expect(restored(c).network.lines[0].stations).toHaveLength(6);
 });
});

describe('同台换乘',()=>{
 it('补建付费连接，仿真与使命共用 10 秒换乘，按等级提高阈值并随拆线清理',()=>{
  const a=line('east',[center,offset(center,3200,0)]),b=line('west',[offset(center,0,120),offset(center,-3400,120)]),
   d=line('north',[offset(center,0,240),offset(center,0,4100)]);
  const c=city();c.network=bp(a,b,d);
  const from=a.stations[0].id,to=b.stations[0].id,key=transferKey(from,to);
  expect(crossPlatformPeers(c.network,from).map(peer=>peer.station.id)).toEqual([to]);
  expect(()=>upgradeCrossPlatform(c,from,d.stations[0].id)).toThrow('120');
  expect(()=>upgradeCrossPlatform(c,from,a.stations[1].id)).toThrow('异线');
  const before=c.cash;
  upgradeCrossPlatform(c,from,to);
  expect(c.cash).toBeCloseTo(before-1.8);
  expect(c.entries.at(-1)).toMatchObject({amount:-1.8,account:'CAPEX'});
  expect(paidTransfers(c.network).has(key)).toBe(true);
  expect(crossPlatformSet(c.network,restored(c).crossPlatforms)).toEqual(new Set([key]));
  expect(()=>validateSave({...c,crossPlatforms:[key,key]})).toThrow('同台换乘');
  expect(()=>validateSave({...c,crossPlatforms:[transferKey(from,'missing')]})).toThrow('同台换乘');
  expect(()=>upgradeCrossPlatform(c,to,from)).toThrow('已完成');
  const sim=(keys?:string[])=>new Simulation(c.network,[],2026,0,[],[],[],undefined,1,c.hubs,keys);
  const normal=sim(),fast=sim(c.crossPlatforms);
  const transfer=(s:Simulation)=>s.edges.find(e=>e.line===-1&&e.a===0&&e.b===2)!.seconds;
  expect(transfer(fast)).toBe(10);
  expect(fast.snapshot().queues[3]).toBeCloseTo(a.stations[0].platform*2*1.35);
  const targets=[[a.stations[1],b.stations[1]]];
  const beforeTime=assessMandateTravel(c.network,'pair',targets);
  const afterTime=assessMandateTravel(c.network,'pair',targets,[],new Set(),false,undefined,c.crossPlatforms);
  expect(afterTime.minutes[0]).toBeCloseTo(beforeTime.minutes[0]-(transfer(normal)-10)/60);
  upgradeHub(c,from);
  const combined=sim(c.crossPlatforms);
  expect(transfer(combined)).toBe(10);
  expect(combined.snapshot().queues[3]).toBeCloseTo(a.stations[0].platform*2*1.6);
  removeRail(c,a.id,{kind:'line'});
  expect(restored(c).crossPlatforms).toEqual([]);
 });
});

describe('急弯扩径',()=>{
 const bent=()=>{
  const route=line('bend',[center,offset(center,1500,0)]);
  route.segments[0].control=offset(midpoint(center,route.stations[1].position),0,950);
  return route;
 };
 it('同一区间对象切换缓和参数更新缓存，搜索着陆控制点并提速扣款',()=>{
  const c=city(),route=bent(),segment=route.segments[0];c.network=bp(route);
  const old=curve(route,segment);
  expect(isCurveBottleneck(route,segment)).toBe(true);
  segment.easement=true;
  expect(curve(route,segment).speed).toBeGreaterThan(old.speed);
  delete segment.easement;
  expect(curve(route,segment).speed).toBe(old.speed);
  const plan=realignQuote(route,segment)!;
  expect(plan.newRadius).toBeGreaterThan(old.radius);
  expect(plan.newSpeed).toBeGreaterThan(old.speed);
  expect(plan.cost).toBe(Number((.45+.35*old.length/1000).toFixed(2)));
  expect(isInsideShenzhenMainland(plan.control)).toBe(true);
  const cash=c.cash;
  expect(realignSegment(c,route.id,segment.id)).toEqual({count:1,cost:plan.cost});
  const updated=restored(c).network.lines[0],edge=updated.segments[0];
  expect(edge.easement).toBe(true);
  expect(edge.civilCost).toBeCloseTo(plan.civilCost+plan.cost);
  expect(trackBoundary(curve(updated,edge).points,edge.method)).toBe('');
  expect(c.cash).toBeCloseTo(cash-plan.cost);
  expect(()=>validateBlueprint({...blank(),lines:[{...updated,segments:[{...edge,easement:'yes'}]}]})).toThrow();
 });
 it('改造工程占用同线或资金不足时批量操作保持原状',()=>{
  const c=city(),route=bent();c.network=bp(route);
  c.projects.push({id:'rebuild',name:'站台改造',replacement:true,blueprint:c.network,cost:1,paid:0,months:3,elapsed:0});
  expect(()=>realignLineCurves(c,route.id)).toThrow('在建改造');
  c.projects=[];c.infinite=false;c.cash=c.openingCash=.1;c.entries=[];
  expect(()=>realignLineCurves(c,route.id)).toThrow('资金不足');
  expect(c.entries).toEqual([]);
  expect(route.segments[0].easement).toBeUndefined();
 });
});

describe('具名 OD 走廊',()=>{
 it('双向人次合并，按日折算，通车后从未覆盖转入已覆盖',()=>{
  const origin=ALL_HOTSPOTS.find(h=>h.name==='龙华')!.position,destination=ALL_HOTSPOTS.find(h=>h.name==='南山科技园')!.position;
  expect(tripPlaces(origin,destination,2030)).toEqual(['龙华','南山科技园']);
  const sample={origin,destination,covered:false,weight:12,rail:120,ground:600,path:[],district:'龙华',access:0,egress:0,fare:0};
  const reverse={...sample,origin:destination,destination:origin,weight:8};
  const sim=new Simulation(blank(),[],2030);
  sim.pops.push(sample,reverse);
  const before=sim.snapshot().corridors;
  expect(before).toHaveLength(1);
  expect([before[0].fromName,before[0].toName].sort()).toEqual(['南山科技园','龙华'].sort());
  expect(before[0]).toMatchObject({people:20,dailyPeople:20*4*86400/15/2*6,covered:false});
  sample.covered=true;reverse.covered=true;
  expect(sim.snapshot().corridors[0]).toMatchObject({covered:true,people:20,dailyPeople:before[0].dailyPeople});
  expect(namedCorridors([{...sample,destination:origin}],2030,1)).toEqual([]);
 });
});
