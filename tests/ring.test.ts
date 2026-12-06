import fs from 'node:fs';
import {describe,expect,it} from 'vitest';
import {blank,curve,evaluateSegment,isLoop,midpoint,offset,setEngineering,stationBoundary,trackBoundary,validateBlueprint} from '../src/engine';
import {recordLine,validateNewRail} from '../src/campaign/model';
import {referencePath} from '../src/campaign/reference';
import {stationPreview} from '../src/smartPreview';
import {trackInsideShenzhen} from '../src/shenzhenBorder';
import {Simulation} from '../src/simulation/kernel';
import type {EngineeringData,HistoryData,Line,Point} from '../src/types';

const history=JSON.parse(fs.readFileSync('public/data/history.json','utf8')) as HistoryData;
const engineering=JSON.parse(fs.readFileSync('public/data/engineering.json','utf8')) as EngineeringData;
const plan=history.records.find(r=>r.id==='sz-line15-build:0')!;
setEngineering(engineering);

describe('深圳15号线的前海湾合龙',()=>{
 it('史实层和施工草稿都用原有站点闭合，智能敷设落为盾构',()=>{
  const line=recordLine(plan);
  const [first,last]=[line.stations[0],line.stations.at(-1)!];
  const closed=line.segments.pop()!;
  const path=referencePath(plan);
  expect(path).toHaveLength(25);
  expect(path[0]).toEqual(path.at(-1));
  const validated=stationPreview({...blank(),lines:[line]},first.position,line,line.formation,2026,true,'auto',true);
  expect(validated.reason).toBe('');
  expect(validated.closing).toBe(true);
  expect(validated.segment).toMatchObject({from:last.id,to:first.id,method:'tunnel'});
  const straight=curve({...line,segments:[...line.segments,closed]},closed);
  expect(trackInsideShenzhen(straight.points)).toBe(false);
  expect(straight.length).toBeCloseTo(1910,-2);
  line.segments.push({...validated.segment!,id:'closure'});
  expect(isLoop(line)).toBe(true);
  expect(evaluateSegment(line,line.segments.at(-1)!).method).toBe('tunnel');
  expect(validateBlueprint({...blank(),lines:[line]}).lines[0].stations).toHaveLength(24);
  expect(()=>validateNewRail({...blank(),lines:[line]})).not.toThrow();
 });
 it('跨湾许可只匹配铲湾—听海路的地下区间',()=>{
  const line=recordLine(plan),segment=line.segments.at(-1)!;
  const [first,last]=[line.stations[0].position,line.stations.at(-1)!.position];
  const points=curve(line,segment).points;
  expect(stationBoundary(midpoint(first,last))).not.toBe('');
  expect(trackBoundary(points,'tunnel')).toBe('');
  expect(trackBoundary([...points].reverse(),'auto')).toBe('');
  expect(trackBoundary(points,'elevated')).toContain('地下盾构');
  expect(trackBoundary([last,offset(midpoint(first,last),0,600),first],'tunnel')).not.toBe('');
  expect(trackBoundary([[114.0641051,22.5184704],[114.0665,22.5098]],'tunnel')).not.toBe('');
  expect(trackBoundary([[113.931,22.502],[113.997,22.517]],'tunnel')).not.toBe('');
 });
 it('既有直线草稿保留，内外环列车跨过首站继续运行',()=>{
  const line=recordLine(plan);
  const blueprint={...blank(),lines:[line]};
  const sim=new Simulation(blueprint,[],2026);
  sim.launchBasicService([line.id]);
  const [forward,reverse]=sim.trains;
  expect(forward.route).toHaveLength(24);
  expect(reverse.route).toHaveLength(24);
  for(const train of [forward,reverse]){
   const edge=sim.edges[train.route.at(-1)!];
   expect(sim.edges[train.route[0]].a).toBe(edge.b);
   train.cursor=train.route.length-1;
   train.progress=edge.length;
   train.dwell=0;
  }
  sim.trains=[forward,reverse];
  sim.step();
  expect(sim.trains.map(t=>t.id)).toEqual([forward.id,reverse.id]);
  expect(sim.trains.every(t=>t.cursor===0&&t.dwell>0)).toBe(true);

  const old=structuredClone(line);
  old.segments.pop();
  expect(isLoop(validateBlueprint({...blank(),lines:[old]}).lines[0])).toBe(false);
 });
 it('陆上自创环线照常使用原有围栏',()=>{
  const positions:Point[]=[[114.070,22.546],[114.087,22.545],[114.080,22.559]];
  const line:Line={...recordLine({...plan,id:'free',stations:plan.stations.slice(0,3).map((s,i)=>({...s,position:positions[i]}))},'free')};
  const v=stationPreview({...blank(),lines:[line]},positions[0],line,line.formation,2026,true,'auto',true);
  expect(v.closing).toBe(true);
  expect(v.reason).toBe('');
 });
});
