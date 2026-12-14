import {beforeEach,describe,expect,it,vi} from 'vitest';
import data from '../public/data/history.json';
import {blank,curve,makeStation,midpoint,offset,totals,validateBlueprint} from '../src/engine';
import {draftFromReference,newAtlasCampaign,stitchAllInterchangeGaps,stitchInterchangeGap,validateSave} from '../src/campaign/model';
import {unpaidInterchangeGaps} from '../src/interchanges';
import {congestionCause,serviceFleetPlan} from '../src/simulation/diagnostics';
import {runningTime,Simulation} from '../src/simulation/kernel';
import {lineSchedule} from '../src/simulation/types';
import type {HistoryData,Line,Point} from '../src/types';

const history=data as unknown as HistoryData;
vi.stubGlobal('window',{dispatchEvent:()=>true});
vi.stubGlobal('localStorage',{getItem:()=>null,setItem:()=>{}});
vi.useFakeTimers();
const {useCampaign,configureAtlasCampaign}=await import('../src/campaign/state');
const {useStore}=await import('../src/store');
const {layoutBuildHints}=await import('../src/mapSmartPreview');
configureAtlasCampaign(history);
const city=useCampaign.getState,editor=useStore.getState;
const points:Point[]=[[114.039,22.568],[114.057,22.568],[114.075,22.568],[114.093,22.568]];
function rail(id:string,positions=points,loop=false):Line{
 const stations=positions.map((position,i)=>({...makeStation(position,'6A',i),position,id:id+i}));
 const segments=stations.slice(0,loop?stations.length:-1).map((from,i)=>{
  const to=stations[(i+1)%stations.length];
  return {id:id+'-e'+i,from:from.id,to:to.id,control:midpoint(from.position,to.position),method:'tunnel' as const};
 });
 return {id,name:id,formation:'6A',color:'#339966',stations,segments};
}
const bp=(...lines:Line[])=>({...blank(),lines});
const seconds=(line:Line)=>line.segments.reduce((t,e)=>{
 const c=curve(line,e);return t+runningTime(c.length,c.speed)+25;
},0);
beforeEach(()=>{city().start(history,1998,true);city().switchBranch('A');});
function edit(line:Line){
 editor().set({blueprint:bp(line),activeLine:line.id,tool:'build',past:[],future:[]});
}
describe('精工调车',()=>{
 it('按物理限速、停站、折返和两方向环线计算目标配车与可购缺口',()=>{
  const line=rail('A'),cfg=lineSchedule(line),cycle=seconds(line)*2+120;
  const result=serviceFleetPlan(bp(line),line,cfg,[],30);
  expect(result).toMatchObject({cycleSeconds:cycle,slotLimit:10,activeCap:6,needed:Math.ceil(cycle/30),
   effectiveHeadway:Math.ceil(cycle/6),buyShortfall:4});
  const loop=rail('loop',[...points.slice(0,3),[114.075,22.59],[114.039,22.59]],true);
  expect(serviceFleetPlan(bp(loop),loop,lineSchedule(loop)).cycleSeconds).toBeCloseTo(seconds(loop)*2);
 });
 it('只计合法贯通的对端及 40 km/h 联络线',()=>{
  const a=rail('A'),b=rail('B',[[114.094,22.568],[114.11,22.568]]);
  const cfg={...lineSchedule(a),through:b.id},network=bp(a,b);
  expect(serviceFleetPlan(network,a,cfg).cycleSeconds).toBeCloseTo(2*seconds(a)+120);
  a.stations.at(-1)!.trackwork=b.stations[0].trackwork='link';
  const sim=new Simulation(network,[],2026,0,[cfg]);
  const connector=sim.edges.find(e=>!e.segmentId&&e.line===0)!;
  expect(serviceFleetPlan(network,a,cfg).cycleSeconds).toBeCloseTo(2*(seconds(a)+seconds(b)+runningTime(connector.length,40))+120);
 });
 it('限制上线列数可节电，热切换解封后恢复运能，存档拒绝非法上限',()=>{
  const line=rail('A'),network=bp(line),cfg={...lineSchedule(line),peak:30};
  const full=new Simulation(network,[],2026,0,[cfg]),limited=new Simulation(network,[],2026,0,[{...cfg,activeLimit:1}]);
  full.step(600);limited.step(600);
  expect(limited.snapshot().lines[0].slots).toBe(1);
  expect(limited.energyYuan).toBeLessThan(full.energyYuan);
  const restore=new Simulation(network,[],2026,1,[cfg]);restore.continueFrom(limited);restore.step(180);
  expect(restore.trains.length).toBeGreaterThan(1);
  const c=city().game!;c.network=network;
  for(const activeLimit of [undefined,1,300,0,1.2,301]){
   c.schedules=[{...cfg,activeLimit}];
   if(activeLimit===undefined||activeLimit===1||activeLimit===300)expect(validateSave(c).schedules[0].activeLimit).toBe(activeLimit);
   else expect(()=>validateSave(c)).toThrow();
  }
 });
 it('治堵处方兼容四参数，留乘优先于配车不足',()=>{
  const line=rail('A'),cfg=lineSchedule(line),stats=new Simulation(bp(line),[],2026).snapshot().lines[0];
  const d={missedShare:.19,destinations:[]};
  expect(congestionCause(d,stats,cfg,false)).toBe('高峰发车间隔过疏');
  expect(congestionCause(d,stats,cfg,true,12)).toBe('配车不足以支撑目标间隔');
  expect(congestionCause({...d,missedShare:.2},stats,cfg,false,12)).toBe('列车满载留乘');
 });
});
describe('付费区断点',()=>{
 it('2026 史实断点按同名优先，逐处及批量接通保持流水守恒',()=>{
  const c=newAtlasCampaign(history,2026),gaps=unpaidInterchangeGaps(c.network);
  const names=gaps.filter(g=>g.sameName).map(g=>g.from.name);
  expect(names).toEqual(expect.arrayContaining(['湖贝','红岭南','福田口岸']));
  expect(names).not.toContain('岗厦北');
  const before=totals(c.network).passages,cash=c.cash,{from,to,cost}=gaps[0];
  expect(stitchInterchangeGap(c,from.id,to.id)).toBeCloseTo(cost);
  expect(()=>stitchInterchangeGap(c,to.id,from.id)).toThrow();
  const all=stitchAllInterchangeGaps(c);
  expect(unpaidInterchangeGaps(c.network)).toHaveLength(0);
  expect(cash-c.cash).toBeCloseTo(all.cost+cost);
  expect(totals(c.network).passages-before).toBeCloseTo(cash-c.cash);
  expect(validateSave(JSON.parse(JSON.stringify(c))).cash).toBe(c.cash);
 });
 it('三线簇仅建两条通道，余额不足时整批不扣款',()=>{
  const c=city().game!;c.infinite=false;
  c.network=bp(...[0,1,2].map(n=>rail('线'+n,[offset(points[0],0,n*100),points[n+1]])));
  c.cash=.08;const before=structuredClone(c);
  expect(()=>stitchAllInterchangeGaps(c)).toThrow();expect(c).toEqual(before);
  c.cash=1;expect(stitchAllInterchangeGaps(c).count).toBe(2);
  expect(unpaidInterchangeGaps(c.network)).toEqual([]);
 });
});
describe('丝滑修轨',()=>{
 it('移动草稿站，重算两侧曲线和磁吸通道，撤销一步恢复原位',()=>{
  const line=rail('A'),peer=rail('B',[[114.058,22.575],[114.059,22.59]]);
  city().mutate(c=>{c.network=bp(peer);});
  edit(line);const initial=editor().blueprint;
  expect(editor().moveDraftStation('A1',offset(peer.stations[0].position,40,0))).toBeUndefined();
  const moved=editor().blueprint;
  expect(moved.anchors?.[0].id).toBe('B0');expect(moved.passages[0].to).toBe('B0');
  for(const i of [0,1])expect(moved.lines[0].segments[i].control).not.toEqual(line.segments[i].control);
  expect(validateBlueprint(moved)).toEqual(moved);
  editor().moveDraftStation('A1',points[1]);
  expect(editor().blueprint.anchors).toEqual([]);expect(editor().blueprint.passages).toEqual([]);
  editor().undo();expect(editor().blueprint).toEqual(moved);
  editor().undo();expect(editor().blueprint).toEqual(initial);
 });
 it('越界、过近、IC 最小间距、环线合龙段及延伸锚点原子拒绝',()=>{
  const line=rail('A');edit(line);
  for(const p of [[113,22],points[0]] as Point[])expect(editor().moveDraftStation('A1',p)).toBeTruthy();
  expect(editor().past).toHaveLength(0);
  edit({...line,formation:'IC'});expect(editor().moveDraftStation('A1',offset(points[0],900,0))).toMatch(/1.2/);
  edit(rail('A',points,true));expect(editor().moveDraftStation('A3',points[0])).toMatch(/350/);
  edit({...line,extension:{lineId:'B',stationId:'B0',prepend:true}});
  expect(editor().moveDraftStation('A0',points[2])).toMatch(/锁定/);expect(editor().past).toEqual([]);
 });
 it('15 号环线挪动首站时重新校验合龙曲线并保护跨湾盾构',()=>{
  const record=history.records.find(r=>r.id==='sz-line15-build:0')!;
  const line=draftFromReference(blank(),record,2026).lines[0];
  const first=line.stations[0],last=line.stations.at(-1)!;
  line.segments.at(-1)!.method='elevated';
  edit(line);
  expect(editor().moveDraftStation(first.id,midpoint(first.position,last.position))).toBeTruthy();
  expect(editor().moveDraftStation(first.id,offset(first.position,2,1))).toBeUndefined();
  expect(editor().blueprint.lines[0].segments.at(-1)!.method).toBe('tunnel');
 });
 it('屏幕四角及底部的浮签既不互遮也不进入建线栏',()=>{
  for(const height of [600,768,980])for(const y of [0,200,height-170,height]){
   const {station,rubber}=layoutBuildHints(1366,height,{x:0,y},{x:0,y:height});
   expect(rubber!.y).toBeGreaterThanOrEqual(84);expect(rubber!.y+38).toBeLessThanOrEqual(height-182);
   expect(rubber!.y>=station.y||rubber!.y+38<=station.y-112).toBe(true);
  }
 });
 it('免费载入 22 号线史实参考，磁吸既有站并独立复制到 B，越界记录不覆盖',()=>{
  city().start(history,2026);
  const record=history.records.find(r=>r.id==='sz-line22-phase1-build:0')!,game=city().game!;
  const draft=draftFromReference(game.network,record,2026);
  expect(draft.anchors?.length).toBeGreaterThan(0);
  expect(city().loadReferenceDraft(record)).toBe(true);expect(editor().tool).toBe('build');
  expect(city().planning).toBe(true);expect(city().game!.cash).toBe(game.cash);
  expect(city().copyAtoB()).toBe(true);city().switchBranch('B');
  const before=city().game!.drafts;
  expect(before.B).toEqual(before.A);expect(before.B).not.toBe(before.A);
  const bad=structuredClone(record);bad.stations[0].position=[113,22];
  expect(city().loadReferenceDraft(bad)).toBe(false);expect(city().game!.drafts).toBe(before);
  expect(validateSave(city().game).active).toBe('B');
 });
});
