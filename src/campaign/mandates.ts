import {assessMandateTravel} from './mandateTravel';
import type {Schedule} from '../simulation/types';
import {distance} from '../engine';
import type {Blueprint, Formation, HistoryData, HistoryRecord, HistoryStation, Method, Point} from '../types';

export interface HistoricalMandate {
  id: string;
  date: string;
  deadline: string;
  title: string;
  background: string;
  grant: number;
  reward: number;
  riders: number;
  targetMinutes: number;
  secondaryMinutes: number[];
  referenceIds: string[];
  targets: string[][];
  formation: Formation;
  method: Method;
}

const historical = 'shenzhen-historical-milestone-';
const network = 'shenzhen-network-milestone-';
const r = (date: string, phase = 0) => historical + date + ':' + phase;
const n = (date: string, phase = 0) => network + date + ':' + phase;
function mandate(
  id: string, date: string, deadline: string, title: string, background: string, grant: number, minutes: number[],
  referenceIds: string[], targets: string[][], formation: Formation = '6A', method: Method = 'auto',
): HistoricalMandate {
  return {id,date,deadline,title,background,grant,referenceIds,targets,formation,method,
    targetMinutes:minutes[0],secondaryMinutes:minutes.slice(1),reward:Math.round(grant * .16),riders:date < '2008' ? 80 : 160};
}

export const MANDATES = [
  mandate('first', '1998-05', '2004-12', '深南大道东西骨干', '一期工程获批后两度西延，沿深南大道把口岸、老城、福田和华侨城接起来。', 245, [32],
    ['sz-initial-cross-2004:0'], [['罗湖','老街','华强路','世界之窗']]),
  mandate('axis', '2000-05', '2004-12', '福田中心区十字', '福田中心区沿城市中轴布置南北线，在会展中心与东西线交会。', 86, [10],
    ['sz-initial-cross-2004:1'], [['少年宫','会展中心','福民']]),
  mandate('crossing', '2005-01', '2007-06', '福田口岸接轨', '福田口岸于 2007 年接入 4 号线，跨境客流从此有了直达中心区的轨道。', 44, [5],
    ['sz-line4-futian-2007:0'], [['福民','福田口岸']]),
  mandate('tech', '2008-01', '2009-09', '科技园西延', '深大首通段把华侨城西侧的密集住区与南山科技园接上东西干线。', 83, [12],
    [r('2009-09-28')], [['世界之窗','白石洲','高新园','深大']]),
  mandate('north', '2009-01', '2011-08', '跨梅林关 · 接力深圳北', '大运会前，龙华中轴与深圳北站需要一条直进关内的高运量走廊。', 192, [32],
    [r('2011-06-16')], [['少年宫','深圳北站','清湖']]),
  mandate('longgang', '2009-02', '2011-08', '跨布吉关 · 大运接驳', '龙岗大道高架把布吉铁路门户、赛事场馆和龙岗中心城接上轨道。', 166, [52],
    [r('2010-12-28',1),r('2011-06-28',1)], [['草埔','布吉','大运','双龙']], '6B'),
  mandate('shekou', '2009-03', '2011-08', '从蛇口到特区东门', '蛇口工业区经后海与福田接进中心城区，2 号线在大运前贯通至新秀。', 252, [67],
    [r('2010-12-28'),r('2011-06-28')], [['赤湾','后海','市民中心','新秀']]),
  mandate('airport-east', '2009-04', '2011-08', '宝安与原机场航站区', '宝安中心走廊继续西延，2011 年 1 号线直抵原机场航站区。', 177, [50],
    [n('2011-06-15')], [['深大','宝安中心','机场东']]),
  mandate('ring', '2009-05', '2011-08', '环中线织网', '5 号线串接前海湾、西丽、深圳北站与布吉，大运前形成跨区换乘骨架。', 321, [77],
    [r('2011-06-22')], [['前海湾','西丽','深圳北站','布吉','黄贝岭']]),
  mandate('airport', '2012-01', '2016-06', '机场 T3 · 120 km/h 快线', 'T3 于 2013 年 11 月启用，三期机场快线在 2016 年把新航站区与福田、宝安连起来。', 471, [55],
    [r('2016-06-28')], [['福田','车公庙','后海','前海湾','机场','碧头']], '8A'),
  mandate('chegongmiao', '2012-06', '2016-10', '车公庙 · 四线枢纽', '7、9 号线同日通车，车公庙汇集机场快线、深南干线和两条市区线。', 540, [45, 49],
    [r('2016-10-28'),r('2016-10-28',1)], [['西丽','车公庙','八卦岭'],['上梅林','车公庙','下沙']]),
  mandate('qianhai', '2017-01', '2019-12', '前海双线伸展', '5 号线二期与 9 号线西延为前海蛇口的新工作区补齐换乘和街区接入。', 242, [34, 21],
    [r('2019-09-28'),n('2019-12-08')], [['前海湾','前湾','赤湾'],['红树湾南','前湾']]),
  mandate('guangming', '2017-06', '2020-08', '越阳台山 · 光明通地铁', '6 号线沿龙华、石岩进入光明，为科学城及西北片区补足跨区交通。', 375, [75],
    [n('2020-08-18')], [['科学馆','深圳北站','阳台山东','光明大街']], '6B'),
  mandate('bantian', '2018-01', '2020-08', '五和 · 梅林关第二通道', '10 号线从福田出关，经五和、华为到平湖，为梅林关分担潮汐通勤。', 269, [42],
    [n('2020-08-18',1)], [['福田口岸','五和','华为','双拥街']], '8A'),
  mandate('yantian', '2018-06', '2020-10', '莲塘与盐田港', '2、8 号线贯通后，从老城向东接入口岸片区和盐田港。', 153, [37],
    [n('2020-10-28'),n('2020-10-28',2)], [['新秀','莲塘','盐田港西','盐田路']]),
  mandate('exhibition', '2021-01', '2021-12', '空港会展接驳', '20 号线一期把机场北与会展片区接通，服务展会集中客流。', 68, [13],
    [n('2021-12-28')], [['机场北','国展','会展城']], '8A'),
  mandate('east', '2021-06', '2022-10', '岗厦北 · 东部快线', '14 号线以 120 km/h 的快线制式串接布吉、大运和坪山，分担 3 号线长距离客流。', 434, [52],
    [n('2022-10-28')], [['岗厦北','布吉','大运','坪山广场']], '8A'),
  mandate('west', '2021-07', '2022-12', '西部走廊与龙坪联络', '12 号线覆盖南山及宝安西部，16 号线把龙岗中心与坪山接成网络。', 577, [67, 44],
    [r('2022-11-28',1),r('2022-12-28')], [['左炮台东','南油','灵芝','海上田园东'],['大运','双龙','田心']], '6B'),
  mandate('bay', '2022-11', '2024-12', '大小梅沙与深圳湾口岸', '8 号线二期把地铁开到大小梅沙，13 号线南段把深圳湾口岸接到科技园。', 325, [15, 16],
    [r('2023-12-27'),n('2024-12-28',4)], [['小梅沙','大梅沙','盐田路'],['深圳湾口岸','高新中']]),
  mandate('old-town', '2025-01', '2025-12', '缝合老城换乘断点', '11 号线东延与 5 号线西延把红岭南、湖贝、东门和大剧院接入密集线网。', 168, [12, 16],
    [n('2025-12-28'),n('2025-12-28',2),n('2024-12-28',3)], [['岗厦北','红岭南'],['黄贝岭','湖贝','东门','大剧院']]),
  mandate('reach', '2025-06', '2026-10', '光明、溪涌与全域成网', '光明城、园山西坑和溪涌陆续接入轨道，13 号线北延进一步贯通南北。', 352, [19, 13, 9, 34],
    [n('2025-09-28'),n('2025-09-28',1),n('2025-12-28',1),n('2026-06-28')], [['光明城','深理工'],['双龙','园山西坑'],['小梅沙','溪涌'],['高新中','李松蓢']]),
  mandate('next', '2026-10', '2031-12', '五期 · 前海环线', '五期首条开工线路围绕前海形成新的环形骨架，十余条走廊可在同一线网继续规划。', 430, [46],
    ['sz-line15-build:0'], [['听海路','铁路公园','宝安公园','铲湾']]),
];

export const PHASE5_MANDATES = [
  mandate('phase5-west', '2027-03', '2030-06', '五期 · 西部第二快线', '从机场北经宝安城区进入深南科技走廊，为西部通勤增加第二条快线。', 265, [34],
    ['sz-line20-phase2-build:0'], [['机场北','西乡公园','深大','白石洲']], '8A'),
  mandate('phase5-axis', '2027-09', '2031-06', '五期 · 梅林关中轴快线', '从上沙越过梅林关，经民乐、松元厦串联福田和龙华北部。', 390, [44],
    ['sz-line22-phase1-build:0'], [['上沙','香梅北','民乐','松元厦','黎光']], '8A'),
  mandate('phase5-weave', '2028-03', '2031-12', '五期 · 老城与龙华织密', '补齐罗湖老城至上李朗的走廊，并织密龙华至坂田的东西向接驳。', 440, [32,34],
    ['sz-line17-phase1-build:0','sz-line25-phase1-build:0'], [['老街','笋岗','百鸽笼','上李朗'],['石龙','龙华','贝尔路','吉华医院']]),
  mandate('phase5-tech', '2029-01', '2032-12', '五期 · 西丽枢纽与科创走廊', '两条新线在西丽高铁站交会，打通科技园、北站西广场和兴东的接驳。', 420, [38,22],
    ['sz-line27-phase1-build:0','sz-line29-phase1-build:0'], [['松坪村','西丽高铁站','北站西广场','岗头西'],['红树湾南','白石洲','西丽高铁站','兴东']]),
  mandate('phase5-dapeng', '2030-01', '2034-12', '五期收官 · 坪山成网与大鹏破冰', '补齐坪山中心的轨道骨架，并从溪涌接续至土洋和葵涌，打通大鹏的首条轨道走廊。', 285, [25,16],
    ['sz-line19-phase1-build:0','sz-line32-phase1-build:0'], [['南塘围','坪山中心','聚龙'],['溪涌','土洋','葵涌','葵涌东']], '6B'),
];
export const ALL_MANDATES = [...MANDATES, ...PHASE5_MANDATES];

export const monthNumber = (date: string) => Number(date.slice(0,4))*12+(Number(date.slice(5,7))||1)-1;
export function referenceRecords(history: HistoryData, mandate: HistoricalMandate) {
  return mandate.referenceIds.map(id=>history.records.find(r=>r.id===id)).filter((r):r is HistoryRecord=>!!r);
}

const alias = (name: string) => name.replace('皇岗（今福田口岸）','福田口岸');
const targetCache=new WeakMap<HistoryData,Map<HistoricalMandate,HistoryStation[][]>>();
export function mandateTargets(history: HistoryData, m: HistoricalMandate) {
  let index=targetCache.get(history);
  if(!index){index=new Map();targetCache.set(history,index);}
  const cached=index.get(m);
  if(cached)return cached;
  const reference = referenceRecords(history,m).flatMap(r=>r.stations);
  const network = history.records.filter(r=>r.date===history.cutoff).flatMap(r=>r.stations);
  const targets=m.targets.map(group=>group.map(name=>{
    const station = [...reference,...network].find(s=>alias(s.name)===name);
    if(!station) throw Error('历史使命缺少站区 '+m.id+' · '+name);
    return station;
  }));
  index.set(m,targets);
  return targets;
}

export interface MandateProgress {
  focus?: string;
  granted: Record<string,number>;
  completed: Record<string,number>;
  traffic: Record<string,number>;
  awarded?: Record<string,2|3>;
  finaleShown?: boolean;
}
export interface MandateWorld {
  year: number;
  month: number;
  network: Blueprint;
  mandates?: MandateProgress;
  schedules?: Schedule[];
  hubs?: string[];
  crossPlatforms?: string[];
}

export function currentMandate(world: MandateWorld) {
  const active=ALL_MANDATES.filter(m=>world.mandates?.granted[m.id]!==undefined&&world.mandates.completed[m.id]===undefined);
  return active.find(m=>m.id===world.mandates?.focus)||active[0];
}

type Targets = HistoryStation[][];
export function connectionProgress(bp: Blueprint, targets: Targets, traffic: Record<string,number>={}, inactive: ReadonlySet<string>=new Set()) {
  const parent = new Map<string,string>();
  const root = (id: string): string => {
    const next = parent.get(id);
    if(!next || next===id) return id;
    const p = root(next);
    parent.set(id,p);
    return p;
  };
  const join = (a: string,b: string) => { parent.set(root(b),root(a)); };
  const lines = bp.lines.filter(l=>l.stations.length>1&&!inactive.has(l.id));
  const stations = lines.flatMap(l=>l.stations);
  const ids = new Set(stations.map(s=>s.id));
  lines.forEach(l=>l.stations.slice(1).forEach(s=>join(l.stations[0].id,s.id)));
  for(const p of bp.passages) if(p.to&&p.kind==='transfer'&&ids.has(p.from)&&ids.has(p.to)) join(p.from,p.to);
  const used = new Set<string>();
  let connected=0,required=0;
  for(const group of targets){
    required+=group.length;
    const groups = new Map<string,{count:number;ids:Set<string>}>();
    for(const target of group){
      const near = new Map<string,string[]>();
      for(const s of stations) if(distance(s.position,target.position)<=650){
        const key=root(s.id);
        near.set(key,[...(near.get(key)||[]),s.id]);
      }
      for(const [key, matches] of near){
        const component=groups.get(key)||{count:0,ids:new Set<string>()};
        component.count++;
        matches.forEach(id=>component.ids.add(id));
        groups.set(key,component);
      }
    }
    const best=[...groups.values()].sort((a,b)=>b.count-a.count)[0];
    connected+=best?.count||0;
    if(best?.count===group.length) best.ids.forEach(id=>used.add(id));
  }
  return {connected,required,riders:[...used].reduce((sum,id)=>sum+(traffic[id]||0),0)};
}

export const MANDATE_GRADES=['待达标','达标','优良','典范'] as const;
export function allMandatesCompleted(progress?:MandateProgress){
  return !!progress&&ALL_MANDATES.every(m=>progress.completed[m.id]!==undefined);
}

export function mandateMedals(progress:MandateProgress){
  const medals={bronze:0,silver:0,gold:0};
  for(const {id} of ALL_MANDATES){
    if(progress.completed[id]===undefined)continue;
    const grade=progress.awarded?.[id];
    medals[grade===3?'gold':grade===2?'silver':'bronze']++;
  }
  return medals;
}

export function finaleGrade(gold:number,monthlyNet:number){
  const share=gold/ALL_MANDATES.length;
  if(share>=.8&&monthlyNet>=0)return '总规划师';
  return share>=.5?'卓越':'合格';
}

export function rateMandate(world:MandateWorld,history:HistoryData,m:HistoricalMandate,
 queues:Record<string,number>={},inactive?:ReadonlySet<string>){
 const {minutes,paid,stationIds}=assessMandateTravel(world.network,m.id,mandateTargets(history,m),world.schedules,inactive,m.id==='next',world.hubs,world.crossPlatforms);
 const targets=[m.targetMinutes,...m.secondaryMinutes];
 const onTarget=minutes.every((value,i)=>value<=targets[i]);
 const clear=stationIds.every(id=>(queues[id]||0)<750);
 const grade=world.mandates?.completed[m.id]===undefined?0:onTarget?(paid&&clear?3:2):1;
 return {grade,minutes,targets,paid,clear,onTarget};
}

export function updateMandates(world: MandateWorld, history: HistoryData, book: (label:string,amount:number)=>void, traffic?: Record<string,number>, inactive?: ReadonlySet<string>, queues?: Record<string,number>) {
  const progress=world.mandates;
  if(!progress)return;
  const now=world.year*12+world.month;
  if(traffic) progress.traffic=traffic;
  for(const [i,m] of ALL_MANDATES.entries()){
    if(progress.completed[m.id]!==undefined)continue;
    if(progress.granted[m.id]===undefined && (monthNumber(m.date)<=now || i>0&&i<MANDATES.length&&progress.completed[MANDATES[i-1].id]!==undefined)){
      progress.granted[m.id]=now;
      book(m.title+' · 城建专项拨款',m.grant);
    }
    if(progress.granted[m.id]===undefined || !traffic)continue;
    const result=connectionProgress(world.network,mandateTargets(history,m),progress.traffic,inactive);
    if(result.connected===result.required&&result.riders>=m.riders){
      progress.completed[m.id]=now;
      const onTime=now<=monthNumber(m.deadline);
      book(m.title+(onTime?' · 按期通车奖金':' · 通车奖金'),onTime?m.reward:Math.ceil(m.reward/2));
    }
  }
  if(!traffic)return;
  for(const m of ALL_MANDATES){
    if(progress.completed[m.id]===undefined)continue;
    const awarded=progress.awarded?.[m.id]||1;
    if(awarded===3)continue;
    const {grade}=rateMandate(world,history,m,queues,inactive);
    if(grade>=2&&awarded<2)book(m.title+' · 优良追加奖金',m.reward*.5);
    if(grade===3)book(m.title+' · 典范追加奖金',m.reward*.5);
    if(grade>awarded&&(grade===2||grade===3))(progress.awarded??={})[m.id]=grade;
  }
  if(!progress.finaleShown&&allMandatesCompleted(progress)){
    progress.finaleShown=true;
    return true;
  }
}

export function nextMandateMonth(world: MandateWorld, orders=MANDATES) {
  const now=world.year*12+world.month;
  const dates=[...orders.map(m=>m.date),'2004-12','2011-06','2011-08','2016-06','2016-10','2022-10','2026-10'];
  return dates.map(monthNumber).sort((a,b)=>a-b).find(month=>month>now);
}

export function closestReference(point: Point, records: HistoryRecord[], radius=180) {
  let best: HistoryStation | undefined;
  for(const record of records) for(const station of record.stations){
    const gap=distance(point,station.position);
    if(gap<radius){radius=gap;best=station;}
  }
  return best;
}
