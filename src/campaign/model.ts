import {validActiveLimit,TOD_TIERS,TRAIN_PRICE,lineSchedule,trainPrice,type Schedule,type TodTier,type YService,type Snapshot,type FarePolicy,fareFactorsValid} from '../simulation/types';
import {reachableStationsIn30Min} from './mandateTravel';
import {civicRating,computeCivicSatisfaction} from './civic';
import {ALL_HOTSPOTS} from '../cityData';
export {reachableStationsIn30Min} from './mandateTravel';
import {isInsideShenzhenMainland} from '../shenzhenBorder';
import {ALL_MANDATES,monthNumber,updateMandates,type MandateProgress} from './mandates';
import {hasTurnback,scheduleError,throughJunction,yJunction} from '../simulation/kernel';
import {cityPulse,pulseReward,incidentReward,selectNetworkIncident,type PulseObservation,type IncidentObservation} from './pulses';
import {paidComponents,unpaidInterchangeGaps,atriumGroups,hubCluster,HUB_UPGRADE_PRICE,crossPlatformPeers,crossPlatformSet,CROSS_PLATFORM_PRICE} from '../interchanges';
import {isActiveWork,workTerms} from '../engineeringWork';
import {connectMagnet,commission} from '../intuitive';
import {emptyProgress,evaluateObjectives,OBJECTIVES,type ObjectiveProgress} from './objectives';
import type {Blueprint,HistoryData,HistoryRecord,Line,Formation,Method,Point,Station,Trackwork,Segment,EngineeringWork,WorkMode} from '../types';
import {stationBoundary,bayTunnel,passageCost,blank,makeStation,midpoint,offset,totals,distance,validateBlueprint,defaultExits,curve,trackBoundary,standardDepot,uid,evaluateSegment,pointSegment,stationCivilCost,FORMATIONS,isLoop,depotConnection,belowIcGap,icSpacingError,icAvailable,IC_MIN_GAP,IC_SPACING_HINT,paidTransfers,transferKey,transferStatus,isCurveBottleneck,local,affectedBuildings} from '../engine';
export const ERAS=[{year:1998,title:'特区起步',sub:'从白纸上画下第一条地铁',grant:180},{year:2004,title:'一期通车',sub:'罗湖—世界之窗 · 福民—少年宫',grant:260},{year:2011,title:'大运五线成网',sub:'北站枢纽与关内外潮汐通勤',grant:480},{year:2016,title:'三期快线时代',sub:'八线接管 · 车公庙与西部科技园',grant:720},{year:2022,title:'东部快线',sub:'岗厦北与东部大网',grant:950},{year:2026,title:'现状全网接管',sub:'2026.10.01 · 全网运营与五期建设',grant:1200}];
const key=(r:HistoryRecord)=>r.name.includes('6号线支线')?'6号线支线':(r.name.match(/\d+号线/)?.[0]||r.name);
export function recordLine(r:HistoryRecord,id='history-'+r.id):Line {
 const n=parseInt(r.name),formation:Formation=[10,11,13,14].includes(n)?'8A':r.name.includes('支线')||n===3?'6B':'6A';
 const stations=r.stations.map((s,i)=>({...makeStation(s.position,formation,i+1),id:id+'-s'+i,position:s.position,exits:defaultExits(s.position,0),angle:0,name:s.name.replace('皇岗（今福田口岸）','福田口岸')}));
 const segments=stations.slice(1).map((s,i)=>({id:id+'-e'+i,from:stations[i].id,to:s.id,control:midpoint(stations[i].position,s.position),method:((n===3&&i>12||n===6&&i>3)?'elevated':'tunnel') as Method}));
 if(r.id==='sz-line15-build:0'&&stations.length>=3){
  const first=stations[0],last=stations.at(-1)!;
  segments.push({id:id+'-closing',from:last.id,to:first.id,control:midpoint(last.position,first.position),method:'tunnel'});
 }
 return {id,name:r.name,color:r.color,formation,stations,segments};
}
export function draftFromReference(network:Blueprint,record:HistoryRecord,year:number,infinite=false):Blueprint{
 if(record.stations.length<2)throw Error('参考走线至少需要两站');
 const draft=blank(),line=recordLine(record,uid());
 draft.lines.push(line);
 const targets=network.lines.filter(l=>l.stations.length>=2&&l.name!==key(record)&&l.name!==record.name).flatMap(l=>l.stations);
 for(const station of line.stations){
  const reason=stationBoundary(station.position);
  if(reason)throw Error(station.name+' · '+reason);
  const nearest=targets.map(target=>({target,gap:distance(station.position,target.position)}))
   .filter(pair=>pair.gap<=220).sort((a,b)=>a.gap-b.gap)[0];
  if(nearest)connectMagnet(draft,station,nearest.target);
  const snappedReason=stationBoundary(station.position);
  if(snappedReason)throw Error(station.name+' · '+snappedReason);
 }
 for(const [i,segment] of line.segments.entries()){
  const a=line.stations[i],b=line.stations[(i+1)%line.stations.length];
  if(distance(a.position,b.position)<350)throw Error(a.name+' 与 '+b.name+' 间距不足 350 米');
  segment.control=midpoint(a.position,b.position);
  if(bayTunnel(curve(line,segment).points))segment.method='tunnel';
 }
 validateNewRail(draft,year,infinite);
 return validateBlueprint(draft);
}

export function provision(b:Blueprint){for(const l of b.lines){if(!l.stations.length||b.depots.some(d=>l.stations.some(s=>s.id===d.connection?.stationId)))continue;const s=l.stations[0],p=s.position;b.depots.push({id:l.id+'-base',name:l.name+'车辆基地',polygon:[offset(p,-220,-150),offset(p,220,-150),offset(p,220,150),offset(p,-220,150)],connection:{stationId:s.id,point:p}});}return b;}
export function snapshot(h:HistoryData,year:number,asOf?:string):Blueprint {
 const date=asOf|| (year===2026?'2026-10-01':year+'-12-31'),all=h.records.filter(r=>r.date<=date&&['operated','opened_or_completed'].includes(r.status));const groups=new Map<string,HistoryRecord[]>();for(const r of all)groups.set(key(r),[...(groups.get(key(r))||[]),r]);const b=blank();
 for(const [name,records] of groups){const full=h.records.find(r=>r.date==='2026-10-01'&&key(r)===name&&['operated','opened_or_completed'].includes(r.status));const names=new Set(records.flatMap(r=>r.stations.map(s=>s.name.replace('皇岗（今福田口岸）','福田口岸'))));const ordered=full?full.stations.filter(s=>names.has(s.name)):records.flatMap(r=>r.stations).filter((s,i,a)=>a.findIndex(v=>v.name===s.name)===i);if(ordered.length<2)continue;b.lines.push(recordLine({...records.at(-1)!,name,stations:ordered},'real-'+name));}
 const stations=b.lines.flatMap(l=>l.stations.map(s=>({...s,line:l.name})));for(let i=0;i<stations.length;i++)for(let j=i+1;j<stations.length;j++){const a=stations[i],z=stations[j];if(a.line===z.line||a.name!==z.name||distance(a.position,z.position)>600||['湖贝','红岭南','福田口岸'].includes(a.name))continue;b.passages.push({id:'paid-'+i+'-'+j,from:a.id,to:z.id,kind:'transfer',points:[a.position,z.position]});}
 return provision(b);
}
export interface Entry {month:number;account:'CAPEX'|'OPEX'|'融资';label:string;amount:number}
export interface Project {openingAt?:number;base?:Blueprint;replacement?:boolean;id:string;name:string;blueprint:Blueprint;cost:number;paid:number;months:number;elapsed:number}
export const activePhasedProjects=(c:Campaign)=>c.projects.filter(p=>p.elapsed<p.months&&p.openingAt===undefined);
export const projectInstallment=(p:Pick<Project,'elapsed'|'months'|'cost'|'paid'>)=>Math.max(0,p.elapsed+1===p.months?p.cost-p.paid:Math.min(p.cost-p.paid,p.cost/p.months));
export interface Tod {valuationBasis?:number;id:string;stationId:string;tier:TodTier;name:string;position:Point;cost:number;income:number;months:number}
export interface Campaign {version:3;civicScore?:number;works?:EngineeringWork[];stationTenure?:Record<string,number>;incidentObs?:IncidentObservation;hubs?:string[];crossPlatforms?:string[];mandates?:MandateProgress;clockProgress?:number;guideDismissed?:boolean;pulse?:PulseObservation;objectives:ObjectiveProgress;year:number;month:number;cash:number;openingCash:number;infinite:boolean;debt:number;entries:Entry[];network:Blueprint;drafts:{A:Blueprint;B:Blueprint};active:'A'|'B';projects:Project[];tod:Tod[];grants:number[];brief:number|null;schedules:Schedule[];operatingHour:number}
export function newCampaign(h:HistoryData,year:number):Campaign {const era=ERAS.find(e=>e.year===year)||ERAS.filter(e=>e.year<=year).at(-1)||ERAS[0];return {version:3,objectives:{...emptyProgress(),claimed:OBJECTIVES.filter(o=>o.year<(year>=2022?2022:year>=2016?2016:year>=2011?2011:1998)).map(o=>o.id)},year,month:year===2026?9:11,cash:era.grant,openingCash:era.grant,infinite:false,debt:0,entries:[],network:snapshot(h,year),drafts:{A:blank(),B:blank()},active:'A',projects:[],tod:[],grants:[...new Set([year,...[1998,2005,2011,2016,2022].filter(y=>y<=year)])],brief:year===1998?null:year,schedules:[],operatingHour:0};}
const takeovers:Record<number,{cash:number;debt:number;hubs:string[]}>={
 2004:{cash:210,debt:.27,hubs:['罗湖','会展中心']},
 2011:{cash:280,debt:.31,hubs:['罗湖','深圳北站','少年宫','世界之窗']},
 2016:{cash:360,debt:.33,hubs:['罗湖','深圳北站','车公庙','后海','机场']},
 2022:{cash:440,debt:.34,hubs:['罗湖','深圳北站','车公庙','后海','机场','岗厦北','大运']},
 2026:{cash:520,debt:.345,hubs:['罗湖','深圳北站','车公庙','后海','机场','福田','前海湾','会展城']},
};
export function newAtlasCampaign(history:HistoryData,year:number,sandbox=false,asOf?:string){
 const c=newCampaign(history,year);
 if(sandbox){c.infinite=true;c.network=blank();return c;}
 c.month=asOf?(Number(asOf.slice(5,7))||1)-1:year===1998?4:c.month;
 if(asOf)c.network=snapshot(history,year,asOf);
 c.mandates={granted:{},completed:{},traffic:{}};
 const today=c.year*12+c.month;
 const takeover=takeovers[year];
 for(const m of ALL_MANDATES){
  if(takeover&&monthNumber(m.date)<=today)c.mandates.granted[m.id]=today;
  if(monthNumber(m.deadline)<today||takeover&&monthNumber(m.deadline)===today||!asOf&&year===2026&&m.id==='reach'){
   c.mandates.granted[m.id]=today;
   c.mandates.completed[m.id]=today;
   if(takeover)(c.mandates.awarded??={})[m.id]=3;
  }
 }
 if(takeover){
  c.cash=c.openingCash=takeover.cash;
  const stations=c.network.lines.flatMap(l=>l.stations);
  for(const name of takeover.hubs){
   const station=stations.find(s=>s.name===name);
   if(station)c.tod.push({id:'inherited-'+station.id,stationId:station.id,name,position:station.position,
    tier:'hub',cost:TOD_TIERS.hub.cost,income:TOD_TIERS.hub.base,months:0});
  }
  setInheritedTodBasis(c);
  c.debt=creditLimit(c)*takeover.debt;
 }else updateMandates(c,history,(label,amount)=>book(c,'融资',label,amount));
 return c;
}
export function validateNewRail(blueprint:Blueprint,year=2026,sandbox=false){
 for(const depot of blueprint.depots){
  if(depot.polygon.length<3||trackBoundary([...depot.polygon,depot.polygon[0]],'surface')||
     depot.connection&&!isInsideShenzhenMainland(depot.connection.point))throw Error('车辆段须建在深圳陆域');
 }
 for(const l of blueprint.lines){
  if(l.formation==='IC'){
   if(!icAvailable(year,sandbox))throw Error('IC 160km/h 城际快线于 2016 年解锁');
   const reason=icSpacingError(l);
   if(reason)throw Error(reason);
  }
  if(l.stations.some(s=>!isInsideShenzhenMainland(s.position)))throw Error('站点超出深圳市域范围');
  for(const s of l.segments){const reason=trackBoundary(curve(l,s).points,s.method);if(reason)throw Error(reason);}
 }
}
export function combine(a:Blueprint,b:Blueprint):Blueprint {return {version:1,lines:[...a.lines,...b.lines],passages:[...a.passages,...b.passages],depots:[...a.depots,...b.depots]};}
export function quote(b:Blueprint){const t=totals(b),fleet=b.lines.filter(l=>!l.extension&&l.stations.length>1).reduce((n,l)=>n+6*trainPrice(lineSchedule(l).cars,l.formation),0);const anchors=b.lines.filter(l=>l.extension).reduce((n,l)=>{const s=l.stations[0];return n+(s?stationCivilCost(s):0);},0);t.stations-=anchors;t.cost-=anchors;return {...t,fleet,total:t.cost+fleet,months:t.cost+fleet===0?0:Math.max(3,Math.ceil(12+t.length/2200))};}
export function book(c:Campaign,account:Entry['account'],label:string,amount:number){if(!Number.isFinite(amount))throw Error('账目数值错误');c.cash+=amount;c.entries.push({month:c.year*12+c.month,account,label,amount});}
function sameRailGeometry(a:Blueprint,b:Blueprint){return a.lines.length===b.lines.length&&a.lines.every((l,i)=>{const r=b.lines[i];return l.id===r.id&&l.formation===r.formation&&l.stations.length===r.stations.length&&l.segments.length===r.segments.length&&l.stations.every((s,j)=>s.id===r.stations[j].id&&s.position[0]===r.stations[j].position[0]&&s.position[1]===r.stations[j].position[1])&&l.segments.every((s,j)=>{const t=r.segments[j];return s.id===t.id&&s.from===t.from&&s.to===t.to&&s.method===t.method&&s.control[0]===t.control[0]&&s.control[1]===t.control[1];});});}
export function applyImmediateEdit(c:Campaign,next:Blueprint,previous=c.network){
 for(const work of activeEngineeringWorks(c)){
  const before=previous.lines.find(line=>line.id===work.lineId),after=next.lines.find(line=>line.id===work.lineId);
  if(!before||!after||!sameRailGeometry({...blank(),lines:[before]},{...blank(),lines:[after]}))
   throw Error('在建改造期间可调整站厅配线，轨道走向请在竣工后修改');
 }
 const stationWork=sameRailGeometry(next,previous),costOf=(b:Blueprint)=>totals(stationWork?{...b,lines:b.lines.map(l=>({...l,segments:[]}))}:b).cost;
 const cost=Math.max(0,costOf(next)-costOf(previous));if(!c.infinite&&c.cash+1e-9<cost)throw Error('站厅改造资金不足，需要 ¥'+cost.toFixed(2)+' 亿');if(cost)book(c,'CAPEX','既有站厅与通道 · 即时改造',-cost);c.network=next;return cost;
}
export const activeEngineeringWorks=(c:Campaign)=>(c.works||[]).filter(isActiveWork);

function checkWorkConflict(c:Campaign,lineId:string){
 if(activeEngineeringWorks(c).some(work=>work.lineId===lineId))
  throw Error('该线路已有在建改造，请先完成当前工程');
}

function startWork(c:Campaign,work:Omit<EngineeringWork,'id'|'paid'|'elapsed'|'months'>,batch=false){
 checkWorkConflict(c,work.lineId);
 const conflicting=c.projects.some(p=>p.elapsed<p.months&&
  (p.replacement?[p.base,p.blueprint].some(bp=>bp?.lines.some(l=>l.id===work.lineId)):
   p.blueprint.lines.some(l=>l.extension?.lineId===work.lineId)));
 if(conflicting)throw Error('该线路已有在建工程，请在竣工后安排改造');
 const {months,multiplier}=workTerms(work.kind,work.mode,batch);
 const cost=work.cost*multiplier;
 if(!c.infinite&&c.cash+1e-9<cost/months)throw Error('首期改造工程款不足，需要 ¥'+(cost/months).toFixed(2)+' 亿');
 const queued={...work,id:uid(),cost,months,elapsed:0,paid:0};
 c.works=[...(c.works||[]),queued];
 return queued;
}

function checkedLine(c:Campaign,id:string){
 const line=c.network.lines.find(l=>l.id===id&&l.stations.length>=2);
 if(!line)throw Error('请选择运营线路');
 return line;
}

export function expansionQuote(line:Line,schedule:Schedule,cars:6|8,projects:Project[]=[]){
 const platform=FORMATIONS[cars===6?'6A':'8A'].platform;
 const formation:Formation=line.formation==='IC'?'IC':cars===8?'8A':line.formation==='4A'?'6A':line.formation;
 const stationCost=(station:Station)=>Math.max(0,platform-station.platform)/140*1.8;
 const extensions=projects.filter(p=>p.elapsed<p.months&&!p.replacement).flatMap(p=>p.blueprint.lines)
  .filter(l=>l.extension?.lineId===line.id);
 const civil=[...line.stations,...extensions.flatMap(l=>l.stations.slice(1))].reduce((sum,s)=>sum+stationCost(s),0);
 const fleet=Math.max(0,cars-schedule.cars)*schedule.purchased*(line.formation==='IC'?trainPrice(8,'IC')/8:TRAIN_PRICE/6);
 return {platform,formation,cars:Math.max(cars,schedule.cars),stationCost,civil,fleet,total:civil+fleet,
  needed:schedule.cars<cars||civil>0};
}

function reconcileSchedules(c:Campaign,changedLine:string){
 c.schedules=c.schedules.flatMap(cfg=>{
  const line=c.network.lines.find(l=>l.id===cfg.lineId);
  if(!line)return [];
  if(line.id!==changedLine&&cfg.through!==changedLine&&cfg.yService?.branchId!==changedLine)return [cfg];
  const next={...cfg};
  if(next.through&&scheduleError(c.network,line,{...lineSchedule(line),cars:next.cars,through:next.through}))next.through='';
  if(next.yService&&scheduleError(c.network,line,{...lineSchedule(line),cars:next.cars,yService:next.yService},c.schedules))delete next.yService;
  if(line.id===changedLine){
   if(next.shortTurn&&scheduleError(c.network,line,{...lineSchedule(line),cars:next.cars,shortTurn:next.shortTurn,shortTurnStart:next.shortTurnStart})){
    next.shortTurn='';delete next.shortTurnStart;
   }
   if(next.express&&!line.stations.some(s=>s.trackwork==='passing'))next.express=false;
   if(next.expressStops)next.expressStops=next.expressStops.filter(id=>line.stations.some(s=>s.id===id));
  }
  return [next];
 });
}

function applyExpansion(c:Campaign,lineId:string,cars:6|8,mode:WorkMode,finishing?:EngineeringWork){
 if(!finishing)checkWorkConflict(c,lineId);
 const line=checkedLine(c,lineId),schedule=lineSchedule(line,c.schedules),q=expansionQuote(line,schedule,cars,c.projects);
 if(!q.needed)return {cost:0};
 if(cars===8&&schedule.cars<6)throw Error('请先完成四改六扩编改造');
 if(c.projects.some(p=>p.elapsed<p.months&&p.replacement&&[p.base,p.blueprint].some(b=>b?.lines.some(l=>l.id===lineId))))
  throw Error('该线路有在建改造工程，请在竣工后扩编');
 const name=line.name+' · '+(cars===6?'四改六扩编改造':'六改八快线扩编');
 if(mode!=='immediate'){
  const work=startWork(c,{lineId,kind:cars===6?'expand6':'expand8',mode,name,segmentIds:line.segments.map(s=>s.id),targetCars:cars,cost:q.total});
  return {cost:work.cost,work};
 }
 if(!finishing&&!c.infinite&&c.cash+1e-9<q.total)throw Error('扩编改造需要 ¥'+q.total.toFixed(2)+' 亿');
 const multiplier=finishing&&q.total>0?finishing.cost/q.total:1;
 const upgrade=(l:Line)=>{
  l.formation=q.formation;
  for(const s of l.stations){
   const cost=q.stationCost(s);
   if(cost){s.civilCost=(s.civilCost??stationCivilCost(s))+cost*multiplier;s.platform=q.platform;}
  }
 };
 const upgraded=structuredClone(line);
 upgrade(upgraded);
 c.network={...c.network,lines:c.network.lines.map(l=>l.id===lineId?upgraded:l)};
 for(const blueprint of [...Object.values(c.drafts),...c.projects.filter(p=>p.elapsed<p.months&&!p.replacement).map(p=>p.blueprint)]){
  for(const draft of blueprint.lines.filter(l=>l.extension?.lineId===lineId))upgrade(draft);
 }
 c.schedules=[...c.schedules.filter(s=>s.lineId!==lineId),{...schedule,cars:q.cars}];
 reconcileSchedules(c,lineId);
 if(!finishing&&q.total)book(c,'CAPEX',name,-q.total);
 return {cost:finishing?.cost??q.total};
}

export function expandLine(c:Campaign,lineId:string,cars:6|8,mode?:'immediate'):number;
export function expandLine(c:Campaign,lineId:string,cars:6|8,mode:EngineeringWork['mode']):{cost:number;work?:EngineeringWork};
export function expandLine(c:Campaign,lineId:string,cars:6|8,mode:WorkMode):number|{cost:number;work?:EngineeringWork};
export function expandLine(c:Campaign,lineId:string,cars:6|8,mode:WorkMode='immediate'):number|{cost:number;work?:EngineeringWork}{
 const result=applyExpansion(c,lineId,cars,mode);
 return mode==='immediate'?result.cost:result;
}

export const SALVAGE_RATE=.35;
type RailRemoval={kind:'line'}|{kind:'closure'}|{kind:'terminal';stationId:string};

function removalParts(line:Line,removal:RailRemoval){
 if(removal.kind==='line')return {stations:line.stations,segments:line.segments};
 if(removal.kind==='closure'){
  if(!isLoop(line))throw Error('请选择已合龙的运营环线');
  return {stations:[],segments:[line.segments.at(-1)!]};
 }
 const first=line.stations[0].id===removal.stationId;
 if(isLoop(line)||line.stations.length<3||!first&&line.stations.at(-1)!.id!==removal.stationId)
  throw Error('只能撤除至少三站运营线的首末站');
 return {stations:[(first?line.stations[0]:line.stations.at(-1))!],segments:[(first?line.segments[0]:line.segments.at(-1))!]};
}

export function railSalvage(line:Line,removal:RailRemoval){
 const {stations,segments}=removalParts(line,removal);
 const civil=stations.reduce((n,s)=>n+(s.civilCost??stationCivilCost(s)),0)+
  segments.reduce((n,s)=>n+(s.civilCost??evaluateSegment(line,s).cost),0);
 return civil*SALVAGE_RATE;
}

function removeStationReferences(b:Blueprint,removed:Set<string>,remaining?:Line){
 b.passages=b.passages.filter(p=>!removed.has(p.from)&&!removed.has(p.to||''));
 if(b.anchors)b.anchors=b.anchors.filter(s=>!removed.has(s.id));
 b.depots=b.depots.map(depot=>{
  if(!depot.connection||!removed.has(depot.connection.stationId))return depot;
  const connection=remaining&&depotConnection(depot.polygon,remaining);
  const next={...depot,connection};
  if(!connection)delete next.connection;
  return next;
 });
}

export function removeRail(c:Campaign,lineId:string,removal:RailRemoval){
 checkWorkConflict(c,lineId);
 const line=checkedLine(c,lineId),parts=removalParts(line,removal);
 const removed=new Set(parts.stations.map(s=>s.id)),removedEdges=new Set(parts.segments.map(s=>s.id));
 const next=removal.kind==='line'?undefined:{...line,stations:line.stations.filter(s=>!removed.has(s.id)),
  segments:line.segments.filter(s=>!removedEdges.has(s.id)).map(edge=>({...edge,civilCost:edge.civilCost??evaluateSegment(line,edge).cost}))};
 const incompatible=(draft:Line)=>draft.extension?.lineId===lineId&&
  (!next||(draft.extension.prepend?next.stations[0]:next.stations.at(-1))?.id!==draft.extension.stationId);
 for(const p of c.projects.filter(p=>p.elapsed<p.months)){
  if(p.blueprint.lines.some(incompatible)||p.blueprint.anchors?.some(s=>removed.has(s.id))||
    p.replacement&&[p.base,p.blueprint].some(b=>b?.lines.some(l=>l.id===lineId)))
   throw Error('该次拆改涉及在建工程，请在竣工后重试');
 }
 const refund=railSalvage(line,removal);
 const oldAtria=c.hubs?.some(id=>removed.has(id))?atriumGroups(c.network,c.hubs):undefined;
 c.network={...c.network,lines:next?c.network.lines.map(l=>l.id===lineId?next:l):c.network.lines.filter(l=>l.id!==lineId)};
 removeStationReferences(c.network,removed,next);
 if(c.works)c.works=c.works.filter(work=>work.lineId!==lineId||!!next&&!work.segmentIds.some(id=>removedEdges.has(id)));
 if(c.stationTenure)for(const id of removed)delete c.stationTenure[id];
 if(c.incidentObs&&removedEdges.has(c.incidentObs.segmentId))delete c.incidentObs;
 if(c.crossPlatforms?.length)c.crossPlatforms=[...crossPlatformSet(c.network,c.crossPlatforms)];
 if(oldAtria&&c.hubs){
  const kept=c.hubs.filter(id=>!removed.has(id));
  const remainingAtria=atriumGroups(c.network,[...kept,...[...oldAtria.keys()].filter(id=>!removed.has(id))]);
  c.hubs=[...new Set([...kept,...remainingAtria.values()])];
 }
 for(const draft of Object.values(c.drafts)){
  const invalid=draft.lines.filter(incompatible);
  draft.lines=draft.lines.filter(l=>!invalid.includes(l));
  removeStationReferences(draft,new Set([...removed,...invalid.flatMap(l=>l.stations.map(s=>s.id))]));
 }
 const connectedDepots=new Set(c.network.depots.filter(d=>d.connection).map(d=>d.id));
 c.tod=c.tod.filter(t=>t.tier==='depot'?connectedDepots.has(t.stationId):!removed.has(t.stationId));
 if(c.mandates)for(const id of removed)delete c.mandates.traffic[id];
 reconcileSchedules(c,lineId);
 const action=removal.kind==='line'?'整线拆除':removal.kind==='closure'?'解除环线合龙段':'撤除末端 '+parts.stations[0].name;
 book(c,'CAPEX',line.name+' · '+action+' · 残值回收',refund);
 return refund;
}

export function splitLine(c:Campaign,lineId:string,stationId:string){
 checkWorkConflict(c,lineId);
 const line=checkedLine(c,lineId),index=line.stations.findIndex(s=>s.id===stationId);
 if(isLoop(line)||line.stations.length<4||index<=0||index>=line.stations.length-1)
  throw Error('请选择至少四站非环线的中间站');
 if(c.network.lines.length>=100)throw Error('线网已达到 100 条线路上限');
 const pending=c.projects.filter(p=>p.elapsed<p.months);
 if(pending.some(p=>!p.replacement&&p.blueprint.lines.some(l=>l.extension?.lineId===lineId)))
  throw Error('该线路两端有未竣工延伸工程，请在竣工后拆分');
 if(pending.some(p=>p.replacement&&[p.base,p.blueprint].some(bp=>bp?.lines.some(l=>l.id===lineId))))
  throw Error('该线路有在建改造工程，请在竣工后拆分');
 const station=line.stations[index];
 if(!isInsideShenzhenMainland(station.position))throw Error('拆分站必须位于深圳陆域');
 const nearby=[offset(station.position,4,0),offset(station.position,-4,0),offset(station.position,0,4)]
  .find(isInsideShenzhenMainland)??station.position;
 const first={...station,trackwork:'double' as const,civilCost:station.civilCost??stationCivilCost(station)};
 const second={...first,id:uid(),position:nearby,exits:defaultExits(nearby,station.angle),civilCost:0};
 const name=line.name+'后段';
 const existingNames=new Set(c.network.lines.map(l=>l.name));
 let uniqueName=name,number=2;
 while(existingNames.has(uniqueName))uniqueName=name+number++;
 const segments=line.segments.map(edge=>({...edge,civilCost:edge.civilCost??evaluateSegment(line,edge).cost}));
 const front={...line,stations:[...line.stations.slice(0,index),first],segments:segments.slice(0,index)};
 const rear={...line,id:uid(),name:uniqueName,stations:[second,...line.stations.slice(index+1)],
  segments:segments.slice(index)};
 rear.segments[0].from=second.id;
 const network:Blueprint={...c.network,lines:c.network.lines.flatMap(l=>l.id===lineId?[front,rear]:[l]),
  passages:[...c.network.passages,{id:uid(),from:first.id,to:second.id,kind:'transfer',points:[first.position,second.position]}]};
 validateBlueprint(network);
 const previous=lineSchedule(line,c.schedules),fleet=previous.purchased;
 const proportional=Math.round(fleet*(rear.stations.length-1)/line.stations.length);
 const rearFleet=fleet>=2?Math.min(fleet-1,Math.max(1,proportional)):proportional;
 const schedule=(target:Line,purchased:number):Schedule=>({...previous,lineId:target.id,purchased,through:'',yService:undefined,
  shortTurn:'',shortTurnStart:undefined,express:previous.express&&target.stations.some(s=>s.trackwork==='passing'),
  expressStops:previous.expressStops?.filter(id=>target.stations.some(s=>s.id===id))});
 c.network=network;
 if(c.incidentObs?.lineId===lineId&&!front.segments.some(segment=>segment.id===c.incidentObs?.segmentId))delete c.incidentObs;
 c.schedules=c.schedules.filter(s=>s.lineId!==lineId).map(s=>({...s,
  ...(s.through===lineId&&{through:''}),...(s.yService?.branchId===lineId&&{yService:undefined})}));
 c.schedules.push(schedule(front,fleet-rearFleet),schedule(rear,rearFleet));
 for(const bp of [...Object.values(c.drafts),...pending.map(p=>p.blueprint)]){
  for(const draft of bp.lines){
   if(draft.extension?.lineId===lineId&&!draft.extension.prepend)draft.extension.lineId=rear.id;
  }
 }
 return rear;
}

function applyDispatch(c:Campaign,line:Line,patch:Partial<Schedule>,works:{station:Station;trackwork:Trackwork}[],label:string){
 const cfg={...lineSchedule(line,c.schedules),...patch};
 const changes=new Map(works.map(w=>[w.station.id,w.trackwork]));
 const network=changes.size?{...c.network,lines:c.network.lines.map(l=>l.stations.some(s=>changes.has(s.id))?
  {...l,stations:l.stations.map(s=>changes.has(s.id)?{...s,trackwork:changes.get(s.id)!}:s)}:l)}:c.network;
 const affected=c.schedules.filter(s=>s.lineId!==line.id&&network.lines.some(l=>l.id===s.lineId&&l.stations.some(st=>changes.has(st.id))));
 for(const schedule of [...affected,cfg]){
  const error=scheduleError(network,network.lines.find(l=>l.id===schedule.lineId)!,schedule,[...c.schedules.filter(s=>s.lineId!==cfg.lineId),cfg]);
  if(error)throw Error(error);
 }
 const cost=works.reduce((n,w)=>n+(w.trackwork==='turnback'?.6:w.trackwork==='passing'?1.2:.8),0);
 if(!c.infinite&&c.cash+1e-9<cost)throw Error('调度配线改造资金不足，需要 ¥'+cost.toFixed(2)+' 亿');
 if(cost)book(c,'CAPEX',label,-cost);
 c.network=network;
 c.schedules=[...c.schedules.filter(s=>s.lineId!==line.id),cfg];
}

export function setThrough(c:Campaign,lineId:string,peerId:string){
 const line=checkedLine(c,lineId);
 if(!peerId){applyDispatch(c,line,{through:''},[],'');return;}
 const peer=checkedLine(c,peerId),junction=throughJunction(line,peer);
 if(!junction)throw Error('仅同制式非环线可在 260m 内接轨');
 if(c.schedules.some(s=>s.yService&&[lineId,peerId].some(id=>s.lineId===id||s.yService!.branchId===id)))
  throw Error('请先取消相关线路的 Y 字支线直通');
 if(c.schedules.some(s=>s.through&&(s.lineId===peerId||s.through===lineId||
  s.lineId!==lineId&&s.through===peerId)))throw Error('请先取消相关线路的既有跨线贯通');
 const works=[junction.from,junction.to].filter(station=>station.trackwork!=='link')
  .map(station=>({station,trackwork:'link' as const}));
 applyDispatch(c,line,{through:peerId},works,line.name+' / '+peer.name+' · 跨线联络线改造');
}

export function setYService(c:Campaign,mainId:string,service?:YService){
 const main=checkedLine(c,mainId);
 if(!service){
  c.schedules=c.schedules.map(s=>s.lineId===mainId?{...s,yService:undefined}:s);
  return;
 }
 const branch=checkedLine(c,service.branchId),cfg=lineSchedule(main,c.schedules);
 const junction=yJunction(main,branch,service,cfg.cars,lineSchedule(branch,c.schedules).cars);
 if(!junction)throw Error('同制式支线端点须在干线中间站 260m 内，编组须适配双方站台');
 const involved=[main.id,branch.id];
 if(c.schedules.some(s=>s.through&&(involved.includes(s.lineId)||involved.includes(s.through))||
  s.yService&&s.lineId!==mainId&&(involved.includes(s.lineId)||involved.includes(s.yService.branchId))))
  throw Error('请先取消相关线路的既有贯通交路');
 const works=[junction.from,junction.to].filter(station=>station.trackwork!=='link')
  .map(station=>({station,trackwork:'link' as const}));
 applyDispatch(c,main,{yService:service},works,main.name+' / '+branch.name+' · Y 字支线联络线改造');
}

export function restoreWorkTurnback(c:Campaign,lineId:string,stationId:string){
 const line=checkedLine(c,lineId),station=line.stations.find(s=>s.id===stationId);
 if(!station||!activeEngineeringWorks(c).some(work=>work.lineId===lineId&&work.mode==='closure'&&
    line.segments.some(seg=>work.segmentIds.includes(seg.id)&&(seg.from===stationId||seg.to===stationId))))
  throw Error('请选择封闭施工的断口站');
 if(!hasTurnback(station))applyDispatch(c,line,{},[{station,trackwork:'turnback'}],line.name+' · '+station.name+'补建断口折返线');
}

export function setShortTurn(c:Campaign,lineId:string,startId:string,endId:string){
 const line=checkedLine(c,lineId);
 if(!endId){applyDispatch(c,line,{shortTurn:'',shortTurnStart:undefined},[],'');return;}
 const start=startId?line.stations.findIndex(s=>s.id===startId):0,end=line.stations.findIndex(s=>s.id===endId);
 const last=line.stations.length-1,loop=line.segments.length===line.stations.length;
 if(start<0||end<=start||start===0&&end===last)throw Error('折返起点必须在终点之前，且需选择局部区段');
 const works=[start,end].filter(i=>i>0&&i<last||loop).map(i=>line.stations[i])
  .filter(station=>!hasTurnback(station)).map(station=>({station,trackwork:'turnback' as const}));
 applyDispatch(c,line,{shortTurnStart:start?startId:undefined,shortTurn:endId},works,line.name+' · 小交路折返渡线');
}

export function setExpress(c:Campaign,lineId:string,enabled:boolean,preferredId?:string){
 const line=checkedLine(c,lineId),candidates=line.stations.slice(1,-1)
  .filter(s=>s.trackwork!=='link'&&s.trackwork!=='turnback');
 const passing=candidates.find(s=>s.id===preferredId)||candidates[Math.floor(candidates.length/2)];
 if(enabled&&!line.stations.some(s=>s.trackwork==='passing')&&!passing)throw Error('没有可配建快车越行站台的中间站');
 const works=enabled&&!line.stations.some(s=>s.trackwork==='passing')?[{station:passing,trackwork:'passing' as const}]:[];
 applyDispatch(c,line,{express:enabled},works,line.name+' · 快车越行站台');
}

export function realignQuote(line:Line,segment:Segment){
 if(!isCurveBottleneck(line,segment))return null;
 const old=evaluateSegment(line,segment);
 const from=line.stations.find(s=>s.id===segment.from)!,to=line.stations.find(s=>s.id===segment.to)!;
 const center=midpoint(from.position,to.position),[dx,dy]=local(to.position,from.position);
 const chord=Math.hypot(dx,dy);
 if(!chord)return null;
 const search=[segment.control,center,midpoint(center,segment.control)];
 for(const along of [-90,0,90])for(const lateral of [-160,-90,-40,0,40,90,160]){
  search.push(offset(center,(dx*along-dy*lateral)/chord,(dy*along+dx*lateral)/chord));
 }
 const oldHits=new Set(old.hits.map(b=>b[0]));
 let best:{control:Point;newSpeed:number;newRadius:number}|undefined;
 for(const control of search){
  if(!isInsideShenzhenMainland(control))continue;
  const design=curve(line,{...segment,control,easement:true});
  if(design.speed<=old.speed||best&&(design.speed<best.newSpeed||design.speed===best.newSpeed&&design.radius<=best.newRadius))continue;
  if(trackBoundary(design.points,old.method))continue;
  if((old.method==='surface'||old.method==='cut')&&affectedBuildings(design.points).some(b=>!oldHits.has(b[0])))continue;
  best={control,newSpeed:design.speed,newRadius:design.radius};
 }
 return best&&{...best,oldSpeed:old.speed,oldRadius:old.radius,method:old.method,
  cost:Number((.45+.35*old.length/1000).toFixed(2)),civilCost:(segment.civilCost??old.cost)};
}

function applyCurveWorks(c:Campaign,line:Line,segments:Segment[],mode:WorkMode,batch=false,finishing?:EngineeringWork){
 if(!finishing)checkWorkConflict(c,line.id);
 if(c.projects.some(p=>p.elapsed<p.months&&p.replacement&&[p.base,p.blueprint].some(bp=>bp?.lines.some(l=>l.id===line.id))))
  throw Error('该线路有在建改造工程，请在竣工后扩径');
 const works=new Map(segments.flatMap(segment=>{
  const q=realignQuote(line,segment);
  return q?[[segment.id,q] as const]:[];
 }));
 if(!works.size)throw Error('目前没有可安全提速的急弯区间');
 const cost=[...works.values()].reduce((sum,q)=>sum+q.cost,0);
 const name=line.name+' · '+works.size+' 处急弯扩径提速';
 if(mode!=='immediate'){
  const segmentIds=[...works.keys()];
  const work=startWork(c,{lineId:line.id,kind:'realign',mode,name,segmentIds,realignIds:segmentIds,cost},batch);
  return {count:works.size,cost:work.cost,work};
 }
 if(!finishing&&!c.infinite&&c.cash+1e-9<cost)throw Error('扩径改造资金不足，需要 ¥'+cost.toFixed(2)+' 亿');
 const multiplier=finishing&&cost>0?finishing.cost/cost:1;
 const next={...line,segments:line.segments.map(segment=>{
  const q=works.get(segment.id);
  return q?{...segment,control:q.control,method:q.method,easement:true,civilCost:q.civilCost+q.cost*multiplier}:segment;
 })};
 c.network={...c.network,lines:c.network.lines.map(l=>l.id===line.id?next:l)};
 if(!finishing)book(c,'CAPEX',name,-cost);
 return {count:works.size,cost:finishing?.cost??cost};
}

export function realignSegment(c:Campaign,lineId:string,segmentId:string,mode:WorkMode='immediate'){
 const line=checkedLine(c,lineId),segment=line.segments.find(s=>s.id===segmentId);
 if(!segment)throw Error('请选择既有运营区间');
 return applyCurveWorks(c,line,[segment],mode);
}

export function realignLineCurves(c:Campaign,lineId:string,mode:WorkMode='immediate'){
 const line=checkedLine(c,lineId);
 return applyCurveWorks(c,line,line.segments,mode,true);
}

export const INFILL_MIN_LENGTH=850;
export const infillMinLength=(line:Line)=>line.formation==='IC'?IC_MIN_GAP*2:INFILL_MIN_LENGTH;
export function infillStation(c:Campaign,segmentId:string,point?:Point,mode:WorkMode='immediate'){
 return applyInfill(c,segmentId,point,mode);
}

function applyInfill(c:Campaign,segmentId:string,point:Point|undefined,mode:WorkMode,finishing?:EngineeringWork){
 const line=c.network.lines.find(l=>l.segments.some(s=>s.id===segmentId));
 if(!line)throw Error('请选择既有运营区间');
 if(!finishing)checkWorkConflict(c,line.id);
 const i=line.segments.findIndex(s=>s.id===segmentId),segment=line.segments[i],geometry=evaluateSegment(line,segment);
 if(geometry.length<infillMinLength(line))throw Error(line.formation==='IC'?IC_SPACING_HINT:'区间长度至少需要 850 米');
 const {points}=geometry;
 const nearest=point?points.slice(1).map((p,j)=>({...pointSegment(point,points[j],p),index:j+1}))
  .reduce((a,b)=>a.distance<b.distance?a:b):undefined;
 const clearance=Math.min(30,Math.ceil((line.formation==='IC'?IC_MIN_GAP:350)/geometry.length*64));
 const sample=Math.max(clearance,Math.min(64-clearance,nearest?.index??32));
 const station=makeStation(points[sample],line.formation,line.stations.length+1);
 station.trackwork='none';
 station.platform=Math.min(...line.stations.map(s=>s.platform));
 station.civilCost=stationCivilCost(station);
 if(!isInsideShenzhenMainland(station.position))throw Error('新车站必须位于深圳陆域');
 if(Math.min(distance(station.position,line.stations[i].position),
  distance(station.position,line.stations[(i+1)%line.stations.length].position))<260)
  throw Error('新车站距相邻站过近，请尝试区间中点');
 if(line.formation==='IC'&&(belowIcGap(station.position,line.stations[i].position)||
  belowIcGap(station.position,line.stations[(i+1)%line.stations.length].position)))throw Error(IC_SPACING_HINT);
 const split=[
  {...segment,id:uid(),to:station.id,control:points[Math.round(sample/2)],method:geometry.method},
  {...segment,id:uid(),from:station.id,control:points[Math.round((64+sample)/2)],method:geometry.method},
 ];
 const basis=segment.civilCost??geometry.cost;
 split[0].civilCost=basis*sample/64;
 split[1].civilCost=basis-split[0].civilCost;
 const nextLine={...line,stations:[...line.stations],segments:[...line.segments]};
 nextLine.stations.splice(i+1,0,station);
 nextLine.segments.splice(i,1,...split);
 for(const edge of split){
  const reason=trackBoundary(curve(nextLine,edge).points,edge.method);
  if(reason)throw Error(reason);
 }
 const passages=c.network.lines.filter(l=>l.id!==line.id&&l.stations.length>=2)
  .flatMap(l=>l.stations.filter(s=>distance(station.position,s.position)<=220))
  .map(to=>({id:uid(),kind:'transfer' as const,from:station.id,to:to.id,points:[station.position,to.position]}));
 // The running track already exists. Bill the station and only the new paid passages.
 const cost=totals({...blank(),lines:[{...line,stations:[station],segments:[]}],passages}).cost;
 const name=line.name+' · 增设 '+station.name+(passages.length?'及付费区换乘':'');
 if(mode!=='immediate'){
  const work=startWork(c,{lineId:line.id,kind:'infill',mode,name,segmentIds:[segmentId],point:points[sample],cost});
  return {station,cost:work.cost,transfers:passages.length,work};
 }
 if(!finishing&&!c.infinite&&c.cash+1e-9<cost)throw Error('中途增设车站需要 ¥'+cost.toFixed(2)+' 亿');
 if(finishing&&cost)station.civilCost*=finishing.cost/cost;
 if(!finishing)book(c,'CAPEX',name,-cost);
 if(c.incidentObs?.segmentId===segment.id)delete c.incidentObs;
 c.network={...c.network,lines:c.network.lines.map(l=>l.id===line.id?nextLine:l),passages:[...c.network.passages,...passages]};
 return {station,cost:finishing?.cost??cost,transfers:passages.length};
}

const extensionEnd=(extension:NonNullable<Line['extension']>)=>JSON.stringify([extension.lineId,extension.prepend]);
export function adopt(c:Campaign,draft:Blueprint){for(const a of draft.anchors||[])if(!c.network.lines.some(l=>l.stations.some(s=>s.id===a.id&&distance(s.position,a.position)<1)))throw Error('既有站锚点已变化，请重新连接换乘');if(!draft.lines.length&&!draft.passages.length&&!draft.depots.length)throw Error('请先绘制或导入方案');draft=structuredClone(draft);if(draft.lines.some(l=>l.stations.length===1))throw Error('每条线路至少放置两座车站');draft.lines=draft.lines.filter(l=>l.stations.length>1);
 const occupied=new Set(c.projects.filter(p=>p.elapsed<p.months&&!p.replacement).flatMap(p=>p.blueprint.lines.flatMap(l=>l.extension?[extensionEnd(l.extension)]:[])));
 for(const line of draft.lines){
  if(!line.extension)continue;
  checkWorkConflict(c,line.extension.lineId);
  const end=extensionEnd(line.extension);
  if(occupied.has(end))throw Error('该线路'+(line.extension.prepend?'起点端':'终点端')+'已有在建延伸工程，请在竣工后继续延伸');
  occupied.add(end);
 }
 validateBlueprint(commission(c.network,draft));const q=quote(draft);for(const line of draft.lines){
 for(const station of line.stations)station.civilCost=stationCivilCost(station);
 for(const edge of line.segments)edge.civilCost=evaluateSegment(line,edge).cost;
 }if(!c.infinite&&c.cash<q.total/q.months)throw Error('首期工程款不足，请发行城建债券');const name=draft.lines.map(l=>l.name.trim()).filter(Boolean).join(' / ')||'轨道工程 '+(c.projects.length+1);
 c.projects.push({id:crypto.randomUUID(),name,blueprint:draft,cost:q.total,paid:0,months:q.months,elapsed:0});c.drafts={A:blank(),B:blank()};}
// Apply only the commissioned changes, retaining lines and passages opened
// after the refurbishment began (multiple simultaneous interchange projects).
function applyChanges(current:Blueprint,base:Blueprint,next:Blueprint):Blueprint{
 const merge=<T extends {id:string}>(live:T[],old:T[],desired:T[])=>{const out=new Map(live.map(v=>[v.id,v]));for(const v of old)if(!desired.some(n=>n.id===v.id))out.delete(v.id);for(const v of desired)if(JSON.stringify(old.find(n=>n.id===v.id))!==JSON.stringify(v))out.set(v.id,v);return [...out.values()];};
 const desiredLines=next.lines.map(line=>{const live=current.lines.find(l=>l.id===line.id),old=base.lines.find(l=>l.id===line.id);return live&&old?{...line,stations:merge(live.stations,old.stations,line.stations),segments:merge(live.segments,old.segments,line.segments)}:line;});
 return {version:1,lines:merge(current.lines,base.lines,desiredLines),passages:merge(current.passages,base.passages,next.passages),depots:merge(current.depots,base.depots,next.depots)};
}
function payWork(c:Campaign,work:EngineeringWork,bill:number,finish:boolean){
 if(finish){
  const line=checkedLine(c,work.lineId);
  switch(work.kind){
   case 'expand6':case 'expand8':applyExpansion(c,line.id,work.targetCars!,'immediate',work);break;
   case 'infill':applyInfill(c,work.segmentIds[0],work.point,'immediate',work);break;
   case 'realign':applyCurveWorks(c,line,line.segments.filter(s=>work.realignIds?.includes(s.id)),'immediate',false,work);break;
  }
 }
 book(c,'CAPEX',work.name+(finish?' · 改造竣工结清':' · 改造进度款'),-bill);
 work.paid=finish?work.cost:work.paid+bill;
 work.elapsed=finish?work.months:work.elapsed+1;
}

export function completeWork(c:Campaign,id:string){
 const work=activeEngineeringWorks(c).find(item=>item.id===id);
 if(!work)return;
 const bill=work.cost-work.paid;
 if(!c.infinite&&c.cash+1e-9<bill)throw Error('抢工竣工还需 ¥'+bill.toFixed(2)+' 亿');
 payWork(c,work,bill,true);
 return work;
}

function accrueStationTenure(c:Campaign){
 const present=new Set(c.network.lines.flatMap(line=>line.stations.map(station=>station.id)));
 const tenure=Object.fromEntries(Object.entries(c.stationTenure||{}).filter(([id])=>present.has(id)));
 const live=c.network.lines.filter(line=>line.stations.length>=2&&lineSchedule(line,c.schedules).purchased>0&&
  !scheduleError(c.network,line,lineSchedule(line,c.schedules),c.schedules));
 for(const line of live)for(const station of line.stations)tenure[station.id]=Math.min(24,(tenure[station.id]||0)+1);
 if(Object.keys(tenure).length)c.stationTenure=tenure;
}

export function advance(c:Campaign,dailyNet=0,stationTraffic:Record<string,number>={},accounts?:{fare:number;energy:number;maintenance:number},snapshot?:Snapshot|null){if(!Number.isFinite(dailyNet))throw Error('运营收支无效');
 const month=c.year*12+c.month;
 const reward=pulseReward(month,c.pulse);
 const response=incidentReward(selectNetworkIncident(c.network,c.schedules,month),c.incidentObs);
 if(response)book(c,'OPEX',response.label,response.amount);
 delete c.incidentObs;
 accrueStationTenure(c);
 if(reward)book(c,'OPEX',reward.label,reward.amount);
 delete c.pulse;
 const alreadyBilled=c.entries.filter(e=>e.month===c.year*12+c.month&&e.account==='OPEX'&&e.label.startsWith('小时')).reduce((n,e)=>n+e.amount,0);c.month++;if(c.month===12){c.year++;c.month=0;}const opened:Project[]=[];
 for(const p of activePhasedProjects(c)){
  const bill=projectInstallment(p);
  if(!c.infinite&&c.cash+1e-9<bill)continue;
  const completed=p.elapsed+1===p.months;
  const network=completed?commissionProject(c,p):c.network;
  book(c,'CAPEX',p.name+' · 工程进度款',-bill);
  p.paid=completed?p.cost:p.paid+bill;p.elapsed++;
  if(completed){c.network=network;opened.push(p);}
 }
 for(const work of activeEngineeringWorks(c)){
  const bill=projectInstallment(work);
  if(c.infinite||c.cash+1e-9>=bill)payWork(c,work,bill,work.elapsed+1===work.months);
 }
 if(accounts){book(c,'OPEX','月度票款收入（抵扣本月已结算）',accounts.fare*30-alreadyBilled);book(c,'OPEX','月度牵引电费',-accounts.energy*30);book(c,'OPEX','月度车站车辆运维',-accounts.maintenance*30);}else book(c,'OPEX','月度运营净额（票款 − 电力 − 运维）',dailyNet*30-alreadyBilled);if(c.debt){
  const rate=debtInterestRate(c);
  book(c,'融资','长期城建债月息 · 年利率 '+(rate*100).toFixed(1)+'%',-c.debt*rate/12);
 }
 for(const t of c.tod){
  t.months++;
  t.income=todMonthlyIncome(c.network,t,stationTraffic,c);
  book(c,'OPEX',t.name+' · 物业租金与上盖反哺',t.income);
 }
 const milestone=[1998,2005,2011,2016,2022].find(y=>!c.mandates&&c.year>=y&&!c.grants.includes(y));if(milestone){const grant=milestone===2005?300:ERAS.find(e=>e.year===milestone)?.grant||900;book(c,'融资',milestone+' 年市政府城建专项拨款',grant);c.grants.push(milestone);c.brief=milestone;}if(!c.mandates)evaluateObjectives(c);
 c.civicScore=computeCivicSatisfaction(c,snapshot).score;
 return opened;
}
function hasExposedService(c:Campaign){
 const {network,schedules}=c;
 const operated=new Set<string>();
 for(const line of network.lines){
  const cfg=lineSchedule(line,schedules);
  if(line.stations.length<2||cfg.purchased===0||scheduleError(network,line,cfg,schedules))continue;
  operated.add(line.id);
  const connected=cfg.yService?.branchId||cfg.through;
  if(connected)operated.add(connected);
 }
 return network.lines.some(line=>operated.has(line.id)&&line.segments.some(segment=>{
  const method=segment.method==='auto'?evaluateSegment(line,segment).method:segment.method;
  return method==='elevated'||method==='surface';
 }));
}

export function advanceCampaignTime(c:Campaign,months:1|12,history:HistoryData|null,
 accounts:NonNullable<Parameters<typeof advance>[3]>,snapshot?:Snapshot|null){
 const initialNetwork=c.network;
 const firstEntry=c.entries.length;
 const freshTraffic=snapshot?.stationTraffic||c.mandates?.traffic||{};
 const inactive=new Set(snapshot?.lines.filter(line=>line.error||!line.slots).map(line=>line.id));
 c.clockProgress=0;
 for(let elapsed=1;elapsed<=months;elapsed++){
  if(c.year===2200&&c.month===11)return {notice:'已到达存档日历上限 2200.12',paused:true,finale:false};
  const granted=new Set(Object.keys(c.mandates?.granted||{}));
  const working=activeEngineeringWorks(c);
  const opened=advance(c,0,c.network===initialNetwork?freshTraffic:{},accounts,c.network===initialNetwork?snapshot:undefined);
  const sameNetwork=c.network===initialNetwork;
  const finale=!!history&&!!updateMandates(c,history,(label,amount)=>book(c,'融资',label,amount),
   sameNetwork?freshTraffic:{},sameNetwork?inactive:undefined,sameNetwork?snapshot?.stationQueues:undefined);
  const newOrder=ALL_MANDATES.filter(order=>!granted.has(order.id)&&c.mandates?.granted[order.id]!==undefined).at(-1);
  if(newOrder&&c.mandates)c.mandates.focus=newOrder.id;
  const pulse=cityPulse(c.year*12+c.month);
  const exposed=pulse?.kind==='typhoon'&&hasExposedService(c);
  const incident=selectNetworkIncident(c.network,c.schedules,c.year*12+c.month);
  const reasons=[...opened.map(p=>'新线竣工 · '+p.name),...working.filter(work=>!isActiveWork(work)).map(work=>'改造竣工 · '+work.name),
   incident&&'突发运营事件 · '+incident.label,newOrder&&'新使命 · '+newOrder.title,exposed&&pulse.label+' · 高架及地面区间限速',finale&&'总规划师总评已开启'].filter(Boolean);
  if(reasons.length)return {notice:'已推进 '+elapsed+' 个月并暂停 · '+reasons.join(' / '),paused:true,finale};
 }
 if(months===1)return {notice:'已推进 1 个月',paused:false,finale:false};
 const yearEntries=c.entries.slice(firstEntry);
 const income=yearEntries.reduce((sum,entry)=>sum+Math.max(0,entry.amount),0);
 const spending=yearEntries.reduce((sum,entry)=>sum+Math.max(0,-entry.amount),0);
 const net=income-spending;
 return {notice:'年度收支 · 收入 ¥'+income.toFixed(1)+' 亿 · 支出 ¥'+spending.toFixed(1)+' 亿 · 净额 '+(net>=0?'+':'−')+'¥'+Math.abs(net).toFixed(1)+' 亿',
  paused:false,finale:false};
}

export const creditLimit = (c:Campaign) =>
 (220+c.network.lines.reduce((total,line)=>total+(line.stations.length>=2?line.stations.length:0),0)*8+c.tod.length*25)*
 (c.civicScore===undefined?1:civicRating(c.civicScore).creditMultiplier);
export const bondRoom = (c:Campaign) => Math.max(0,creditLimit(c)-c.debt);
export function debtInterestRate(c:Campaign){
 if(!c.mandates||c.infinite)return .036;
 return c.debt/creditLimit(c)<=.6?.034:.048;
}
export function issueBond(c:Campaign,amount:number,label='20 年期城建债券 · 发行'){
 if(c.infinite||amount<=0)return;
 const room=bondRoom(c);
 if(c.mandates&&amount>room+1e-9)throw Error('剩余可发债 ¥'+room.toFixed(2)+' 亿。可采用顺路高架降低造价，或开发 TOD 扩大授信。');
 c.debt+=amount;
 book(c,'融资',label,amount);
}
export const maxBondRepayment=(c:Campaign)=>Math.max(0,Math.min(c.debt,Math.floor(c.cash*100)/100));

export function bondRepayment(c:Campaign,amount:number){
 const pay=Math.min(amount,c.debt);
 if(c.debt<=0||!Number.isFinite(amount)||amount<=0||c.cash<pay)return null;
 const debt=c.debt-pay,rate=debtInterestRate({...c,debt});
 return {pay,debt,rate,monthlySavings:(c.debt*debtInterestRate(c)-debt*rate)/12};
}

export function repayBond(c:Campaign,amount:number){
 const repayment=bondRepayment(c,amount);
 if(!repayment)throw Error('请输入有效的还款金额，且可用现金须充足');
 c.debt=repayment.debt;
 book(c,'融资','提前偿还城建债 · 降本减息',-repayment.pay);
 return repayment;
}

export function stitchInterchangeGap(c:Campaign,fromId:string,toId:string){
 const bp=c.network,find=(id:string)=>bp.lines.find(l=>l.stations.length>=2&&l.stations.some(s=>s.id===id));
 const a=find(fromId),b=find(toId);
 if(!a||!b||a===b)throw Error('请选择两条不同运营线的车站');
 const from=a.stations.find(s=>s.id===fromId)!,to=b.stations.find(s=>s.id===toId)!;
 const meters=distance(from.position,to.position),cost=passageCost(meters);
 if(meters>600)throw Error('付费区通道不可超过 600 米');
 const paid=paidComponents(bp);
 if(paid.root(fromId)===paid.root(toId))throw Error('两站已在付费区内连通');
 if(bp.passages.length>=5000)throw Error('付费区通道数量已达上限');
 if(!c.infinite&&c.cash<cost)throw Error('换乘通道建设资金不足');
 c.network={...bp,passages:[...bp.passages,{id:uid(),from:fromId,to:toId,kind:'transfer',points:[from.position,to.position]}]};
 book(c,'CAPEX',from.name+' ↔ '+to.name+' · 接通付费区',-cost);
 return cost;
}

export function stitchAllInterchangeGaps(c:Campaign,maxGap=450){
 // Stage all construction and ledger changes together. A new passage may also
 // close other gaps in the same hub, or reveal a second nearby pair.
 if(!Number.isFinite(maxGap)||maxGap<0||maxGap>600)throw Error('换乘通道搜索范围应为 0–600 米');
 const staged={...c,entries:[...c.entries]};
 let cost=0,count=0;
 while(true){
  const gaps=unpaidInterchangeGaps(staged.network,maxGap);
  if(!gaps.length)break;
  const paid=paidComponents(staged.network);
  for(const {from,to} of gaps)if(paid.join(from.id,to.id)){
   cost+=stitchInterchangeGap(staged,from.id,to.id);
   count++;
  }
 }
 c.network=staged.network;c.entries=staged.entries;c.cash=staged.cash;
 return {cost,count};
}

export function upgradeCrossPlatform(c:Campaign,stationA:string,stationB:string){
 const pair=crossPlatformPeers(c.network,stationA,c.crossPlatforms).find(peer=>peer.station.id===stationB);
 if(!pair)throw Error('同台换乘需连接 120 米内的两条异线运营站');
 if(pair.upgraded)throw Error('这对车站已完成同台换乘改造');
 if(!c.infinite&&c.cash<CROSS_PLATFORM_PRICE)throw Error('同台换乘改造需要 ¥1.80 亿');
 const station=c.network.lines.flatMap(line=>line.stations).find(s=>s.id===stationA)!;
 const key=transferKey(stationA,stationB);
 if(!paidTransfers(c.network).has(key)){
  if(c.network.passages.length>=5000)throw Error('付费区通道数量已达上限');
  c.network={...c.network,passages:[...c.network.passages,{
   id:uid(),kind:'transfer',from:stationA,to:stationB,points:[station.position,pair.station.position],
  }]};
 }
 c.crossPlatforms=[...(c.crossPlatforms||[]),key];
 book(c,'CAPEX',station.name+' · 双线同台换乘改造',-CROSS_PLATFORM_PRICE);
}

export function upgradeHub(c:Campaign,stationId:string){
 const {network}=c,links=paidTransfers(network);
 const cluster=hubCluster(network,stationId,links);
 if(cluster.lineCount<3)throw Error('综合换乘中庭需要至少三条运营线路');
 const built=atriumGroups(network,c.hubs,links);
 if(built.has(stationId))throw Error('该枢纽已扩建综合换乘中庭');
 if(!c.infinite&&c.cash<HUB_UPGRADE_PRICE)throw Error('扩建综合换乘中庭需要 ¥4.50 亿');
 const passages=[...network.passages];
 for(const [i,a] of cluster.members.entries())for(const b of cluster.members.slice(i+1)){
  if(a.lineId===b.lineId||links.has(transferKey(a.id,b.id)))continue;
  if(passages.length>=5000)throw Error('付费区通道数量已达上限');
  passages.push({id:uid(),from:a.id,to:b.id,kind:'transfer',points:[a.position,b.position],atrium:true});
 }
 c.network={...network,passages};
 c.hubs=[...(c.hubs||[]),stationId];
 book(c,'CAPEX',cluster.members.find(s=>s.id===stationId)!.name+' · 扩建综合换乘中庭',-HUB_UPGRADE_PRICE);
 return passages.length-network.passages.length;
}

export function fundOpening(c:Campaign,first=false){
 const q=quote(c.drafts[c.active]);
 const payment=first?q.total/Math.max(1,q.months):q.total;
 issueBond(c,Math.max(0,payment-c.cash),first?'分期动工 · 城建债补足首期':'一步通车 · 城建债补足');
}

type TodContext=Partial<Pick<Campaign,'schedules'|'hubs'|'crossPlatforms'>>;
interface TodValuation {reachable:number;transferKind:string;transferBonus:number;reachBonus:number;multiplier:number}
const todValuationCache=new WeakMap<Blueprint,{counts:Map<string,number>;atria:Map<string,string>;sites:Map<string,TodValuation>}>();

export function todValuation(bp:Blueprint,t:Pick<Tod,'stationId'>,context:TodContext={}):TodValuation{
 const counts=reachableStationsIn30Min(bp,context.schedules,context.hubs,context.crossPlatforms);
 let analysis=todValuationCache.get(bp);
 if(analysis?.counts!==counts){
  analysis={counts,atria:atriumGroups(bp,context.hubs),sites:new Map()};
  todValuationCache.set(bp,analysis);
 }
 const cached=analysis.sites.get(t.stationId);
 if(cached)return cached;
 const stationId=bp.depots.find(depot=>depot.id===t.stationId)?.connection?.stationId??t.stationId;
 const station=counts.has(stationId)?bp.lines.flatMap(line=>line.stations).find(item=>item.id===stationId):undefined;
 const reachable=counts.get(stationId)??0;
 const atrium=!!station&&analysis.atria.has(stationId);
 const across=!atrium&&station&&crossPlatformPeers(bp,stationId,context.crossPlatforms)
  .some(peer=>peer.upgraded&&counts.has(peer.station.id));
 const paid=!atrium&&!across&&station&&transferStatus(bp,station).some(peer=>peer.paid&&counts.has(peer.station.id));
 const transferBonus=atrium ? .45 : across ? .28 : paid ? .15 : 0;
 const transferKind=atrium?'中庭':across?'同台':paid?'付费区':'单线';
 const reachBonus=Math.min(.35,reachable/60*.35);
 const result={reachable,transferKind,transferBonus,reachBonus,multiplier:1+transferBonus+reachBonus};
 analysis.sites.set(t.stationId,result);
 return result;
}

// Takeover rents already include the accessibility priced into the inherited network.
function setInheritedTodBasis(c:Campaign){
 for(const property of c.tod){
  if(typeof property.id==='string'&&property.id.startsWith('inherited-')&&property.valuationBasis===undefined)
   property.valuationBasis=todValuation(c.network,property,c).multiplier;
 }
}

export function todDiscountQuote(c:Campaign,stationId:string,tier:TodTier){
 const existing=c.tod.find(t=>t.stationId===stationId);
 const station=c.network.lines.filter(line=>line.stations.length>=2)
  .flatMap(line=>line.stations).find(item=>item.id===stationId);
 const upcoming=station&&ALL_HOTSPOTS.some(site=>site.year>=2022&&site.year<=c.year&&distance(site.position,station.position)<=900);
 const earlyBird=tier!=='depot'&&!existing&&!!station&&((c.stationTenure?.[stationId]??0)<=6||!!upcoming);
 const regularPrice=TOD_TIERS[tier].cost-(existing?TOD_TIERS[existing.tier].cost:0);
 const price=earlyBird?Math.round(regularPrice*80)/100:regularPrice;
 return {regularPrice,price,earlyBird};
}

export function applyNetworkFares(c:Campaign,policy:FarePolicy,retainIntercity=true){
 const schedules=new Map(c.schedules.map(s=>[s.lineId,s]));
 for(const line of c.network.lines){
  if(retainIntercity&&line.formation==='IC')continue;
  schedules.set(line.id,{...lineSchedule(line,c.schedules),...policy});
 }
 c.schedules=[...schedules.values()];
}

export function todMonthlyIncome(bp:Blueprint,t:Tod,traffic:Record<string,number>,context?:TodContext){
 const tier=TOD_TIERS[t.tier];
 const income=(count:number)=>(tier.base+tier.rate*count)*(context?todValuation(bp,t,context).multiplier/(t.valuationBasis??1):1);
 if(t.tier==='depot'){
  const stationId=bp.depots.find(d=>d.id===t.stationId)?.connection?.stationId;
  const line=bp.lines.find(l=>l.stations.some(s=>s.id===stationId));
  if(!line||line.stations.length<2)return 0;
  return income(line.stations.reduce((n,s)=>n+(traffic[s.id]||0),0));
 }
 if(!bp.lines.some(l=>l.stations.length>=2&&l.stations.some(s=>s.id===t.stationId)))return 0;
 return income(traffic[t.stationId]||0);
}
export function monthlyAccounts(c:Campaign,traffic:Record<string,number>,daily:{fare:number;energy:number;maintenance:number}){
 const fare=daily.fare*30,energy=-daily.energy*30,maintenance=-daily.maintenance*30;
 const interest=-c.debt*debtInterestRate(c)/12;
 const tod=c.tod.reduce((n,t)=>n+todMonthlyIncome(c.network,t,traffic,c),0);
 return {fare,energy,maintenance,interest,tod,net:fare+energy+maintenance+interest+tod};
}
export function addTod(c:Campaign,stationId:string,tier:TodTier='community',applyDiscount=false){
 const lines=c.network.lines.filter(l=>l.stations.length>=2);
 const station=lines.flatMap(l=>l.stations).find(s=>s.id===stationId);
 const depot=c.network.depots.find(d=>d.id===stationId);
 const connected=lines.some(l=>l.stations.some(s=>s.id===depot?.connection?.stationId));
 if(tier==='depot'&&!connected)throw Error('请先将车辆段接入运营正线，再开发上盖');
 if(tier!=='depot'&&!station)throw Error('请选择运营车站投资 TOD');
 const existing=c.tod.find(t=>t.stationId===stationId),target=TOD_TIERS[tier];
 const quote=todDiscountQuote(c,stationId,tier);
 const discounted=applyDiscount&&quote.earlyBird;
 const cost=discounted?quote.price:quote.regularPrice;
 if(cost<=0)throw Error('此地块已投资该等级或更高等级');
 if(!c.infinite&&c.cash<cost)throw Error('TOD'+(existing?'升级':'投资')+'需要 ¥'+cost.toFixed(1)+' 亿');
 const name=station?.name||depot!.name;
 const position=station?.position||[depot!.polygon.reduce((n,p)=>n+p[0],0)/depot!.polygon.length,
  depot!.polygon.reduce((n,p)=>n+p[1],0)/depot!.polygon.length] as Point;
 book(c,'CAPEX',name+' · TOD '+target.label+(existing?'升级':'投资')+(discounted?' · 早鸟拿地八折':''),-cost);
 const development={valuationBasis:existing?.valuationBasis,id:existing?.id||crypto.randomUUID(),stationId,tier,name,position,cost:(existing?.cost??0)+cost,income:0,months:existing?.months||0};
 if(existing)Object.assign(existing,development);
 else c.tod.push(development);
}

export const STANDARD_DEPOT_PRICE=6;
export function buildStandardDepot(c:Campaign,lineId:string){
 const line=c.network.lines.find(l=>l.id===lineId&&l.stations.length>=2);
 if(!line)throw Error('请选择一条运营线路');
 if(!c.infinite&&c.cash<STANDARD_DEPOT_PRICE)throw Error('配建标准车辆段需要 ¥6.0 亿');
 const depot=standardDepot(c.network,line);
 if(!depot)throw Error('首末站 600 米内无合规空地，请用「手绘选址建车辆段」另选陆地。');
 book(c,'CAPEX',depot.name+' · 配建及接轨',-STANDARD_DEPOT_PRICE);
 c.network={...c.network,depots:[...c.network.depots,depot]};
 return depot;
}
export function validateSave(v:unknown):Campaign {const c=structuredClone(v) as Campaign;if(c?.clockProgress!==undefined&&(!Number.isFinite(c.clockProgress)||c.clockProgress<0||c.clockProgress>=1))throw Error('世界时钟进度损坏');if(c?.guideDismissed!==undefined&&typeof c.guideDismissed!=='boolean')throw Error('引导进度损坏');if(!c||c.version!==3||!Number.isInteger(c.year)||c.year<1998||c.year>2200||!Number.isInteger(c.month)||c.month<0||c.month>11||!['A','B'].includes(c.active)||![c.cash,c.openingCash,c.debt,c.operatingHour].every(Number.isFinite)||c.debt<0||typeof c.infinite!=='boolean'||!Array.isArray(c.entries)||!Array.isArray(c.projects)||!Array.isArray(c.tod)||!Array.isArray(c.grants)||!Array.isArray(c.schedules))throw Error('存档结构不完整');if(c.pulse!==undefined&&(!c.pulse||c.pulse.month!==c.year*12+c.month||
 ![c.pulse.affectedStations,c.pulse.peakQueue].every(n=>Number.isInteger(n)&&n>=0)))throw Error('城市脉冲记录损坏');
 if(!(c.brief===null||Number.isInteger(c.brief))||c.grants.some(y=>!Number.isInteger(y)))throw Error('年代节点损坏');for(const cfg of c.schedules){if(!cfg||typeof cfg.lineId!=='string'||!(['peak','normal','low','cars','purchased','fare','perKm'] as const).every(k=>typeof cfg[k]==='number'&&Number.isFinite(cfg[k])&&(cfg[k] as number)>=0)||typeof cfg.express!=='boolean'||
 !validActiveLimit(cfg.activeLimit)||!fareFactorsValid(cfg)||
 cfg.shortTurnStart!==undefined&&typeof cfg.shortTurnStart!=='string'||
 cfg.expressStops!==undefined&&(!Array.isArray(cfg.expressStops)||cfg.expressStops.some(id=>typeof id!=='string')))throw Error('调度存档损坏');}c.objectives??={...emptyProgress(),claimed:OBJECTIVES.filter(o=>o.year<(c.year>=2022?2022:c.year>=2016?2016:c.year>=2011?2011:1998)).map(o=>o.id)};if(!Array.isArray(c.objectives.claimed)||c.objectives.claimed.some(id=>!OBJECTIVES.some(o=>o.id===id))||new Set(c.objectives.claimed).size!==c.objectives.claimed.length||![c.objectives.rail,c.objectives.share].every(n=>Number.isFinite(n)&&n>=0)||c.objectives.share>100||typeof c.objectives.lastReward!=='string')throw Error('阶段目标存档损坏');if(c.mandates){
 const keys=new Set(ALL_MANDATES.map(m=>m.id));
 if(c.mandates.finaleShown!==undefined&&typeof c.mandates.finaleShown!=='boolean')throw Error('总评存档损坏');
 for(const index of [c.mandates.granted,c.mandates.completed]){
  if(!index||typeof index!=='object'||Array.isArray(index)||Object.entries(index).some(([id,n])=>!keys.has(id)||!Number.isInteger(n)||n<1998*12||n>c.year*12+c.month))throw Error('历史使命存档损坏');
 }
 if(c.mandates.awarded&&Object.entries(c.mandates.awarded).some(([id,grade])=>c.mandates!.completed[id]===undefined||grade!==2&&grade!==3))throw Error('使命评级存档损坏');
 if(!c.mandates.traffic||Object.values(c.mandates.traffic).some(n=>!Number.isFinite(n)||n<0))throw Error('使命客流存档损坏');
 }
 c.network=validateBlueprint(c.network);
 validateOperationsSave(c);
 if(c.crossPlatforms!==undefined&&(!Array.isArray(c.crossPlatforms)||crossPlatformSet(c.network,c.crossPlatforms).size!==c.crossPlatforms.length))
  throw Error('同台换乘存档引用无效');
 if(c.hubs!==undefined){
  const stations=new Set(c.network.lines.flatMap(line=>line.stations.map(station=>station.id)));
  if(!Array.isArray(c.hubs)||new Set(c.hubs).size!==c.hubs.length||c.hubs.some(id=>typeof id!=='string'||!stations.has(id)))
   throw Error('综合换乘中庭存档损坏');
 }
 const linked=new Set<string>();
 for(const cfg of c.schedules){
  const y=cfg.yService;
  if(y===undefined)continue;
  const main=c.network.lines.find(l=>l.id===cfg.lineId),branch=c.network.lines.find(l=>l.id===y?.branchId);
  if(!y||!main||!branch||main===branch||linked.has(main.id)||linked.has(branch.id)||
   !main.stations.slice(1,-1).some(s=>s.id===y.mainStationId)||
   ![branch.stations[0]?.id,branch.stations.at(-1)?.id].includes(y.branchStationId)||
   !['start','end'].includes(y.mainEnd)||![1,2].includes(y.ratio))throw Error('Y 字交路引用无效');
  linked.add(main.id);linked.add(branch.id);
 }
 c.drafts.A=validateBlueprint(c.drafts.A);c.drafts.B=validateBlueprint(c.drafts.B);for(const d of Object.values(c.drafts))for(const a of d.anchors||[])if(!c.network.lines.some(l=>l.stations.some(s=>s.id===a.id&&distance(s.position,a.position)<1)))throw Error('草稿既有站引用无效');for(const e of c.entries)if(!['CAPEX','OPEX','融资'].includes(e.account)||!Number.isFinite(e.amount)||typeof e.label!=='string')throw Error('账目损坏');for(const p of c.projects){validateBlueprint(p.blueprint);if(p.base)validateBlueprint(p.base);for(const a of p.elapsed<p.months?p.blueprint.anchors||[]:[])if(!c.network.lines.some(l=>l.stations.some(s=>s.id===a.id&&distance(s.position,a.position)<1)))throw Error('工程既有站引用无效');if(p.openingAt!==undefined&&(!Number.isFinite(p.openingAt)||p.openingAt<0||p.paid!==p.cost))throw Error('通车动效存档损坏');if(![p.cost,p.paid,p.months,p.elapsed].every(Number.isFinite)||p.cost<0||p.paid<0||p.paid>p.cost+.0001||p.months<=0||p.elapsed<0||p.elapsed>p.months)throw Error('工程存档损坏');}for(const t of c.tod){
  t.tier??='community';
  if(!Object.hasOwn(TOD_TIERS,t.tier)||![t.cost,t.income,t.months,...t.position].every(Number.isFinite)||t.cost<0||
     t.valuationBasis!==undefined&&(!Number.isFinite(t.valuationBasis)||t.valuationBasis<1||t.valuationBasis>1.8+1e-9))
   throw Error('TOD 存档损坏');
 }if(Math.abs(c.openingCash+c.entries.reduce((n,e)=>n+e.amount,0)-c.cash)>.00001)throw Error('财务守恒校验失败');
 setInheritedTodBasis(c);
 return c;
}

function validateOperationsSave(c:Campaign){
 if(c.civicScore!==undefined&&(!Number.isFinite(c.civicScore)||c.civicScore<0||c.civicScore>100))
  throw Error('市民满意度存档无效');
 const lines=new Map(c.network.lines.map(line=>[line.id,line]));
 const stations=new Set(c.network.lines.flatMap(line=>line.stations.map(station=>station.id)));
 const ids=new Set<string>(),occupied=new Set<string>();
 if(c.works!==undefined){
  if(!Array.isArray(c.works))throw Error('运营改造存档损坏');
  for(const w of c.works){
   const line=lines.get(w?.lineId),active=w&&isActiveWork(w);
   if(!w||typeof w.id!=='string'||!w.id||ids.has(w.id)||!line||typeof w.name!=='string'||
    !['expand6','expand8','infill','realign'].includes(w.kind)||!['night','closure'].includes(w.mode)||
    !Number.isInteger(w.months)||w.months<1||w.months>4||!Number.isInteger(w.elapsed)||w.elapsed<0||w.elapsed>w.months||
    !Number.isFinite(w.cost)||!Number.isFinite(w.paid)||w.paid<0||w.cost<=0||w.paid>w.cost+1e-8||
    !Array.isArray(w.segmentIds)||!w.segmentIds.length||new Set(w.segmentIds).size!==w.segmentIds.length||
    w.segmentIds.some(id=>typeof id!=='string'||!id||active&&!line.segments.some(s=>s.id===id))||
    w.kind==='expand6'&&w.targetCars!==6||w.kind==='expand8'&&w.targetCars!==8||
    w.kind==='infill'&&(w.segmentIds.length!==1||!Array.isArray(w.point)||w.point.length!==2||
     !w.point.every(Number.isFinite)||!isInsideShenzhenMainland(w.point))||
    w.kind==='realign'&&(!Array.isArray(w.realignIds)||JSON.stringify(w.realignIds)!==JSON.stringify(w.segmentIds))||
    active&&occupied.has(w.lineId)||Math.abs(w.paid-w.cost*w.elapsed/w.months)>1e-7)
    throw Error('运营改造存档引用或账目无效');
   ids.add(w.id);
   if(active)occupied.add(w.lineId);
  }
 }
 if(c.stationTenure!==undefined){
  if(!c.stationTenure||typeof c.stationTenure!=='object'||Array.isArray(c.stationTenure)||
     Object.entries(c.stationTenure).some(([id,count])=>!id||!Number.isInteger(count)||count<0||count>24))
   throw Error('车站运营年限存档损坏');
  c.stationTenure=Object.fromEntries(Object.entries(c.stationTenure).filter(([id])=>stations.has(id)));
 }
 const obs=c.incidentObs;
 if(obs!==undefined&&(!obs||obs.month!==c.year*12+c.month||
    !lines.get(obs.lineId)?.segments.some(segment=>segment.id===obs.segmentId)||
    ![obs.peakQueue,obs.samples].every(value=>Number.isInteger(value)&&value>=0)||
    typeof obs.bypassed!=='boolean'||typeof obs.managed!=='boolean'))
  throw Error('突发运营事件存档损坏');
}

function commissionProject(c:Campaign,p:Project){
 return p.replacement?(p.base?applyChanges(c.network,p.base,p.blueprint):p.blueprint):commission(c.network,p.blueprint);
}

export function completeProject(c:Campaign,id:string){const p=c.projects.find(p=>p.id===id);if(!p||p.elapsed>=p.months)return;const remaining=p.cost-p.paid;if(!c.infinite&&c.cash<remaining)throw Error('工程款不足，请在资金账本发行城建债');const network=commissionProject(c,p);book(c,'CAPEX',p.name+' · 加速竣工结清',-remaining);p.paid=p.cost;p.elapsed=p.months;c.network=network;evaluateObjectives(c);}

export const OPENING_MS=2200;
export function beginOpening(c:Campaign,draft:Blueprint,now=Date.now()){
 const q=quote(draft);if(!c.infinite&&c.cash<q.total)throw Error('资金还差 ¥'+(q.total-c.cash).toFixed(1)+' 亿，点击一键发债补足');
 adopt(c,draft);const p=c.projects.at(-1)!;p.openingAt=now;p.paid=p.cost;book(c,'CAPEX',p.name+' · 一步建成通车',-p.cost);return p;
}
