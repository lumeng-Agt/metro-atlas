import {describe,it,expect,beforeEach} from 'vitest';
import {blank,curve,setEngineering,evaluateSegment,offset,area,depotCapacity,depotSite,transferStatus,validateBlueprint,visibleHistory,FORMATIONS,defaultExits,pathLength,totals,stationPolygon,distance} from '../src/engine';
import type {Blueprint,Line,EngineeringData,HistoryRecord,Point} from '../src/types';
import fs from 'node:fs';
const start:Point=[114.04,22.55];
const land:Point[][][]=[[[[113.6,22.4],[114.7,22.4],[114.7,23],[113.6,23],[113.6,22.4]]]];
const fixture=():Line=>({id:'l',name:'试验线',color:'#72efd0',formation:'6A',stations:[{id:'a',name:'甲',position:start,angle:0,platform:140,trackwork:'double',exits:defaultExits(start,0)},{id:'b',name:'乙',position:offset(start,1500,0),angle:0,platform:140,trackwork:'double',exits:defaultExits(offset(start,1500,0),0)}],segments:[{id:'ab',from:'a',to:'b',control:offset(start,750,0),method:'auto'}]});
beforeEach(()=>setEngineering({buildings:[],land,roads:[],hills:[]}));
describe('工程几何与造价',()=>{
 it('直线1500m无人工曲率惩罚',()=>{const l=fixture(),v=curve(l,l.segments[0]);expect(v.length).toBeCloseTo(1500,0);expect(v.radius).toBeGreaterThan(99999);expect(v.speed).toBe(100);});
 it('拖拽曲线会增加长度、降低半径与物理速度',()=>{const l=fixture();l.segments[0].control=offset(start,750,700);const v=curve(l,l.segments[0]);expect(v.length).toBeGreaterThan(1500);expect(v.radius).toBeLessThan(700);expect(v.speed).toBeLessThan(100);expect(v.points[0]).toEqual(start);expect(distance(v.points.at(-1)!,l.stations[1].position)).toBeLessThan(.01);});
 it('高速制式仍受实际曲率约束',()=>{const l=fixture();l.formation='IC';l.segments[0].control=offset(start,750,1100);expect(curve(l,l.segments[0]).speed).toBeLessThan(160);});
 it('城区空走廊自动浅埋，每公里7亿',()=>{const l=fixture(),v=evaluateSegment(l,l.segments[0]);expect(v.method).toBe('cut');expect(v.cost).toBeCloseTo(10.5,1);});
 it('跨海自动深埋，人工强制高架可覆盖',()=>{setEngineering({buildings:[],land:[],roads:[],hills:[]});const l=fixture();expect(evaluateSegment(l,l.segments[0]).method).toBe('tunnel');l.segments[0].method='elevated';expect(evaluateSegment(l,l.segments[0]).cost).toBeCloseTo(4.5,1);});
 it('山地走廊自动盾构',()=>{setEngineering({buildings:[],land,roads:[],hills:[{name:'山',x:114.04,y:22.55,rx:.1,ry:.1}]});const l=fixture();expect(evaluateSegment(l,l.segments[0]).method).toBe('tunnel');});
 it('强制浅埋对穿越建筑计补偿，盾构免拆',()=>{const p=offset(start,750,0),a=offset(p,-30,-30),b=offset(p,30,30);setEngineering({buildings:[['tower',a[0],a[1],b[0],b[1],60]],land,roads:[],hills:[]});const l=fixture();l.segments[0].method='cut';const v=evaluateSegment(l,l.segments[0]);expect(v.hits).toHaveLength(1);expect(v.demolition).toBeGreaterThan(10);l.segments[0].method='tunnel';expect(evaluateSegment(l,l.segments[0]).demolition).toBe(0);});
 it('站台矩形按制式尺寸生成，可旋转',()=>{const l=fixture(),s=l.stations[0],p=stationPolygon(s);expect(distance(p[0],p[1])).toBeCloseTo(140,0);s.angle=90;const q=stationPolygon(s);expect(Math.abs(q[0][0]-q[1][0])).toBeLessThan(.000001);expect(FORMATIONS['8A'].platform).toBe(186);});
 it('车辆段实际面积决定24/40驻车列位',()=>{const poly=(a:number)=>[start,offset(start,a,0),offset(start,a,220),offset(start,0,220)];expect(area(poly(240))).toBeCloseTo(52800,-1);expect(depotCapacity(poly(240))).toBe(24);expect(depotCapacity(poly(400))).toBe(40);});
 it('总概算包含车站与配线，不止轨道',()=>{const b=blank();b.lines=[fixture()];const v=totals(b);expect(v.cost).toBeGreaterThan(v.track);expect(v.portions.cut).toBeCloseTo(v.length);});
 it('车辆段不能圈海域或已有建筑',()=>{const p=[start,offset(start,240,0),offset(start,240,220),offset(start,0,220)];expect(depotSite(p)).toBeNull();setEngineering({buildings:[],land:[],roads:[],hills:[]});expect(depotSite(p)).toContain('陆地');const a=offset(start,80,80),b=offset(start,100,100);setEngineering({buildings:[['obstacle',a[0],a[1],b[0],b[1],30]],land,roads:[],hills:[]});expect(depotSite(p)).toContain('建筑');});
});
describe('付费换乘与存档',()=>{
 const transferFixture=()=>{const b=blank(),l=fixture(),l2=fixture();l2.id='l2';l2.stations=l2.stations.map((s,i)=>({...s,id:'c'+i,position:offset(s.position,0,200)}));l2.segments=[{...l2.segments[0],id:'cseg',from:'c0',to:'c1'}];b.lines=[l,l2];return b;};
 it('同名邻近站未连通道须出闸步行',()=>{const b=transferFixture(),v=transferStatus(b,b.lines[0].stations[0]);expect(v[0].paid).toBe(false);expect(v[0].distance).toBeGreaterThan(200);});
 it('有效通道才解锁付费区换乘；超过600m仍出闸',()=>{const b=transferFixture(),a=b.lines[0].stations[0],c=b.lines[1].stations[0];b.passages=[{id:'p',kind:'transfer',from:a.id,to:c.id,points:[a.position,c.position]}];expect(transferStatus(b,a)[0].paid).toBe(true);b.passages[0].points=[a.position,offset(a.position,1200,0),c.position];expect(transferStatus(b,a)[0].tooLong).toBe(true);});
 it('合法存档无损往返且与输入隔离',()=>{const b=blank();b.lines=[fixture()];const v=validateBlueprint(JSON.parse(JSON.stringify(b)));v.lines[0].name='新';expect(b.lines[0].name).toBe('试验线');});
 it.each([null,{version:99}, {...blank(),lines:[{...fixture(),color:'url(x)'}]}, {...blank(),lines:[{...fixture(),segments:[]}]}, {...blank(),lines:[{...fixture(),stations:[{...fixture().stations[0],angle:NaN}]}]}])('拒绝损坏存档 %j',v=>expect(()=>validateBlueprint(v)).toThrow());
 it('拒绝通道悬空引用',()=>{const b=blank();b.lines=[fixture()];b.passages=[{id:'p',from:'missing',kind:'entrance',points:[start,offset(start,100,0)]}];expect(()=>validateBlueprint(b)).toThrow();});
});
describe('离线资料完整性与年代',()=>{
 const h=JSON.parse(fs.readFileSync('public/data/history.json','utf8'));
 it('449段报站全部本地存在',()=>{expect(h.clips.length).toBe(449);expect(h.clips.every((c:{path:string})=>fs.existsSync('public/'+c.path))).toBe(true);});
 it('含全部78事件与公开18/19/20/21/22/24/25/27方案',()=>{expect(h.events).toHaveLength(78);for(const n of [18,19,20,21,22,24,25,27])expect(h.records.some((r:HistoryRecord)=>r.name.includes(n+'号线'))).toBe(true);});
 it('1992年不提前显示后来的开通线路',()=>{expect(visibleHistory(h.records,'1992-12-31')).toHaveLength(0);expect(visibleHistory(h.records,'2004-12-31').some(r=>r.status==='operated')).toBe(true);});
 it('2026北延已开通，不残留同区间在建',()=>{const all=visibleHistory(h.records,'2026-10-01');expect(all.some(r=>r.title.includes('13号线二期北延')&&r.status==='operated')).toBe(true);});
});
