import {useEffect,useMemo,useState} from 'react';
import {ArrowRight,Check,ChevronLeft,ChevronRight,Layers3,Pause,PenLine,Play,RotateCcw,TrainFront,X} from 'lucide-react';
import type {HistoryData} from '../types';
import {chapterPrelude,corridorAreas,corridorMetrics,corridorVerdict,lineKey,referenceCorridor,referenceRate,statusLabel,visibleChapters,type Episode,type SpatialContext} from './model';
import {canMerge,chapterSites,corridorLabel,corridorRecords,evolutionDecision,hasPeak,isFinalNetwork,journeyNetwork,ORGANIZATIONS,PEAK_LIMIT,phaseRecord,RETROFIT_COST,TRAIN_COST,siteOutcome,stationAnchors,stationMetrics,whitepapers,type Organization} from './decisions';
import {canAffordSite,availableRoutes,chosenCorridor,currentSite,journeyPeak,liveOverrides,tourCorridor,useJourney} from './state';
import {distance} from '../engine';
import {chapterMission} from './chapterMissions';
import {commuterTrip} from './commuterStories';

import {whitepaperComparison} from './whitepaper';

type Journey = ReturnType<typeof useJourney.getState>;
const number=(n:number)=>Math.round(n).toLocaleString('zh-CN');
const head=(text:string)=>text.split(/[。！？]/)[0];
export function DecisionStage({e,s,history,spatial}:{e:Episode;s:Journey;history:HistoryData;spatial:SpatialContext}){
 const chapter=s.episodes[s.index], records=useMemo(()=>corridorRecords(chapter),[chapter]);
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
 const site=useMemo(()=>currentSite(e,s),[e,s.overrides,s.historicalOnly,s.choice,s.draw,s.draft,s.siteIndex,s.phase]);
 const anchors=useMemo(()=>site&&station&&!site.story.options?stationAnchors(site,spatial):[],[site,station,spatial]);
 const walking=site&&station&&s.anchor?stationMetrics(site,s.anchor,spatial):null;
 const puzzle=site&&station?site.story.options:null;
 const draftSite=site&&station?siteOutcome(site,{option:s.siteOption,position:s.anchor??undefined},spatial):null;
 const line=useMemo(()=>touring?tourCorridor(e,s):null,[e,touring,s.anchor,s.choice,s.draw,s.overrides,s.historicalOnly,s.draft]);
 const stop=line?.stations[Math.min(s.tourIndex,line.stations.length-1)];
 const network=useMemo(()=>opened?journeyNetwork(history,e.date,true,liveOverrides(s)):[],[opened,history,e,s.overrides,s.historicalOnly]);
 const changed=Object.keys(s.draft).length>0;
 const commute=useMemo(()=>touring||opened?commuterTrip(history,e,spatial,touring?{...liveOverrides(s),...s.draft}:liveOverrides(s),
  s.historicalOnly?[]:s.retrofits.filter(name=>!s.retrofitDates[name]||s.retrofitDates[name]<=e.date)):null,
  [touring,opened,history,e,spatial,s.overrides,s.historicalOnly,s.draft,s.retrofits,s.retrofitDates]);
 const futureReady=isFinalNetwork(e)&&s.completed.includes(e.id);
 const siteAffordable=!site||!station||!puzzle||canAffordSite(s,site,spatial);
 const nextTour=records[records.findIndex(r=>r.id===s.recordId)+1];
 const nextRoute=records.find(r=>!s.routeDone.includes(r.id)&&r.id!==s.recordId);
 const sites=useMemo(()=>chapterSites(chapter,history),[chapter,history]);
 const record=phaseRecord(e);
 const budget=actualMetrics.length/1000*referenceRate(e.date);
 const hasNext=visibleChapters(s.episodes,s.view).some(row=>row.index>s.index);
 const prelude=deciding&&s.view==='campaign'?chapterPrelude(e,s.episodes):null;
 const nextLabel=!hasNext&&!isFinalNetwork(e)?'回望全时间轴':isFinalNetwork(e)&&!s.completed.includes(e.id)?'完成全网大考':!hasNext?'回望全时间轴':'下一历史节点';
 const [advance,prior]=evolutionDecision(e);
 const action=(label:string,testId:string,onClick:()=>void,disabled=false)=><button className="journey-primary" data-testid={testId} onClick={onClick} disabled={disabled}>{label}<ArrowRight size={16}/></button>;
 const merger=()=> <div className="merge-actions">
  {nextTour&&action('巡礼'+lineKey(nextTour),'next-tour',s.nextTour)}
  {action('并网通车',changed?'merge-rewrite':'merge-actual',()=>s.merge(true))}
  {changed&&<button className="quiet-action" data-testid="merge-actual" onClick={()=>s.merge(false)}>按史实并网</button>}
 </div>;
 const title=deciding?(blind?'这条线，应该怎么走？':peak?'把新线交给早高峰':e.title):
  revealed?(blind?'当年定案揭晓':'这一幕的历史结论'):station?site?.story.name+(puzzle?' · 工程抉择':' · 街区选址'):
  touring?'首班车巡礼':dispatch?'早高峰实战疏导':'这一幕的历史结论';
 const intro=deciding?(head(chapterMission(e))+'。'):revealed?(blind?recap:e.outcome):
  station?site?.story.brief:touring?record.name+' · 逐站查看新线怎样接入沿途街区。':
  dispatch?'点击地图线路或瓶颈站调度。清空本轮滞留，并完成准点送达。':((s.choice==='alternative'?'你选择了「'+evolutionDecision(e)[1]+'」。':'')+head(e.outcome)+'。');
 const tourStep=(delta:number)=>s.set({tourIndex:Math.max(0,Math.min((line?.stations.length||1)-1,s.tourIndex+delta)),tourJump:s.tourJump+1,tourPaused:true});
 return <>{commute&&<aside className="commuter-card" data-testid="commuter-story" aria-label="市民通勤纪事">
  <small>市民通勤纪事 · {commute.person}</small><p>{commute.moment}</p>
  <div><span>地面 <b>{commute.ground}</b> 分</span><ArrowRight size={14}/><span>地铁 <b>{commute.minutes}</b> 分</span>
   <strong>{commute.saved>=0?'每程省':'每程多用'} {Math.abs(commute.saved)} 分</strong></div>
 </aside>}<section className={'decision-stage v21-stage '+(station?'station-stage':opened&&dispatch?'dispatch-stage':'')} data-testid="decision-stage" aria-label="当前历史决策">
  {records.length>1&&!opened&&<nav className="phase-capsules" aria-label="同日分期进度" data-testid="phase-capsules">
   {records.map(r=><span key={r.id} aria-current={(deciding||revealed||touring)&&r.id===s.recordId?'step':undefined} className={s.routeDone.includes(r.id)?'done':''}>{s.routeDone.includes(r.id)?<Check size={12}/>:<i style={{background:r.color}}/>}{corridorLabel(r)}</span>)}
   {sites.length>0&&<span aria-current={station?'step':undefined}>名站解谜</span>}
   <span aria-current={touring?'step':undefined}>首班车并网</span>
   {dispatch&&<span aria-current={opened?'step':undefined}>早高峰会战</span>}
   {nextRoute&&(deciding||revealed)&&<button onClick={s.fastForward} data-testid="skip-same-day">其余同日分期按史实快进</button>}
  </nav>}
  <div className="decision-intro"><small><i/>{deciding?(blind?'盲测规划':peak?'通车节点':'历史演进'):revealed?'走廊复盘':station?'名站解谜 · '+(s.siteIndex+1)+' / '+sites.length:touring?'首班车巡礼':dispatch?'代表日 · 早高峰':'历史结论'}</small>
   <h2>{title}</h2><p data-testid="chapter-mission">{intro}</p>
   {prelude&&<p className="chapter-prelude" data-testid="chapter-prelude">前情 · {prelude}</p>}
   {deciding&&blind&&!prelude&&<p className="budget">工程参考区间（估）¥{Math.round(budget*.75)}–{Math.round(budget*1.25)} 亿</p>}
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
   </div>
  </>}
  {revealed&&blind&&<><div className="reveal-comparison" data-testid="corridor-reveal">
   <b className="grade" aria-label={'规划评级 '+grade.grade}>{grade.grade}</b>
   <div><span><i/>当年定案</span><strong>{number(actualMetrics.people)} 人</strong><small>{actualMetrics.minutes} 分钟 · ¥{actualMetrics.cost} 亿</small></div>
   <div><span><i/>你的方案 · {options.find(c=>c.id===s.choice)?.label||'试画'}</span><strong>{number(pickedMetrics.people)} 人</strong><small>{pickedMetrics.minutes} 分钟 · ¥{pickedMetrics.cost} 亿</small></div>
  </div><div className="decision-action">{action(nextRoute?'继续'+corridorLabel(nextRoute):sites.length?'解谜'+sites[0].story.name:open?'登上首班车':'收录规划蓝图','continue-reveal',s.confirm)}{!open&&s.choice!=='actual'&&action('保留试演蓝图','retain-blueprint',()=>s.merge(true))}</div></>}
  {puzzle&&draftSite&&<><div className="engineering-options" data-testid="engineering-options">{puzzle.map((option,i)=><button key={option.label} aria-pressed={s.siteOption===i} onClick={()=>s.set({siteOption:i})}>
   <strong>{option.label}</strong><span>{option.detail}</span>
   <small><b>{option.meters} 米</b>步行 · {option.fund>0?'节余 ¥'+option.fund.toFixed(1)+' 亿':option.fund<0?'动用 ¥'+(-option.fund).toFixed(1)+' 亿':'本期核定造价'}</small>
  </button>)}</div><div className="decision-action"><output>{number(draftSite.people)} 人步行覆盖</output>{!siteAffordable&&<small>机动金不足，可选另一项。</small>}{action('确认工程方案','confirm-station',s.confirm,!siteAffordable)}</div></>}
  {station&&!puzzle&&walking&&<><div className="v21-anchors">{anchors.map((a,i)=><button key={a.label} aria-pressed={s.anchor?.[0]===a.position[0]&&s.anchor?.[1]===a.position[1]} onClick={()=>s.set({anchor:a.position})}><b>{'ABC'[i]}</b>{a.label}</button>)}</div>
   <div className="station-metrics" data-testid="station-metrics">
    <strong>{number(walking.people)} 人 <small>600 米步行圈</small></strong>
    <span>{walking.primary.name} · <b>{walking.primary.meters} 米</b> · {walking.primary.kind}{walking.primary.meters>220&&' · ⚠ 高峰换乘压力'}</span>
    <span title={walking.links.map(l=>l.name+' '+l.meters+' 米').join(' / ')}>{walking.street.name||'街区施工'} · {draftSite?.fund?'机动金 '+(draftSite.fund>0?'+':'−')+'¥'+Math.abs(draftSite.fund).toFixed(1)+' 亿':'本期核定造价'}</span>
   </div><div className="decision-action">{action('确认站位','confirm-station',s.confirm)}</div>
  </>}
  {touring&&line&&<><div className="v21-tour"><div><strong>{stop?.name}</strong><small>{s.tourIndex+1} / {line.stations.length} 站</small></div>
   <nav aria-label="巡礼节奏"><button disabled={s.tourIndex===0} onClick={()=>tourStep(-1)}><ChevronLeft size={15}/>上一站</button>
    <button onClick={()=>s.set({tourPaused:!s.tourPaused,speed:s.speed||1})}>{s.tourPaused?<Play size={15}/>:<Pause size={15}/>} {s.tourPaused?'继续':'暂停细看'}</button>
    <button disabled={s.tourIndex>=line.stations.length-1} onClick={()=>tourStep(1)}>下一站<ChevronRight size={15}/></button></nav>
  </div>{merger()}</>}
  {opened&&<>{dispatch?<PeakControls e={e} s={s} network={network} spatial={spatial}/>:<div className="opening-result"><Layers3 size={24}/><strong>{network.length}<small> 条线路在此时运行</small></strong>{e.kind!=='opening'&&<small>{e.records[0]?statusLabel(e.records[0]):'城市序章'}</small>}</div>}
   <div className="decision-action">{futureReady?action('继续建设我的 2026+ 深圳','enter-future',s.enterFuture):action(nextLabel,'next-episode',s.next)}{whitepapers[e.date]&&(e.date!=='2026-10-01'||isFinalNetwork(e))&&<button className="quiet-action" data-testid="open-whitepaper" onClick={()=>s.set({whitepaper:true})}>查看阶段白皮书</button>}<button className="replay-episode" onClick={()=>s.jump(s.index)}>重看本幕</button></div></>}
 {s.futureError&&<p role="alert">{s.futureError}</p>}
 </section></>;
}
function PeakControls({e,s,network,spatial}:{e:Episode;s:Journey;network:ReturnType<typeof journeyNetwork>;spatial:SpatialContext}){
 const plan=useMemo(()=>journeyPeak(e,s,spatial,network),[e,network,spatial,s.fleetOrders,s.retrofits,s.retrofitDates,s.overrides,s.historicalOnly,s.tactics,s.headway,s.organization]);
 const {scenario}=plan;
 const [stats,setStats]=useState(()=>window.__SZ_JOURNEY.service);
 useEffect(()=>{
  const update=()=>setStats(window.__SZ_JOURNEY.service);
  update();
  const timer=setInterval(update,125);
  return()=>clearInterval(timer);
 },[plan,s.peakRun]);
 const line=plan.lines.find(l=>l.key===s.dispatchLine)??plan.lines[0];
 if(!line)return null;
 const limited=line.required>line.fleet;
 const risk=scenario.stations.find(b=>b.name===s.dispatchStation)?.risk;
 const remaining=Math.max(0,Math.ceil(PEAK_LIMIT-(stats?.elapsed||0)));
 const relief=plan.relief.find(link=>link.from===line.key)??plan.relief[0];
 const confined=plan.lines.some(l=>l.formation==='6B');
 const waveStatus=(stats?.elapsed??0)<plan.wave.start?'即将到站':(stats?.elapsed??0)<plan.wave.end?'客流涌入':'波次已过';
 return <div className="peak-controls" data-testid="peak-controls">
  <div className="era-wave" data-testid="era-wave"><b>{plan.wave.label}</b><span>{waveStatus} · {plan.wave.stations.map(i=>scenario.stations[i].name).join('、')}</span></div>
  {(relief||confined)&&<div className="peak-synergy">
   {relief&&<span data-testid="cross-line-relief">⇄ {relief.from}{plan.lines.find(l=>l.key===relief.from)?.mode==='express'?'快车':''}为{relief.to}分担 {Math.round(relief.fraction*100)}% {relief.zone}</span>}
   {confined&&<span data-testid="formation-warning">⚠ 3号线 6B 编组运力吃紧</span>}
  </div>}
  <div className="dispatch-focus">
   <label className="sr-only" htmlFor="dispatch-line">焦点线路</label>
   <select id="dispatch-line" value={line.key} onChange={ev=>s.set({dispatchLine:ev.target.value,dispatchStation:null})}>{plan.lines.map(l=><option key={l.key} value={l.key}>{l.key}</option>)}</select>
   <b data-testid="dispatch-station">{s.dispatchStation}</b>
   <label className="sr-only" htmlFor="dispatch-strategy">行车组织</label>
   <select id="dispatch-strategy" value={line.mode} onChange={ev=>s.selectTactic(line.key,{mode:ev.target.value as Organization})}>{Object.entries(ORGANIZATIONS).map(([id,p])=><option key={id} value={id}>{p.label}</option>)}</select>
   <label className="dispatch-headway">{line.headway} s <input aria-label="代表日发车间隔" aria-invalid={limited} type="range" min="60" max="300" step="15" value={line.headway} onChange={ev=>s.selectTactic(line.key,{headway:+ev.target.value})}/></label>
  </div>
  <div className="dispatch-fleet">
   <span className={limited?'fleet-warning':''} data-testid="fleet-status">{limited?'需 '+line.required+' 列 · ':''}配属 <b>{line.fleet}</b> 列 · 实际 <b>{line.actual} s</b></span>
   <button className="dispatch-action" disabled={s.fund<TRAIN_COST} onClick={()=>{s.set({dispatchLine:line.key});s.buyTrains();}} data-testid="buy-trains">＋ 增购 4 列 · ¥1.6 亿</button>
   {risk&&<button className="dispatch-action" disabled={s.fund<RETROFIT_COST} onClick={()=>s.retrofit(risk.name)} aria-label={'改造'+risk.name+'快换通道'}>{risk.name} {risk.meters} m · 改快换 ¥1.8 亿</button>}
  </div>
  <output data-testid="peak-stats">准点送达 <b>{number(stats?.onTime||0)}</b> / {number(scenario.goal)} 人 <span className="peak-time">· 余 {Math.floor(remaining/60)}:{String(remaining%60).padStart(2,'0')}</span></output>
  {stats?.failed?<button className="dispatch-action" onClick={()=>s.set({peakRun:s.peakRun+1})}>本轮超时 · 重试</button>:stats?.passed?<span className="peak-stamp" data-testid="peak-passed"><Check size={14}/>早高峰疏导达标</span>:null}
  <div className="peak-queues">{scenario.stations.map((b,i)=><button type="button" key={b.name} aria-pressed={b.name===s.dispatchStation} className={b.risk?'risky-queue':''} onClick={()=>s.set({dispatchStation:b.name,dispatchLine:b.risk?.line??network.find(l=>plan.lines.some(p=>p.key===l.key)&&l.stations.some(st=>st.name.replace('站','')===b.name))?.key??line.key})}>{b.name} <b>{number(stats?.queues[i]??b.initial)}</b></button>)}</div>
 </div>;
}

const delta=(amount:number,unit:string)=>Math.abs(amount)<.05?'与史实一致':(amount>0?'+':'−')+Math.abs(amount).toFixed(1)+unit;
export function Whitepaper({e,s,history,spatial}:{e:Episode;s:Journey;history:HistoryData;spatial:SpatialContext}){
 const snapshot=e.date==='2016-10-28'?{...e,date:'2016-12-31'}:e;
 const fund=s.fund-Object.values(s.budgetLog).filter(entry=>entry.date>snapshot.date).reduce((n,entry)=>n+entry.amount,0);
 const {parallel,baseline,resolved,baseFund,fundDelta,people,minutes,summary}=useMemo(()=>whitepaperComparison(history,snapshot,spatial,s.overrides,s.retrofits,fund,s.retrofitDates),[history,snapshot.date,spatial,s.overrides,s.retrofits,fund,s.retrofitDates]);
 return <aside className="whitepaper-card" role="dialog" aria-label="深圳轨道规划白皮书" data-testid="whitepaper">
  <header><span><TrainFront size={17}/> 深圳轨道规划白皮书</span><button aria-label="关闭白皮书" onClick={()=>s.set({whitepaper:false})}><X size={19}/></button></header>
  <div className="whitepaper-title"><small>{snapshot.date.slice(0,7).replace('-','.')}</small><h2>{whitepapers[e.date]}</h2></div>
  <table className="whitepaper-compare">
   <thead><tr><th scope="col">规划指标</th><th scope="col">你的平行深圳</th><th scope="col">当年史实</th></tr></thead>
   <tbody>
    <tr><th scope="row">常住人口覆盖<small>{delta(people/10000,' 万人')}</small></th><td>{parallel.coverage.toFixed(1)}%</td><td>{baseline.coverage.toFixed(1)}%</td></tr>
    <tr><th scope="row">走廊平均通勤<small>{delta(minutes,' 分钟')}</small></th><td>{parallel.minutes.toFixed(1)} 分</td><td>{baseline.minutes.toFixed(1)} 分</td></tr>
    <tr><th scope="row">城建机动金<small>{delta(fundDelta,' 亿')}</small></th><td>¥{fund.toFixed(1)} 亿</td><td>¥{baseFund.toFixed(1)} 亿</td></tr>
    <tr><th scope="row">枢纽快换率<small>已缩短 {resolved.length} 处远距换乘</small></th><td>{parallel.fastRate.toFixed(1)}%</td><td>{baseline.fastRate.toFixed(1)}%</td></tr>
   </tbody>
  </table>
  <p className="planning-review">{summary}</p>
  <footer><small>{isFinalNetwork(e)?'2026.10.01 · 17 条运营线路':'600 米步行圈 · 110 米内快换'}</small>
   {isFinalNetwork(e)?<button className="journey-primary" data-testid="whitepaper-enter-future" onClick={()=>{if(!s.completed.includes(e.id))s.merge(false);s.enterFuture();}}>继续建设我的 2026+ 深圳 <ArrowRight size={16}/></button>
    :<button className="journey-primary" onClick={()=>s.set({whitepaper:false})}>继续旅程 <ArrowRight size={16}/></button>}</footer>
  {s.futureError&&<p role="alert">{s.futureError}</p>}
 </aside>;
}
