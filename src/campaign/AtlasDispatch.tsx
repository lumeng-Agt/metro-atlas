import {EngineeringAction,queueEngineeringWork} from './EngineeringAction';
import {inducedDemandMultiplier} from '../engineeringWork';
import type {NetworkIncident} from './pulses';
import {useMemo,useState} from 'react';
import {TrainFront,X,GitBranch,Building2} from 'lucide-react';
import {atriumGroups,hubCluster,HUB_UPGRADE_PRICE,crossPlatformPeers,CROSS_PLATFORM_PRICE} from '../interchanges';
import {distance,transferStatus,TRACKS,depotCapacity,isLoop,curve,isCurveBottleneck} from '../engine';
import {throughJunction,scheduledExpressStop,yJunctions} from '../simulation/kernel';
import {congestionCause,serviceFleetPlan} from '../simulation/diagnostics';
import {TOD_TIERS,lineSchedule,trainCapacity,trainPrice,type Schedule,type FarePolicy,type TodTier,type YService,type LineStats,type StationDiagnostic} from '../simulation/types';
import {updateSchedule,useOperations} from '../simulation/client';
import {useStore} from '../store';
import type {Line,Station,Trackwork} from '../types';
import {showNetwork,useCampaign} from './state';
import {expandLine,expansionQuote,railSalvage,removeRail,todMonthlyIncome,todValuation,todDiscountQuote,setThrough,setShortTurn,setExpress,setYService,splitLine,upgradeHub,realignQuote,realignSegment,realignLineCurves,upgradeCrossPlatform,restoreWorkTurnback} from './model';

export function TodInvestment({id,tiers}:{id:string;tiers:TodTier[]}){
 const game=useCampaign(g=>g.game)!;
 const traffic=useOperations(o=>o.snapshot?.stationTraffic);
 const existing=game.tod.find(t=>t.stationId===id);
 const {reachable,transferKind,transferBonus,reachBonus,multiplier}=todValuation(game.network,{stationId:id},game);
 return <section className="dispatch-tod" aria-label="轨道加物业 TOD" data-testid="tod-investment">
  <small>TOD 物业{existing?' · 月收益 ¥'+todMonthlyIncome(game.network,existing,traffic||{},game).toFixed(2)+' 亿':''}</small>
  <small className="atlas-tod-value" data-testid="tod-valuation">
   <b>×{multiplier.toFixed(2)}</b> · {transferKind} +{Math.round(transferBonus*100)}% · 30 分可达 {reachable} 站 +{(reachBonus*100).toFixed(1).replace(/\.0$/,'')}%
  </small>
  {existing?.valuationBasis!==undefined&&<small>接管租约已计入 ×{existing.valuationBasis.toFixed(2)} 基准溢价</small>}
  {tiers.map(tier=>{
   const option=TOD_TIERS[tier],{price,regularPrice,earlyBird}=todDiscountQuote(game,id,tier);
   if(price<0)return null;
   return <button key={tier} className="atlas-list-button" disabled={price===0}
    onClick={()=>useCampaign.getState().tod(id,tier,true)}
    title={earlyBird?'常规地价 ¥'+regularPrice.toFixed(1)+' 亿':undefined}>
    <Building2 size={14}/><span>{option.label} · {price===0?'已运营':(existing?'补差 ':'')+'¥'+price.toFixed(1)+' 亿'}</span>
    {earlyBird&&<small className="atlas-tod-discount">早鸟 8 折</small>}
   </button>;
  })}
 </section>;
}

const peakFares=[[1,'常价'],[1.2,'+20%'],[1.4,'+40%']] as const;
const offPeakFares=[[1,'原价'],[.85,'85 折'],[.7,'7 折']] as const;

function fareFactorOptions(value:number,options:readonly (readonly [number,string])[],discount=false){
 return [...(options.some(([factor])=>factor===value)?[]:[[value,discount?(value*10).toFixed(1)+' 折':'+'+Math.round((value-1)*100)+'%'] as const]),...options]
  .map(([factor,label])=><option key={factor} value={factor}>{label}</option>);
}

export function FareSettings({value,apply,allowIntercity=false}:{value:FarePolicy;apply:(patch:Partial<FarePolicy>)=>void;allowIntercity?:boolean}){
 const fares=allowIntercity?[2,3,4,5,6,8]:[2,3,4,5];
 const peakFare=value.peakFareFactor??1,offPeakFare=value.offPeakDiscount??1;
 return <div className="dispatch-fares">
  <label>票制<select aria-label="票制" value={value.fareMode} onChange={e=>apply({fareMode:e.target.value as FarePolicy['fareMode']})}>
   <option value="distance">里程分段计价</option><option value="flat">一票制</option>
  </select></label>
  <label>{value.fareMode==='flat'?'单次票价':'起步价'}
   <select aria-label={value.fareMode==='flat'?'单次票价':'起步价'} value={value.fare} onChange={e=>apply({fare:+e.target.value})}>
    {(fares.includes(value.fare)?fares:[value.fare,...fares]).map(price=><option key={price} value={price}>¥{price}</option>)}
   </select>
  </label>
  <label>里程单价<select aria-label="里程单价" disabled={value.fareMode==='flat'} value={value.perKm} onChange={e=>apply({perKm:+e.target.value})}>
   {(![.16,.24,.32].includes(value.perKm)?[value.perKm,.16,.24,.32]:[.16,.24,.32]).map(price=><option key={price} value={price}>¥{price.toFixed(2)} / km</option>)}
  </select></label>
  <div className="dispatch-fare-times">
   <label>高峰票价<select aria-label="高峰票价" title="07:00–09:00、17:00–20:00"
    value={peakFare} onChange={e=>apply({peakFareFactor:+e.target.value})}>{fareFactorOptions(peakFare,peakFares)}</select></label>
   <label>低谷折扣<select aria-label="低谷折扣" value={offPeakFare}
    onChange={e=>apply({offPeakDiscount:+e.target.value})}>{fareFactorOptions(offPeakFare,offPeakFares,true)}</select></label>
  </div>
 </div>;
}

function ShortTurnControls({line,cfg}:{line:Line;cfg:Schedule}){
 const [start,setStart]=useState(cfg.shortTurnStart||line.stations[0].id);
 const [end,setEnd]=useState(cfg.shortTurn||line.stations[Math.floor(line.stations.length/2)].id);
 const first=line.stations[0].id,last=line.stations.at(-1)!.id;
 const startIndex=line.stations.findIndex(s=>s.id===start);
 const ends=line.stations.slice(startIndex+1).filter(s=>start!==first||s.id!==last);
 const selectedEnd=ends.some(s=>s.id===end)?end:ends[0]?.id||'';
 const apply=(a:string,b:string)=>useCampaign.getState().dispatch(c=>setShortTurn(c,line.id,a,b));
 return <div className="dispatch-service">
  <label>折返起点<select aria-label="折返起点" value={start} onChange={e=>setStart(e.target.value)}>
   {line.stations.slice(0,-1).map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
  </select></label>
  <label>折返终点<select aria-label="折返终点" value={selectedEnd} onChange={e=>setEnd(e.target.value)}>
   {ends.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
  </select></label>
  <button className="atlas-list-button" disabled={!selectedEnd} onClick={()=>apply(start,selectedEnd)}>应用小交路 · 所需渡线 ¥0.60 亿/站</button>
  {cfg.shortTurn&&<button className="atlas-list-button" onClick={()=>apply('','')}>取消小交路</button>}
 </div>;
}

function ExpressControls({line,cfg,station,patch}:{line:Line;cfg:Schedule;station?:Station;patch:(value:Partial<Schedule>)=>void}){
 const stations=line.stations;
 const stopIds=stations.filter((s,i)=>i===0||i===stations.length-1||scheduledExpressStop(cfg,s,i)).map(s=>s.id);
 return <>
  <button className="atlas-list-button" aria-pressed={cfg.express} onClick={()=>
   useCampaign.getState().dispatch(c=>setExpress(c,line.id,!cfg.express,station?.id))}>
   {cfg.express?'停用大站快车':line.stations.some(s=>s.trackwork==='passing')?'启用大站快车':'启用大站快车 · 越行站台 ¥1.20 亿'}
  </button>
  {cfg.express&&<div className="dispatch-stops" role="group" aria-label="快车停靠站">
   {stations.map((s,i)=>{
    const terminal=i===0||i===stations.length-1,selected=stopIds.includes(s.id);
    return <button key={s.id} disabled={terminal} aria-pressed={selected} onClick={()=>{
     const next=new Set(stopIds);
     if(selected)next.delete(s.id);else next.add(s.id);
     patch({expressStops:stations.filter(st=>next.has(st.id)).map(st=>st.id)});
    }}>{s.name}</button>;
   })}
  </div>}
  {cfg.express&&!!cfg.expressStops?.length&&<button className="atlas-list-button" onClick={()=>patch({expressStops:undefined})}>恢复默认停站</button>}
 </>;
}

type StationWork={label:string;apply:()=>void;testId?:string};
function CongestionAdvice({line,cfg,plan,stats,diagnostic,peer,connect,patch,onNotice,hubAction,crossAction}:{
 line:Line;cfg:Schedule;plan:ReturnType<typeof serviceFleetPlan>;stats:LineStats;diagnostic:StationDiagnostic;peer?:Station;connect:(peer:Station)=>void;
 patch:(value:Partial<Schedule>)=>void;onNotice:(message:string)=>void;hubAction?:StationWork;crossAction?:StationWork;
}){
 const projects=useCampaign(g=>g.game!.projects);
 const opening=useCampaign(g=>g.opening);
 const cause=congestionCause(diagnostic,stats,cfg,!!peer,plan.needed);
 const fill=cause==='配车不足以支撑目标间隔'?{
  label:'补齐至 '+(cfg.purchased+plan.buyShortfall)+' 列 · ¥'+(plan.buyShortfall*trainPrice(cfg.cars,line.formation)).toFixed(2)+' 亿',
  apply:()=>patch({purchased:cfg.purchased+plan.buyShortfall}),
 }:null;
 const peak=Math.max(30,cfg.peak-30),canTighten=cfg.peak>30;
 const canBuy=cfg.purchased<Math.min(stats.slotLimit,300);
 const canAddDepot=stats.slotLimit<300;
 const target=cfg.cars<6?6:8;
 const expansion=expansionQuote(line,cfg,target,projects);
 const depot={label:'配建标准车辆段 · ¥6.0 亿',apply:()=>useCampaign.getState().standardDepot(line.id)};
 const buy={label:'增购 1 列 · ¥'+trainPrice(cfg.cars,line.formation).toFixed(2)+' 亿',apply:()=>patch({purchased:cfg.purchased+1})};
 const tighten={label:'高峰加密至 '+peak+' 秒',apply:()=>patch({peak})};
 const upgrade={label:(target===6?'四改六':'六改八')+'扩编 · ¥'+expansion.total.toFixed(2)+' 亿',apply:()=>{}};
 const transfer=peer?{label:'接通付费区 · '+peer.name,apply:()=>connect(peer)}:null;
 const supply=[canBuy?buy:null,cfg.purchased>=stats.slotLimit&&canAddDepot?depot:null];
 const choices=cause==='列车满载留乘'?[expansion.needed?upgrade:null,...supply,canTighten?tighten:null]:
  cause==='存车位已满无法增发'?[canAddDepot?depot:null,expansion.needed?upgrade:null,transfer]:
  cause==='邻近异线未接通付费区换乘'?[transfer,canTighten?tighten:null,...supply]:
  [canTighten?tighten:null,...supply,expansion.needed?upgrade:null];
 return <details className="atlas-targets dispatch-service dispatch-diagnostics" open>
  <summary>候车去向与治堵处方</summary>
  <div data-testid="station-diagnosis">
   <b>{cause}</b><small>满载留乘 {(diagnostic.missedShare*100).toFixed(0)}%</small>
   <ul aria-label="候车去向前三位">{diagnostic.destinations.map(destination=><li key={destination.stationId+destination.kind}>
    <span>{destination.name}{destination.kind==='transfer'?'（换乘）':''}</span>
    <b>{(destination.share*100).toFixed(0)}%</b>
   </li>)}</ul>
  </div>
  {[fill,crossAction,hubAction,...choices.filter(c=>!fill||c!==buy)].filter((choice):choice is StationWork=>!!choice).slice(0,2).map(choice=>choice===upgrade?
   <EngineeringAction key={choice.label} label={choice.label} kind={target===6?'expand6':'expand8'} cost={expansion.total}
    disabled={!!opening} onSelect={mode=>queueEngineeringWork(c=>expandLine(c,line.id,target,mode),onNotice)}/>:
   <button className="atlas-list-button" key={choice.label} data-testid={choice.testId}
   disabled={!!opening} onClick={choice.apply}>{choice.label}</button>)}
 </details>;
}

function YControls({line,station,onNotice}:{line:Line;station?:Station;onNotice:(message:string)=>void}){
 const network=useCampaign(g=>g.game!.network),opening=useCampaign(g=>g.opening);
 const schedules=useOperations(o=>o.schedules);
 const active=schedules.find(s=>s.yService&&(s.lineId===line.id||s.yService.branchId===line.id));
 const candidates=useMemo(()=>network.lines.flatMap(peer=>[[line,peer],[peer,line]].flatMap(([main,branch])=>
  yJunctions(main,branch,lineSchedule(main,schedules).cars,lineSchedule(branch,schedules).cars).map(junction=>({
   key:[main.id,branch.id,junction.from.id,junction.to.id].join('|'),main,branch,...junction,
  })))).sort((a,b)=>Number(b.from.id===station?.id||b.to.id===station?.id)-
   Number(a.from.id===station?.id||a.to.id===station?.id)||a.gap-b.gap),[line,network,schedules,station?.id]);
 const [key,select]=useState('');
 const [mainEnd,setEnd]=useState<YService['mainEnd']>(active?.yService?.mainEnd||'start');
 const [ratio,setRatio]=useState<YService['ratio']>(active?.yService?.ratio||2);
 const candidate=active?candidates.find(c=>c.main.id===active.lineId&&c.branch.id===active.yService!.branchId&&
  c.from.id===active.yService!.mainStationId&&c.to.id===active.yService!.branchStationId):
  candidates.find(c=>c.key===key)||candidates[0];
 if(!candidate&&!active)return null;
 const cost=candidate?[candidate.from,candidate.to].filter(s=>s.trackwork!=='link').length*.8:0;
 const apply=(enabled:boolean)=>{
  const owner=active?.lineId||candidate!.main.id;
  if(enabled&&!candidate)return;
  useCampaign.getState().dispatch(c=>setYService(c,owner,enabled?{
   branchId:candidate!.branch.id,mainStationId:candidate!.from.id,branchStationId:candidate!.to.id,mainEnd,ratio,
  }:undefined));
  if(!useCampaign.getState().error)onNotice(enabled?'Y 字直通交路已应用 · '+ratio+':1':'Y 字直通已取消 · 恢复独立运行');
 };
 return <details className="atlas-targets dispatch-service">
  <summary>Y 字支线直通交路{active?' · '+active.yService!.ratio+':1':''}</summary>
  {candidate&&<>
   {!active?<label>联络线<select aria-label="Y 字联络站" value={candidate.key} onChange={e=>select(e.target.value)}>
    {candidates.map(c=><option key={c.key} value={c.key}>{c.main.name} · {c.from.name} ↔ {c.branch.name} · {c.to.name}</option>)}
   </select></label>:<small>{candidate.main.name} {candidate.from.name} ↔ {candidate.branch.name} {candidate.to.name}</small>}
   <label>干线直通端<select aria-label="干线直通端" value={mainEnd} onChange={e=>setEnd(e.target.value as YService['mainEnd'])}>
    <option value="start">起点端 · {candidate.main.stations[0].name}</option>
    <option value="end">终点端 · {candidate.main.stations.at(-1)!.name}</option>
   </select></label>
   <label>主支线发车比例<select aria-label="主支线发车比例" value={ratio} onChange={e=>setRatio(+e.target.value as YService['ratio'])}>
    <option value="2">2:1</option><option value="1">1:1</option>
   </select></label>
   <button className="atlas-list-button" disabled={!!opening} onClick={()=>apply(true)}>
    {active?'应用直通设置':'启用 Y 字直通'}{cost?' · ¥'+cost.toFixed(2)+' 亿':''}
   </button>
  </>}
  {active&&<button className="atlas-list-button" onClick={()=>apply(false)}>取消 Y 字直通 · 恢复独立运行</button>}
 </details>;
}

function CurveWorks({line,onNotice}:{line:Line;onNotice:(message:string)=>void}){
 const opening=useCampaign(g=>g.opening),[open,setOpen]=useState(false);
 const bottlenecks=useMemo(()=>line.segments.filter(segment=>isCurveBottleneck(line,segment)),[line]);
 const plans=useMemo(()=>open?bottlenecks.map(segment=>({segment,quote:realignQuote(line,segment)})):[],[open,line,bottlenecks]);
 if(!bottlenecks.length)return null;
 const total=plans.reduce((sum,plan)=>sum+(plan.quote?.cost||0),0);
 return <details className="atlas-targets dispatch-service dispatch-curves" onToggle={event=>setOpen(event.currentTarget.open)}>
  <summary>急弯限速瓶颈 · {bottlenecks.length} 处</summary>
  {plans.map(({segment,quote})=>{
   const from=line.stations.find(st=>st.id===segment.from)!,to=line.stations.find(st=>st.id===segment.to)!;
   const design=curve(line,segment),point=design.points[32];
   return <div className="atlas-actions" key={segment.id}>
    <button title={from.name+' → '+to.name+' · R '+Math.round(design.radius)+' m'} onClick={()=>{
     showNetwork();
     useStore.getState().set({selection:{kind:'segment',id:segment.id,point}});
     window.__SZ_MAP?.easeTo({center:point,zoom:15.2,duration:560});
    }}>{from.name} → {to.name} ↗</button>
    {quote&&<EngineeringAction label={design.speed+' → '+quote.newSpeed+' km/h'} kind="realign" cost={quote.cost}
     disabled={!!opening} onSelect={mode=>queueEngineeringWork(c=>realignSegment(c,line.id,segment.id,mode),onNotice)}/>}
   </div>;
  })}
  {open&&<EngineeringAction label={'全线急弯一键提速 · ¥'+total.toFixed(2)+' 亿'} kind="realign" cost={total} batch
   disabled={!!opening||total===0} onSelect={mode=>queueEngineeringWork(c=>realignLineCurves(c,line.id,mode),onNotice)}/>}
 </details>;
}

function RailWorks({line,station,cfg,onNotice}:{line:Line;station?:Station;cfg:Schedule;onNotice:(message:string)=>void}){
 const projects=useCampaign(g=>g.game!.projects),opening=useCampaign(g=>g.opening);
 const [confirm,setConfirm]=useState(false);
 const loop=isLoop(line),last=line.stations.at(-1)!;
 const terminal=!!station&&!loop&&line.stations.length>=3&&(station.id===line.stations[0].id||station.id===last.id);
 const refund=useMemo(()=>railSalvage(line,{kind:'line'}),[line]);
 const expansions=([6,8] as const).map(cars=>({cars,label:cars===6?'四改六扩编改造':'六改八快线扩编',
  quote:expansionQuote(line,cfg,cars,projects)}));
 const run=(action:(game:NonNullable<ReturnType<typeof useCampaign.getState>['game']>)=>number,success:(amount:number)=>string)=>{
  let amount=0;
  useCampaign.getState().dispatch(c=>{amount=action(c);});
  if(!useCampaign.getState().error){setConfirm(false);onNotice(success(amount));}
 };
 const dismantle=(target:Parameters<typeof removeRail>[2])=>run(c=>removeRail(c,line.id,target),
  amount=>'已更新 '+line.name+' · 回收 ¥'+amount.toFixed(1)+' 亿');
 return <>
  <CurveWorks line={line} onNotice={onNotice}/>
  <details className="atlas-targets dispatch-service">
   <summary>编组与站台扩编 · {cfg.cars} 节</summary>
   <small>单列 {trainCapacity(line.formation,cfg.cars).toLocaleString('zh-CN')} 人 · 最短站台 {Math.min(...line.stations.map(s=>s.platform))} m</small>
   {expansions.filter(({quote})=>quote.needed).map(({cars,label,quote})=><EngineeringAction key={cars}
    label={label+' · ¥'+quote.total.toFixed(2)+' 亿'} kind={cars===6?'expand6':'expand8'} cost={quote.total}
    disabled={!!opening||cars===8&&cfg.cars<6} onSelect={mode=>queueEngineeringWork(c=>expandLine(c,line.id,cars,mode),onNotice)}/>)}
  </details>
  <details className="atlas-targets dispatch-service dispatch-demolition" onToggle={event=>{if(!event.currentTarget.open)setConfirm(false);}}>
   <summary>末端退缩与拆线</summary>
   {terminal&&<button className="atlas-list-button" disabled={!!opening} onClick={()=>dismantle({kind:'terminal',stationId:station.id})}>撤除本末端站 · 回收 35% 残值</button>}
   {loop&&<button className="atlas-list-button" disabled={!!opening} onClick={()=>dismantle({kind:'closure'})}>解除环线合龙段</button>}
   <button className="atlas-list-button" disabled={!!opening} onClick={()=>confirm?dismantle({kind:'line'}):setConfirm(true)}>
    {confirm?'确认拆除 · 回收 ¥'+refund.toFixed(1)+' 亿':'拆除本线'}
   </button>
   {confirm&&<button className="atlas-list-button" onClick={()=>setConfirm(false)}>取消拆除</button>}
  </details>
 </>;
}

export function AtlasDispatch({line,station,section,incident,onNotice,onClose}:{
 line:Line;station?:Station;section?:React.ReactNode;incident?:NetworkIncident;onNotice:(message:string)=>void;onClose:()=>void;
}){
  const game=useCampaign(g=>g.game)!;
  const snapshot=useOperations(o=>o.snapshot);
  const schedule=useOperations(o=>o.schedules.find(s=>s.lineId===line.id));
  const cfg=schedule||lineSchedule(line);
  const stats=snapshot?.lines.find(l=>l.id===line.id);
  const tenure=station?game.stationTenure?.[station.id]||0:0;
  const diverted=snapshot?.stats.divertedToGround||0;
  const faultIndex=incident?line.segments.findIndex(segment=>segment.id===incident.segmentId):-1;
  const shortEnd=faultIndex>0?line.stations[faultIndex]:undefined;
  const shortStart=faultIndex>=0&&faultIndex<line.stations.length-2?line.stations[faultIndex+1]:undefined;
  const [interval,setInterval]=useState<number|null>(null);
  const shown=interval??cfg.peak;
  const plan=useMemo(()=>serviceFleetPlan(game.network,line,cfg,game.schedules,shown),[game.network,line,schedule,game.schedules,shown]);
  const [rename,setRename]=useState<string|null>(null);
  const purchasePrice=(amount:number)=>'购置 '+amount+' 列 · ¥'+(amount*trainPrice(cfg.cars,line.formation)).toFixed(2)+' 亿';
  const saveName=()=>{
   if(!station||!rename?.trim())return;
   if(useCampaign.getState().planning)showNetwork();
   useStore.getState().stationEdit(station.id,{name:rename.trim()});
   useStore.setState({selection:{kind:'station',id:station.id}});
   setRename(null);
  };
  const xray=useStore(s=>s.xray);
  const patch=(value:Partial<Schedule>)=>updateSchedule(line.id,{cars:cfg.cars,...value});
  const inbound=game.schedules.find(s=>s.through===line.id)?.lineId;
  const owner=inbound||line.id,activePeer=inbound||cfg.through;
  const possible=game.network.lines.flatMap(peer=>{
   const junction=throughJunction(line,peer);
   return junction?[{peer,...junction}]:[];
  }).sort((a,b)=>a.gap-b.gap);
  const activeName=game.network.lines.find(l=>l.id===activePeer)?.name;
  const changeThrough=(peerId:string)=>useCampaign.getState().dispatch(c=>setThrough(c,owner,peerId));
  const waiting=station?snapshot?.stationQueues?.[station.id]||0:stats?.waiting||0;
  const depots=game.network.depots.filter(d=>line.stations.some(s=>s.id===d.connection?.stationId));
  const peers=station?transferStatus(game.network,station).filter(peer=>distance(station.position,peer.station.position)<=500):[];
  const diagnostic=station&&snapshot?.stationDiagnostics?.[station.id];
  const crossPeers=useMemo(()=>station?crossPlatformPeers(game.network,station.id,game.crossPlatforms):[],[game.network,game.crossPlatforms,station?.id]);
  const crossBuilt=crossPeers.filter(peer=>peer.upgraded),crossPending=crossPeers.filter(peer=>!peer.upgraded);
  const crossWork=(peer:typeof crossPeers[number]):StationWork=>({
   label:'改造同台换乘 · '+peer.line.name+' · ¥'+CROSS_PLATFORM_PRICE.toFixed(2)+' 亿（10秒换乘）',testId:'upgrade-cross-platform',
   apply:()=>{
    useCampaign.getState().dispatch(c=>upgradeCrossPlatform(c,station!.id,peer.station.id));
    if(!useCampaign.getState().error)onNotice(station!.name+' · 同台换乘已启用');
   },
  });
  const crossAction=crossPending[0]&&crossWork(crossPending[0]);
  const hub=useMemo(()=>station?{
   lines:hubCluster(game.network,station.id).lineCount,
   built:atriumGroups(game.network,game.hubs).has(station.id),
  }:null,[game.network,game.hubs,station?.id]);
  const hubAction=station&&hub&&hub.lines>=3&&!hub.built?{
   label:'扩建综合换乘中庭 · ¥'+HUB_UPGRADE_PRICE.toFixed(2)+' 亿',
   apply:()=>{
    useCampaign.getState().dispatch(c=>upgradeHub(c,station.id));
    if(!useCampaign.getState().error)onNotice(station.name+' · 综合换乘中庭已启用');
   },
  }:undefined;
  const middle=station&&!isLoop(line)&&line.stations.slice(1,-1).some(s=>s.id===station.id);
  const connect=(peer:Station)=>{
   if(!station)return;
   showNetwork();
   useStore.getState().passage(station.id,peer.position,peer.id);
   useStore.getState().set({selection:{kind:'station',id:station.id}});
  };
  return <aside className="atlas-card atlas-dispatch" data-testid="dispatch-card" data-atlas-chrome>
    <header><span className="atlas-line" style={{color:line.color}}><TrainFront size={16}/>{line.name}</span><button aria-label="关闭调车" onClick={onClose}><X size={16}/></button></header>
    {section||(station?<div className="station-rename">{rename===null?
     <><h2>{station.name}</h2><button data-testid="rename-station-button" onClick={()=>setRename(station.name)}>改名</button></>:
     <><input aria-label="站名" autoFocus maxLength={24} data-testid="rename-station-input" value={rename}
      onFocus={e=>e.target.select()} onChange={e=>setRename(e.target.value)} onKeyDown={e=>{
       e.stopPropagation();
       if(e.nativeEvent.isComposing)return;
       if(e.key==='Enter')saveName();
       if(e.key==='Escape')setRename(null);
      }}/><button disabled={!rename.trim()} onClick={saveName}>保存</button><button onClick={()=>setRename(null)}>取消</button></>}
    </div>:<h2>线路调度</h2>)}
    {incident&&<section className="dispatch-incident" data-testid="incident-dispatch">
     <b>{incident.label} · {incident.speed} km/h{incident.wait>0?' · 额外等待 '+incident.wait+' 秒':''}</b>
     <div className="atlas-actions">
      {cfg.peak>120&&<button className="atlas-list-button" onClick={()=>patch({peak:120})}>高峰加密至 120 秒</button>}
      {(shortEnd||shortStart)&&!isLoop(line)&&<button className="atlas-list-button" onClick={()=>{
       const start=shortEnd?line.stations[0]:shortStart!,end=shortEnd||line.stations.at(-1)!;
       useCampaign.getState().dispatch(c=>setShortTurn(c,line.id,start.id,end.id));
       if(!useCampaign.getState().error)onNotice('已设置避让故障段的小交路');
      }}>设置避让小交路</button>}
     </div>
    </section>}
    {stats?.workNotice&&<p className="atlas-curve-alert" data-testid="work-service-status">{stats.workNotice}</p>}
    {stats?.turnbackNeeded?.map(id=><button key={id} className="atlas-list-button" data-testid="restore-turnback"
     onClick={()=>{
      useCampaign.getState().dispatch(c=>restoreWorkTurnback(c,line.id,id));
      if(!useCampaign.getState().error)onNotice('折返配线已补建 · 正在更新分段运营');
     }}>补建折返 · {line.stations.find(s=>s.id===id)?.name} · ¥0.60 亿</button>)}
    {tenure>6&&<small data-testid="station-tenure">运营满 {tenure} 月 · 诱导客流 +{Math.round((inducedDemandMultiplier(tenure)-1)*100)}%</small>}
    {diverted>0&&<small data-testid="congestion-diversion">全网拥挤转公交 {diverted.toLocaleString('zh-CN')} 人</small>}
    <div className="dispatch-metrics"><b>{waiting.toLocaleString()} 人候车</b>
     {hub&&hub.lines>=3&&<small>{hub.lines} 线枢纽{hub.built?' · 中庭已启用':''}</small>}
    </div>
    {!!crossBuilt.length&&<small title={crossBuilt.map(peer=>peer.line.name).join('、')}>同台换乘 · 10秒直达</small>}
    {crossAction&&!(diagnostic&&stats)&&<button className="atlas-list-button" data-testid={crossAction.testId}
     disabled={!!useCampaign.getState().opening} onClick={crossAction.apply}>{crossAction.label}</button>}
    {crossPending.length>1&&<details className="atlas-targets dispatch-service"><summary>其他近距同台换乘</summary>
     {crossPending.slice(1).map(peer=>{const work=crossWork(peer);return <button className="atlas-list-button" key={peer.station.id}
      disabled={!!useCampaign.getState().opening} onClick={work.apply}>{work.label}</button>;})}
    </details>}
    {hubAction&&!(diagnostic&&stats)&&<button className="atlas-list-button" disabled={!!useCampaign.getState().opening}
     onClick={hubAction.apply}>{hubAction.label}</button>}
    {diagnostic&&stats&&<CongestionAdvice plan={plan} line={line} cfg={cfg} stats={stats} diagnostic={diagnostic}
     peer={peers.find(p=>!p.paid)?.station} connect={connect} patch={patch} onNotice={onNotice} hubAction={hubAction} crossAction={crossAction}/>}
    <small className="dispatch-storage">运行 {stats?.trains||0} 列 / 配属 {cfg.purchased} 列 · 存车位上限 {plan.slotLimit} 列</small>
    <label className="atlas-slider">高峰发车间隔 <output>{shown} 秒</output>
      <input aria-label="高峰发车间隔" type="range" min="30" max="480" step="15" value={shown}
        onChange={e=>setInterval(+e.target.value)} onPointerUp={()=>{if(interval!==null){patch({peak:interval,normal:interval*2,low:interval*3});setInterval(null);}}}
        onKeyUp={()=>{if(interval!==null){patch({peak:interval,normal:interval*2,low:interval*3});setInterval(null);}}}/>
    </label>
    <small data-testid="fleet-plan" className="fleet-plan">周转 {Math.ceil(plan.cycleSeconds/60)} 分 · 需 {plan.needed} 列 · 有效班距 {plan.activeCap?plan.effectiveHeadway+' 秒':'停运'}
     {plan.needed>plan.slotLimit?' · 需扩容车位':plan.activeCap<Math.min(cfg.purchased,plan.needed)?' · 可解封':''}</small>
    <div className="fleet-buy">
     <button title={purchasePrice(1)} disabled={cfg.purchased>=300} onClick={()=>patch({purchased:cfg.purchased+1})}>+1 列</button>
     <button title={purchasePrice(5)} data-testid="buy-5-trains" disabled={cfg.purchased>295} onClick={()=>patch({purchased:cfg.purchased+5})}>+5 列</button>
     {plan.buyShortfall>0&&<button className="fleet-fill" title={purchasePrice(plan.buyShortfall)} data-testid="fill-target-fleet" onClick={()=>patch({purchased:cfg.purchased+plan.buyShortfall})}>补齐至 {cfg.purchased+plan.buyShortfall} 列 · ¥{(plan.buyShortfall*trainPrice(cfg.cars,line.formation)).toFixed(2)} 亿</button>}
    </div>
    {(cfg.purchased>4||cfg.activeLimit!==undefined)&&<label className="fleet-limit">上线列数 · 其余封存
     <select value={cfg.activeLimit??''} onChange={e=>patch({activeLimit:+e.target.value||undefined})}>
      <option value="">全部上线</option>
      {Array.from({length:Math.max(cfg.purchased-1,cfg.activeLimit??0)},(_,i)=><option key={i} value={i+1}>{i+1} 列</option>)}
     </select></label>}
    <RailWorks line={line} station={station} cfg={cfg} onNotice={onNotice}/>
    {middle&&<details className="atlas-targets dispatch-service">
     <summary>中间站拆分与支线</summary>
     <button className="atlas-list-button" disabled={!!useCampaign.getState().opening} onClick={()=>useStore.getState().branchLine(line,station.id)}>从此站引出支线</button>
     {line.stations.length>=4&&<button className="atlas-list-button" disabled={!!useCampaign.getState().opening} onClick={()=>{
      useCampaign.getState().dispatch(c=>splitLine(c,line.id,station.id));
      if(!useCampaign.getState().error)onNotice(line.name+' 已在 '+station.name+' 拆分 · 已接通付费区换乘');
     }}>在此站拆分为两条线</button>}
    </details>}
    <YControls line={line} station={station} onNotice={onNotice}/>
    <details className="atlas-targets dispatch-service">
      <summary>票制与运行方式{cfg.express?' · 快车':''}{cfg.shortTurn?' · 小交路':''}</summary>
      <FareSettings value={cfg} apply={patch} allowIntercity={line.formation==='IC'}/>
      {line.stations.length>=3&&<details className="atlas-targets dispatch-service">
       <summary>双端小交路{cfg.shortTurn?' · 运行中':''}</summary>
       <ShortTurnControls key={line.stations[0].id+line.stations.at(-1)!.id} line={line} cfg={cfg}/>
      </details>}
      {line.stations.length>=5&&<details className="atlas-targets dispatch-service">
       <summary>大站快车{cfg.express?' · 运行中':''}</summary>
       <ExpressControls line={line} cfg={cfg} station={station} patch={patch}/>
      </details>}
    </details>
    {(activePeer||possible.length>0)&&<details className="atlas-targets dispatch-service">
      <summary>跨线贯通{activePeer?' · '+(activeName||'已接轨'):''}</summary>
      {activePeer?<button className="atlas-list-button" onClick={()=>changeThrough('')}>取消贯通 · 恢复独立运行</button>:
       possible.map(({peer,from,to})=>{
        const cost=[from,to].filter(s=>s.trackwork!=='link').length*.8;
        const unavailable=game.schedules.some(s=>s.through&&(s.lineId===peer.id||s.through===peer.id));
        return <button className="atlas-list-button" key={peer.id} disabled={unavailable}
         title={from.name+' ↔ '+to.name} onClick={()=>changeThrough(peer.id)}>
         跨线贯通直跑 · {peer.name}{unavailable?' · 已接轨':cost?' · ¥'+cost.toFixed(2)+' 亿':''}
        </button>;
       })}
    </details>}
    <details className="atlas-targets dispatch-depots">
      <summary>车辆段与存车位</summary>
      <button className="atlas-list-button" onClick={()=>useCampaign.getState().standardDepot(line.id)}>一键配建标准车辆段 · ¥6.0 亿（+12 列位）</button>
      <button className="atlas-list-button" onClick={()=>{
       showNetwork();
       useStore.getState().set({tool:'depot',depotDraft:[],depotLine:line.id,selection:null});
       window.__SZ_MAP?.easeTo({center:line.stations[0].position,zoom:14.3,duration:550});
      }}>手绘选址建车辆段</button>
      {depots.map(depot=><button className="atlas-list-button" key={depot.id} onClick={()=>{
       useStore.getState().set({selection:{kind:'depot',id:depot.id},tool:'select'});
       window.__SZ_MAP?.easeTo({center:depot.polygon[0],zoom:14.3,duration:550});
      }}>{depot.name} · {depotCapacity(depot.polygon)} 列位 / 上盖 TOD</button>)}
    </details>
    {stats?.error&&<p className="atlas-alert">{stats.error}</p>}
    {station&&<>
      {peers.map(peer=><button className="atlas-list-button" key={peer.station.id} disabled={peer.paid} onClick={()=>connect(peer.station)}>
        <GitBranch size={15}/>{peer.paid?'已接通':'接通付费区'} · {peer.station.name}
      </button>)}
      <TodInvestment id={station.id} tiers={['community','hub']}/>
      {xray&&<label className="atlas-field">站厅配线<select value={station.trackwork} onChange={e=>{const mode=e.target.value as Trackwork;useStore.getState().stationEdit(station.id,{trackwork:mode});}}>
        {Object.entries(TRACKS).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>}
    </>}
    <footer><button onClick={()=>{showNetwork();useStore.getState().set({xray:true,selection:station?{kind:'station',id:station.id}:null});if(station)window.__SZ_MAP?.easeTo({center:station.position,zoom:15.5,pitch:38,duration:550});}}>精修站厅 / 配线</button></footer>
  </aside>;
}
