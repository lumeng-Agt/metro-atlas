import {describe,expect,it,vi} from 'vitest';
import data from '../public/data/history.json';
import {blank,curve,evaluateSegment,icAvailable,IC_SPACING_HINT,makeStation,midpoint,offset,paidTransfers,transferKey} from '../src/engine';
import {atriumGroups,hubCluster} from '../src/interchanges';
import {ALL_MANDATES,finaleGrade,mandateMedals} from '../src/campaign/mandates';
import {assessMandateTravel} from '../src/campaign/mandateTravel';
import {advanceCampaignTime,bondRepayment,creditLimit,debtInterestRate,maxBondRepayment,monthlyAccounts,newAtlasCampaign,
 quote,removeRail,repayBond,upgradeHub,validateNewRail,validateSave} from '../src/campaign/model';
import {Simulation} from '../src/simulation/kernel';
import {lineSchedule,trainPrice} from '../src/simulation/types';
import {stationPreview} from '../src/smartPreview';
import {journeyEstimate} from '../src/campaign/atlasStats';
import type {Blueprint,Formation,HistoryData,Line,Method,Point} from '../src/types';

const history=data as unknown as HistoryData;
const location:Point=[114.060,22.568];
const accounts={fare:.045,energy:.004,maintenance:.008};
function route(id:string,points:Point[],formation:Formation='6A',method:Method='tunnel'):Line{
 const stations=points.map((position,i)=>({...makeStation(position,formation,i+1),id:id+'-s'+i,name:id+'站'+i}));
 return {id,name:id,formation,color:'#327d68',stations,segments:stations.slice(1).map((to,i)=>({
  id:id+'-e'+i,from:stations[i].id,to:to.id,control:midpoint(stations[i].position,to.position),method,
 }))};
}
const blueprint=(...lines:Line[]):Blueprint=>({...blank(),lines});
const sandbox=()=>newAtlasCampaign(history,2026,true);
const copySave=(c:ReturnType<typeof sandbox>)=>validateSave(JSON.parse(JSON.stringify(c)));
const dates=(year:number,month:number)=>[year,month];

describe('提前偿还城建债',()=>{
 it('融资支出守恒，跨过六成授信即时降息并提高总评',()=>{
  const c=newAtlasCampaign(history,1998);
  c.debt=creditLimit(c)*.65;
  const marginalAccounts={...accounts,fare:.027};
  const monthBefore=monthlyAccounts(c,{},marginalAccounts);
  expect(debtInterestRate(c)).toBe(.048);
  expect(finaleGrade(23,monthBefore.net)).toBe('卓越');
  const expected=bondRepayment(c,20)!;
  const previousCash=c.cash;
  expect(repayBond(c,20)).toEqual(expected);
  expect(c.entries.at(-1)).toMatchObject({account:'融资',amount:-20,label:'提前偿还城建债 · 降本减息'});
  expect(c.cash).toBeCloseTo(previousCash-20,9);
  expect(c.debt/creditLimit(c)).toBeLessThanOrEqual(.6);
  expect(debtInterestRate(c)).toBe(.034);
  const monthAfter=monthlyAccounts(c,{},marginalAccounts);
  expect(monthAfter.net-monthBefore.net).toBeCloseTo(expected.monthlySavings);
  expect(finaleGrade(23,monthAfter.net)).toBe('总规划师');
  expect(copySave(c).cash).toBe(c.cash);
 });
 it('按实际债务封顶，最大清偿保留现金分币，非法与超额支付不写入',()=>{
  const c=newAtlasCampaign(history,1998);
  c.debt=50;
  c.cash=c.openingCash=10.129;
  c.entries=[];
  expect(maxBondRepayment(c)).toBe(10.12);
  for(const amount of [0,-1,NaN,Infinity,50])expect(()=>repayBond(c,amount)).toThrow();
  expect(c.entries).toEqual([]);
  repayBond(c,maxBondRepayment(c));
  expect(c.cash).toBeCloseTo(.009,9);
  expect(copySave(c).debt).toBeCloseTo(39.88);
  c.debt=.005;
  expect(repayBond(c,100).pay).toBe(.005);
  expect(c.debt).toBe(0);
  expect(()=>repayBond(c,1)).toThrow();
  copySave(c);
 });
});

describe('IC 城际快线',()=>{
 it('按年份解锁，预览和竣工拒绝小于 1.2 km，旧存档仍可读取',()=>{
  const short=route('IC 短距',[location,offset(location,700,0)],'IC');
  const long=route('IC 合规',[location,offset(location,1200,0)],'IC');
  expect([icAvailable(2015),icAvailable(2016),icAvailable(1998,true)]).toEqual([false,true,true]);
  expect(()=>validateNewRail(blueprint(long),2015)).toThrow('2016');
  expect(()=>validateNewRail(blueprint(long),1998,true)).not.toThrow();
  expect(()=>validateNewRail(blueprint(long),2016)).not.toThrow();
  expect(()=>validateNewRail(blueprint(short),2026)).toThrow(IC_SPACING_HINT);
  const first={...short,stations:short.stations.slice(0,1),segments:[]};
  expect(stationPreview(blank(),short.stations[1].position,first,'IC').reason).toBe(IC_SPACING_HINT);
  expect(stationPreview(blank(),short.stations[1].position,first,'8A').reason).toBe('');
  const old=sandbox();
  old.network=blueprint(short);
  expect(copySave(old).network.lines[0].formation).toBe('IC');
 });
 it('200m 站台、八节与首配价格生效，长区间明显快于 8A',()=>{
  const points=[location,offset(location,8500,0),offset(location,17000,0)];
  const ic=route('城际',points,'IC'),metro=route('地铁',points,'8A');
  expect(ic.stations.every(s=>s.platform===200)).toBe(true);
  expect(lineSchedule(ic).cars).toBe(8);
  expect(trainPrice(8,'IC')).toBe(.55);
  expect(trainPrice(8)).toBe(.35);
  expect(quote(blueprint(ic)).fleet).toBeCloseTo(6*.55);
  expect(quote(blueprint(ic)).track).toBeCloseTo(quote(blueprint(metro)).track*1.25);
  expect(evaluateSegment(ic,ic.segments[0]).speed).toBe(160);
  expect(curve(metro,metro.segments[0]).speed).toBe(120);
  const sim=new Simulation(blueprint(ic,metro),[],2026);
  expect(sim.edges.find(e=>e.segmentId===ic.segments[0].id)!.seconds)
   .toBeLessThan(sim.edges.find(e=>e.segmentId===metro.segments[0].id)!.seconds*.85);
  expect(journeyEstimate(ic)!.rail).toBeLessThan(journeyEstimate(metro)!.rail);
 });
});

describe('综合换乘中庭',()=>{
 const a=route('东线',[location,offset(location,3100,0)]);
 const b=route('西线',[offset(location,-220,0),offset(location,-3500,0)]);
 const d=route('北线',[offset(location,-690,0),offset(location,-690,3600)]);
 const ids=[a,b,d].map(line=>line.stations[0].id);
 const fixture=()=>{
  const c=sandbox();
  c.network=blueprint(a,b,d);
  c.network.passages=[{id:'东西付费',from:ids[0],to:ids[1],kind:'transfer',points:[a.stations[0].position,b.stations[0].position]},
   {id:'西北付费',from:ids[1],to:ids[2],kind:'transfer',points:[b.stations[0].position,d.stations[0].position]}];
  return c;
 };
 it('以近邻与付费通道识别三线枢纽，补齐换乘，财务和存档守恒',()=>{
  const c=fixture(),cash=c.cash;
  expect(copySave(c).hubs).toBeUndefined();
  expect(hubCluster(c.network,ids[0]).lineCount).toBe(3);
  expect(hubCluster(c.network,a.stations[1].id).lineCount).toBe(1);
  expect(upgradeHub(c,ids[0])).toBe(1);
  const links=paidTransfers(c.network);
  expect(links.get(transferKey(ids[0],ids[2]))!.length).toBeCloseTo(690);
  expect(c.cash).toBeCloseTo(cash-4.5);
  expect(c.entries.at(-1)).toMatchObject({account:'CAPEX',amount:-4.5});
  expect(copySave(c).hubs).toEqual([ids[0]]);
  expect(()=>upgradeHub(c,ids[1])).toThrow('已扩建');
  expect(()=>validateSave({...c,hubs:['missing']})).toThrow('中庭');
  removeRail(c,a.id,{kind:'line'});
  expect(copySave(c).hubs).toEqual([]);
 });
 it('仿真与使命时效使用同一提速，站台 +60% 抗积压后取消该次拥挤延误',()=>{
  const c=fixture();
  const old=new Simulation(c.network,[],2026);
  upgradeHub(c,ids[0]);
  const enhanced=new Simulation(c.network,[],2026,0,[],[],[],undefined,1,c.hubs);
  expect(atriumGroups(c.network,c.hubs).size).toBe(3);
  const transfer=(sim:Simulation)=>sim.edges.find(e=>e.line===-1&&e.a===0&&e.b===2)!;
  expect(transfer(old).seconds).toBeCloseTo(220/1.25+30);
  expect(transfer(enhanced).seconds).toBeCloseTo(220/1.8+12);
  const targets=[[a.stations[1],b.stations[1]]];
  const normal=assessMandateTravel(c.network,'test-hub',targets);
  const rapid=assessMandateTravel(c.network,'test-hub',targets,[],new Set(),false,c.hubs);
  expect(rapid.paid).toBe(true);
  expect(normal.minutes[0]-rapid.minutes[0]).toBeCloseTo((transfer(old).seconds-transfer(enhanced).seconds)/60);
  for(const sim of [old,enhanced]){
   sim.groups.push({id:1,n:350,pop:0,phase:'queue',stage:0,remaining:0,born:0,missed:0,train:0,
    elapsed:0,legs:[],path:[sim.edges.indexOf(transfer(sim))],fare:0,fares:[],nextFare:0,farePaid:false});
   sim.queues[0].push(1);
   sim.dispatch(0);
  }
  expect(old.trains[0].delay).toBeGreaterThan(0);
  expect(enhanced.trains[0].dwell).toBe(25);
  expect(enhanced.snapshot().queues[3]).toBe(old.snapshot().queues[3]*1.6);
  expect(enhanced.snapshot().queues[7]).toBe(old.snapshot().queues[7]);
 });
});

describe('智能推进',()=>{
 it('逐月结算，遇到五期新使命当月停驻',()=>{
  const c=newAtlasCampaign(history,2026);
  const result=advanceCampaignTime(c,12,history,accounts);
  expect(dates(c.year,c.month)).toEqual([2027,2]);
  expect(result).toMatchObject({paused:true,finale:false,notice:expect.stringContaining('西部第二快线')});
  expect(c.mandates?.focus).toBe('phase5-west');
  expect(c.entries.filter(e=>e.label.startsWith('月度票款'))).toHaveLength(5);
  copySave(c);
 });
 it('全地下允许推进完整一年，带高架在八月停驻，单月亦正常结算',()=>{
  const elevated=route('高架',[location,offset(location,2400,0)],'6A','elevated');
  const c=sandbox();
  c.month=5;
  c.network=blueprint(elevated);
  expect(advanceCampaignTime(c,1,history,accounts)).toMatchObject({paused:false,notice:'已推进 1 个月'});
  expect(c.month).toBe(6);
  expect(advanceCampaignTime(c,12,history,accounts)).toMatchObject({paused:true,notice:expect.stringContaining('台风预警')});
  expect(c.month).toBe(7);
  c.network=blueprint(route('盾构',[location,offset(location,2400,0)]));
  expect(advanceCampaignTime(c,12,history,accounts)).toMatchObject({paused:false,notice:expect.stringContaining('年度收支')});
  expect(dates(c.year,c.month)).toEqual([2027,7]);
  copySave(c);
 });
 it('终局只熔断一次，并在状态层暂停运营时钟及保存展示标记',async()=>{
  const storage=new Map<string,string>();
  vi.stubGlobal('window',{dispatchEvent:()=>true});
  vi.stubGlobal('localStorage',{getItem:(key:string)=>storage.get(key)??null,setItem:(key:string,v:string)=>storage.set(key,v)});
  vi.useFakeTimers();
  try{
   const {configureAtlasCampaign,useCampaign}=await import('../src/campaign/state');
   const {useOperations}=await import('../src/simulation/client');
   configureAtlasCampaign(history);
   const c=newAtlasCampaign(history,2026);
   c.year=2036;c.month=2;c.network=blank();c.tod=[];
   const now=c.year*12+c.month,done=Object.fromEntries(ALL_MANDATES.map(order=>[order.id,now]));
   c.mandates={granted:{...done},completed:done,awarded:Object.fromEntries(ALL_MANDATES.map(order=>[order.id,3])),traffic:{}};
   const state=useCampaign.getState;
   state().restore(c);
   useOperations.setState({speed:1});
   expect(state().advanceTime(12)).toContain('总规划师总评');
   expect(state().game?.month).toBe(3);
   expect(state().finaleOpen).toBe(true);
   expect(useOperations.getState().speed).toBe(0);
   const restored=validateSave(JSON.parse(storage.get('sz-save3-自动保存')!));
   expect(mandateMedals(restored.mandates!).gold).toBe(27);
   expect(restored.mandates?.finaleShown).toBe(true);
   state().restore(restored);
   expect(state().advanceTime(12)).toContain('年度收支');
   expect(state().finaleOpen).toBe(false);
  }finally{
   vi.clearAllTimers();
   vi.useRealTimers();
   vi.unstubAllGlobals();
  }
 });
});
