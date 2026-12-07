import {beforeEach,describe,expect,it,vi} from 'vitest';
import data from '../public/data/history.json';
import {blank,makeStation,midpoint} from '../src/engine';
import {ALL_MANDATES,allMandatesCompleted,finaleGrade,mandateMedals,mandateTargets} from '../src/campaign/mandates';
import {newAtlasCampaign,quote,validateSave} from '../src/campaign/model';
import type {Blueprint,HistoryData,Line,Point} from '../src/types';

const history=data as unknown as HistoryData;
const storage=new Map<string,string>();
vi.stubGlobal('window',{dispatchEvent:()=>true});
vi.stubGlobal('localStorage',{getItem:(key:string)=>storage.get(key)??null,setItem:(key:string,value:string)=>storage.set(key,value)});
vi.useFakeTimers();
const {configureAtlasCampaign,loadSlot,resumeConstruction,saveSlot,settleMandateTraffic,showNetwork,useCampaign}=await import('../src/campaign/state');
const {useStore}=await import('../src/store');
configureAtlasCampaign(history);

const city=()=>useCampaign.getState();
const game=()=>city().game!;
const editor=()=>useStore.getState();
const points:Point[]=[[114.039,22.568],[114.057,22.568],[114.075,22.568]];
function route(id:string,positions:Point[]=points):Line{
 const stations=positions.map((position,index)=>({...makeStation(position,'6A',index),id:id+'-s'+index,position}));
 const segments=stations.slice(1).map((to,index)=>({
  id:id+'-e'+index,from:stations[index].id,to:to.id,control:midpoint(stations[index].position,to.position),method:'tunnel' as const,
 }));
 return {id,name:id,color:'#327d68',formation:'6A',stations,segments};
}
const blueprint=(...lines:Line[]):Blueprint=>({...blank(),lines});
beforeEach(()=>{
 storage.clear();
 city().start(history,2026,true);
 vi.runOnlyPendingTimers();
 storage.clear();
});

describe('走线方案 A/B',()=>{
 it('切换、返回修轨以及存档往返分别保留两份草稿',()=>{
  city().switchBranch('A');
  editor().edit(bp=>bp.lines.push(route('A 方案')));
  city().switchBranch('B');
  expect(editor().blueprint.lines).toHaveLength(0);
  editor().edit(bp=>bp.lines.push(route('B 方案',points.slice(0,2))));
  city().switchBranch('A');
  expect(editor().blueprint.lines[0].name).toBe('A 方案');
  editor().edit(bp=>{bp.lines[0].stations[0].name='A 起点';});
  city().switchBranch('B');
  expect(editor().blueprint.lines[0].stations[0].name).not.toBe('A 起点');
  showNetwork();
  expect(resumeConstruction()).toBe(true);
  expect(editor().activeLine).toBe('B 方案');
  saveSlot('A/B');
  city().start(history,2026,true);
  loadSlot('A/B');
  expect(game().active).toBe('B');
  expect(editor().activeLine).toBe('B 方案');
  expect(game().drafts.B.lines[0].stations).toHaveLength(2);
  expect(game().drafts.A.lines[0].stations[0].name).toBe('A 起点');
 });

 it('通车只计入当前 B 方案的工程及造价，并沿用清空两份草稿的语义',()=>{
  city().switchBranch('A');
  editor().edit(bp=>bp.lines.push(route('A 方案')));
  city().switchBranch('B');
  editor().edit(bp=>bp.lines.push(route('B 方案',points.slice(0,2))));
  const amount=quote(game().drafts.B).total,cash=game().cash;
  city().adopt(game().active);
  expect(game().projects[0].blueprint.lines.map(l=>l.id)).toEqual(['B 方案']);
  expect(game().cash).toBeCloseTo(cash-amount);
  expect(game().drafts).toEqual({A:blank(),B:blank()});
  vi.advanceTimersByTime(2500);
  expect(validateSave(game()).network.lines.map(l=>l.id)).toEqual(['B 方案']);
 });

 it('只能复制到空的 B，复制后编辑嵌套车站和区间不影响 A',()=>{
  city().switchBranch('A');
  expect(city().copyAtoB()).toBe(false);
  city().mutate(c=>{
   const existing=route('既有线');
   c.network=blueprint(existing);
   c.drafts.B.anchors=[existing.stations[0]];
  });
  editor().edit(bp=>bp.lines.push(route('共同方案')));
  city().switchBranch('B');
  expect(city().copyAtoB()).toBe(true);
  expect(editor().activeLine).toBe('共同方案');
  expect(game().drafts.B).toEqual(game().drafts.A);
  expect(game().drafts.B.lines[0].stations[0]).not.toBe(game().drafts.A.lines[0].stations[0]);
  editor().edit(bp=>{bp.lines[0].stations[0].name='改走 B';bp.lines[0].segments[0].method='elevated';});
  expect(city().copyAtoB()).toBe(false);
  expect(game().drafts.B.lines[0].stations[0].name).toBe('改走 B');
  expect(game().drafts.A.lines[0].segments[0].method).toBe('tunnel');
 });
});

describe('终局总评',()=>{
 it('最后一项使命经运营结算完成后只自动打开一次，并持久保存标记',()=>{
  const c=newAtlasCampaign(history,2026);
  c.year=2031;c.month=0;c.tod=[];
  const final=ALL_MANDATES.at(-1)!,now=c.year*12+c.month,previous=ALL_MANDATES.slice(0,-1);
  const lines=mandateTargets(history,final).map((group,index)=>route('收官走廊 '+index,group.map(st=>st.position)));
  c.network=blueprint(...lines);
  c.mandates={
   granted:Object.fromEntries(ALL_MANDATES.map(m=>[m.id,now])),
   completed:Object.fromEntries(previous.map(m=>[m.id,now])),
   awarded:Object.fromEntries(previous.map(m=>[m.id,3])),
   traffic:{},
  };
  city().restore(c);
  settleMandateTraffic({},new Set(),{});
  expect(city().finaleOpen).toBe(false);
  expect(allMandatesCompleted(game().mandates)).toBe(false);
  const traffic=Object.fromEntries(lines.flatMap(l=>l.stations.map(st=>[st.id,200])));
  settleMandateTraffic(traffic,new Set(),{});
  expect(allMandatesCompleted(game().mandates)).toBe(true);
  expect(game().mandates?.finaleShown).toBe(true);
  expect(city().finaleOpen).toBe(true);
  const saved=JSON.parse(storage.get('sz-save3-自动保存')!);
  expect(validateSave(saved).mandates?.finaleShown).toBe(true);
  city().set({finaleOpen:false});
  settleMandateTraffic(traffic,new Set(),{});
  expect(city().finaleOpen).toBe(false);
  city().restore(saved);
  settleMandateTraffic(traffic,new Set(),{});
  expect(city().finaleOpen).toBe(false);
 });

 it('旧版存档缺省为未展示，现有字段仅检查布尔类型',()=>{
  const legacy=newAtlasCampaign(history,2026);
  expect(validateSave(legacy).mandates?.finaleShown??false).toBe(false);
  expect(validateSave({...legacy,mandates:{...legacy.mandates,finaleShown:true}}).mandates?.finaleShown).toBe(true);
  expect(()=>validateSave({...legacy,mandates:{...legacy.mandates,finaleShown:'true'}})).toThrow('总评存档损坏');
 });

 it('按最高已结算奖章统计，评级采用 27 项使命和月净收支边界',()=>{
  const ids=ALL_MANDATES.map(m=>m.id);
  expect(mandateMedals({
   granted:{},traffic:{},completed:Object.fromEntries(ids.map(id=>[id,0])),
   awarded:Object.fromEntries(ids.slice(0,14).map((id,index)=>[id,index<12?3:2])),
  })).toEqual({gold:12,silver:2,bronze:13});
  expect(finaleGrade(13,100)).toBe('合格');
  expect(finaleGrade(14,-10)).toBe('卓越');
  expect(finaleGrade(21,100)).toBe('卓越');
  expect(finaleGrade(22,-.001)).toBe('卓越');
  expect(finaleGrade(22,0)).toBe('总规划师');
 });
});
