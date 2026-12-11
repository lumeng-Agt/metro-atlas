import {beforeAll,describe,expect,it} from 'vitest';
import engineeringJson from '../public/data/engineering.json';
import historyJson from '../public/data/history.json';
import {advance,advanceCampaignTime,addTod,applyNetworkFares,creditLimit,monthlyAccounts,newAtlasCampaign,reachableStationsIn30Min,
 todDiscountQuote,todMonthlyIncome,todValuation,upgradeCrossPlatform,upgradeHub,validateSave} from '../src/campaign/model';
import {computeCivicSatisfaction} from '../src/campaign/civic';
import {ALL_HOTSPOTS} from '../src/cityData';
import {blank,makeStation,midpoint,offset,setEngineering} from '../src/engine';
import {formatFareReceipt} from '../src/simulation/formatFare';
import {Simulation,timeFareFactor} from '../src/simulation/kernel';
import {lineSchedule,type Schedule,type Snapshot} from '../src/simulation/types';
import type {EngineeringData,Formation,HistoryData,Line,Point} from '../src/types';

const history=historyJson as unknown as HistoryData,center:Point=[114.051,22.566];
const zeroAccounts={fare:0,energy:0,maintenance:0};
function rail(id:string,points:Point[],formation:Formation='6A'):Line{
 const stations=points.map((point,i)=>({...makeStation(point,formation,i+1),id:id+'-s'+i,name:id+'站'+i,trackwork:'double' as const}));
 return {id,name:id,color:'#327d68',formation,stations,segments:stations.slice(1).map((s,i)=>({
  id:id+'-e'+i,from:stations[i].id,to:s.id,control:midpoint(stations[i].position,s.position),method:'tunnel',
 }))};
}
function world(...lines:Line[]){
 const c=newAtlasCampaign(history,2026,true);
 c.infinite=false;c.network={...blank(),lines};c.schedules=lines.map(line=>lineSchedule(line));
 return c;
}
function hub(){
 const a=rail('A',[center,offset(center,1600,0),offset(center,3200,0)]);
 const b=rail('B',[offset(center,0,70),offset(center,0,1600)]);
 const d=rail('D',[offset(center,0,-65),offset(center,0,-1600)]);
 return {a,b,d,c:world(a,b,d)};
}
const conserved=(c:ReturnType<typeof world>)=>{
 const restored=validateSave(JSON.parse(JSON.stringify(c)));
 expect(restored.cash).toBeCloseTo(restored.openingCash+restored.entries.reduce((n,e)=>n+e.amount,0),8);
 return restored;
};
beforeAll(()=>setEngineering(engineeringJson as unknown as EngineeringData));

describe('v3.9 轨交经济与民生双轨',()=>{
 it('从单线到付费区、同台和中庭，30 分钟可达站数与最高溢价分开计算',()=>{
  const {a,b,c}=hub(),anchor={stationId:a.stations[0].id};
  const value=()=>todValuation(c.network,anchor,c);
  expect(value().transferBonus).toBe(0);
  c.network.passages.push({id:'first',kind:'transfer',from:a.stations[0].id,to:b.stations[0].id,
   points:[a.stations[0].position,b.stations[0].position]});
  // Network edits replace the blueprint, as in the campaign.
  c.network={...c.network};
  expect(value()).toMatchObject({transferBonus:.15,reachable:6});
  upgradeCrossPlatform(c,anchor.stationId,b.stations[0].id);
  expect(value().transferBonus).toBe(.28);
  upgradeHub(c,anchor.stationId);
  expect(value()).toMatchObject({transferBonus:.45,reachable:6});
  expect(value().reachBonus).toBeCloseTo(6/60*.35);
  expect(reachableStationsIn30Min(c.network,c.schedules,c.hubs,c.crossPlatforms).get(anchor.stationId)).toBe(6);
  const far=rail('远端',[center,offset(center,55000,0)]),farCity=world(far);
  expect(reachableStationsIn30Min(farCity.network,farCity.schedules).get(far.stations[0].id)).toBe(0);
  const unserved=c.schedules.map(s=>({...s,purchased:s.lineId==='D'?0:s.purchased}));
  expect(reachableStationsIn30Min(c.network,unserved,c.hubs,c.crossPlatforms).has('D-s0')).toBe(false);
  conserved(c);
 });
 it('可达加成封顶 35%，芳邻 60 站以上的中庭最高 ×1.80',()=>{
  const arms=Array.from({length:8},(_,arm)=>rail('放射'+arm,
   Array.from({length:10},(_,i)=>offset(center,Math.cos(arm*Math.PI/4)*(50+i*500),Math.sin(arm*Math.PI/4)*(50+i*500)))));
  const c=world(...arms),anchor=arms[0].stations[0];
  c.network.passages=arms.slice(1).map((line,i)=>({id:'pass'+i,kind:'transfer',from:anchor.id,
   to:line.stations[0].id,points:[anchor.position,line.stations[0].position]}));
  c.hubs=[anchor.id];
  const valuation=todValuation(c.network,{stationId:anchor.id},c);
  expect(valuation.reachable).toBeGreaterThan(60);
  expect(valuation.reachBonus).toBe(.35);
  expect(valuation.multiplier).toBeCloseTo(1.8);
 });
 it('早鸟价支持新站和当代增长极，升级补差保留优惠，旧调用原价且月度实扣对账',()=>{
  const {a,c}=hub(),id=a.stations[0].id;
  c.stationTenure={[id]:6};
  expect(todDiscountQuote(c,id,'community')).toEqual({regularPrice:2,price:1.6,earlyBird:true});
  const before=c.cash;
  addTod(c,id,'community',true);
  expect(c.cash).toBeCloseTo(before-1.6);
  expect(c.tod[0].cost).toBe(1.6);
  const traffic={[id]:20000};
  expect(todMonthlyIncome(c.network,c.tod[0],traffic)).toBeCloseTo(.16);
  expect(todMonthlyIncome(c.network,c.tod[0],traffic,c)).toBeCloseTo(.16*todValuation(c.network,c.tod[0],c).multiplier);
  expect(todDiscountQuote(c,id,'hub')).toMatchObject({price:6,earlyBird:false});
  addTod(c,id,'hub',true);
  expect(c.tod[0].cost).toBeCloseTo(7.6);
  expect(todMonthlyIncome(c.network,c.tod[0],traffic)).toBeCloseTo(.62);
  const estimate=monthlyAccounts(c,traffic,zeroAccounts),previous=c.cash;
  advance(c,0,traffic,zeroAccounts);
  expect(c.cash-previous).toBeCloseTo(estimate.net);
  expect(conserved(c).tod[0].income).toBeCloseTo(estimate.tod);
  const legacy=hub().c;
  addTod(legacy,id);
  expect(legacy.tod[0].cost).toBe(2);
  const nearby=ALL_HOTSPOTS.find(h=>h.name==='香蜜湖金融城')!.position;
  const outpost=rail('新城',[nearby,offset(nearby,0,1450)]),established=world(outpost);
  established.stationTenure={[outpost.stations[0].id]:12};
  expect(todDiscountQuote(established,outpost.stations[0].id,'community').price).toBe(1.6);
  established.year=2024;
  expect(todDiscountQuote(established,outpost.stations[0].id,'community').price).toBe(2);
 });
 it('接管物业只有相对既有线网新增加的溢价参与结算，旧存档自动补入基准',()=>{
  const c=newAtlasCampaign(history,2026);
  const property=c.tod[0],traffic={[property.stationId]:20000};
  const before=todMonthlyIncome(c.network,property,traffic);
  expect(property.valuationBasis).toBeGreaterThan(1);
  expect(todMonthlyIncome(c.network,property,traffic,c)).toBeCloseTo(before);
  const old=structuredClone(c);delete old.tod[0].valuationBasis;
  expect(conserved(old).tod[0].valuationBasis).toBeCloseTo(property.valuationBasis!);
 });
 it('仅读轨道票价重估已缓存的行程，高峰 +40% 将边际短途队列的乘客分流',()=>{
  const line=rail('短程',[center,offset(center,1800,0)],'4A');
  const c=world(line),defaults={...lineSchedule(line),fareMode:'flat' as const};
  const run=(policy:Schedule)=>{
   const sim=new Simulation(c.network,[],2026,0,[policy]);
   const origin=line.stations[0].position,destination=line.stations[1].position;
   const ground=sim.groundTime(origin,destination);
   sim.pops.push({origin,destination,district:'短途',weight:400,path:[0],access:0,egress:0,rail:ground-30,ground,fare:2,covered:true});
   sim.nextDepart.fill(Infinity);sim.sequence=1;sim.spawn();sim.step(1);sim.dispatch(0);
   return sim;
  };
  const regular=run(defaults),peak=run({...defaults,peakFareFactor:1.4});
  expect(regular.railChosen).toBe(1600);
  expect(regular.snapshot().stationDiagnostics?.[line.stations[0].id]?.missedShare).toBeGreaterThan(0);
  expect(peak.ground).toBe(1600);
  expect(peak.railChosen).toBe(0);
  expect(peak.snapshot().stationQueues?.[line.stations[0].id]??0).toBe(0);
  expect(peak.fare([0],undefined,undefined,7*3600)).toBe(2.8);
 });
 it('7 折以吸引更多乘客提高低谷实收，并在时段边界使用已保存票价',()=>{
  const line=rail('错峰',[center,offset(center,1800,0)]),c=world(line),normal={...lineSchedule(line),fareMode:'flat' as const};
  const run=(cfg:Schedule)=>{
   const sim=new Simulation(c.network,[],2026,0,[cfg]);
   sim.time=12*3600;sim.nextDepart.fill(Infinity);sim.sequence=1;
   const origin=line.stations[0].position,destination=line.stations[1].position,ground=sim.groundTime(origin,destination);
   for(let i=0;i<3;i++){
    const indexTolerance=i*.025*ground;
    sim.pops.push({origin,destination,district:'错峰',weight:20,path:[0],access:0,egress:0,
     rail:ground+indexTolerance+(i===0?-15:50),ground,fare:2,covered:true});
   }
   sim.spawn();sim.step(1);sim.dispatch(0);
   return sim;
  };
  const a=run(normal),b=run({...normal,offPeakDiscount:.7,peakFareFactor:1.4});
  expect(b.railChosen).toBeGreaterThan(a.railChosen);
  expect(b.fareRevenue).toBeGreaterThan(a.fareRevenue);
  expect(b.fare([0],undefined,undefined,9*3600)).toBe(1.4);
  expect(b.fare([0],undefined,undefined,17*3600)).toBe(2.8);
  expect(b.fare([0],undefined,undefined,20*3600)).toBe(1.4);
  expect(timeFareFactor(normal,7*3600)).toBe(1);
  expect(run({...normal,offPeakDiscount:1,peakFareFactor:1}).fareRevenue).toBe(a.fareRevenue);
 });
 it('IC 默认 ¥5/¥0.32，支持 ¥6/¥8，默认保留独立价格且跨票累计向上舍入',()=>{
  const ordinary=rail('地铁',[center,offset(center,1650,0)]);
  const ic=rail('城际',[offset(center,1650,520),offset(center,3800,520)],'IC');
  const c=world(ordinary,ic),policy={fare:4,perKm:.24,fareMode:'flat' as const,peakFareFactor:1.4,offPeakDiscount:.7};
  expect(lineSchedule(ic)).toMatchObject({fare:5,perKm:.32,cars:8});
  for(const fare of [6,8]){
   c.schedules[1]={...lineSchedule(ic),fare,fareMode:'flat'};
   applyNetworkFares(c,policy);
   expect(lineSchedule(ic,c.schedules).fare).toBe(fare);
   expect(lineSchedule(ordinary,c.schedules)).toMatchObject(policy);
  }
  expect(conserved(c).schedules).toEqual(c.schedules);
  applyNetworkFares(c,policy,false);
  expect(lineSchedule(ic,c.schedules)).toMatchObject(policy);
  c.schedules[0]={...c.schedules[0],fare:2.03,peakFareFactor:1.2};
  c.schedules[1]={...c.schedules[1],fare:3.04,peakFareFactor:1.4};
  const sim=new Simulation(c.network,[],2026,0,c.schedules);
  const transfer=sim.edges.findIndex(edge=>edge.a===1&&edge.b===2&&!edge.paid),tickets:number[]=[],owners:number[]=[];
  expect(transfer).toBeGreaterThan(0);
  expect(sim.fare([0,transfer,2],tickets,owners)).toBe(6.7);
  expect(owners).toEqual([0,1]);
  expect(tickets.reduce((n,ticket)=>n+ticket,0)).toBeCloseTo(6.7);
  for(const field of [{peakFareFactor:2.01},{offPeakDiscount:.49},{peakFareFactor:NaN}]){
   expect(()=>validateSave({...c,schedules:[{...c.schedules[0],...field}]})).toThrow('调度存档');
  }
 });
 it('覆盖偏远增长极提高满意度，留乘流失和失准降低满意度并由时间结算刷新授信',()=>{
  const locations=ALL_HOTSPOTS.filter(h=>h.year<=2026);
  const stationLines=locations.map((place,i)=>rail('覆盖'+i,[place.position,offset(place.position,450,0)]));
  const near=world(...stationLines),sparse=world(stationLines[0]);
  const sample=(punctuality:number,divertedToGround:number)=>{
   const measured=new Simulation(sparse.network,[],2026).snapshot();
   measured.lines[0].trains=4;
   measured.lines[0].punctuality=punctuality;
   measured.stats.railChosen=1000;
   measured.stats.divertedToGround=divertedToGround;
   return measured;
  };
  const steady=sample(100,0),crowded=sample(30,1600);
  const high=computeCivicSatisfaction(near,steady),low=computeCivicSatisfaction(sparse,crowded);
  expect(high).toMatchObject({rating:'民生典范',creditMultiplier:1.15,coverage:100});
  expect(low).toMatchObject({rating:'体验预警',creditMultiplier:.9});
  expect(computeCivicSatisfaction(near,crowded).score).toBeLessThan(high.score);
  expect(computeCivicSatisfaction(sparse,crowded).score).toBeLessThan(computeCivicSatisfaction(near,crowded).score);
  expect(computeCivicSatisfaction(sparse,steady).score).toBeGreaterThan(low.score);
  const base=creditLimit(sparse);
  advanceCampaignTime(sparse,1,null,zeroAccounts,crowded as Snapshot);
  expect(sparse.civicScore).toBe(low.score);
  expect(creditLimit(conserved(sparse))).toBeCloseTo(base*.9);
  sparse.civicScore=75;
  expect(creditLimit(conserved(sparse))).toBeCloseTo(base*1.15);
  expect(()=>validateSave({...sparse,civicScore:101})).toThrow('满意度');
  delete sparse.civicScore;
  expect(creditLimit(conserved(sparse))).toBe(base);
 });
 it('地图飘字保留至多一位小数，整数不加小数点',()=>{
  expect(formatFareReceipt(1360.79999999998187)).toBe('1360.8');
  expect(formatFareReceipt(41.999999999)).toBe('42');
  expect(formatFareReceipt(6.24)).toBe('6.2');
  expect(formatFareReceipt(0)).toBe('0');
 });
});
