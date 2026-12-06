import fs from 'node:fs';
import {describe,expect,it} from 'vitest';
import {bayTunnel,blank,curve,depotCapacity,depotConnection,distance,evaluateSegment,isLoop,midpoint,offset,qianhaiTunnel,setEngineering,trackBoundary} from '../src/engine';
import {journeyEstimate} from '../src/campaign/atlasStats';
import {MANDATES,rateMandate,updateMandates} from '../src/campaign/mandates';
import {addTod,advance,bondRoom,book,buildStandardDepot,creditLimit,debtInterestRate,fundOpening,issueBond,monthlyAccounts,newAtlasCampaign,recordLine,todMonthlyIncome,validateSave} from '../src/campaign/model';
import {lineStorageSlots,Simulation} from '../src/simulation/kernel';
import {defaultSchedule,TOD_TIERS} from '../src/simulation/types';
import {stationPreview} from '../src/smartPreview';
import type {Blueprint,BuildingBox,EngineeringData,HistoryData,Line,Point} from '../src/types';

const history=JSON.parse(fs.readFileSync('public/data/history.json','utf8')) as HistoryData;
const engineering=JSON.parse(fs.readFileSync('public/data/engineering.json','utf8')) as EngineeringData;
const first=MANDATES[0],initial=history.records.find(r=>r.id==='sz-initial-cross-2004:0')!;
const boardings=(line:Line)=>Object.fromEntries(line.stations.map(s=>[s.id,10000]));
const emptyCampaign=()=>newAtlasCampaign(history,1998);
const route=(id:string,positions:Point[],names?:string[])=>recordLine({...initial,id,name:id,stations:positions.map((position,i)=>({
 ...initial.stations[i],position,name:names?.[i]||'新站 '+(i+1),
}))},id);

describe('历史使命的运营考核',()=>{
 it('为所有 22 项使命逐走廊设限，前海只考核完整单圈',()=>{
  expect(MANDATES).toHaveLength(22);
  for(const m of MANDATES){
   expect(m.targetMinutes).toBeGreaterThan(0);
   expect(m.secondaryMinutes).toHaveLength(m.targets.length-1);
  }
  const c=newAtlasCampaign(history,2026);
  const line=recordLine(history.records.find(r=>r.id==='sz-line15-build:0')!);
  c.network={...blank(),lines:[line]};
  const m=MANDATES.at(-1)!;
  expect(isLoop(line)).toBe(true);
  const complete=rateMandate(c,history,m);
  expect(complete.minutes[0]).toBeGreaterThan(25);
  expect(journeyEstimate(line)?.rail).toBeLessThan(12);
  expect(complete.targets).toEqual([46]);
  c.network={...blank(),lines:[{...line,segments:line.segments.slice(0,-1)}]};
  expect(rateMandate(c,history,m).minutes[0]).toBe(Infinity);
 });
 it('先发铜星基础奖金，随后按快车时效、付费换乘和候车动态发银金星差额',()=>{
  const c=emptyCampaign();
  const slow=recordLine(initial,'eastwest');
  // In-place service improvements are applied on new immutable network versions.
  slow.formation='6B';
  const transfer=slow.stations.find(s=>s.name==='华强路')!;
  const peer=route('branch',[offset(transfer.position,40,0),offset(transfer.position,80,1200)],[transfer.name,'支线终点']);
  c.network={...blank(),lines:[slow,peer]};
  // Use the real corridor with extra local stops to exercise the 32-minute threshold.
  const stations=slow.stations.flatMap((s,i)=>{
   const next=slow.stations[i+1];if(!next)return [s];
   const position=midpoint(s.position,next.position);
   return [s,{...s,id:s.id+'-additional',name:'沿线增设站 '+i,position}];
  });
  const detour={...slow,stations,segments:stations.slice(1).map((to,i)=>({
   id:'detour'+i,from:stations[i].id,to:to.id,control:midpoint(stations[i].position,to.position),method:'tunnel' as const,
  }))};
  c.network={...c.network,lines:[detour,peer]};
  const paid=(label:string,amount:number)=>book(c,'融资',label,amount);
  const traffic=boardings(detour);
  const assess=(queues:Record<string,number>={})=>updateMandates(c,history,paid,traffic,new Set(),queues);
  assess();
  expect(rateMandate(c,history,first).grade).toBe(1);
  expect(c.entries.filter(e=>e.label.includes('通车奖金')&&e.label.includes(first.title)).map(e=>e.amount)).toEqual([first.reward]);
  expect(c.mandates?.granted.axis).toBeDefined();

  c.year=2012;
  const fast={...slow,formation:'8A' as const,stations:slow.stations.map((s,i)=>({...s,platform:186,trackwork:i===4?'passing' as const:s.trackwork}))};
  c.network={...c.network,lines:[fast,peer]};
  const local=rateMandate(c,history,first).minutes[0];
  c.schedules=[{...defaultSchedule(fast.id),cars:8,express:true}];
  expect(rateMandate(c,history,first).minutes[0]).toBeLessThan(local);
  assess();
  expect(rateMandate(c,history,first).grade).toBe(2);
  expect(c.mandates?.awarded?.first).toBe(2);
  expect(c.entries.find(e=>e.label.includes('优良追加奖金'))?.amount).toBe(first.reward*.5);

  const passages:Blueprint['passages']=[{id:'paid',kind:'transfer',from:transfer.id,to:peer.stations[0].id,points:[transfer.position,peer.stations[0].position]}];
  c.network={...c.network,passages};
  assess({[transfer.id]:750});
  expect(c.mandates?.awarded?.first).toBe(2);
  assess({[transfer.id]:749});
  expect(c.mandates?.awarded?.first).toBe(3);
  expect(c.entries.find(e=>e.label.includes('典范追加奖金'))?.amount).toBe(first.reward*.5);
  expect(validateSave(c).mandates?.awarded?.first).toBe(3);
  assess();assess({[transfer.id]:900});assess();
  expect(c.entries.filter(e=>e.label.includes(first.title)&&e.label.includes('追加奖金'))).toHaveLength(2);
 });
});

describe('车库、城建债和轨道物业',()=>{
 it('正线最多存 10 列，标准段按 6 亿接轨并额外容纳 12 列',()=>{
  setEngineering({...engineering,buildings:[],roads:[]});
  const c=emptyCampaign(),line=route('车库测试',[[114.087,22.543],[114.20,22.64]]);
  c.network={...blank(),lines:[line]};
  const cfg={...defaultSchedule(line.id),purchased:40,peak:30};
  const before=new Simulation(c.network,[],2026,1,[cfg]);
  before.step(340);
  expect(before.snapshot().lines[0]).toMatchObject({trains:10,slots:10,slotLimit:10});
  const cash=c.cash,depot=buildStandardDepot(c,line.id);
  expect(cash-c.cash).toBe(6);
  expect(depotCapacity(depot.polygon)).toBe(12);
  expect(depot.connection).toEqual(depotConnection(depot.polygon,line));
  expect(lineStorageSlots(c.network,line)).toBe(22);
  const expanded=new Simulation(c.network,[],2026,2,[cfg]);
  for(let i=0;i<40;i++)expanded.dispatch(0);
  expect(expanded.snapshot().lines[0]).toMatchObject({trains:22,slots:22,slotLimit:22});
  setEngineering(engineering);
 });
 it('只接受可接轨的上盖，站厅升级扣差额，三档物业改变通勤需求和实际结账',()=>{
  const c=emptyCampaign(),line=recordLine(initial);
  c.network={...blank(),lines:[line]};
  const [a,b]=line.stations;
  const pos=a.position,polygon=[offset(pos,100,100),offset(pos,325,100),offset(pos,325,220),offset(pos,100,220)];
  c.network.depots.push({id:'cover',name:'接轨车场',polygon});
  expect(()=>addTod(c,'cover','depot')).toThrow('接入运营正线');
  c.network.depots[0].connection=depotConnection(polygon,line);
  const traffic={[a.id]:20000,[b.id]:10000},cash=c.cash;
  addTod(c,a.id);
  expect(c.cash).toBeCloseTo(cash-2);
  expect(todMonthlyIncome(c.network,c.tod[0],traffic)).toBeCloseTo(.16);
  addTod(c,a.id,'hub');
  expect(c.cash).toBeCloseTo(cash-8);
  expect(c.tod).toHaveLength(1);
  expect(todMonthlyIncome(c.network,c.tod[0],traffic)).toBeCloseTo(.62);
  addTod(c,'cover','depot');
  expect(c.cash).toBeCloseTo(cash-24);
  expect(todMonthlyIncome(c.network,c.tod[1],traffic)).toBeCloseTo(1.15);
  const accounts={fare:.005,energy:.01,maintenance:.03};
  expect(monthlyAccounts({...c,tod:[]},traffic,accounts).net).toBeLessThan(0);
  const estimate=monthlyAccounts(c,traffic,accounts);
  expect(estimate.net).toBeGreaterThan(0);
  const opening=c.cash;
  advance(c,0,traffic,accounts);
  expect(c.cash-opening).toBeCloseTo(estimate.net);
  const box:BuildingBox=['home',114.08,22.54,114.0802,22.5402,35];
  const base=new Simulation(blank(),[box],2026).pops[0].weight;
  for(const tier of ['community','hub','depot'] as const){
   const sim=new Simulation(blank(),[box],2026,0,[],[],[{position:[box[1],box[2]],tier}]);
   expect(sim.pops[0].weight/base).toBeCloseTo(TOD_TIERS[tier].multiplier);
  }
 });
 it('授信随运营站与 TOD 增长，越过 60% 上调利率，拒绝超限发债和通车补足',()=>{
  const c=emptyCampaign();
  expect(creditLimit(c)).toBe(220);
  issueBond(c,132);
  expect(debtInterestRate(c)).toBe(.034);
  issueBond(c,1);
  expect(debtInterestRate(c)).toBe(.048);
  expect(()=>issueBond(c,88)).toThrow('剩余可发债 ¥87.00 亿');
  expect(c.debt).toBe(133);
  c.network={...blank(),lines:[recordLine(initial)]};
  const station=c.network.lines[0].stations[0];
  expect(creditLimit(c)).toBe(220+c.network.lines[0].stations.length*8);
  const room=bondRoom(c);
  addTod(c,station.id);
  expect(bondRoom(c)).toBe(room+25);
  const legacy=structuredClone(c);Object.assign(legacy.tod[0],{tier:undefined});
  expect(validateSave(legacy).tod[0].tier).toBe('community');
  issueBond(c,bondRoom(c));
  book(c,'CAPEX','用完施工资金',-c.cash);
  c.drafts.A={...blank(),lines:[recordLine(initial,'draft')]};
  expect(()=>fundOpening(c)).toThrow('剩余可发债 ¥0.00 亿');
  expect(c.cash).toBe(0);
  expect(c.debt).toBe(creditLimit(c));
 });
});

describe('市域短距跨湾盾构',()=>{
 it('妈湾至大铲湾港区放行、自动地下敷设且按 12 亿每公里计价',()=>{
  setEngineering(engineering);
  const mawan:Point=[113.8810033,22.5112242],dachan:Point=[113.861,22.528];
  const line=route('妈湾至大铲湾',[mawan,dachan]);
  const segment={...line.segments[0],method:'auto' as const};
  const points=curve(line,segment).points;
  expect(distance(mawan,dachan)).toBeLessThan(2800);
  expect(bayTunnel(points)).toBe(true);
  expect(qianhaiTunnel(dachan,mawan)).toBe(true);
  expect(trackBoundary(points,'elevated')).toContain('地下盾构');
  const evaluated=evaluateSegment(line,segment);
  expect(evaluated).toMatchObject({method:'tunnel',reason:'跨湾海底盾构'});
  expect(evaluated.cost).toBeCloseTo(evaluated.length/1000*12);
  const closer=route('水下弯轨',[[113.8806,22.5231],[113.8644,22.5316]]);
  const bend={...closer.segments[0],control:offset(closer.segments[0].control,0,380)};
  expect(trackBoundary(curve(closer,bend).points,'tunnel')).not.toBe('');
 });
 it('严守香港落马洲及超长跨海限制，陆上高架仍可建造',()=>{
  expect(bayTunnel([[114.0641051,22.5184704],[114.0665,22.5098]])).toBe(false);
  expect(trackBoundary([[113.932,22.487],[114.027,22.526]],'tunnel')).not.toBe('');
  expect(trackBoundary([[114.070,22.546],[114.087,22.545]],'elevated')).toBe('');
  const plan=recordLine(history.records.find(r=>r.id==='sz-line15-build:0')!);
  plan.segments.pop();
  const v=stationPreview({...blank(),lines:[plan]},plan.stations[0].position,plan,plan.formation,2026,true,'elevated',true);
  expect(v.reason).toContain('地下盾构');
 });
});
