import {beforeAll,describe,expect,it} from 'vitest';
import engineeringJson from '../public/data/engineering.json';
import historyJson from '../public/data/history.json';
import {activeEngineeringWorks,advance,advanceCampaignTime,completeWork,expandLine,infillStation,newAtlasCampaign,
 realignLineCurves,realignQuote,realignSegment,removeRail,restoreWorkTurnback,setShortTurn,validateSave} from '../src/campaign/model';
import {cityPulse,selectNetworkIncident} from '../src/campaign/pulses';
import {blank,makeStation,midpoint,offset,setEngineering} from '../src/engine';
import {Simulation} from '../src/simulation/kernel';
import {defaultSchedule} from '../src/simulation/types';
import type {BuildingBox,EngineeringData,HistoryData,Line,Point} from '../src/types';

const history=historyJson as unknown as HistoryData;
const center:Point=[114.051,22.566];
const accounts={fare:0,energy:0,maintenance:0};

function build(id:string,north=0):Line{
 const stations=Array.from({length:4},(_,i)=>({...makeStation(offset(center,i*1800,north),'6A',i+1),
  id:id+'-s'+i,name:id+'站'+i,trackwork:'double' as const}));
 return {id,name:id,formation:'6A',color:'#327d68',stations,segments:stations.slice(1).map((to,i)=>({
  id:id+'-e'+i,from:stations[i].id,to:to.id,control:midpoint(stations[i].position,to.position),method:'tunnel',
 }))};
}
function city(...lines:Line[]){
 const c=newAtlasCampaign(history,2026,true);
 c.infinite=false;
 c.network={...blank(),lines};
 c.schedules=lines.map(line=>defaultSchedule(line.id));
 return c;
}
function simulation(c:ReturnType<typeof city>,buildings:BuildingBox[]=[],month?:number){
 return new Simulation(c.network,buildings,c.year,0,c.schedules,[],c.tod,month,1,c.hubs,c.crossPlatforms,c.works,c.stationTenure);
}
function conserved(c:ReturnType<typeof city>){
 const copy=validateSave(JSON.parse(JSON.stringify(c)));
 expect(copy.cash).toBeCloseTo(copy.openingCash+copy.entries.reduce((sum,item)=>sum+item.amount,0),8);
 return copy;
}
beforeAll(()=>setEngineering(engineeringJson as unknown as EngineeringData));

describe('v3.8 运营不是挂机',()=>{
 it('半幅慢行保留同一交路，三个月按期付款，竣工当月暂停',()=>{
  const c=city(build('A')),normal=simulation(c),segment=c.network.lines[0].segments[1];
  const {work}=infillStation(c,segment.id,undefined,'night');
  expect(work).toMatchObject({mode:'night',months:3,elapsed:0,paid:0});
  expect(c.entries).toHaveLength(0);
  expect(()=>expandLine(c,'A',8,'night')).toThrow('在建改造');
  expect(()=>removeRail(c,'A',{kind:'line'})).toThrow();
  const active=simulation(c);
  const edge=active.edges.find(e=>e.segmentId===segment.id)!;
  expect(edge.limit).toBeCloseTo(normal.edges.find(e=>e.segmentId===segment.id)!.limit*.7);
  expect(edge.seconds).toBeGreaterThan(normal.edges.find(e=>e.segmentId===segment.id)!.seconds);
  active.dispatch(0);
  expect(active.trains[0].route.some(id=>active.edges[id]===edge)).toBe(true);
  expect(active.route(0,3).path).toHaveLength(3);
  advance(c);
  expect(work!.elapsed).toBe(1);
  expect(work!.paid).toBeCloseTo(work!.cost/3);
  expect(c.network.lines[0].stations).toHaveLength(4);
  expect(conserved(c).works?.[0].paid).toBeCloseTo(work!.paid);
  expect(advanceCampaignTime(c,12,null,accounts)).toMatchObject({paused:true,notice:expect.stringContaining('改造竣工 ·')});
  expect(work!.paid).toBe(work!.cost);
  expect(c.network.lines[0].stations).toHaveLength(5);
  expect(activeEngineeringWorks(conserved(c))).toHaveLength(0);
 });
 it('封闭便宜 15%，封锁中段并按折返配线开行；补装后可热恢复及结清',()=>{
  const line=build('B');
  line.stations[1].trackwork='none';
  line.stations[2].trackwork='none';
  const c=city(line),nightCity=city(structuredClone(line));
  const {work}=infillStation(c,'B-e1',undefined,'closure');
  expect(work!.months).toBe(2);
  expect(work!.cost).toBeCloseTo(infillStation(nightCity,'B-e1',undefined,'night').cost*.85);
  const blocked=simulation(c);
  blocked.dispatch(0);
  expect(blocked.trains).toHaveLength(0);
  expect(blocked.snapshot().lines[0]).toMatchObject({workSections:0,turnbackNeeded:['B-s1','B-s2']});
  expect(blocked.edges.find(e=>e.segmentId==='B-e1')?.closed).toBe(true);
  expect(blocked.route(0,3).path).toHaveLength(0);
  const before=c.cash;
  restoreWorkTurnback(c,'B','B-s2');
  expect(c.cash).toBeLessThan(before);
  const half=simulation(c);
  half.continueFrom(blocked);half.dispatch(0);half.dispatch(0);
  expect(half.snapshot().lines[0]).toMatchObject({workSections:1,turnbackNeeded:['B-s1']});
  expect(half.trains).toHaveLength(2);
  expect(half.trains.every(train=>train.route.every(id=>half.edges[id].segmentId==='B-e2'))).toBe(true);
  const resumed=simulation(c);
  advance(c);
  expect(work!.paid).toBeCloseTo(work!.cost/2);
  const remaining=work!.cost-work!.paid,beforeFinish=c.cash;
  completeWork(c,work!.id);completeWork(c,work!.id);
  expect(c.cash).toBeCloseTo(beforeFinish-remaining);
  expect(conserved(c).network.lines[0].stations).toHaveLength(5);
  expect(resumed.snapshot().lines[0].workSections).toBe(1);
  removeRail(c,'B',{kind:'line'});
  expect(conserved(c).works).toEqual([]);
 });
 it('两侧已配折返可各自运行，扩编封闭时可快速完成且旧立即接口仍返回数值',()=>{
  const c=city(build('C')),closure=infillStation(c,'C-e1',undefined,'closure').work!;
  const live=simulation(c);
  for(let i=0;i<4;i++)live.dispatch(0);
  expect(live.snapshot().lines[0].workSections).toBe(2);
  expect(new Set(live.trains.flatMap(t=>t.route.map(id=>live.edges[id].segmentId)))).toEqual(new Set(['C-e0','C-e2']));
  completeWork(c,closure.id);
  const legacy=city(build('D'));const oldCost=expandLine(legacy,'D',8);
  expect(typeof oldCost).toBe('number');
  const scheduled=city(build('D')),night=expandLine(scheduled,'D',8,'night').work!;
  expect(night.months).toBe(4);
  expect(night.cost).toBeCloseTo(oldCost);
  expect(scheduled.network.lines[0].formation).toBe('6A');
  completeWork(scheduled,night.id);
  expect(scheduled.network.lines[0].formation).toBe('8A');
  expect(scheduled.schedules[0].cars).toBe(8);
  expect(conserved(scheduled).works?.[0].elapsed).toBe(4);
 });
 it('单段和全线扩径使用不同工期，并拒绝首期资金不足',()=>{
  const line=build('E');
  line.stations[1]= {...line.stations[1],position:offset(center,1500,0)};
  line.segments[0].control=offset(midpoint(center,line.stations[1].position),0,950);
  line.segments[1].control=midpoint(line.stations[1].position,line.stations[2].position);
  expect(realignQuote(line,line.segments[0])).toBeTruthy();
  const c=city(line),cheap=city(structuredClone(line)),batch=city(structuredClone(line));
  cheap.cash=cheap.openingCash=.01;
  expect(()=>realignSegment(cheap,'E','E-e0','closure')).toThrow('首期');
  const single=realignSegment(c,'E','E-e0','closure').work!;
  expect(single.months).toBe(1);
  const whole=realignLineCurves(batch,'E','night').work!;
  expect(whole.months).toBe(3);
  expect(single.cost).toBeCloseTo(whole.cost*.85);
  const stop=advanceCampaignTime(c,1,null,accounts);
  expect(stop.notice).toContain('改造竣工');
  expect(conserved(c).network.lines[0].segments[0].easement).toBeTruthy();
 });
 it('确实留乘时 EMA 上升，后续乘客转向地面，并且未占用的座位仍可售票',()=>{
  const c=city(build('F')),sim=simulation(c),e=sim.edges[0],origin=sim.stations[e.a].position,destination=sim.stations[e.b].position;
  const rail=sim.groundTime(origin,destination)-5;
  sim.pops.push({origin,destination,district:'测试',weight:50,path:[0],access:0,egress:0,ground:rail+5,rail,fare:2,covered:true,congestionPenalty:0});
  sim.groups.push({id:100,n:3000,pop:0,phase:'queue',stage:0,remaining:0,born:sim.time,missed:0,train:-1,
   elapsed:0,legs:[{kind:'queue',label:'候车',seconds:0,points:[origin]}],path:[0],fare:2,fares:[2],nextFare:0,farePaid:false});
  sim.queues[e.a].push(100);
  sim.dispatch(0);
  expect(sim.groups[0].missed).toBe(1);
  expect(sim.pops[0].congestionPenalty).toBeCloseTo(49);
  expect(sim.fareRevenue).toBeGreaterThan(0);
  sim.board(sim.trains[0]);
  expect(sim.groups[0].missed).toBe(1);
  sim.sequence=1;sim.spawn();
  expect(sim.snapshot().stats.divertedToGround).toBeGreaterThan(0);
  expect(sim.ground).toBe(200);
 });
 it('站区运营满 6—18 个月逐步诱导至 35%，月龄仅对运营站累计且封顶 24',()=>{
  const c=city(build('G'),build('H',2800));
  c.schedules[1].purchased=0;
  const [x,y]=center,buildings:BuildingBox[]=[['家',x-.00012,y-.0001,x+.00012,y+.0001,18]];
  const base=simulation(c,buildings).pops[0].weight;
  expect(conserved(c).stationTenure).toBeUndefined();
  for(let i=0;i<6;i++)advance(c);
  expect(simulation(c,buildings).pops[0].weight).toBeCloseTo(base);
  for(let i=0;i<6;i++)advance(c);
  expect(simulation(c,buildings).pops[0].weight/base).toBeCloseTo(1.175);
  for(let i=0;i<6;i++)advance(c);
  expect(simulation(c,buildings).pops[0].weight/base).toBeCloseTo(1.35);
  for(let i=0;i<10;i++)advance(c);
  expect(conserved(c).stationTenure).toMatchObject({'G-s0':24});
  expect(c.stationTenure?.['H-s0']).toBeUndefined();
  expect(()=>validateSave({...c,stationTenure:{'G-s0':25}})).toThrow();
 });
 it('故障在无城市脉冲月份确定触发；信号、道岔分别降速，推进自动暂停',()=>{
  const c=city(build('J'),build('K',3500));
  c.month=1;
  const stop=advanceCampaignTime(c,12,null,accounts);
  expect(stop).toMatchObject({paused:true,notice:expect.stringContaining('突发运营事件 · 信号系统降级')});
  expect(c.month).toBe(2);
  const march=c.year*12+2,may=march+2;
  expect(selectNetworkIncident(c.network,c.schedules,march)).toEqual(selectNetworkIncident(c.network,c.schedules,march));
  expect(selectNetworkIncident(c.network,c.schedules,march-1)).toBeUndefined();
  expect(cityPulse(march-1)?.kind).toBe('border');
  expect(selectNetworkIncident(city(build('Z')).network,[],march)).toBeUndefined();
  for(const [month,kind,speed,wait] of [[march,'signal',40,0],[may,'outage',35,110]] as const){
   const sim=simulation(c,[],month),incident=sim.snapshot().incident!;
   expect(incident).toMatchObject({kind,speed,wait});
   const edge=sim.edges.find(item=>item.segmentId===incident.segmentId)!;
   expect(edge.limit*3.6).toBeCloseTo(speed);
   expect(edge.entryWait??0).toBe(wait);
   if(wait){
    const quiet=simulation(c);
    expect(edge.seconds-quiet.edges.find(item=>item.segmentId===incident.segmentId)!.seconds).toBeGreaterThan(wait);
   }
  }
 });
 it('实际观测到断点外的小交路后结算救援奖励，存档往返且只支付一次',()=>{
  const c=city(build('L'),build('M',3500));
  c.month=4;
  const month=c.year*12+c.month,incident=selectNetworkIncident(c.network,c.schedules,month)!;
  const line=c.network.lines.find(item=>item.id===incident.lineId)!;
  setShortTurn(c,line.id,line.stations[0].id,line.stations[1].id);
  const sim=simulation(c,[],month);
  sim.step(360);
  expect(sim.snapshot().incidentObs).toMatchObject({bypassed:true,samples:360,peakQueue:0});
  expect(sim.trains.some(train=>train.route.every(id=>sim.edges[id].segmentId!==incident.segmentId))).toBe(true);
  c.incidentObs=sim.snapshot().incidentObs;
  const saved=conserved(c);
  advance(saved);advance(saved);
  const rewards=saved.entries.filter(entry=>entry.label.includes('应急疏运嘉奖'));
  expect(rewards).toHaveLength(1);
  expect(rewards[0]).toMatchObject({account:'OPEX',amount:12});
  expect(saved.incidentObs).toBeUndefined();
  conserved(saved);
 });
});