import {useEffect,useMemo,useState} from 'react';
import {ArrowRight,ArrowUpRight,Check,ChevronLeft,ChevronRight,Layers3,Pause,PenLine,Play,RotateCcw,TrainFront,X} from 'lucide-react';
import type {HistoryData} from '../types';
import {chapterPrelude,corridorAreas,corridorMetrics,corridorVerdict,episodeView,referenceCorridor,referenceRate,statusLabel,visibleChapters,type Episode,type SpatialContext} from './model';
import {canMerge,evolutionDecision,hasPeak,isFinalNetwork,journeyNetwork,ORGANIZATIONS,peakCosts,PEAK_LIMIT,phaseRecord,RETROFIT_COST,TRAIN_COST,population,stationAnchors,stationMetrics,whitepapers,type Organization} from './decisions';
import {availableRoutes,chosenCorridor,currentSite,isRewrite,journeyPeak,liveOverrides,tourCorridor,useJourney} from './state';
import {distance} from '../engine';
import {areaAt} from '../places';

type Journey = ReturnType<typeof useJourney.getState>;
const number=(n:number)=>Math.round(n).toLocaleString('zh-CN');
const head=(text:string)=>text.split(/[。！？]/)[0];
export function DecisionStage({e,s,history,spatial}:{e:Episode;s:Journey;history:HistoryData;spatial:SpatialContext}){
 const blind=e.archetype==='blind_corridor',peak=e.archetype==='peak_challenge',open=canMerge(e),dispatch=hasPeak(e);
 const deciding=s.phase==='corridor',revealed=s.phase==='reveal',station=s.phase==='station',touring=s.phase==='tour',opened=s.phase==='opened';
 const options=useMemo(()=>blind?availableRoutes(e):[],[e,blind]);
 const actual=useMemo(()=>referenceCorridor(e),[e]);
 const picked=useMemo(()=>chosenCorridor(e,s),[e,s.choice,s.draw,s.historicalOnly,s.overrides]);
 const comparison=useMemo(()=>options.map(o=>corridorMetrics(o,spatial)),[options,spatial]);
 const actualMetrics=useMemo(()=>corridorMetrics(actual,spatial),[actual,spatial]);
 const areas=useMemo(()=>options.map(c=>corridorAreas(c)),[options]);
 const pickedMetrics=useMemo(()=>corridorMetrics(picked,spatial),[picked,spatial]);
 const grade=corridorVerdict(pickedMetrics,actualMetrics,s.choice==='actual');
 const missed=useMemo(()=>actual.stations.filter(st=>picked.stations.every(p=>distance(p.position,st.position)>=600)).slice(0,2),[actual,picked]);
 const recap=s.choice==='actual'&&e.date==='1998-05'?'你选中了当年的走廊。向东门绕行把老街商圈接入一期，也为日后与 3 号线换乘留下接口。':grade.summary+(missed.length?' 走路到'+missed.map(st=>st.name).join('、')+'会更远。':'');
 const site=useMemo(()=>currentSite(e,s),[e,s.overrides,s.historicalOnly,s.choice,s.draw]);
 const anchors=useMemo(()=>site&&station?stationAnchors(site,spatial):[],[site,station,spatial]);
 const walking=site&&station&&s.anchor?stationMetrics(site,s.anchor,spatial):null;
 const line=useMemo(()=>touring?tourCorridor(e,s):null,[e,touring,s.anchor,s.choice,s.draw,s.overrides,s.historicalOnly]);
 const stop=line?.stations[Math.min(s.tourIndex,line.stations.length-1)];
 const network=useMemo(()=>opened?journeyNetwork(history,e.date,true,liveOverrides(s)):[],[opened,history,e,s.overrides,s.historicalOnly]);
 const changed=useMemo(()=>isRewrite(e,s),[e,s.choice,s.draw,s.anchor,s.overrides,s.historicalOnly]);
 const record=phaseRecord(e);
 const budget=actualMetrics.length/1000*referenceRate(e.date);
 const hasNext=visibleChapters(s.episodes,s.view).some(row=>row.index>s.index);
 const prelude=deciding&&s.view==='campaign'?chapterPrelude(e,s.episodes):null;
 const nextLabel=!hasNext&&!isFinalNetwork(e)?'回望全时间轴':isFinalNetwork(e)&&!s.completed.includes(e.id)?'完成全网大考':!hasNext?'回望全时间轴':'下一历史节点';
 const [advance,prior]=evolutionDecision(e);
 const action=(label:string,testId:string,onClick:()=>void,disabled=false)=><button className="journey-primary" data-testid={testId} onClick={onClick} disabled={disabled}>{label}<ArrowRight size={16}/></button>;
 const merger=(skip:boolean)=><div className="merge-actions">{action(changed?'按当年史实并网':skip?'立即并网通车':'按当年史实并网','merge-actual',()=>s.merge(false))}{changed&&action('保留我的改写并网','merge-rewrite',()=>s.merge(true))}</div>;
 const selectRecord=(id:string)=>{
  const view=episodeView(s.episodes[s.index],id||null);
  s.set({recordId:id||null,choice:(blind||s.planning)&&phaseRecord(view).stations.length>=3?availableRoutes(view)[0].id:'actual',draw:[],drawing:false,anchor:null,hovered:null,selected:null});
 };
 const title=deciding?(blind?'这条线，应该怎么走？':peak?'把新线交给早高峰':e.title):
  revealed?(blind?'当年定案揭晓':'这一幕的历史结论'):station?site?.station.name+' · 街区选址':
  touring?'首班车巡礼':dispatch?'早高峰实战疏导':'这一幕的历史结论';
 const firstArea=areaAt(actual.stations[0].position).name,lastArea=areaAt(actual.stations.at(-1)!.position).name;
 const mission=e.date==='1998-05'?'让口岸、罗湖商贸区与福田连成一线，给后续西延留出空间。':
  actual.loop?'让前海、南山与宝安的站区在环线上双向接驳。':
  '接起'+firstArea+'与'+lastArea+'，让沿途街区更容易到达车站。';
 const intro=deciding?(blind?head(mission)+'。':head(e.opening)+'。'):revealed?(blind?recap:e.outcome):
  station?'拖动站标，比较步行、换乘与施工。':touring?(site?site.station.name+'建成位置已标出 · '+(site.connections.some(c=>c.surface)?(site.connections.some(c=>c.crossing===240)?'经口岸通道步行接驳':'两线经地面换乘'):'线路在此接入换乘枢纽'):'逐站停留，沿线看车站如何服务街区。'):
  dispatch?'在 12 分半内把各站滞留压到 600 人以下，并完成准点送达目标。':((s.choice==='alternative'?'你选择了「'+evolutionDecision(e)[1]+'」。':'')+head(e.outcome)+'。');
 const tourStep=(delta:number)=>s.set({tourIndex:Math.max(0,Math.min((line?.stations.length||1)-1,s.tourIndex+delta)),tourJump:s.tourJump+1,tourPaused:true});
 return <section className={'decision-stage v21-stage '+(station?'station-stage':opened&&dispatch?'dispatch-stage':'')} data-testid="decision-stage" aria-label="当前历史决策">
  <div className="decision-intro"><small><i/>{deciding?(blind?'盲测规划':peak?'通车节点':'历史演进'):revealed?'走廊复盘':station?'站位与换乘':touring?'首班车巡礼':dispatch?'代表日 · 早高峰':'历史结论'}</small>
   <h2>{title}</h2><p>{intro}</p>
   {prelude&&<p className="chapter-prelude" data-testid="chapter-prelude">前情 · {prelude}</p>}
   {deciding&&blind&&!prelude&&<p className="budget">工程参考区间（估）¥{Math.round(budget*.75)}–{Math.round(budget*1.25)} 亿</p>}
   {deciding&&e.records.length>1&&!isFinalNetwork(e)&&<select className="phase-selector" aria-label="选择本幕分期" value={s.recordId||''} onChange={ev=>selectRecord(ev.target.value)}><option value="">优先分期 · {record.name}</option>{e.records.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select>}
  </div>
  {deciding&&blind&&<>
   <div className="blind-options" data-testid="blind-options">{options.map((c,i)=>{
    const m=comparison[i];
    return <button key={c.id} data-testid={'choose-'+i} aria-pressed={s.choice===c.id} onClick={()=>s.set({choice:c.id,drawing:false})}>
     <span><span><i style={{background:c.color}}/>{c.label}</span><small>{c.stations.length} 站</small>{s.choice===c.id&&<Check size={14}/>}</span>
     <strong>{(m.people/10000).toFixed(1)}<small> 万人覆盖</small></strong>
     <span className="option-stats">{m.minutes} 分钟 · ¥{m.cost} 亿</span>
     <small className="option-areas" title={areas[i].join(' · ')}>{areas[i].join(' · ')}</small>
    </button>;
   })}</div>
   <div className="decision-action">{s.choice==='draw'&&s.draw.length>=2&&<output>{number(pickedMetrics.people)} 人 · {pickedMetrics.minutes} 分 · ¥{pickedMetrics.cost} 亿</output>}
    <button className="draw-corridor" aria-pressed={s.drawing} onClick={()=>s.set({drawing:!s.drawing,choice:s.drawing&&s.draw.length<2?options[0].id:'draw'})}><PenLine size={14}/>{s.drawing?'退出试画':'亲手试画走向'}</button>
    {s.drawing&&<small className="sketch-keys" title="按住左键平移 · 按住右键旋转">左键落站 · 右键撤回</small>}{action('拍板定案','confirm-corridor',s.confirm,s.choice==='draw'&&s.draw.length<2)}
    {s.draw.length>0&&<button className="draw-reset" aria-label="清除试画" onClick={()=>s.set({draw:[],drawing:false,choice:options[0].id})}><RotateCcw size={13}/></button>}
   </div>
  </>}
  {deciding&&!blind&&<>
   <div className="beat-context">
    <strong>{record.name}</strong><p>{peak?(site?'先为 '+site.station.name+' 定站，再派首班车并网。':'首班车就位后，调度间隔与行车组织。'):'对照地图，看站区和建筑群怎样随方案演进。'}</p>
   </div>
   <div className="decision-action">{!peak&&<button className="quiet-action" onClick={()=>{s.set({choice:'alternative'});s.confirm();}}>{prior}</button>}
    {action(peak?(site?'进入街区选址':'登上首班车'):advance,'confirm-corridor',s.confirm)}
    {peak&&record.stations.length>=3&&<button className="quiet-action" onClick={s.startPlanning}>比选本期走廊</button>}
    {peak&&!site&&<button className="quiet-action" onClick={()=>s.merge(false)}>直接并网疏导 <ArrowUpRight size={13}/></button>}
   </div>
  </>}
  {revealed&&blind&&<><div className="reveal-comparison" data-testid="corridor-reveal">
   <b className="grade" aria-label={'规划评级 '+grade.grade}>{grade.grade}</b>
   <div><span><i/>当年定案</span><strong>{number(actualMetrics.people)} 人</strong><small>{actualMetrics.minutes} 分钟 · ¥{actualMetrics.cost} 亿</small></div>
   <div><span><i/>你的方案 · {options.find(c=>c.id===s.choice)?.label||'试画'}</span><strong>{number(pickedMetrics.people)} 人</strong><small>{pickedMetrics.minutes} 分钟 · ¥{pickedMetrics.cost} 亿</small></div>
  </div><div className="decision-action">{action(site?'继续街区选址':open?'登上首班车':'收录规划蓝图','continue-reveal',s.confirm)}{changed&&!site&&(open?merger(false):action('保留试演蓝图','retain-blueprint',()=>s.merge(true)))}</div></>}
  {station&&walking&&<><div className="v21-anchors">{anchors.map((a,i)=><button key={a.label} aria-pressed={s.anchor?.[0]===a.position[0]&&s.anchor?.[1]===a.position[1]} onClick={()=>s.set({anchor:a.position})}><b>{'ABC'[i]}</b>{a.label}</button>)}</div>
   <div className="station-metrics" data-testid="station-metrics">
    <strong>{number(walking.people)} 人 <small>600 米步行圈</small></strong>
    <span>{walking.primary.name} · <b>{walking.primary.meters} 米</b> · {walking.primary.kind}{walking.primary.meters>220&&' · ⚠ 高峰换乘压力'}</span>
    <span title={walking.links.map(l=>l.name+' '+l.meters+' 米').join(' / ')}>{walking.cost>=.6?'穿楼高代价':'顺路低扰动'} +¥{walking.cost.toFixed(1)} 亿{walking.street.name&&' · '+walking.street.name}</span>
   </div><div className="decision-action">{action('确认站位','confirm-station',s.confirm)}</div>
  </>}
  {touring&&line&&<><div className="v21-tour"><div><strong>{stop?.name}</strong><small>{s.tourIndex+1} / {line.stations.length} 站</small></div>
   <nav aria-label="巡礼节奏"><button disabled={s.tourIndex===0} onClick={()=>tourStep(-1)}><ChevronLeft size={15}/>上一站</button>
    <button onClick={()=>s.set({tourPaused:!s.tourPaused,speed:s.speed||1})}>{s.tourPaused?<Play size={15}/>:<Pause size={15}/>} {s.tourPaused?'继续':'暂停细看'}</button>
    <button disabled={s.tourIndex>=line.stations.length-1} onClick={()=>tourStep(1)}>下一站<ChevronRight size={15}/></button></nav>
  </div>{merger(true)}</>}
  {opened&&<>{dispatch?<PeakControls e={e} s={s} network={network} spatial={spatial}/>:<div className="opening-result"><Layers3 size={24}/><strong>{network.length}<small> 条线路在此时运行</small></strong>{e.kind!=='opening'&&<small>{e.records[0]?statusLabel(e.records[0]):'城市序章'}</small>}</div>}
   <div className="decision-action">{action(nextLabel,'next-episode',s.next)}<button className="replay-episode" onClick={()=>s.jump(s.index)}>重看本幕</button></div></>}
 </section>;
}
function PeakControls({e,s,network,spatial}:{e:Episode;s:Journey;network:ReturnType<typeof journeyNetwork>;spatial:SpatialContext}){
 const scenario=useMemo(()=>journeyPeak(e,s,spatial,network),[e,network,spatial,s.fleetOrders,s.retrofits,s.overrides,s.historicalOnly]);
 const [stats,setStats]=useState(()=>window.__SZ_JOURNEY.service);
 useEffect(()=>{
  const update=()=>setStats(window.__SZ_JOURNEY.service);
  update();
  const timer=setInterval(update,125);
  return()=>clearInterval(timer);
 },[scenario,s.peakRun]);
 const costs=peakCosts(scenario,s.headway,s.organization),limited=costs.requiredTrains>costs.availableFleet;
 const remaining=Math.max(0,Math.ceil(PEAK_LIMIT-(stats?.elapsed||0)));
 return <div className="peak-controls" data-testid="peak-controls">
  <label>请求间隔 <b>{s.headway} s</b><input aria-label="代表日发车间隔" aria-invalid={limited} type="range" min="60" max="300" step="15" value={s.headway} onChange={ev=>s.set({headway:+ev.target.value})}/></label>
  <label><span className="sr-only">行车组织</span><select aria-label="行车组织" value={s.organization} onChange={ev=>s.set({organization:ev.target.value as Organization})}>{Object.entries(ORGANIZATIONS).map(([id,p])=><option key={id} value={id}>{p.label}</option>)}</select></label>
  <span className={limited?'fleet-warning':''} data-testid="fleet-status">{limited?'⚠ 列车不足 · 需 '+costs.requiredTrains+' 列 / ':''}可用 <b>{scenario.fleetCap}</b> 列 · 实际 <b>{costs.actualHeadway} s</b></span>
  <button className="dispatch-action" disabled={s.fund<TRAIN_COST} onClick={s.buyTrains} data-testid="buy-trains">＋ 增购 4 列 · ¥1.6 亿</button>
  <output data-testid="peak-stats"><span title="等待与乘车合计 9 分钟内抵达">准点送达</span> <b>{number(stats?.onTime||0)}</b> / {number(scenario.goal)} 人 <span className="peak-time">· 余 {Math.floor(remaining/60)}:{String(remaining%60).padStart(2,'0')}</span></output>
  {stats?.failed?<button className="dispatch-action" onClick={()=>s.set({peakRun:s.peakRun+1})}>本轮超时 · 重试</button>:stats?.passed?<span className="peak-stamp" data-testid="peak-passed"><Check size={14}/>早高峰疏导达标</span>:null}
  <div className="peak-queues">{scenario.stations.map((b,i)=><span key={b.name} className={b.risk?'risky-queue':''}>{b.name} <b>{number(stats?.queues[i]??b.initial)}</b></span>)}</div>
  {scenario.stations.some(b=>b.risk)&&<div className="transfer-risks" data-testid="transfer-risks"><strong>⚠ 换乘通道偏远 · 积压加速</strong>{scenario.stations.flatMap(b=>b.risk?[<div key={b.name} data-testid={'risk-'+b.name}><span title={b.risk.line+' ↔ '+b.risk.connection}>{b.name} {b.risk.meters} m</span><button title="改造快换通道（¥1.8 亿）" className="dispatch-action" disabled={s.fund<RETROFIT_COST} onClick={()=>s.retrofit(b.name)} aria-label={'改造'+b.name+'快换通道'}>改造 · ¥1.8 亿</button></div>]:[])}</div>}
 </div>;
}

export function Whitepaper({e,s,history,spatial}:{e:Episode;s:Journey;history:HistoryData;spatial:SpatialContext}){
 const network=journeyNetwork(history,e.date,true,liveOverrides(s));
 const previous=Object.keys(whitepapers).filter(date=>date<e.date).at(-1);
 const prior=previous?journeyNetwork(history,previous,true,liveOverrides(s)): [];
 const people=spatial.covered(network.flatMap(l=>l.stations.map(st=>st.position))).reduce((n,b)=>n+population(b),0);
 const km=network.reduce((n,l)=>n+l.points.slice(1).reduce((total,p,i)=>total+distance(l.points[i],p)/1000,0),0);
 const grades=s.episodes.filter(p=>p.date<=e.date&&(!previous||p.date>previous)).map(p=>s.grades[p.id]).filter(Boolean);
 const hits=grades.filter(g=>g==='S').length, ratio=hits/Math.max(1,grades.length);
 const title=ratio>=.75?'线网总规划师':grades.includes('S')||grades.includes('A')?'城市走廊规划师':'街区轨道规划师';
 return <aside className="whitepaper-card" role="dialog" aria-label="深圳轨道规划白皮书" data-testid="whitepaper">
  <header><span><TrainFront size={17}/> 深圳轨道规划白皮书</span><button aria-label="关闭白皮书" onClick={()=>s.set({whitepaper:false})}><X size={19}/></button></header>
  <div className="whitepaper-title"><small>{(e.date.startsWith('2016')?'2016-12':e.date.slice(0,7)).replace('-','.')}</small><h2>{whitepapers[e.date]}</h2></div>
  <dl><div><dt>新增线路 / 在网</dt><dd>{network.length-prior.length} / {network.length} 条</dd></div><div><dt>在网走廊里程</dt><dd>{km.toFixed(1)} km</dd></div>
   <div><dt>深圳人口覆盖估算</dt><dd>{(people/18248499*100).toFixed(1)}%</dd></div><div><dt>盲测命中</dt><dd>{hits} / {grades.length} 幕</dd></div></dl>
  <footer><strong>{title}</strong><button className="journey-primary" onClick={()=>s.set({whitepaper:false})}>继续旅程 <ArrowRight size={16}/></button></footer>
 </aside>;
}
