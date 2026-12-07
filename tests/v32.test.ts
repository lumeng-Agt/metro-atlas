import fs from 'node:fs';
import {describe,expect,it} from 'vitest';
import {blank,curve,defaultExits,midpoint,offset,paidTransfers,setEngineering,transferKey} from '../src/engine';
import {assessMandateTravel} from '../src/campaign/mandateTravel';
import {addTod,advance,creditLimit,infillStation,monthlyAccounts,newAtlasCampaign,setExpress,setShortTurn,setThrough,validateSave} from '../src/campaign/model';
import {cityPulse} from '../src/campaign/pulses';
import {dailyAccountsFromSnapshot,FARE_SETTLEMENT_SCALE,LIVE_DEMAND_SCALE,MACRO_RIDER_SCALE} from '../src/simulation/accounts';
import {Simulation,throughJunction} from '../src/simulation/kernel';
import {defaultSchedule} from '../src/simulation/types';
import {isInsideShenzhenMainland} from '../src/shenzhenBorder';
import type {BuildingBox,EngineeringData,HistoryData,Line,Point,Station} from '../src/types';

const history=JSON.parse(fs.readFileSync('public/data/history.json','utf8')) as HistoryData;
const engineering=JSON.parse(fs.readFileSync('public/data/engineering.json','utf8')) as EngineeringData;
const cityBuildings=engineering.buildings.filter(b=>isInsideShenzhenMainland([(b[1]+b[3])/2,(b[2]+b[4])/2]));
const origin:Point=[114.05,22.55];
function route(id:string,positions:Point[],method:Line['segments'][number]['method']='tunnel'):Line{
 const stations=positions.map((position,i):Station=>({id:id+i,name:id+'站 '+i,position,angle:0,
  trackwork:'none',exits:defaultExits(position,0),platform:140}));
 return {id,name:id,color:'#72efd0',formation:'6A',stations,segments:stations.slice(1).map((s,i)=>({
  id:id+'-e'+i,from:stations[i].id,to:s.id,control:midpoint(stations[i].position,s.position),method
 }))};
}
const corridor=(id:string)=>route(id,Array.from({length:6},(_,i)=>offset(origin,i*1250,0)));
const takeOver=(year=1998)=>newAtlasCampaign(history,year);
const stationIds=(sim:Simulation,t:Simulation['trains'][number])=>[
 sim.stations[sim.edges[t.route[0]].a].id,...t.route.map(e=>sim.stations[sim.edges[e].b].id)
];
const observation=(sim:Simulation)=>sim.snapshot().pulse!;

describe('v3.2 硬核运营',()=>{
 it('分别折算屏显客流与实收票款，对真实线网调价产生双向分担率变化',()=>{
  const sample={time:28800,fareRevenue:2000,energyYuan:100};
  expect(LIVE_DEMAND_SCALE).toBe(1);
  expect(FARE_SETTLEMENT_SCALE).not.toBe(MACRO_RIDER_SCALE);
  expect(dailyAccountsFromSnapshot(sample,20).fare).toBeCloseTo(2000*FARE_SETTLEMENT_SCALE*18/1e8);
  const c=takeOver(2026);
  const sim=(fare:number,perKm:number)=>{
   const policies=c.network.lines.map(l=>({...defaultSchedule(l.id),cars:l.formation==='8A'?8:6,fare,perKm}));
   return new Simulation(c.network,cityBuildings,2026,0,policies,[],c.tod,undefined,LIVE_DEMAND_SCALE);
  };
  const low=sim(2,.16),high=sim(4,.32),base=sim(3,.24);
  for(const model of [low,base,high])for(let i=0;i<120;i++)model.spawn();
  expect(low.stats().share).toBeGreaterThan(base.stats().share);
  expect(high.stats().share).toBeLessThan(base.stats().share);
  const cohort=base.pops.findIndex(p=>p.covered);
  expect(high.pops[cohort].fare).toBeGreaterThan(low.pops[cohort].fare);
 },20000);

 it('17 线满密度运行 10 分钟和 8 小时，票款、电费、运维及净收支均处于目标量级',()=>{
  setEngineering(engineering);
  const c=takeOver(2026);
  const sim=new Simulation(c.network,cityBuildings,2026,0,[],engineering.roads,c.tod,undefined,LIVE_DEMAND_SCALE);
  sim.launchBasicService(c.network.lines.map(l=>l.id));
  const accounts=()=>{
   const s=sim.snapshot();
   return monthlyAccounts(c,s.stationTraffic!,dailyAccountsFromSnapshot(s,sim.stations.length,c.year));
  };
  const verifyMonth=(minutes:number)=>{
   const {fare,energy,maintenance,net}=accounts();
   const coverage=fare/(-energy-maintenance);
   expect(Math.abs(energy),minutes+' 分钟电费').toBeLessThan(1);
   expect(-energy).toBeGreaterThanOrEqual(.35);
   expect(-energy).toBeLessThanOrEqual(.65);
   expect(-maintenance).toBeGreaterThanOrEqual(1.5);
   expect(-maintenance).toBeLessThanOrEqual(2.2);
   expect(fare).toBeGreaterThanOrEqual(1.45);
   expect(fare).toBeLessThanOrEqual(1.90);
   expect(coverage).toBeGreaterThanOrEqual(.65);
   expect(coverage).toBeLessThanOrEqual(.85);
   expect(net).toBeGreaterThan(-5);
  };

  sim.step(120);
  expect(accounts().net).toBeGreaterThanOrEqual(-1.5);
  expect(accounts().net).toBeLessThanOrEqual(.5);
  sim.step(480);
  expect(sim.fareRevenue).toBeGreaterThan(0);
  verifyMonth(10);

  sim.step(7200-600);
  const peak=sim.snapshot(),traffic=peak.stationTraffic!;
  expect(Math.max(...Object.values(peak.stationQueues!))).toBeGreaterThanOrEqual(720);
  expect(peak.sections.some(s=>(s.load??0)>.85)).toBe(true);
  expect(accounts().net).toBeGreaterThanOrEqual(-1.5);
  expect(accounts().net).toBeLessThanOrEqual(.5);
  const developments=structuredClone(c);
  const sites=c.network.lines.flatMap(l=>l.stations)
   .filter(s=>!c.tod.some(t=>t.stationId===s.id))
   .sort((a,b)=>(traffic[b.id]??0)-(traffic[a.id]??0));
  for(const station of sites.slice(0,2))addTod(developments,station.id,'hub');
  expect(monthlyAccounts(developments,traffic,dailyAccountsFromSnapshot(peak,sim.stations.length,c.year)).net).toBeGreaterThan(0);

  sim.step(8*3600-7200);
  verifyMonth(480);
  const late=sim.snapshot();
  expect(monthlyAccounts(developments,late.stationTraffic!,dailyAccountsFromSnapshot(late,sim.stations.length,c.year)).net).toBeGreaterThan(0);
  sim.step(17*3600-1-8*3600);
  const dailyRiders=sim.snapshot().dailyRail!*MACRO_RIDER_SCALE;
  expect(dailyRiders).toBeGreaterThanOrEqual(5_500_000);
  expect(dailyRiders).toBeLessThanOrEqual(9_500_000);
 },60000);

 it.each([true,false])('首次登车即收票，跨线续乘按付费区规则扣费（付费通道 %s）',paid=>{
  const a=route('甲',[origin,offset(origin,1200,0)]);
  const b=route('乙',[offset(origin,1220,0),offset(origin,2420,0)]);
  const network={...blank(),lines:[a,b]};
  if(paid)network.passages.push({id:'join',kind:'transfer',from:a.stations[1].id,to:b.stations[0].id,
   points:[a.stations[1].position,b.stations[0].position]});
  const policies=[{...defaultSchedule(a.id),fareMode:'flat' as const},
   {...defaultSchedule(b.id),fareMode:'flat' as const,fare:4}];
  const sim=new Simulation(network,[],2026,0,policies);
  const path=sim.route(0,3).path,fares:number[]=[];
  expect(sim.fare(path,fares)).toBe(paid?2:6);
  const busOnly={origin:[114.4,22.7] as Point,destination:[114.5,22.7] as Point,district:'对照',weight:1,
   path:[],access:60,egress:30,ground:3600,rail:Infinity,fare:0,covered:false};
  sim.pops.push(busOnly,{...busOnly,origin,destination:b.stations[1].position,path,covered:true});
  sim.demandCount=1;
  const rider:Simulation['groups'][number]={id:1,n:10,pop:1,path,fare:paid?2:6,fares,nextFare:0,farePaid:false,
   phase:'walk',stage:0,remaining:0,born:sim.time,missed:0,train:-1,elapsed:0,legs:[]};
  sim.sequence=1;
  sim.generated=rider.n;
  sim.enqueue(rider);
  sim.groups.push(rider);
  sim.dispatch(0);
  expect(sim.arrived).toBe(0);
  expect(sim.fareRevenue).toBe(20);
  expect(rider.farePaid).toBe(true);

  const resumed=new Simulation(network,[],2026,1,policies);
  resumed.pops.push(busOnly);
  resumed.continueFrom(sim);
  resumed.step(1100);
  expect(resumed.arrived).toBe(10);
  expect(resumed.fareRevenue).toBe(paid?20:60);
 });

 it('接管现金、历史城建债和存量物业守恒，兼容旧版 v3 存档',()=>{
  const first=takeOver();
  expect(first.cash).toBe(425);
  expect(first.debt).toBe(0);
  expect(creditLimit(first)).toBe(220);
  for(const year of [2004,2011,2016,2022,2026]){
   const c=takeOver(year);
   expect(c.debt/creditLimit(c)).toBeGreaterThanOrEqual(.27-1e-10);
   expect(c.debt/creditLimit(c)).toBeLessThanOrEqual(.345+1e-10);
   expect(c.tod.length).toBeGreaterThan(0);
   expect(c.entries).toEqual([]);
   expect(validateSave(c).cash).toBe(c.openingCash);
  }
  const latest=takeOver(2026);
  expect(latest.cash).toBe(520);
  expect(latest.debt/creditLimit(latest)).toBeCloseTo(.345);
  expect(latest.network.lines).toHaveLength(17);
  const sandbox=newAtlasCampaign(history,2026,true);
  expect(sandbox.debt).toBe(0);
  expect(sandbox.network.lines).toEqual([]);
  first.schedules=[defaultSchedule('legacy')];
  expect(validateSave(first).schedules).toEqual(first.schedules);
 });

 it('2/8 号线在莲塘按实扣款贯通，行程可保持同一列车并支持随时取消',()=>{
  const c=takeOver(2026),a=c.network.lines.find(l=>l.name==='2号线')!,b=c.network.lines.find(l=>l.name==='8号线')!;
  expect(throughJunction(a,b)?.from.name).toBe('莲塘');
  const before=c.cash;
  setThrough(c,b.id,a.id);
  expect(c.cash).toBeCloseTo(before-1.6);
  const sim=new Simulation(c.network,[],2026,0,c.schedules);
  const line=sim.bp.lines.findIndex(l=>l.id===b.id);
  sim.dispatch(line);
  const stops=stationIds(sim,sim.trains[0]);
  expect(stops).toEqual([...b.stations].reverse().concat([...a.stations].reverse()).map(s=>s.id));
  const path=sim.route(sim.stations.findIndex(s=>s.id===b.stations[1].id),
   sim.stations.findIndex(s=>s.id===a.stations.at(-2)!.id)).path;
  expect(path.length).toBe(3);
  expect(path.every(id=>sim.edges[id].line>=0)).toBe(true);
  setThrough(c,b.id,'');
  expect(c.schedules.find(s=>s.lineId===b.id)?.through).toBe('');
  const independent=new Simulation(c.network,[],2026,0,c.schedules);
  independent.dispatch(line);
  expect(stationIds(independent,independent.trains[0])).toEqual(b.stations.map(s=>s.id));
 });

 it('两个区间端点付费升级，小交路双向运行，同时按自选站表停快车',()=>{
  const c=takeOver(),line=corridor('骨干'),[a,b,d,e,f,g]=line.stations;
  c.network={...blank(),lines:[line]};
  const before=c.cash;
  setShortTurn(c,line.id,b.id,e.id);
  expect(c.cash).toBeCloseTo(before-1.2);
  expect(c.network.lines[0].stations.filter(s=>s.trackwork==='turnback').map(s=>s.id)).toEqual([b.id,e.id]);
  expect(()=>setShortTurn(c,line.id,e.id,b.id)).toThrow('折返');
  setExpress(c,line.id,true,d.id);
  c.schedules[0].expressStops=[a.id,d.id,g.id];
  const sim=new Simulation(c.network,[],2026,0,c.schedules);
  for(let i=0;i<4;i++)sim.dispatch(0);
  expect(stationIds(sim,sim.trains[2])).toEqual([b.id,d.id,e.id]);
  expect(stationIds(sim,sim.trains[3])).toEqual([e.id,d.id,b.id]);
  expect(Array.from({length:6},(_,i)=>sim.stopsAt(sim.trains[0],i))).toEqual([true,false,true,false,false,true]);
  expect(sim.stopsAt(sim.trains[3],0)).toBe(true);
  expect(sim.stopsAt(sim.trains[3],2)).toBe(true);
  const zones=[[a,g].map(s=>({id:s.id,name:s.name,position:s.position}))];
  const all={...c.schedules[0],expressStops:[a,b,d,e,f,g].map(s=>s.id)};
  const local=assessMandateTravel(c.network,'full',zones,[all]);
  const express=assessMandateTravel(c.network,'full',zones,c.schedules);
  expect(express.minutes[0]).toBeLessThan(local.minutes[0]);
  expect(validateSave(c).schedules).toEqual(c.schedules);
 });

 it('在既有轨道增设车站，扣除站体和通道费用且在途列车热更新',()=>{
  const c=takeOver(),line=route('主线',[origin,offset(origin,1800,0),offset(origin,3300,0)]);
  const middle=curve(line,line.segments[0]).points[32];
  const peer=route('邻线',[offset(middle,0,120),offset(middle,0,1400)]);
  setEngineering({buildings:[],land:[],hills:[],roads:[{name:'深南大道',points:[origin,line.stations[1].position]}]});
  c.network={...blank(),lines:[line,peer]};
  const before=c.cash,live=new Simulation(c.network,[],2026);
  live.dispatch(0);
  live.step(65);
  const train=live.trains[0],position=live.trainPosition(train);
  const result=infillStation(c,line.segments[0].id,middle);
  expect(result.station.name).toBe('深南站');
  expect(result.transfers).toBe(1);
  expect(result.cost).toBeGreaterThan(1.8);
  expect(c.cash).toBeCloseTo(before-result.cost);
  expect(c.network.lines[0].segments).toHaveLength(3);
  expect(paidTransfers(c.network).has(transferKey(result.station.id,peer.stations[0].id))).toBe(true);
  expect(validateSave(c).network.lines[0].stations).toHaveLength(4);
  const next=new Simulation(c.network,[],2026,1);
  next.continueFrom(live);
  const migrated=next.trains.find(t=>t.id===train.id)!;
  expect(migrated).toBeDefined();
  expect(stationIds(next,migrated)).toContain(result.station.id);
  expect(next.trainPosition(migrated)[0]).toBeCloseTo(position[0],3);
  expect(next.time).toBe(live.time);
  expect(()=>infillStation(c,line.segments[0].id)).toThrow('运营区间');
  setEngineering(engineering);
 });

 it('台风只限制高架和地面，物理抵达更慢，隧道与浅埋恢复原时速无偏差',()=>{
  const c=takeOver(),august=2026*12+7;
  const exposed=route('高架',[origin,offset(origin,3000,0)],'elevated');
  const tunnel=route('地下',exposed.stations.map(s=>offset(s.position,0,1500)),'tunnel');
  const surface=route('地面',exposed.stations.map(s=>offset(s.position,0,3000)),'surface');
  const cut=route('浅埋',exposed.stations.map(s=>offset(s.position,0,4500)),'cut');
  c.network={...blank(),lines:[exposed,tunnel,surface,cut]};
  const quiet=new Simulation(c.network,[],2026),storm=new Simulation(c.network,[],2026,0,[],[],[],august);
  expect(quiet.snapshot().pulse).toBeUndefined();
  const velocity=()=>storm.edges.filter(e=>e.line>=0&&e.a<e.b).map(e=>Math.round(e.limit*3.6));
  expect(velocity()).toEqual([45,100,45,100]);
  expect(storm.groundTime(origin,exposed.stations[1].position)).toBeCloseTo(quiet.groundTime(origin,exposed.stations[1].position)*1.55);
  storm.step(90);
  quiet.step(90);
  expect(storm.trains[0].velocity*3.6).toBeCloseTo(45);
  expect(storm.trains[0].progress).toBeLessThan(quiet.trains[0].progress);
  expect(storm.trains[1].progress).toBeCloseTo(quiet.trains[1].progress);
  expect(observation(storm)).toEqual({month:august,affectedStations:4,peakQueue:0});
  storm.setPulseMonth(august+1);
  expect(velocity()).toEqual([25,100,25,100]);
  storm.setPulseMonth(august+3);
  expect(velocity()).toEqual([100,100,100,100]);
  c.year=2026;c.month=7;
  c.pulse={month:august,affectedStations:4,peakQueue:899};
  advance(c);
  expect(c.entries.filter(e=>e.label.includes('抗台保通嘉奖')).map(e=>e.amount)).toEqual([18]);
  c.pulse={month:august+1,affectedStations:4,peakQueue:900};
  advance(c);
  advance(c);
  expect(c.entries.filter(e=>e.label.includes('嘉奖'))).toHaveLength(1);
 });

 it('口岸与会展按月份和年代增重，未到启用年代的会展不会被标记',()=>{
  const border=2026*12+9,rohu:Point=[114.118,22.532];
  const buildings:BuildingBox[]=[['port',rohu[0],rohu[1],rohu[0]+.0001,rohu[1]+.0001,35]];
  const sim=new Simulation(blank(),buildings,2026,0,[],[],[],border);
  expect(sim.pops[0].pulseWeight).toBe(1.8);
  sim.setPulseMonth(border+2);
  expect(sim.pops[0].pulseWeight).toBe(1);
  expect(cityPulse(2010*12+10)).toBeUndefined();
  expect(cityPulse(2016*12+10)?.zones.some(z=>z.name==='国展')).toBe(false);
  expect(cityPulse(2026*12+10)?.demandFactor).toBe(1.9);
  expect(cityPulse(2026*12)?.zones.map(z=>z.name)).toEqual(['深圳北站']);
 });
});
