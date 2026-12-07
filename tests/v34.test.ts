import fs from 'node:fs';
import {describe,expect,it,vi} from 'vitest';
import {blank,distance,offset,validateBlueprint} from '../src/engine';
import {addTod,newAtlasCampaign,provision,recordLine,setThrough,setYService,splitLine,validateSave} from '../src/campaign/model';
import {assessMandateTravel} from '../src/campaign/mandateTravel';
import {dailyAccountsFromSnapshot} from '../src/simulation/accounts';
import {congestionCause,rankLines} from '../src/simulation/diagnostics';
import {Simulation,hasTurnback,yJunction} from '../src/simulation/kernel';
import {lineSchedule,type YService} from '../src/simulation/types';
import type {Blueprint,HistoryData,Line,Point} from '../src/types';

const history=JSON.parse(fs.readFileSync('public/data/history.json','utf8')) as HistoryData;
const initial=history.records[0];
const corridor:Point[]=[[114.039,22.568],[114.057,22.568],[114.075,22.568],[114.093,22.568],[114.112,22.568]];
const branchPoints:Point[]=[[114.075,22.569],[114.071,22.583],[114.076,22.599]];
const route=(id:string,name:string,points:Point[])=>recordLine({...initial,name,stations:points.map((position,i)=>({
 id:id+'-s'+i,name:name+'站'+(i+1),position,
}))},id);
const blueprint=(...lines:Line[]):Blueprint=>({...blank(),lines});
const index=(sim:Simulation,id:string)=>sim.stations.findIndex(s=>s.id===id);
const trip=(sim:Simulation,from:string,to:string)=>sim.route(index(sim,from),index(sim,to));
const edge=(sim:Simulation,from:string,to:string)=>sim.edges.findIndex(e=>e.a===index(sim,from)&&e.b===index(sim,to));
const termini=(sim:Simulation,t:Simulation['trains'][number])=>[
 sim.stations[sim.edges[t.route[0]].a].id,sim.stations[sim.edges[t.route.at(-1)!].b].id,
];
function queue(sim:Simulation,path:number[],n:number,missed=0){
 const from=sim.edges[path[0]].a,id=++sim.sequence,fares:number[]=[];
 const fare=sim.fare(path,fares),origin=sim.stations[from].position,destination=sim.stations[sim.edges[path.at(-1)!].b].position;
 const pop=sim.pops.length;
 sim.pops.push({origin,destination,district:'测试',weight:0,path,covered:false,access:0,egress:0,ground:3000,rail:1000,fare});
 const group={id,pop,n,missed,path,phase:'queue' as const,stage:0,remaining:0,born:sim.time,train:-1,elapsed:0,
  fare,fares,nextFare:0,farePaid:false,legs:[{label:'候车',seconds:0,kind:'queue' as const,points:[origin]}]};
 sim.groups.push(group);sim.queues[from].push(id);
 return group as Simulation['groups'][number];
}

describe('候车诊断与线网体检',()=>{
 it('只为 120 人及以上候车站输出人数加权的前三去向和留乘比例',()=>{
  const main=route('main','2号线',corridor),branch=route('branch','10号线',branchPoints);
  const sim=new Simulation(blueprint(main,branch),[],2026);
  const [a,b,c,d,e]=main.stations.map(s=>s.id),[fork,remote]=branch.stations.map(s=>s.id);
  const transfer=[edge(sim,a,b),edge(sim,b,c),edge(sim,c,fork),edge(sim,fork,remote)];
  expect(transfer.every(i=>i>=0)).toBe(true);
  queue(sim,trip(sim,a,b).path,18);
  queue(sim,trip(sim,a,d).path,40,2);
  queue(sim,trip(sim,a,e).path,92);
  queue(sim,transfer,50,1);
  queue(sim,trip(sim,b,c).path,119);
  const snapshot=sim.snapshot(),diagnostic=snapshot.stationDiagnostics![a];
  expect(snapshot.stationQueues?.[a]).toBe(200);
  expect(snapshot.stationDiagnostics?.[b]).toBeUndefined();
  expect(diagnostic.missedShare).toBe(.45);
  expect(diagnostic.destinations.map(({stationId,kind,share})=>[stationId,kind,share])).toEqual([
   [e,'destination',.46],[c,'transfer',.25],[d,'destination',.2],
  ]);
  const cfg=lineSchedule(main),stats=snapshot.lines[0];
  expect(congestionCause(diagnostic,stats,cfg,true)).toBe('列车满载留乘');
  expect(congestionCause({...diagnostic,missedShare:0},stats,cfg,false)).toBe('高峰发车间隔过疏');
  expect(congestionCause({...diagnostic,missedShare:0},stats,cfg,true)).toBe('邻近异线未接通付费区换乘');
  expect(congestionCause({...diagnostic,missedShare:0},{...stats,trains:10},{...cfg,purchased:10},true)).toBe('存车位已满无法增发');
 });

 it('按实收票款、牵引电耗与站务分摊，单线月净额合计等于全网日常运营净额',()=>{
  const main=route('main','2号线',corridor),branch=route('branch','10号线',branchPoints);
  const sim=new Simulation(blueprint(branch,main),[],2026);
  queue(sim,trip(sim,main.stations[0].id,main.stations[1].id).path,730);
  queue(sim,trip(sim,branch.stations[0].id,branch.stations[1].id).path,250);
  sim.fareDemand=8400; // Opening forecast remains larger than actual receipts.
  sim.dispatch(0);sim.dispatch(1);sim.step(65);
  const sample=sim.snapshot(),stats=new Map(sample.lines.map(line=>[line.id,line]));
  const net=dailyAccountsFromSnapshot(sample,8,2026);
  expect(sample.lines.reduce((n,l)=>n+l.monthlyNet,0)).toBeCloseTo(30*(net.fare-net.energy-net.maintenance),9);
  expect(sample.lines.reduce((n,l)=>n+l.fareRevenue,0)).toBeCloseTo(sample.fareRevenue!,9);
  expect(sample.lines.reduce((n,l)=>n+l.energyYuan,0)).toBeCloseTo(sample.energyYuan!,9);
  expect(stats.get(main.id)?.dailyRiders).toBeGreaterThan(stats.get(branch.id)!.dailyRiders);
  expect(rankLines([branch,main],stats,'number').map(l=>l.id)).toEqual([main.id,branch.id]);
  expect(rankLines([branch,main],stats,'peakLoad')[0].id).toBe(main.id);
  expect(rankLines([branch,main],stats,'dailyRiders')[0].id).toBe(main.id);
  expect(rankLines([branch,main],stats,'monthlyNet')[0].id).toBe(main.id);
 });
});

describe('运营中间站拆分',()=>{
 it('保留资产与车辆总数，按物理轨道迁移车辆和跨拆分站乘客，并可重新开通贯通',()=>{
  const c=newAtlasCampaign(history,2026,true),line=route('main','2号线',corridor);
  c.network=provision(blueprint(line));
  const [first,,pivot,,last]=line.stations;
  const depot=structuredClone(c.network.depots[0]);
  c.network.depots.push({...depot,id:'rear-depot',connection:{stationId:last.id,point:last.position},
   polygon:depot.polygon.map(p=>offset(p,distance(first.position,last.position),0))});
  addTod(c,last.id);addTod(c,'rear-depot','depot');addTod(c,pivot.id);
  c.schedules=[{...lineSchedule(line),purchased:13}];
  const before=new Simulation(c.network,[],2026,0,c.schedules);
  const group=queue(before,trip(before,first.id,last.id).path,320);
  before.launchBasicService([line.id]);before.step(45);
  expect(group.phase).toBe('ride');
  const cash=c.cash,entries=c.entries.length,assets=structuredClone(c.tod);
  const rear=splitLine(c,line.id,pivot.id),[front]=c.network.lines;
  const duplicate=rear.stations[0];
  expect(front.stations.map(s=>s.id)).toEqual(line.stations.slice(0,3).map(s=>s.id));
  expect(rear.stations.slice(1).map(s=>s.id)).toEqual(line.stations.slice(3).map(s=>s.id));
  expect(duplicate.id).not.toBe(pivot.id);
  expect(duplicate).toMatchObject({name:pivot.name,platform:pivot.platform});
  expect(distance(duplicate.position,pivot.position)).toBeLessThan(6);
  expect(hasTurnback(front.stations.at(-1)!)&&hasTurnback(duplicate)).toBe(true);
  expect(c.network.passages.at(-1)).toMatchObject({from:pivot.id,to:duplicate.id,kind:'transfer'});
  expect(c.network.depots.at(-1)?.connection?.stationId).toBe(last.id);
  expect(c.tod).toEqual(assets);
  expect(c.cash).toBe(cash);expect(c.entries).toHaveLength(entries);
  expect(c.schedules.reduce((n,s)=>n+s.purchased,0)).toBe(13);
  expect(validateBlueprint(c.network)).toEqual(c.network);
  expect(validateSave(c).cash).toBe(cash);
  const after=new Simulation(c.network,[],2026,1,c.schedules);
  after.continueFrom(before);
  expect(after.trains.map(t=>t.id)).toEqual(before.trains.map(t=>t.id));
  expect(after.trains.some(t=>after.bp.lines[t.line].id===rear.id)).toBe(true);
  for(const train of after.trains){
   const old=before.trains.find(t=>t.id===train.id)!;
   expect(distance(before.trainPosition(old),after.trainPosition(train))).toBeLessThan(8);
  }
  const migrated=after.groups.find(g=>g.id===group.id)!;
  expect(migrated.phase).toBe('ride');
  expect(migrated.path.some(i=>after.edges[i].line<0&&after.edges[i].paid)).toBe(true);
  after.step(350);
  expect(after.groups.find(g=>g.id===group.id)?.farePaid??true).toBe(true);
  setThrough(c,front.id,rear.id);
  expect(c.schedules.find(s=>s.lineId===front.id)?.through).toBe(rear.id);
  expect(validateSave(c).entries.at(-1)?.amount).toBe(-1.6);
 });

 it('从中间站创建继承制式的支线草稿，并用既有站锚点连接付费区',async()=>{
  vi.stubGlobal('window',{});vi.stubGlobal('localStorage',{getItem:()=>null,setItem:()=>{}});
  try{
   const {useStore}=await import('../src/store');
   const main=route('main','2号线',corridor),pivot=main.stations[2];
   useStore.setState({blueprint:blank(),past:[],future:[]});
   useStore.getState().branchLine(main,pivot.id);
   const {blueprint:plan,tool}=useStore.getState(),line=plan.lines[0];
   expect(tool).toBe('build');
   expect(line).toMatchObject({name:'2号线支线',formation:main.formation});
   expect(line.stations[0].position).toEqual(pivot.position);
   expect(plan.passages[0]).toMatchObject({kind:'transfer',from:line.stations[0].id,to:pivot.id});
   expect(validateBlueprint(plan).anchors?.[0].id).toBe(pivot.id);
  }finally{vi.unstubAllGlobals();}
 });
});

describe('Y 字主支线直通',()=>{
 it.each([2,1] as const)('%s:1 成对双向派车，直通乘客等对应车次，使命按直通时效计',ratio=>{
  const c=newAtlasCampaign(history,2026,true);
  const main=route('main','2号线',corridor),branch={...route('branch','2号线',branchPoints),name:'2号线支线'};
  c.network=provision(blueprint(main,branch));
  const [a,,junction,,z]=main.stations,[fork,,remote]=branch.stations;
  c.schedules=[{...lineSchedule(main),purchased:20}];
  const service:YService={branchId:branch.id,mainStationId:junction.id,branchStationId:fork.id,mainEnd:'start',ratio};
  const zones=[[a,junction,remote]];
  const independent=assessMandateTravel(c.network,'independent',zones,c.schedules);
  const balance=c.cash;
  setYService(c,main.id,service);
  expect(c.cash).toBeCloseTo(balance-1.6);
  const [liveMain,liveBranch]=c.network.lines;
  expect(yJunction(liveMain,liveBranch,service)).toMatchObject({from:{id:junction.id,trackwork:'link'},to:{id:fork.id,trackwork:'link'}});
  expect(validateSave(c).schedules[0].yService).toEqual(service);
  const sim=new Simulation(c.network,[],2026,0,c.schedules);
  const itinerary=trip(sim,a.id,remote.id);
  expect(itinerary.path.every(i=>sim.edges[i].line>=0)).toBe(true);
  const passenger=queue(sim,itinerary.path,500);
  for(let i=0;i<2*(ratio+1);i++)sim.dispatch(0);
  expect(sim.errors).toEqual(['','']);
  expect(sim.trains.slice(0,2*ratio).map(t=>termini(sim,t))).toEqual(
   Array.from({length:ratio},()=>[[a.id,z.id],[z.id,a.id]]).flat());
  expect(sim.trains.slice(-2).map(t=>termini(sim,t))).toEqual([[a.id,remote.id],[remote.id,a.id]]);
  expect(sim.trains.slice(0,2*ratio).every(t=>!t.passengers.includes(passenger.id))).toBe(true);
  expect(sim.trains.at(-2)?.passengers).toContain(passenger.id);
  expect(passenger.missed).toBe(0);
  const through=assessMandateTravel(c.network,'through',zones,c.schedules);
  expect(through.minutes[0]).toBeLessThan(independent.minutes[0]);
  expect(through.paid).toBe(true);
  setYService(c,main.id,{...service,mainEnd:'end'});
  expect(c.entries.filter(e=>e.label.includes('Y 字支线联络线'))).toHaveLength(1);
  const reversed=new Simulation(c.network,[],2026,1,c.schedules);
  for(let i=0;i<2*(ratio+1);i++)reversed.dispatch(0);
  expect(termini(reversed,reversed.trains.at(-2)!)).toEqual([z.id,remote.id]);
  setYService(c,main.id);
  expect(validateSave(c).schedules[0].yService).toBeUndefined();
 });
});
