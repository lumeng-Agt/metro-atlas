import fs from 'node:fs';
import {beforeAll,describe,expect,it,vi} from 'vitest';
import {blank,curve,distance,evaluateSegment,isLoop,midpoint,offset,setEngineering} from '../src/engine';
import {ALL_MANDATES,MANDATES,PHASE5_MANDATES,currentMandate,mandateTargets,monthNumber,nextMandateMonth,rateMandate,referenceRecords,updateMandates} from '../src/campaign/mandates';
import {addTod,advance,beginOpening,book,completeProject,expandLine,expansionQuote,newAtlasCampaign,provision,quote,railSalvage,recordLine,removeRail,setThrough,validateNewRail,validateSave} from '../src/campaign/model';
import {Simulation} from '../src/simulation/kernel';
import {lineSchedule,trainCapacity} from '../src/simulation/types';
import type {Blueprint,EngineeringData,HistoryData,Line,Point} from '../src/types';

const history=JSON.parse(fs.readFileSync('public/data/history.json','utf8')) as HistoryData;
const engineering=JSON.parse(fs.readFileSync('public/data/engineering.json','utf8')) as EngineeringData;
const record=(id:string)=>history.records.find(row=>row.id===id)!;
const reference=record('sz-initial-cross-2004:0');
const bp=(...lines:Line[]):Blueprint=>({...blank(),lines});
const positions:Point[]=[[114.039,22.568],[114.057,22.568],[114.075,22.568],[114.093,22.568]];
const route=(id:string,points=positions)=>recordLine({...reference,name:id,stations:points.map((position,i)=>({
 id:id+'-target-'+i,position,name:id+'站 '+(i+1),
}))},id);
const balanced=(c:ReturnType<typeof newAtlasCampaign>)=>{
 const restored=validateSave(JSON.parse(JSON.stringify(c)));
 expect(restored.cash).toBeCloseTo(c.openingCash+c.entries.reduce((n,e)=>n+e.amount,0),7);
 return restored;
};
beforeAll(()=>setEngineering(engineering));

describe('同线混合敷设',()=>{
 it('偏好只改变新段，单段切换可撤销，施工报价和台风限速都按分段',async()=>{
  vi.stubGlobal('window',{});
  try{
   const {useStore}=await import('../src/store');
   useStore.setState({blueprint:blank(),preferNewLine:true,buildMethod:'tunnel',formation:'6A',past:[],future:[]});
   const build=useStore.getState();
   build.newLine('混合试验线');
   build.addStation(positions[0]);build.addStation(positions[1]);
   build.set({buildMethod:'elevated'});
   build.addStation(positions[2]);
   const draft=()=>useStore.getState().blueprint.lines[0];
   expect(draft().segments.map(s=>s.method)).toEqual(['tunnel','elevated']);
   const line=draft(),mixed=quote(bp(line));
   const [underground,viaduct]=line.segments.map(edge=>evaluateSegment(line,edge));
   expect(mixed.track).toBeCloseTo(underground.length/1000*8+viaduct.length/1000*3);
   expect(mixed.portions.tunnel).toBeCloseTo(underground.length);
   expect(mixed.portions.elevated).toBeCloseTo(viaduct.length);
   expect(build.toggleDraftSegment(line.segments[0].id)).toContain('已切为顺路高架 · 节省');
   expect(quote(bp(draft())).total).toBeLessThan(mixed.total);
   build.undo();
   expect(draft().segments[0].method).toBe('tunnel');
   const sim=new Simulation(bp(line),[],2026);
   const before=sim.edges.map(e=>({limit:e.limit,seconds:e.seconds}));
   sim.setPulseMonth(monthNumber('2026-08'));
   expect(sim.edges[0]).toMatchObject(before[0]);
   expect(sim.edges[2].limit).toBeCloseTo(45/3.6);
   expect(sim.edges[2].seconds).toBeGreaterThan(before[2].seconds);
   sim.setPulseMonth(monthNumber('2026-09'));
   expect(sim.edges[0]).toMatchObject(before[0]);
   expect(sim.edges[2].limit).toBeCloseTo(25/3.6);
   sim.setPulseMonth(monthNumber('2026-10'));
   expect(sim.edges[2]).toMatchObject(before[2]);
   expect(build.applyBuildMethod()).toContain('已套用至 1 段');
   expect(draft().segments.map(s=>s.method)).toEqual(['elevated','elevated']);
   const ring=recordLine(record('sz-line15-build:0'));
   useStore.setState({blueprint:bp(ring),activeLine:ring.id,tool:'build',buildMethod:'elevated'});
   expect(build.toggleDraftSegment(ring.segments.at(-1)!.id)).toContain('保留地下盾构');
   expect(build.applyBuildMethod()).toContain('跨湾区间保留地下盾构');
   expect(draft().segments.at(-1)?.method).toBe('tunnel');
  }finally{vi.unstubAllGlobals();}
 });
});

describe('五期使命',()=>{
 it('快进逐月发放五次专项并在 2035 年保留履历，旧调用仍在 2026 年止步',()=>{
  const c=newAtlasCampaign(history,2026);
  expect(MANDATES).toHaveLength(22);
  expect(ALL_MANDATES).toHaveLength(27);
  expect(nextMandateMonth(c)).toBeUndefined();
  const grants=[
   ['phase5-west','2027-03','2030-06',265,'8A',[34]],
   ['phase5-axis','2027-09','2031-06',390,'8A',[44]],
   ['phase5-weave','2028-03','2031-12',440,'6A',[32,34]],
   ['phase5-tech','2029-01','2032-12',420,'6A',[38,22]],
   ['phase5-dapeng','2030-01','2034-12',285,'6B',[25,16]],
  ];
  const update=()=>updateMandates(c,history,(label,amount)=>book(c,'融资',label,amount));
  for(const [index,m] of PHASE5_MANDATES.entries()){
   expect([m.id,m.date,m.deadline,m.grant,m.formation,[m.targetMinutes,...m.secondaryMinutes]]).toEqual(grants[index]);
   expect(referenceRecords(history,m).map(r=>r.id)).toEqual(m.referenceIds);
   expect(mandateTargets(history,m).map(group=>group.map(s=>s.name))).toEqual(m.targets);
   const next=nextMandateMonth(c,ALL_MANDATES);
   expect(next).toBe(monthNumber(m.date));
   while(c.year*12+c.month<next!)advance(c);
   update();update();
   expect(c.entries.filter(e=>e.label===m.title+' · 城建专项拨款')).toEqual([
    {month:next,account:'融资',label:m.title+' · 城建专项拨款',amount:m.grant},
   ]);
   c.mandates!.focus=m.id;
   expect(currentMandate(c)?.id).toBe(m.id);
  }
  while(c.year<2035){advance(c);update();}
  expect(nextMandateMonth(c,ALL_MANDATES)).toBeUndefined();
  expect(Object.keys(balanced(c).mandates!.granted).filter(key=>key.startsWith('phase5-'))).toHaveLength(5);
 });

 it.each(PHASE5_MANDATES)('$title 可从铜星晋升银星和金星并补奖一次',m=>{
  const c=newAtlasCampaign(history,2026);
  while(c.year*12+c.month<monthNumber(m.date))advance(c);
  const references=referenceRecords(history,m);
  const targets=mandateTargets(history,m);
  const lines=references.map((row,i)=>{
   const targetIDs=new Set(targets[i].map(s=>s.id));
   const l=recordLine({...row,stations:row.stations.filter(s=>targetIDs.has(s.id))});
   l.formation=m.formation;
   for(const s of l.stations)s.platform=m.formation==='8A'?186:m.formation==='6B'?120:140;
   return l;
  });
  c.network=bp(...lines);
  const hub=lines.flatMap(l=>l.stations.filter(s=>s.name==='西丽高铁站'));
  if(hub.length===2)c.network.passages.push({id:'phase5-paid',kind:'transfer',from:hub[0].id,to:hub[1].id,points:hub.map(s=>s.position)});
  const fastNetwork=c.network;
  // Densely spaced stops consume the journey time budget without altering the target zones.
  c.network={...fastNetwork,lines:lines.map(line=>{
   const slow=structuredClone(line);
   slow.stations=line.stations.flatMap((s,i)=>{
    if(!i)return [s];
    const before=line.stations[i-1].position;
    return [...Array.from({length:50},(_,j)=>({...s,id:s.id+'-local-'+j,name:'临时加密站',position:[
     before[0]+(s.position[0]-before[0])*(j+1)/51,
     before[1]+(s.position[1]-before[1])*(j+1)/51,
    ] as Point})),s];
   });
   slow.segments=slow.stations.slice(1).map((s,i)=>({id:s.id+'-edge',from:slow.stations[i].id,to:s.id,
    control:midpoint(slow.stations[i].position,s.position),method:'tunnel'}));
   return slow;
  })};
  const traffic=Object.fromEntries(lines.flatMap(line=>line.stations.map(s=>[s.id,10000])));
  const update=(queues?:Record<string,number>)=>updateMandates(c,history,(label,amount)=>book(c,'融资',label,amount),traffic,undefined,queues);
  update();
  expect(rateMandate(c,history,m).grade).toBe(1);
  expect(c.entries.find(e=>e.label===m.title+' · 按期通车奖金')?.amount).toBe(m.reward);
  c.network=fastNetwork;
  const queues=Object.fromEntries(Object.keys(traffic).map(id=>[id,750]));
  update(queues);
  expect(rateMandate(c,history,m,queues).grade).toBe(2);
  expect(c.mandates?.awarded?.[m.id]).toBe(2);
  update();update();
  expect(rateMandate(c,history,m).grade).toBe(3);
  expect(c.entries.filter(e=>e.label.startsWith(m.title)&&e.label.includes('追加奖金')).map(e=>e.amount)).toEqual([m.reward/2,m.reward/2]);
  expect(balanced(c).mandates?.awarded?.[m.id]).toBe(3);
 });
});

describe('扩编与拆改',()=>{
 it('4 节开通成本更低，4→6→8 扣站台与配属加挂成本，保留在途车辆并更新单列容量',()=>{
  const c=newAtlasCampaign(history,1998,true),short=route('经济线');
  short.formation='4A';
  short.stations.forEach(s=>{s.platform=100;});
  const standard=quote(bp(route('对比线'))),small=quote(bp(short));
  expect(small.stations).toBeLessThan(standard.stations);
  expect(small.fleet).toBeCloseTo(standard.fleet*4/6);
  validateNewRail(bp(short));
  const p=beginOpening(c,bp(short));completeProject(c,p.id);
  let sim=new Simulation(c.network,[],c.year);
  sim.launchBasicService([short.id]);sim.step(55);
  expect(sim.trains.every(t=>t.capacity===1240)).toBe(true);
  for(const [cars,platform,capacity] of [[6,140,1860],[8,186,2480]] as const){
   const line=c.network.lines[0],cfg=lineSchedule(line,c.schedules),before=c.cash;
   const q=expansionQuote(line,cfg,cars),ids=sim.trains.map(t=>t.id);
   expect(q.fleet).toBeCloseTo(.7);
   expect(expandLine(c,line.id,cars)).toBeCloseTo(q.total);
   expect(c.entries.at(-1)).toMatchObject({account:'CAPEX',amount:-q.total});
   expect(c.cash).toBeCloseTo(before-q.total);
   const after=balanced(c);
   expect(after.network.lines[0].stations.every(s=>s.platform===platform)).toBe(true);
   expect(after.schedules[0].cars).toBe(cars);
   expect(trainCapacity(after.network.lines[0].formation,cars)).toBe(capacity);
   const hot=new Simulation(after.network,[],c.year,1,after.schedules);
   hot.continueFrom(sim);
   expect(hot.trains.map(t=>t.id)).toEqual(ids);
   expect(hot.trains.every(t=>t.capacity===capacity)).toBe(true);
   expect(hot.trains.map(t=>hot.trainPosition(t))).toEqual(sim.trains.map(t=>sim.trainPosition(t)));
   sim=hot;
  }
  expect(c.network.lines[0].formation).toBe('8A');
  const cash=c.cash;
  expect(expandLine(c,short.id,8)).toBe(0);
  expect(c.cash).toBe(cash);
 });

 it('撤除末站及相关通道、TOD 和交路，整线拆除清理贯通和失效接轨，现金守恒',()=>{
  const c=newAtlasCampaign(history,1998,true),line=route('原线'),[first,second,,last]=line.stations;
  const peer=route('接续线',[offset(last.position,150,0),offset(last.position,1500,0)]);
  c.network=provision(bp(line,peer));
  c.network.depots.push({...structuredClone(c.network.depots[0]),id:'end-depot',connection:{stationId:last.id,point:last.position},
   polygon:c.network.depots[0].polygon.map(p=>offset(p,distance(first.position,last.position),0))});
  c.network.passages.push({id:'transfer',kind:'transfer',from:last.id,to:peer.stations[0].id,points:[last.position,peer.stations[0].position]});
  addTod(c,last.id);addTod(c,'end-depot','depot');
  setThrough(c,peer.id,line.id);
  c.schedules.push({...lineSchedule(line),shortTurnStart:second.id,shortTurn:last.id,expressStops:[second.id,last.id]});
  c.drafts.B.anchors=[structuredClone(last)];
  c.drafts.B.passages.push({id:'planned-entrance',from:last.id,kind:'entrance',points:[last.position,offset(last.position,0,100)]});
  const prior=new Simulation(c.network,[],c.year,0,c.schedules);
  prior.launchBasicService([line.id,peer.id]);prior.step(20);
  const kept=prior.trains.filter(t=>t.line===0&&[prior.edges[t.route[t.cursor]].a,prior.edges[t.route[t.cursor]].b].every(i=>prior.stations[i].id!==last.id));
  expect(kept.length).toBeGreaterThan(0);
  const terminal={kind:'terminal',stationId:last.id} as const;
  const residual=railSalvage(c.network.lines[0],terminal);
  expect(removeRail(c,line.id,terminal)).toBeCloseTo(residual);
  expect(c.entries.at(-1)).toMatchObject({account:'CAPEX',amount:residual});
  expect(c.network.passages).toEqual([]);
  expect(c.drafts.B.anchors).toEqual([]);
  expect(c.drafts.B.passages).toEqual([]);
  expect(c.tod).toEqual([]);
  expect(c.network.depots.find(d=>d.id==='end-depot')?.connection).toBeUndefined();
  expect(c.schedules.find(s=>s.lineId===line.id)).toMatchObject({shortTurn:'',expressStops:[second.id]});
  expect(c.schedules.find(s=>s.lineId===peer.id)?.through).toBe('');
  const refreshed=new Simulation(balanced(c).network,[],c.year,1,c.schedules);
  refreshed.continueFrom(prior);
  for(const train of kept){
   const after=refreshed.trains.find(t=>t.id===train.id)!;
   expect(distance(prior.trainPosition(train),refreshed.trainPosition(after))).toBeLessThan(2);
  }
  refreshed.step(300);
  const demolition=railSalvage(c.network.lines[0],{kind:'line'});
  expect(removeRail(c,line.id,{kind:'line'})).toBeCloseTo(demolition);
  expect(c.network.depots.find(d=>d.id===line.id+'-base')?.connection).toBeUndefined();
  expect(c.schedules.some(s=>s.lineId===line.id)).toBe(false);
  const survivor=new Simulation(balanced(c).network,[],c.year,2,c.schedules);
  survivor.continueFrom(refreshed);survivor.step(300);
  expect(survivor.trains.length).toBeGreaterThan(0);
  expect(survivor.bp.lines.map(l=>l.id)).toEqual([peer.id]);
 });

 it('环线解环只回收合龙段，保留站与余下可运营轨道',()=>{
  const c=newAtlasCampaign(history,1998,true);
  const ring=recordLine(record('sz-line15-build:0'));
  const project=beginOpening(c,bp(ring));completeProject(c,project.id);
  const line=c.network.lines[0],closing=line.segments.at(-1)!;
  expect(isLoop(line)).toBe(true);
  const prior=new Simulation(c.network,[],c.year);
  prior.launchBasicService([line.id]);prior.step(40);
  const refund=removeRail(c,line.id,{kind:'closure'});
  const after=balanced(c),open=after.network.lines[0];
  expect(refund).toBeCloseTo(evaluateSegment(line,closing).cost*.35);
  expect(isLoop(open)).toBe(false);
  expect(open.stations.map(s=>s.id)).toEqual(line.stations.map(s=>s.id));
  expect(open.segments.map(s=>s.id)).toEqual(line.segments.slice(0,-1).map(s=>s.id));
  const sim=new Simulation(after.network,[],c.year,1,after.schedules);
  sim.continueFrom(prior);
  expect(sim.trains.some(t=>prior.trains.some(old=>old.id===t.id))).toBe(true);
  expect(sim.trains.every(t=>!t.circulating)).toBe(true);
  sim.step(700);
  expect(sim.trains.length).toBeGreaterThan(0);
  expect(curve(open,open.segments.at(-1)!).points.at(-1)).toEqual(open.stations.at(-1)!.position);
 });
});
