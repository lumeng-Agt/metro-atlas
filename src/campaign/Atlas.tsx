import {useEffect,useMemo,useRef,useState} from 'react';
import {useShallow} from 'zustand/react/shallow';
import {ArrowRight,TriangleAlert,BookOpen,Compass,FastForward,Landmark,Layers3,MapPin,Moon,Redo2,Route,SlidersHorizontal,Sun,TrainFront,Undo2,Wallet,X} from 'lucide-react';
import {QuickSearch,RenderControls,NetworkOverview} from '../CityControls';
import PitchControl from '../PitchControl';
import {editing} from '../camera';
import {distance,evaluateSegment,FORMATIONS,isLoop,METHODS,qianhaiTunnel,totals,curve,icAvailable,icSpacingError,isCurveBottleneck} from '../engine';
import {useStore} from '../store';
import {estimatedDailyAccounts,follow,send,useOperations,MACRO_RIDER_SCALE} from '../simulation/client';
import type {Blueprint,HistoryData,HistoryRecord,HistoryStation,Method,Formation,Point} from '../types';
import {lineKey,uniqueStations,type SpatialContext} from '../historyJourney/model';
import {createStationStories} from '../historyJourney/stationStory';
import {ALL_MANDATES,allMandatesCompleted,connectionProgress,currentMandate,finaleGrade,mandateMedals,MANDATE_GRADES,rateMandate,mandateTargets,nextMandateMonth,referenceRecords,monthNumber,type HistoricalMandate} from './mandates';
import {useReference} from './reference';
import {ERAS,bondRoom,creditLimit,debtInterestRate,bondRepayment,maxBondRepayment,infillMinLength,monthlyAccounts,quote,recordLine,snapshot,activePhasedProjects,activeEngineeringWorks,realignQuote,realignSegment,applyNetworkFares,type Campaign} from './model';
import {hasDraftContent,loadSlot,resumeConstruction,saveSlot,showNetwork,useCampaign} from './state';
import {AtlasDispatch,FareSettings,TodInvestment} from './AtlasDispatch';
import {computeCivicSatisfaction,civicRating} from './civic';
import {cityPulse,selectNetworkIncident,type NetworkIncident} from './pulses';
import {EngineeringAction,queueEngineeringWork} from './EngineeringAction';
import {defaultSchedule,lineSchedule,type Schedule,type FarePolicy,type Snapshot} from '../simulation/types';
import {corridorTitle,corridorDemand} from '../simulation/corridors';
import type {Corridor} from '../simulation/types';
import {journeyEstimate,lineStats} from './atlasStats';

type Drawer='archive'|'growth'|'report'|'save'|'network'|'advanced'|'finance'|null;
const safeFly=(point:Point,zoom=13.6)=>window.__SZ_MAP?.easeTo({center:point,zoom,pitch:38,duration:650});
const yuan=(n:number)=>'¥'+n.toLocaleString('zh-CN',{minimumFractionDigits:1,maximumFractionDigits:1})+' 亿';
const futureNames=/^(sz-line(15|17|19|22|25|27|29|32)-.*-?build|sz-line20-phase2-build|sz-line10-east-build)/;
const modes=['1998 白纸起步','2004 一期通车','2011 大运五线','2016 三期快线','2022 东部快线','2026 全网接管'];

function StartMenu({enter,open,onRestore}:{enter:(year:number,sandbox?:boolean)=>void;open:()=>void;onRestore:()=>void}){
 const [year,setYear]=useState(1998);
 return <main className="atlas-menu">
   <div className="atlas-menu-brand"><TrainFront size={22}/><span>深圳轨道图集</span></div>
   <h1>造一座地铁<span>深圳</span></h1>
   <h2>开启深圳轨道史诗</h2><div className="atlas-years">1998 — 2026+</div>
   <p>从深南大道的第一站起，在一座持续生长的城市里亲手铺轨、接续历史。</p>
   <div className="atlas-era-grid" role="group" aria-label="选择历史断面">
     {ERAS.map((era,i)=><button key={era.year} data-testid={'era-'+era.year} aria-pressed={year===era.year} onClick={()=>setYear(era.year)}>{modes[i]}</button>)}
   </div>
   <button className="atlas-primary atlas-start" data-testid="start-history" onClick={()=>enter(year)}>进入历史剧本 <ArrowRight size={18}/></button>
   <button className="atlas-sandbox" data-testid="start-sandbox" onClick={()=>enter(2026,true)}><Route size={19}/><span>自由沙盒</span><small>无限资金 · 纯享规划</small><ArrowRight size={17}/></button>
   <div className="atlas-menu-footer"><button onClick={open}><BookOpen size={16}/>1992—2026 历史档案</button>{localStorage.getItem('sz-save3-自动保存')&&<button onClick={onRestore}>继续上次建设</button>}</div>
 </main>;
}

function StoryBubble({lookup}:{lookup:ReturnType<typeof createStationStories>}){
 const {pinned,hover}=useReference(useShallow(({pinned,hover})=>({pinned,hover})));
 const tool=useStore(s=>s.tool);
 const station=tool==='build'?null:pinned||hover?.station;
 if(!station)return null;
 const s=lookup(station);
 return <aside className={'atlas-card atlas-story'+(pinned?' pinned':'')} data-testid="station-story"
   style={pinned?undefined:{left:Math.max(15,Math.min(innerWidth-328,hover!.x)),top:Math.max(155,hover!.y-38)}}>
   <header><span><MapPin size={15}/>{s.name}</span>{pinned&&<button aria-label="关闭站点史料" onClick={()=>useReference.setState({pinned:null})}><X size={14}/></button>}</header><p>{s.text}</p>
 </aside>;
}

function Clock({onNotice,incident,incidentLine,onIncident}:{onNotice:(message:string)=>void;incident?:NetworkIncident;incidentLine?:string;onIncident:()=>void}){
 const {year,month,infinite,next}=useCampaign(useShallow(g=>({year:g.game?.year,month:g.game?.month,infinite:g.game?.infinite,next:g.game?nextMandateMonth(g.game,ALL_MANDATES):undefined})));
 const speed=useOperations(o=>o.speed);
 const pulse=year!==undefined&&cityPulse(year*12+(month??0));
 return <div className="atlas-toolbar atlas-clock" data-atlas-chrome>
   <time data-testid="world-date">{year}.{String((month||0)+1).padStart(2,'0')}{year===2026&&month===9?'.01':''}</time>
   {[0,1,2,4].map(v=><button key={v} aria-pressed={speed===v} onClick={()=>useOperations.getState().set({speed:v})}>{v?v+'×':'暂停'}</button>)}
   {!infinite&&<button className="atlas-next" data-testid="fast-forward" disabled={next===undefined} onClick={()=>useCampaign.getState().fastForward()}><FastForward size={15}/>下一使命</button>}
   <div className="atlas-time-steps" role="group" aria-label="推进月份"><button onClick={()=>onNotice(useCampaign.getState().advanceTime(1))}>+1月</button><button onClick={()=>onNotice(useCampaign.getState().advanceTime(12))}>+1年</button></div>
   {incident&&<button className="atlas-incident-pill" data-testid="incident-pill" title={incident.label+' · '+incidentLine+' · 定位故障区间'}
    onClick={onIncident}><TriangleAlert size={13}/>{incident.kind==='signal'?'信号降级':'道岔阻滞'} · {incidentLine}</button>}
   {pulse&&<details className="atlas-pulse" key={pulse.label} data-testid="city-pulse">
    <summary title={pulse.description}>{pulse.label}</summary>
    <div className="atlas-card" data-atlas-chrome>{pulse.description}。重点站候车全月低于 900 人，可获 ¥{pulse.reward} 亿嘉奖。</div>
   </details>}
 </div>;
}
const lenses=[
 {value:'none',label:'关闭',legend:''},
 {value:'od',label:'痛点走廊 (OD)',legend:'橙色 · 轨道难以覆盖的通勤走廊　青色 · 已服务'},
 {value:'load',label:'满载热力',legend:'轨道载客率 · 青 < 50%　橙 50–85%　红 ≥ 85%'},
 {value:'iso30',label:'30分等时圈',legend:'蓝色 · 从起点出发，30 分钟内可达'},
] as const;
function setLens(value:typeof lenses[number]['value']){
 const ops=useOperations.getState();
 ops.set({layer:value,followMode:false});
 if(value==='iso30'){
  const center=window.__SZ_MAP?.getCenter();
  const point=ops.isoPoint||(center&&[center.lng,center.lat] as Point);
  if(point)send({type:'iso',point});
 }
}
function LensControl(){
 const layer=useOperations(o=>o.layer);
 const lens=lenses.find(mode=>mode.value===layer)||lenses[0];
 return <><label className="atlas-lens">客流透镜
  <select aria-label="客流透镜" title="按 L 切换客流透镜" value={lens.value}
   onChange={e=>setLens(e.target.value as typeof lens.value)}>
   {lenses.map(mode=><option key={mode.value} value={mode.value}>{mode.label}</option>)}
  </select>
 </label>{lens.legend&&<div className="atlas-lens-legend" data-testid="lens-legend" data-atlas-chrome>
  {lens.legend}{lens.value==='iso30'?' · 点击地图换起点':''}
 </div>}</>;
}
const signed=(n:number)=>(n>=0?'+':'')+n.toFixed(2)+' 亿';
function LiveMetrics({open,onCongestion,onProjects}:{open:()=>void;onProjects:()=>void;onCongestion:(id:string,point:Point)=>void}){
 const game=useCampaign(g=>g.game)!;
 const metrics=useOperations(useShallow(o=>{
  const s=o.snapshot;
  return {riders:(s?.dailyRail||0)*MACRO_RIDER_SCALE,share:s?.dailyGenerated?(s.dailyRail||0)*100/s.dailyGenerated:0,
   net:monthlyAccounts(game,s?.stationTraffic||{},estimatedDailyAccounts()).net,queues:s?.stationQueues};
 }));
 const projects=activePhasedProjects(game).length+activeEngineeringWorks(game).length;
 let bottleneck:{id:string;name:string;position:Point;people:number}|undefined;
 for(const line of game.network.lines)for(const station of line.stations){
  const people=metrics.queues?.[station.id]||0;
  if(people>=720&&people>(bottleneck?.people||0))bottleneck={...station,people};
 }
 return <div className="atlas-toolbar atlas-live" data-atlas-chrome>
   <button onClick={open}><Wallet size={15}/><span>{game.infinite?'无限资金':yuan(game.cash)}<small>月净收支 {signed(metrics.net)}</small></span></button>
   <div><TrainFront size={15}/><span>{(metrics.riders/10000).toFixed(2)} 万人次<small>今日轨道客流 · 轨道分担 {metrics.share.toFixed(1)}%</small></span></div>
   {!!projects&&<button className="atlas-project-pill" data-testid="active-projects-pill" onClick={onProjects}>🚧 在建 {projects} 项</button>}
   {bottleneck&&<button className="atlas-congestion" data-testid="peak-alert"
    onClick={()=>onCongestion(bottleneck!.id,bottleneck!.position)}><TriangleAlert size={15}/><span>高峰拥堵告警<small>{bottleneck.name} · {bottleneck.people.toLocaleString()} 人</small></span></button>}
 </div>;
}
function CivicSummary({game,snapshot}:{game:Campaign;snapshot:Snapshot|null}){
 const result=computeCivicSatisfaction(game,snapshot);
 const score=game.civicScore??result.score;
 const {rating,creditMultiplier}=civicRating(score);
 const display=(value:number|undefined)=>value===undefined?'待观测':value.toFixed(0)+'%';
 return <section className="atlas-civic" data-testid="civic-satisfaction" aria-label="市民满意度与授信">
  <div><b>市民满意度 {score} · {rating}</b><strong data-testid="civic-credit-multiplier">授信 ×{(game.civicScore===undefined?1:creditMultiplier).toFixed(2)}</strong></div>
  <small>增长极 {result.covered}/{result.total} · 准点 {display(result.punctuality)} · 留住客流 {display(result.retention)}</small>
  {game.civicScore===undefined&&<small>授信在首次运营结算后调整</small>}
 </section>;
}

function Finance({game}:{game:Campaign}){
 const [policy,setPolicy]=useState<FarePolicy>(()=>{
  const line=game.network.lines.find(line=>line.formation!=='IC');
  const {fareMode,fare,perKm,peakFareFactor=1,offPeakDiscount=1}=line?lineSchedule(line,game.schedules):defaultSchedule('');
  return {fareMode,fare,perKm,peakFareFactor,offPeakDiscount};
 });
 const [retainIntercity,setRetainIntercity]=useState(true);
 const sample=useOperations(o=>o.snapshot);
 const [applied,setApplied]=useState(false);
 const [repaymentNotice,setRepaymentNotice]=useState('');
 const values=useOperations(useShallow(o=>monthlyAccounts(game,o.snapshot?.stationTraffic||{},estimatedDailyAccounts())));
 const limit=creditLimit(game),room=bondRoom(game),bond=Math.min(100,Math.floor(room*100)/100);
 const maxRepayment=maxBondRepayment(game);
 const repaymentChoices=[
  {label:'偿还 ¥50 亿',amount:50},{label:'偿还 ¥100 亿',amount:100},{label:'最大清偿',amount:maxRepayment},
 ].map(choice=>({...choice,preview:bondRepayment(game,choice.amount)}));
 const maxSavings=repaymentChoices[2].preview?.monthlySavings??0;
 const rows=[['票款',values.fare],['牵引电费',values.energy],['车站车辆运维',values.maintenance],
  ['城建债月息',values.interest],['TOD 物业反哺',values.tod],['预计月净收支',values.net]] as const;
 return <><h3>{game.infinite?'无限资金':yuan(game.cash)}</h3>
  <CivicSummary game={game} snapshot={sample}/>
  {(!game.infinite||game.debt>0)&&<><p>城建债授信 · 已用 {yuan(game.debt)} / {yuan(limit)}</p>
   <progress aria-label="城建债授信已用" max={limit} value={game.debt}/>
   <p>剩余 {yuan(room)} · 当前年利率 {(debtInterestRate(game)*100).toFixed(1)}%</p>
   {game.debt>0&&<section className="atlas-repayment" aria-label="提前偿还城建债">
    <div className="atlas-actions">{repaymentChoices.map(({label,amount,preview})=><button key={label}
     disabled={!preview} title={preview?'实还 ¥'+preview.pay.toFixed(2)+' 亿 · 预计月省 ¥'+preview.monthlySavings.toFixed(2)+' 亿':'可用现金不足'}
     onClick={()=>{
      useCampaign.getState().repayBond(amount);
      if(!useCampaign.getState().error&&preview)
       setRepaymentNotice('已偿还 ¥'+preview.pay.toFixed(2)+' 亿 · 月省 ¥'+preview.monthlySavings.toFixed(2)+' 亿');
     }}>{label}</button>)}</div>
    <small>最大清偿 {yuan(maxRepayment)} · 预计月省 ¥{maxSavings.toFixed(2)} 亿</small>
   </section>}
   {repaymentNotice&&<small role="status">{repaymentNotice}</small>}
   {!game.infinite&&<button disabled={bond<=0} onClick={()=>useCampaign.getState().bond(bond)}>发行城建债 · {yuan(bond)}</button>}
   {!game.infinite&&room<100&&<small>采用顺路高架降低造价，或开发 TOD 扩大授信。</small>}
  </>}
  <h3>全网统一票价</h3>
  <label className="atlas-fare-protection"><input type="checkbox" checked={retainIntercity}
   onChange={e=>{setRetainIntercity(e.target.checked);setApplied(false);}}/>保留 IC 城际专线独立票价</label>
  <FareSettings value={policy} allowIntercity={!retainIntercity} apply={patch=>{setPolicy({...policy,...patch});setApplied(false);}}/>
  <button disabled={!game.network.lines.some(line=>!retainIntercity||line.formation!=='IC')} onClick={()=>{
   useCampaign.getState().dispatch(c=>applyNetworkFares(c,policy,retainIntercity));
   setApplied(!useCampaign.getState().error);
  }}>应用到全部运营线路</button>
  {applied&&<small role="status">{retainIntercity?'已应用至地铁线路，IC 城际票价保留。':'已统一全网票价。'}</small>}
  <h3>预计月度经营收支</h3>
  {rows.map(([label,amount])=><p className="atlas-ledger" key={label} title={label==='票款'?'开班时结合已选轨道行程与实际登车票款估算，90 分钟后仅使用实收样本。':undefined}><span>{label}</span><b>{signed(amount)}</b></p>)}
  <h3>近期流水</h3>
  {game.entries.slice(-45).reverse().map((e,i)=><p className="atlas-ledger" key={i}><span>{e.label}</span><b>{signed(e.amount)}</b></p>)}
 </>;
}
function GradeBadge({grade}:{grade:number}){
 return <span className={'atlas-grade grade-'+grade}>{grade>0&&'★ '}{MANDATE_GRADES[grade]}</span>;
}
function MandateTimes({rating,ring=false}:{rating:ReturnType<typeof rateMandate>;ring?:boolean}){
 return <div className="atlas-mandate-times" title="实际运行用时 / 考核上限">
  {rating.minutes.map((time,i)=><span key={i}>{ring?'单圈':rating.minutes.length>1?'走廊 '+(i+1):'端到端'} {Number.isFinite(time)?time.toFixed(1)+' 分':'待通车'} / ≤ {rating.targets[i]} 分</span>)}
 </div>;
}

function DraftComparison({a,b}:{a:Blueprint;b:Blueprint}){
 const plans=useMemo(()=>[a,b].map(draft=>{
  const lines=draft.lines.filter(line=>line.stations.length>=2);
  const {stations,meters,people}=lineStats(lines),cost=quote(draft);
  return {stations,meters,people,cost:cost.total,minutes:lines.reduce((sum,line)=>sum+(journeyEstimate(line)?.rail||0),0),
   underground:cost.portions.tunnel+cost.portions.cut,elevated:cost.portions.elevated};
 }),[a,b]);
 const km=(value:number)=>(value/1000).toFixed(1)+' km';
 const metrics=[
  {name:'总造价',values:plans.map(p=>p.cost),format:yuan,min:true},
  {name:'站数',values:plans.map(p=>p.stations),format:(n:number)=>n+' 站'},
  {name:'里程',values:plans.map(p=>p.meters),format:km,min:true},
  {name:'步行圈人口',values:plans.map(p=>p.people),format:(n:number)=>(n/10000).toFixed(1)+' 万'},
  {name:'端到端用时',values:plans.map(p=>p.minutes),format:(n:number)=>n+' 分',min:true,title:'多条线的端到端用时合计'},
  {name:'地下里程',values:plans.map(p=>p.underground),format:km,title:'盾构与明挖浅埋合计，加粗表示该敷设里程较多'},
  {name:'高架里程',values:plans.map(p=>p.elevated),format:km,title:'加粗表示该敷设里程较多'},
 ];
 return <section className="atlas-card atlas-compare" data-atlas-chrome aria-label="走线方案比选">
  <table className="atlas-table"><thead><tr><th scope="col">走线比选</th><th scope="col">方案 A</th><th scope="col">方案 B</th></tr></thead>
  <tbody>{metrics.map(({name,values,format,min,title})=><tr key={name} title={title}>
   <th scope="row">{name}</th>
   {values.map((value,i)=>{
    const text=format(value),other=values[1-i],better=text!==format(other)&&(min?value<other:value>other);
    return <td key={i}>{better?<strong>{text}</strong>:text}</td>;
   })}
  </tr>)}</tbody></table>
 </section>;
}

function BuildRibbon({openLine,onNotice,loadReference}:{loadReference?:()=>void;openLine:()=>void;onNotice:(message:string)=>void}){
 const s=useStore(useShallow(s=>({tool:s.tool,active:s.activeLine,bp:s.blueprint,method:s.buildMethod,color:s.color,formation:s.formation,notice:s.notice})));
 const {cash,infinite,year,opening,active,drafts}=useCampaign(useShallow(g=>({
  cash:g.game?.cash||0,infinite:g.game?.infinite,opening:g.opening,
  active:g.game?.active,drafts:g.game?.drafts,year:g.game?.year??1998,
 })));
 const canChooseIc=icAvailable(year,infinite);
 const cost=useMemo(()=>s.tool==='build'?quote(s.bp):null,[s.bp,s.tool]);
 const line=s.bp.lines.find(l=>l.id===s.active);
 const portions=useMemo(()=>line?.segments.length?Object.entries(totals({...s.bp,lines:[line],passages:[],depots:[]}).portions)
  .filter((entry):entry is [Exclude<Method,'auto'>,number]=>entry[1]>0):[],[line,s.bp]);
 if(opening)return <div className="atlas-toolbar atlas-ribbon" data-atlas-chrome role="status"><i className="atlas-opening-dot"/>轨道点亮中 · 基础列车即将发车</div>;
 if(s.tool==='depot')return <section className="atlas-toolbar atlas-ribbon" data-atlas-chrome aria-label="车辆段圈地">
  <span role="status">{/^(圈地|请圈画|车辆段需要)/.test(s.notice)?s.notice:'左键圈地 · Enter 闭合 · 首末站 600 米内自动接轨'}</span>
  <button className="atlas-primary" onClick={()=>useStore.getState().finishDepot()}>闭合边界</button>
  <button aria-label="取消圈地" onClick={()=>useStore.getState().set({tool:'select',depotDraft:[],depotLine:null})}><X size={16}/></button>
 </section>;
 const a=drafts?.A,b=drafts?.B;
 const hasA=!!a&&hasDraftContent(a),hasB=!!b&&hasDraftContent(b);
 const branchControls=<div className="atlas-branch-controls">
  <div role="group" aria-label="走线方案">{(['A','B'] as const).map(branch=><button key={branch}
   aria-pressed={active===branch} onClick={()=>{if(active!==branch||!cost)useCampaign.getState().switchBranch(branch);}}>方案 {branch}</button>)}</div>
  <button disabled={!hasA||hasB} onClick={()=>{if(useCampaign.getState().copyAtoB())onNotice('方案 A 已复制到方案 B');}}>复制 A 为 B</button>
 </div>;
 if(!cost){
  if(!(hasA||hasB)||s.tool!=='select')return null;
  return <section className="atlas-toolbar atlas-ribbon" data-atlas-chrome aria-label="建线操作条">
   {branchControls}
   {active&&drafts?.[active].lines.length?<button className="atlas-primary" onClick={()=>resumeConstruction()}>返回修轨</button>:<span>本方案待落站</span>}
  </section>;
 }
 const n=line?.stations.length||0,ready=n>=2,gap=infinite?0:Math.max(0,cost.total-cash);
 const installment=cost.total/Math.max(1,cost.months),firstGap=infinite?0:Math.max(0,installment-cash);
 const closed=!!line&&isLoop(line);
 const crossBay=!!line&&n>=3&&!closed&&!line.extension&&qianhaiTunnel(line.stations[0].position,line.stations.at(-1)!.position);
 const compare=a?.lines.some(line=>line.stations.length>=2)&&b?.lines.some(line=>line.stations.length>=2);
 const discardOther=active==='A'?hasB:hasA;
 return <>
 {compare&&a&&b&&<DraftComparison a={a} b={b}/>}
 <section className="atlas-toolbar atlas-ribbon" data-atlas-chrome aria-label="建线操作条">
   {branchControls}
   {loadReference&&!n&&<button data-testid="load-reference-draft" onClick={loadReference}>载入参考走线</button>}
   {line&&<><input className="atlas-line-name" aria-label="线路名称" list="atlas-line-names" maxLength={24}
    value={line.name} disabled={!!line.extension} placeholder="线路名称" onChange={e=>{
     const name=e.target.value;useStore.getState().edit(bp=>{bp.lines.find(l=>l.id===line.id)!.name=name;});
    }} onBlur={e=>{if(!e.target.value.trim())useStore.getState().edit(bp=>{bp.lines.find(l=>l.id===line.id)!.name='新建线路';});}}/>
    <datalist id="atlas-line-names">{Array.from({length:32},(_,i)=><option key={i} value={(i+1)+'号线'}/>)}</datalist></>}
   <input type="color" aria-label="线路颜色" disabled={!!line?.extension} value={line?.color||s.color} onChange={e=>{
    const color=e.target.value;const st=useStore.getState();st.set({color});if(line)st.edit(bp=>{bp.lines.find(l=>l.id===line.id)!.color=color;});
   }}/>
   <select aria-label="车辆制式" value={line?.formation||s.formation} disabled={!!line?.extension} onChange={e=>{
     const formation=e.target.value as Formation,st=useStore.getState();
     if(formation==='IC'){
      if(!canChooseIc)return;
      const reason=line&&icSpacingError(line);
      if(reason){onNotice(reason);return;}
     }
     st.set({formation});
     if(line)st.edit(bp=>{const l=bp.lines.find(l=>l.id===line.id)!;l.formation=formation;for(const station of l.stations)station.platform=FORMATIONS[formation].platform;});
   }}><option value="4A">4节经济编组</option><option value="6B">6B 轻巧线</option><option value="6A">6A 标准干线</option><option value="8A">8A 120km/h 快线</option><option value="IC" disabled={!canChooseIc}>{canChooseIc?FORMATIONS.IC.label:'IC 160km/h 城际（2016 解锁）'}</option></select>
   <select aria-label="敷设偏好" title="用于后续新区间，点击地图上的草稿区间可单独切换" value={s.method}
    onChange={e=>useStore.getState().set({buildMethod:e.target.value as Method})}>
    <option value="auto">智能自动</option><option value="tunnel">地下盾构</option><option value="elevated">顺路高架</option>
   </select>
   {!!line?.segments.length&&<button title="将当前偏好套用至这条草稿线的陆上区间" onClick={()=>{
    const notice=useStore.getState().applyBuildMethod();if(notice)onNotice(notice);
   }}>套用全线</button>}
   {portions.length>1&&<span className="atlas-portions" data-testid="mixed-mileage" title="点击任一草稿区间可单独切换">
    {portions.map(([method,metres])=><span key={method}>{METHODS[method].label} {(metres/1000).toFixed(1)} km</span>)}
   </span>}
   {crossBay&&<button onClick={()=>{const st=useStore.getState();st.set({buildMethod:'tunnel'});st.addStation(line!.stations[0].position);}}>盾构合龙</button>}
   {ready?<div className="atlas-build-payments" tabIndex={-1}>
    <button className="atlas-list-button" data-testid="phased-build" disabled={firstGap>0} onClick={()=>{
     if(active)onNotice(useCampaign.getState().startProject(active));
    }}>分期动工 · 月付 ¥{installment.toFixed(1)}亿 × {cost.months}月</button>
    <button className={'atlas-primary'+(discardOther?' atlas-open-with-alternative':'')} data-testid="open-line" disabled={gap>0} onClick={openLine}>
    <span>✓ 抢工立通 · {closed?'内外环 · ':''}{cost.stations===0?0:n-(line?.extension?1:0)} 站 · {yuan(cost.total)}</span>
    {discardOther&&<small>（另一方案将放弃）</small>}
   </button></div>:<span>{n===0?'左键短按放置起点站':'继续落站，右键短按撤回'}</span>}
   {ready&&gap>0&&<button onClick={()=>useCampaign.getState().fundOpening(firstGap>0)}>
    发债补足{firstGap>0?'首期':'全款'} {yuan(firstGap>0?firstGap:gap)}
   </button>}
   <button aria-label="取消建线" onClick={()=>{useStore.getState().cancelBuild();showNetwork();}}><X size={16}/></button>
 </section>
 </>;
}

function FinaleCard({game,onContinue,onMenu}:{game:Campaign;onContinue:()=>void;onMenu:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null);
 const [sample]=useState(()=>useOperations.getState().snapshot);
 const [result]=useState(()=>{
  const {stations,meters}=lineStats(game.network.lines);
  const medals=mandateMedals(game.mandates!);
  const net=monthlyAccounts(game,sample?.stationTraffic||{},estimatedDailyAccounts()).net;
  return {lines:game.network.lines.length,stations,meters,medals,net,grade:finaleGrade(medals.gold,net),
   share:sample?.dailyGenerated?(sample.dailyRail||0)*100/sample.dailyGenerated:0,debt:game.debt/creditLimit(game)*100};
 });
 useEffect(()=>{const element=dialog.current!;element.showModal();return()=>element.close();},[]);
 return <dialog ref={dialog} className="atlas-card atlas-finale" data-atlas-chrome aria-labelledby="finale-heading"
  onCancel={onContinue} onKeyDown={e=>e.stopPropagation()}>
  <header><h2 id="finale-heading">总规划师总评</h2><b>{result.grade}</b></header>
  <dl>
   <div><dt>线路数</dt><dd>{result.lines} 条</dd></div>
   <div><dt>站数</dt><dd>{result.stations} 站</dd></div>
   <div><dt>总里程</dt><dd>{(result.meters/1000).toFixed(1)} km</dd></div>
   <div><dt>今日轨道分担率</dt><dd>{result.share.toFixed(1)}%</dd></div>
   <div><dt>预计月净收支</dt><dd>{signed(result.net)}</dd></div>
   <div><dt>城建债占授信比</dt><dd>{result.debt.toFixed(1)}%</dd></div>
  </dl>
  <CivicSummary game={game} snapshot={sample}/>
  <div className="atlas-finale-medals" aria-label="已获星级">
   <span className="atlas-grade grade-1">铜星 {result.medals.bronze}</span>
   <span className="atlas-grade grade-2">银星 {result.medals.silver}</span>
   <span className="atlas-grade grade-3">金星 {result.medals.gold}</span>
  </div>
  <div className="atlas-actions">
   <button className="atlas-primary" autoFocus onClick={onContinue}>继续自由扩建</button>
   <button onClick={onMenu}>返回主菜单</button>
  </div>
 </dialog>;
}

function OdCorridors({corridors,locate,build}:{corridors:Corridor[];locate:(corridor:Corridor)=>void;build:(corridor:Corridor)=>void}){
 return <aside className="atlas-card atlas-od-panel" data-testid="od-corridor-panel" data-atlas-chrome aria-label="未覆盖痛点走廊" title="橙色 · 轨道难以覆盖的通勤走廊　青色 · 已服务">
  <b>未覆盖痛点走廊</b>
  {corridors.length?corridors.map((corridor,i)=><div key={corridorTitle(corridor)}>
   <button className="atlas-od-locate" onClick={()=>locate(corridor)}>
    <span>{corridorTitle(corridor)}</span><small>{corridorDemand(corridor)} ↗</small>
   </button>
   <button className="atlas-list-button" data-testid={'build-corridor-'+i} onClick={()=>build(corridor)}>修轨</button>
  </div>):<small>暂无未覆盖的具名走廊</small>}
 </aside>;
}

export default function Atlas({history,spatial}:{history:HistoryData;spatial:SpatialContext}){
 const g=useCampaign(useShallow(g=>({menu:g.menu,game:g.game,error:g.error,opening:g.opening,finaleOpen:g.finaleOpen})));
 const s=useStore(useShallow(s=>({theme:s.theme,tool:s.tool,selection:s.selection,undo:s.past.length,redo:s.future.length,xray:s.xray})));
 const [drawer,setDrawer]=useState<Drawer>(null),[more,setMore]=useState(false),[fold,setFold]=useState(false),[reference,setReference]=useState(true);
 const [chosen,setChosen]=useState<HistoryRecord|null>(null),[filter,setFilter]=useState(''),[record,setRecord]=useState<HistoryRecord|null>(null),[eventId,setEventId]=useState('');
 const [station,setStation]=useState<HistoryStation|null>(null),[growthLine,setGrowthLine]=useState('1号线'),[compareYear,setCompareYear]=useState(2011);
 const [slot,setSlot]=useState('我的深圳'),[slotTick,setSlotTick]=useState(0),[notice,setNotice]=useState(''),[paper,setPaper]=useState<{lines:ReturnType<typeof lineStats>;reference:ReturnType<typeof lineStats>|null;journey:ReturnType<typeof journeyEstimate>;title:string;context:string}|null>(null);
 const timeout=useRef<ReturnType<typeof setTimeout>|undefined>(undefined),pending=useRef<typeof paper>(null);
 const lookup=useMemo(()=>createStationStories(history,spatial),[history,spatial]);
 const allStations=useMemo(()=>uniqueStations(history),[history]),future=useMemo(()=>history.records.filter(r=>futureNames.test(r.id)),[history]);
 const c=g.game,m=c?currentMandate(c):undefined;
 const mandateFunding=m&&<small>{m.deadline.replace('-','.')} 考核 · 专项 {yuan(m.grant)} · 奖金 {yuan(m.reward)}</small>;
 const lastCompleted=c?.mandates&&ALL_MANDATES.filter(order=>c.mandates!.completed[order.id]!==undefined).at(-1);
 const displayed=m||lastCompleted;
 const liveSnapshot=useOperations(o=>o.snapshot),layer=useOperations(o=>o.layer);
 const odCorridors=useMemo(()=>liveSnapshot?.corridors.filter(c=>!c.covered&&c.fromName&&c.toName).slice(0,4)||[],[liveSnapshot]);
 const showOd=layer==='od'&&s.tool!=='build'&&!drawer;
 const inactive=useMemo(()=>new Set(liveSnapshot?.lines.filter(l=>l.error||!l.slots).map(l=>l.id)),[liveSnapshot]);
 const rating=(order:HistoricalMandate)=>rateMandate(c!,history,order,liveSnapshot?.stationQueues,inactive);
 const displayedRating=displayed&&!showOd&&!paper&&!drawer&&!g.finaleOpen&&s.selection===null?rating(displayed):null;
 const refs=useMemo(()=>m?referenceRecords(history,m):[],[history,m]);
 const targets=useMemo(()=>m?mandateTargets(history,m):[],[history,m]);
 const progress=useMemo(()=>c&&m?connectionProgress(c.network,targets,c.mandates?.traffic):null,[c?.network,c?.mandates?.traffic,m,targets]);
 const selectedLine=c?.network.lines.find(l=>l.stations.some(st=>st.id===s.selection?.id)||l.segments.some(seg=>seg.id===s.selection?.id));
 const selectedStation=selectedLine?.stations.find(st=>st.id===s.selection?.id);
 const selectedSegment=s.selection?.kind==='segment'?selectedLine?.segments.find(seg=>seg.id===s.selection?.id):undefined;
 const curveUpgrade=useMemo(()=>selectedLine&&selectedSegment&&realignQuote(selectedLine,selectedSegment),[selectedLine,selectedSegment]);
 const incident=useMemo(()=>c?selectNetworkIncident(c.network,c.schedules,c.year*12+c.month):undefined,[c?.network,c?.schedules,c?.year,c?.month]);
 const incidentLine=incident&&c?.network.lines.find(line=>line.id===incident.lineId);
 const depot=c?.network.depots.find(d=>d.id===s.selection?.id);
 useEffect(()=>{useReference.setState({records:g.menu||!reference?[]:chosen?[chosen]:refs,hover:null,pinned:null});},[g.menu,reference,refs,chosen]);
 useEffect(()=>{if(!g.opening&&pending.current){setPaper(pending.current);pending.current=null;clearTimeout(timeout.current);timeout.current=setTimeout(()=>setPaper(null),6000);}},[g.opening]);
 useEffect(()=>{if(!notice)return;const id=setTimeout(()=>setNotice(''),5000);return()=>clearTimeout(id);},[notice]);
 useEffect(()=>{
  const announce=(event:Event)=>setNotice((event as CustomEvent<string>).detail);
  window.addEventListener('sz-build-notice',announce);
  return ()=>window.removeEventListener('sz-build-notice',announce);
 },[]);
 const navigate=(value:Drawer)=>{setMore(false);setDrawer(value);setFilter('');setRecord(null);setStation(null);setEventId('');};
 const focusSegment=(lineId:string,segmentId:string)=>{
  const line=c?.network.lines.find(item=>item.id===lineId),segment=line?.segments.find(item=>item.id===segmentId);
  if(!line||!segment)return;
  const points=curve(line,segment).points,point=points[Math.floor(points.length/2)];
  navigate(null);showNetwork();useOperations.getState().set({followMode:false,cameraFollow:false});
  useStore.getState().set({tool:'select',xray:false,selection:{kind:'segment',id:segmentId,point}});safeFly(point,15);
 };
 const returnToMenu=()=>{saveSlot('自动保存');useCampaign.getState().set({menu:true,finaleOpen:false});navigate(null);};
 const enter=(year:number,sandbox=false,asOf?:string)=>{navigate(null);setPaper(null);pending.current=null;setChosen(null);setReference(true);useCampaign.getState().start(history,year,sandbox,asOf);};
 const build=(order?:HistoricalMandate,example?:HistoryRecord)=>{
   if(g.opening)return;
   const st=useStore.getState(),r=example||order&&(chosen||refs[0]);
   navigate(null);
   const live=useCampaign.getState();
   const draft=live.game?.drafts[live.game.active];
   if(draft?.lines.some(line=>line.stations.length>0)&&resumeConstruction())return;
   if(order||r){if(example)setChosen(example);setReference(true);}
   if(st.tool==='build'&&st.activeLine){
     if(!order&&!r)return;
     st.cancelBuild();
   }
   st.set({formation:order?.formation||(r?recordLine(r).formation:'6A'),buildMethod:order?.method||'auto',color:r?.color||'#327d68',preferNewLine:!!r});
   st.newLine(r?lineKey(r):undefined);
 };
 const fitRoute=(points:Point[])=>{
   if(!points.length)return;
   const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
   window.__SZ_MAP?.fitBounds([[Math.min(...xs),Math.min(...ys)],[Math.max(...xs),Math.max(...ys)]],
    {maxZoom:15.5,pitch:38,bearing:0,padding:{left:84,right:84,top:106,bottom:156},duration:650});
 };
 const locateCorridor=(corridor:Corridor)=>fitRoute([corridor.from,corridor.to]);
 const buildCorridor=(corridor:Corridor)=>{
   if(useCampaign.getState().opening)return;
   build();
   useStore.getState().set({preferNewLine:true});
   locateCorridor(corridor);
   window.dispatchEvent(new CustomEvent('sz-guide-targets',{detail:{
    points:[corridor.from,corridor.to],names:[corridor.fromName,corridor.toName],
   }}));
 };
 useEffect(()=>{
  if(s.tool!=='build'||g.menu)window.dispatchEvent(new CustomEvent('sz-guide-targets',{detail:[]}));
 },[s.tool,g.menu]);
 const toggleXRay=()=>{
   const current=useStore.getState();
   if(current.xray&&resumeConstruction())return;
   current.set({xray:!current.xray,tool:'select',selection:null,passageStart:null});
   useOperations.getState().set({layer:'none',followMode:false});
 };
 const focus=(records=refs)=>{
   const pts=records.flatMap(r=>r.stations.map(st=>st.position));
   const map=window.__SZ_MAP;if(!pts.length||!map)return;
   setReference(true);
   const xs=pts.map(p=>p[0]),ys=pts.map(p=>p[1]);
   map.fitBounds([[Math.min(...xs),Math.min(...ys)],[Math.max(...xs),Math.max(...ys)]],{maxZoom:14.1,pitch:38,bearing:-13,padding:{top:122,left:100,bottom:190,right:340},duration:750});
 };
 const loadReference=(r:HistoryRecord)=>{
   if(!useCampaign.getState().loadReferenceDraft(r))return;
   navigate(null);setChosen(r);focus([r]);
 };
 const openLine=()=>{
   const st=useStore.getState(),game=useCampaign.getState();if(!game.game||game.opening||st.tool!=='build')return;
   const lines=st.blueprint.lines.filter(l=>l.stations.length>=2);
   if(!lines.length)return;
   const preview=chosen||refs.find(r=>lineKey(r)===lines[0].name)||refs[0];
   const candidate={lines:lineStats(lines),reference:preview?lineStats([recordLine(preview)]):null,journey:journeyEstimate(lines[0]),title:lines[0].name,context:preview?.opening||''};
   game.adopt(game.game.active);
   if(useCampaign.getState().opening)pending.current=candidate;
 };
 useEffect(()=>{
   const start=()=>{const game=useCampaign.getState();if(game.game&&!game.planning)game.switchBranch(game.game.active);};
   const key=(e:KeyboardEvent)=>{
     if(editing(e.target)||g.menu||g.finaleOpen)return;
     if(e.key==='Escape'){
       if(drawer){navigate(null);return;}
       const st=useStore.getState();
       if((st.xray||st.tool==='depot'||st.tool==='depot-connect')&&resumeConstruction())return;
       st.set({tool:'select',selection:null,xray:false,passageStart:null,depotDraft:[],depotLine:null});
       useReference.setState({pinned:null});
       useOperations.getState().set({layer:'none',followMode:false});
       return;
     }
     if(drawer||e.repeat)return;
     if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();e.shiftKey?useStore.getState().redo():useStore.getState().undo();return;}
     if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='y'){e.preventDefault();useStore.getState().redo();return;}
     if(e.ctrlKey||e.metaKey||e.altKey)return;
     if(e.key.toLowerCase()==='b'){e.preventDefault();build();}
     if(e.key.toLowerCase()==='x')toggleXRay();
     if(e.key.toLowerCase()==='l'){
      e.preventDefault();
      const index=lenses.findIndex(mode=>mode.value===useOperations.getState().layer);
      setLens(lenses[(index+1)%lenses.length].value);
     }
     if(e.key==='Enter'&&!(e.target instanceof HTMLButtonElement)){if(useStore.getState().tool==='depot')useStore.getState().finishDepot();else openLine();}
   };
   window.addEventListener('sz-plan-before-build',start);window.addEventListener('keydown',key);
   return()=>{window.removeEventListener('sz-plan-before-build',start);window.removeEventListener('keydown',key);};
 });
 const toggleTheme=()=>{const theme=s.theme==='dark'?'light':'dark';useStore.getState().set({theme});localStorage.setItem('sz-atlas-theme',theme);};
 const selectRecord=(r:HistoryRecord,st?:HistoryStation)=>{setRecord(r);setStation(st||null);};
 const showOnMap=(r:HistoryRecord)=>{setChosen(r);setReference(true);setDrawer(null);focus([r]);};
 const restore=(id:string)=>{try{loadSlot(id);navigate(null);}catch(e){setNotice((e as Error).message);}};
 const report=useMemo(()=>drawer==='report'?{real:lineStats(snapshot(history,compareYear).lines),live:lineStats(c?.network.lines||[])}:null,[drawer,compareYear,history,c?.network]);
 const timeline=drawer==='archive'?history.events.filter(e=>!filter||[e.date,e.title,e.opening].some(x=>x.includes(filter))):[];
 const archiveRecords=drawer==='archive'?history.records.filter(r=>!filter||[r.name,r.title,r.date].some(x=>x.includes(filter))):[];
 const saved=useMemo(()=>Object.keys(localStorage).filter(k=>k.startsWith('sz-save3-')&&!k.endsWith('-backup')).map(k=>k.slice(9)),[drawer,slotTick]);
 const file=useRef<HTMLInputElement>(null);
 const reportTable=(a:ReturnType<typeof lineStats>,b:ReturnType<typeof lineStats>,left='你的线网',right='史实线网')=><table className="atlas-table"><thead><tr><th>指标</th><th>{left}</th><th>{right}</th></tr></thead><tbody>
   <tr><th>站数</th><td>{a.stations}</td><td>{b.stations}</td></tr><tr><th>里程</th><td>{(a.meters/1000).toFixed(1)} km</td><td>{(b.meters/1000).toFixed(1)} km</td></tr>
   <tr><th>步行圈人口</th><td>{(a.people/1e4).toFixed(1)} 万</td><td>{(b.people/1e4).toFixed(1)} 万</td></tr>
   <tr><th>运行用时</th><td>{a.minutes.toFixed(1)} 分</td><td>{b.minutes.toFixed(1)} 分</td></tr>
 </tbody></table>;
 const sectionCard=selectedSegment&&selectedLine&&(()=>{
  const section=evaluateSegment(selectedLine,selectedSegment);
  const from=selectedLine.stations.find(st=>st.id===selectedSegment.from),to=selectedLine.stations.find(st=>st.id===selectedSegment.to);
  return <section className="dispatch-section" data-testid="segment-card">
   <h2>{from?.name} ↔ {to?.name}</h2>
   <small>{(section.length/1000).toFixed(2)} km · {METHODS[section.method].label} · {section.speed} km/h</small>
   <small className={isCurveBottleneck(selectedLine,selectedSegment)?'atlas-curve-alert':undefined}>
    R {Math.round(section.radius).toLocaleString('zh-CN')} m · {isCurveBottleneck(selectedLine,selectedSegment)?'急弯限速':selectedSegment.easement?'已扩径':'设计速度达标'}
   </small>
   {curveUpgrade&&<EngineeringAction label={'扩径提速至 '+curveUpgrade.newSpeed+' km/h · ¥'+curveUpgrade.cost.toFixed(2)+' 亿'}
    kind="realign" cost={curveUpgrade.cost} testId="realign-segment" disabled={!!g.opening}
    onSelect={mode=>queueEngineeringWork(city=>realignSegment(city,selectedLine.id,selectedSegment.id,mode),setNotice)}/>}
   {section.length>=infillMinLength(selectedLine)&&<EngineeringAction label="在此区间增设新站" kind="infill"
    testId="infill-segment" disabled={!!g.opening} onSelect={mode=>{
     const point=s.selection?.kind==='segment'?s.selection.point:undefined;
     const message=useCampaign.getState().infill(selectedSegment.id,point,mode);
     if(useCampaign.getState().error)return false;
     setNotice(message);return true;
    }}/>}
   {s.xray?<small>拖动青色区间控制点可调整曲线。</small>:
    <button onClick={()=>useStore.getState().set({xray:true})}>地下 X-Ray 精修</button>}
  </section>;
 })();
 const drawers={archive:'1992—2026 历史档案',growth:'单线生长履历',report:'阶段对比白皮书',save:'存档中心',network:'我的线网与调车',advanced:'进阶精修',finance:'城市资金账本'};
 return <>
 {g.menu?<StartMenu enter={enter} open={()=>navigate('archive')} onRestore={()=>restore('自动保存')}/>:c&&<>
   <div className="atlas-top"><Clock onNotice={setNotice} incident={incident} incidentLine={incidentLine?.name} onIncident={()=>{
     if(incident)focusSegment(incident.lineId,incident.segmentId);
   }}/><LiveMetrics open={()=>navigate('finance')} onProjects={()=>navigate('network')} onCongestion={(id,point)=>{
    navigate(null);showNetwork();useStore.getState().set({selection:{kind:'station',id}});safeFly(point,14.5);
   }}/><div className="atlas-toolbar atlas-tools" data-atlas-chrome>
    <QuickSearch/><button aria-label={s.theme==='light'?'切换夜景':'切换日景'} data-testid="theme" onClick={toggleTheme}>{s.theme==='light'?<Moon size={17}/>:<Sun size={17}/>}</button>
    <LensControl/><RenderControls/><button aria-label="打开收纳" aria-expanded={more} onClick={()=>setMore(!more)}><Layers3 size={18}/></button>
   </div></div>
   {more&&<div className="atlas-card atlas-more">{(['archive','growth','report','save'] as const).map(k=><button key={k} onClick={()=>navigate(k)}>{drawers[k]}<ArrowRight size={15}/></button>)}<button onClick={returnToMenu}>返回主菜单</button></div>}
   {g.finaleOpen&&c.mandates&&<FinaleCard game={c} onContinue={()=>useCampaign.getState().set({finaleOpen:false})} onMenu={returnToMenu}/>}
   {showOd&&<OdCorridors corridors={odCorridors} locate={locateCorridor} build={buildCorridor}/>}
   {displayed&&displayedRating&&!selectedLine&&!depot&&<aside className={'atlas-card atlas-mandate'+(s.tool==='build'?' atlas-mandate-building':'')} data-atlas-chrome data-testid="mandate-card">
    <header><span><Landmark size={15}/>历史使命</span><GradeBadge grade={displayedRating.grade}/><button aria-label={fold?'展开使命':'折叠使命'} onClick={()=>setFold(!fold)}>{fold?'+':'−'}</button></header>
    <h2>{displayed.title}</h2>{!fold&&<>
    {s.tool!=='build'&&<MandateTimes rating={displayedRating} ring={displayed.id==='next'}/>}
    {m&&progress?<>{s.tool!=='build'&&<p>{m.background}</p>}
    <details className="atlas-targets"><summary>查看目标站区</summary>{m.targets.map(group=><p key={group.join('|')}>{group.join(' → ')}</p>)}
     {s.tool==='build'&&mandateFunding}
    </details>
    <div className="atlas-progress"><span>目标站区 {progress.connected}/{progress.required}</span><span>乘车 {Math.min(m.riders,progress.riders)}/{m.riders}</span></div>
    {s.tool!=='build'&&<progress aria-label="目标站区连通" value={progress.connected} max={progress.required}/>}
    {s.tool!=='build'&&mandateFunding}
    {displayedRating.onTarget&&!displayedRating.paid&&<button onClick={()=>navigate('network')}>仍有出闸换乘 ↗</button>}
    <div className="atlas-actions"><button onClick={()=>{setChosen(null);focus();}}>定位走廊</button>
    {s.tool!=='build'&&(chosen||refs[0])&&<button data-testid="load-reference-draft" onClick={()=>loadReference(chosen||refs[0])}>载入参考走线</button>}{s.tool!=='build'&&<button className="atlas-primary" data-testid="mandate-build" onClick={()=>build(m)}>动工修筑</button>}</div>
    {refs.length>1&&<select aria-label="切换使命参考线路" value={chosen?.id||''} onChange={e=>{const r=refs.find(r=>r.id===e.target.value)||null;setChosen(r);setReference(true);if(r)focus([r]);}}><option value="">全部使命走廊</option>{refs.map(r=><option value={r.id} key={r.id}>{r.name}</option>)}</select>}
    {lastCompleted&&s.tool!=='build'&&<div className="atlas-last-mandate"><small>{lastCompleted.title}</small><GradeBadge grade={rating(lastCompleted).grade}/></div>}
    </>:<button className="atlas-list-button" onClick={()=>navigate('report')}>查看使命履历</button>}</>}
   </aside>}
    {selectedLine&&!drawer&&<AtlasDispatch key={selectedStation?.id||selectedSegment?.id||selectedLine.id}
     line={selectedLine} station={selectedStation} section={sectionCard} incident={incident?.segmentId===selectedSegment?.id?incident:undefined} onNotice={setNotice} onClose={()=>useStore.getState().set({selection:null})}/> }
   {depot&&!drawer&&<aside className="atlas-card atlas-dispatch" data-atlas-chrome><header><b>{depot.name}</b><button onClick={()=>useStore.getState().set({selection:null})}>关闭</button></header><button onClick={()=>useStore.getState().set({tool:'depot-connect'})}>连接正线</button>
    {depot.connection?<TodInvestment id={depot.id} tiers={['depot']}/>:<small>接入运营正线后可开发车辆段上盖。</small>}
   </aside>}
   {paper&&<aside className="atlas-card atlas-paper" data-atlas-chrome data-testid="opening-report"><header><span>通车史实印证简报</span><button aria-label="收起通车简报" onClick={()=>setPaper(null)}><X size={16}/></button></header><h2>{paper.title}</h2>
     {paper.reference?reportTable(paper.lines,paper.reference,'亲手建成','当年方案'):<p>{paper.lines.stations} 站 · {(paper.lines.meters/1000).toFixed(1)} km</p>}
     {paper.journey&&<p>从{paper.journey.from}到{paper.journey.to}，通勤估算 {paper.journey.ground} → {paper.journey.rail} 分钟。</p>}{paper.context&&<footer>{paper.context.slice(0,75)}</footer>}</aside>}
   <StoryBubble lookup={lookup}/>
   <BuildRibbon loadReference={chosen||refs[0]?()=>loadReference(chosen||refs[0]):undefined} openLine={openLine} onNotice={setNotice}/>
   <nav className="atlas-toolbar atlas-dock" data-atlas-chrome aria-label="地图工具">
    <button className="atlas-build" aria-pressed={s.tool==='build'} data-testid="new-line" onClick={()=>build()}><Route size={18}/>亲手修地铁 <kbd>B</kbd></button>
    <button onClick={()=>navigate('network')}><TrainFront size={17}/>我的线网与调车</button>
    <button aria-pressed={reference} onClick={()=>{if(!refs.length&&!chosen){navigate('archive');return;}setReference(!reference);}}><Compass size={17}/>史实参考镜</button>
    <button onClick={()=>navigate('advanced')}><SlidersHorizontal size={17}/>进阶精修</button>
    <button aria-label="撤销" disabled={!s.undo} onClick={()=>useStore.getState().undo()}><Undo2 size={17}/></button>
    <button aria-label="重做" disabled={!s.redo} onClick={()=>useStore.getState().redo()}><Redo2 size={17}/></button>
   </nav>
   <PitchControl/>
   <div className="atlas-attribution">© OpenStreetMap contributors</div>
 </>}
 {(notice||g.error)&&<div className="atlas-card atlas-toast" role="status">{g.error||notice}</div>}
 {drawer&&<aside className={'atlas-card atlas-drawer'+(drawer==='finance'?' atlas-finance-drawer':drawer==='network'?' atlas-network-drawer':'')} data-atlas-chrome={drawer==='finance'||drawer==='network'?true:undefined} role="dialog" aria-label={drawers[drawer]}><header><h2>{drawers[drawer]}</h2><button aria-label="关闭抽屉" onClick={()=>navigate(null)}><X size={20}/></button></header>
 <div className="atlas-drawer-content">
 {drawer==='archive'&&<>
   <input className="atlas-search" aria-label="查找历史档案" placeholder="查年份、线路或站名" value={filter} onChange={e=>{setFilter(e.target.value);setRecord(null);setStation(null);setEventId('');}}/>
   {record?<><button onClick={()=>{setRecord(null);setStation(null);}}>← 返回档案</button><h3>{station?.name||record.title}</h3><time>{record.date} · {record.name}</time>
   <p>{station?lookup(station).text:record.opening}</p><p>{!station&&record.outcome}</p>
   <small>{record.sourceTitle}</small><div className="atlas-actions"><button onClick={()=>showOnMap(record)}>地图查阅</button>{+record.date.slice(0,4)>=1998&&<button onClick={()=>{saveSlot('自动保存');enter(+record.date.slice(0,4),false,record.date);}}>接管该年代</button>}{!g.menu&&<button className="atlas-primary" data-testid="load-reference-draft" onClick={()=>loadReference(record)}>载入参考走线</button>}</div>
   <div className="atlas-tags">{record.stations.map(st=><button key={st.id} onClick={()=>{setStation(st);safeFly(st.position,14.8);}}>{st.name}</button>)}</div>
   {station&&history.clips.some(clip=>clip.name===station.name)&&<button onClick={()=>{const clip=history.clips.find(clip=>clip.name===station.name);if(clip)void new Audio('./'+clip.path).play().catch(()=>{});}}>播放本站报站</button>}</>:
   <>
   <h3>从历史断面接管</h3><div className="atlas-tags">{ERAS.map(era=><button key={era.year} onClick={()=>enter(era.year)}>{era.year}</button>)}</div>
   {future.length>0&&!filter&&<><h3>五期建设参考</h3><div className="atlas-tags">{future.map(r=><button key={r.id} onClick={()=>selectRecord(r)}>{r.name}</button>)}</div></>}
   <h3>{filter?'匹配站点':'历史时间轴'}</h3>
   {filter&&<div className="atlas-tags">{allStations.filter(st=>st.name.includes(filter)).slice(0,70).map(st=><button key={st.id} onClick={()=>{const r=history.records.find(r=>r.stations.some(p=>p.id===st.id));if(r)selectRecord(r,st);}}>{st.name}</button>)}</div>}
   {!filter&&timeline.map(e=><div className="atlas-archive-event" key={e.id}><button onClick={()=>setEventId(eventId===e.id?'':e.id)}><time>{e.date}</time><b>{e.title}</b></button>{eventId===e.id&&<><p>{e.opening}</p>{+e.date.slice(0,4)>=1998&&<button onClick={()=>{saveSlot('自动保存');enter(+e.date.slice(0,4),false,e.date);}}>接管该年代</button>}<div className="atlas-tags">{history.records.filter(r=>r.eventId===e.id).map(r=><button key={r.id} onClick={()=>selectRecord(r)}>{r.name}</button>)}</div></>}</div>)}
   <h3>{history.records.length} 条分期档案 · {allStations.length} 个站点与站区</h3>
   {archiveRecords.map(r=><button className="atlas-archive-row" key={r.id} onClick={()=>selectRecord(r)}><time>{r.date}</time><span>{r.name} · {r.title}</span></button>)}
   </>}
 </>}
 {drawer==='growth'&&<><label className="atlas-field">选择线路<select value={growthLine} onChange={e=>setGrowthLine(e.target.value)}>{[...new Set(history.records.map(lineKey))].map(n=><option key={n}>{n}</option>)}</select></label>
  {history.records.filter(r=>lineKey(r)===growthLine).map(r=><article className="atlas-growth" key={r.id}><time>{r.date}</time><h3>{r.name}</h3><p>{r.opening}</p><button onClick={()=>showOnMap(r)}>在地图查阅 <MapPin size={14}/></button></article>)}</>}
 {drawer==='report'&&report&&<>
  {allMandatesCompleted(c?.mandates)&&<button className="atlas-list-button" onClick={()=>{navigate(null);useCampaign.getState().set({finaleOpen:true});}}>查看总规划师总评</button>}
  <label className="atlas-field">史实断面<select value={compareYear} onChange={e=>setCompareYear(+e.target.value)}>{ERAS.map(e=><option key={e.year} value={e.year}>{e.year} · {e.title}</option>)}</select></label>
  {reportTable(report.live,report.real)}<p>步行圈按站区 650 米内的建筑体量估算。运行用时为各线端到端及环线单圈用时合计。</p>
  <h3>使命履历</h3><small>当前运行用时 / 考核上限 · 银星和金星各追加 50% 奖金</small>
  {c?.mandates&&ALL_MANDATES.map(order=>{
   if(c.mandates!.granted[order.id]===undefined)return <div className="atlas-mandate-record" key={order.id}><div><b>{order.title}</b><small>{order.date} 开启</small></div></div>;
   const result=rating(order),awarded=c!.mandates?.awarded?.[order.id];
   return <div className="atlas-mandate-record" key={order.id}><div><b>{order.title}</b><GradeBadge grade={result.grade}/></div>
    <MandateTimes rating={result} ring={order.id==='next'}/>
    {result.onTarget&&!result.paid&&<button onClick={()=>navigate('network')}>仍有出闸换乘 ↗</button>}{result.onTarget&&!result.clear&&<small>关联站候车达 750 人</small>}
    {awarded&&awarded>result.grade&&<small>已结算至{MANDATE_GRADES[awarded]}</small>}
   </div>;
  })}</>}
 {drawer==='network'&&<NetworkOverview onResume={()=>navigate(null)} onWork={work=>focusSegment(work.lineId,work.segmentIds[0])} onProject={project=>{
  navigate(null);fitRoute([...project.blueprint.lines.flatMap(line=>line.stations.map(station=>station.position)),
   ...project.blueprint.depots.flatMap(depot=>depot.polygon),...project.blueprint.passages.flatMap(passage=>passage.points)]);
 }} onNotice={setNotice} onDispatch={station=>{
  navigate(null);showNetwork();useOperations.getState().set({layer:'none',followMode:false,cameraFollow:false});
  useStore.getState().set({selection:{kind:'station',id:station.id},tool:'select',xray:false});safeFly(station.position);
 }}/>}
 {drawer==='advanced'&&<>
   <button className="atlas-list-button" onClick={()=>{navigate(null);toggleXRay();}}>X-Ray 站厅与配线</button>
   <button className="atlas-list-button" onClick={()=>{navigate(null);showNetwork();useStore.getState().set({tool:'depot',depotDraft:[],depotLine:null});setNotice('点击圈定车辆段，Enter 闭合边界');}}>圈建车辆段</button>
   <button className="atlas-list-button" onClick={()=>{navigate(null);useOperations.getState().set({layer:'iso',followMode:false});setNotice('在地图点选起点，计算 15 / 30 / 45 分钟等时圈');}}>通勤等时圈</button>
   <button className="atlas-list-button" onClick={()=>{navigate(null);follow();setNotice('点击街区，跟随一位市民');}}>跟随一位市民</button>
   <button className="atlas-list-button" onClick={()=>{navigate(null);useOperations.getState().set({layer:'none',followMode:false});}}>清除分析图层</button>
 </>}
 {drawer==='finance'&&c&&<Finance game={c}/>}
 {drawer==='save'&&<><label className="atlas-field">存档名称<input value={slot} onChange={e=>setSlot(e.target.value)}/></label><div className="atlas-actions"><button disabled={!slot.trim()||!c} onClick={()=>{try{saveSlot(slot.trim());setSlotTick(v=>v+1);setNotice('已保存 '+slot.trim());}catch(e){setNotice(String(e));}}}>保存至此槽位</button><button onClick={()=>file.current?.click()}>导入 JSON</button><button disabled={!c} onClick={()=>{
   if(!c)return;const data=new Blob([JSON.stringify({...c,clockProgress:useCampaign.getState().clockProgress})],{type:'application/json'}),url=URL.createObjectURL(data),a=document.createElement('a');
   a.href=url;a.download=(slot.trim()||'深圳')+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 }}>导出 JSON</button></div>
 <input hidden ref={file} type="file" accept=".json" onChange={async e=>{try{const f=e.target.files?.[0];if(f){useCampaign.getState().restore(JSON.parse(await f.text()));navigate(null);}}catch(err){setNotice(String(err));}}}/>
 {saved.map(id=><button className="atlas-archive-row" key={id} onClick={()=>restore(id)}>{id}<span>读取</span></button>)}</>}
 </div></aside>}
 </>;
}
