import {useMemo} from 'react';
import {ArrowLeft,Layers3,Moon,PenLine,Sun,TrainFront,X} from 'lucide-react';
import type {HistoryData} from '../types';
import {estimateFuture,futureBlueprints,futureDraft,futureMetrics,futureNetwork,type FutureSave} from './future';
import {type SpatialContext} from './model';
import {useJourney} from './state';

type Journey=ReturnType<typeof useJourney.getState>;
export default function FutureStage({history,spatial,s,save,theme,toggleTheme,fps}:{history:HistoryData;spatial:SpatialContext;s:Journey;save:FutureSave;theme:string;toggleTheme:()=>void;fps:React.ReactNode}){
 const network=useMemo(()=>futureNetwork(history,save),[history,save]);
 const metrics=useMemo(()=>futureMetrics(network,spatial,save.inherited,save.retrofits),[network,spatial,save.inherited,save.retrofits]);
 const blueprints=useMemo(()=>futureBlueprints(history),[history]);
 const draft=s.futureDraft;
 const estimate=useMemo(()=>draft?estimateFuture(draft,network,spatial):null,[draft,network,spatial]);
 const used=new Set(save.lines.map(line=>line.id));
 const select=(id:string)=>{
  const blueprint=blueprints.find(b=>b.id===id);
  s.editFuture(blueprint?{...blueprint,editing:false,replace:null}:null);
 };
 return <>
  <header className="journey-top future-top">
   <div className="future-heading chapter-pill">
    <TrainFront size={22}/><div><h1>2026+ 未来深圳</h1>
    <p data-testid="future-network-stats">在网 <b>{network.length} 条线</b> · 覆盖全市 <b>{metrics.coverage.toFixed(1)}%</b> 人口 · 平均通勤 <b>{metrics.minutes.toFixed(1)} 分</b></p></div>
   </div>
   <div className="journey-tools">
    <output className="city-fund" data-testid="future-fund">机动金 <b>¥{save.fund.toFixed(1)} 亿</b></output>
    {fps}<button aria-label="切换日夜沙盘" onClick={toggleTheme}>{theme==='light'?<Moon size={18}/>:<Sun size={18}/>}</button>
    <button className="future-back" onClick={s.backToHistory} data-testid="back-to-history"><ArrowLeft size={16}/> 历史时间轴</button>
    <button aria-label="返回主菜单" onClick={()=>s.set({mode:'menu',drawing:false,futureDraft:null})}><Layers3 size={18}/></button>
   </div>
  </header>
  <div className="journey-coordinate"><span>{theme==='light'?'WARM CITY ATLAS':'NIGHT PULSE'}</span><small>SHENZHEN / 2026+</small></div>
  <section className="decision-stage future-stage" data-testid="future-stage" aria-label="未来续建">
   <div className="future-actions">
    <label><span>五期与远景蓝图选建</span><select aria-label="五期与远景蓝图选建" value={draft?.id==='free'?'':draft?.id??''} onChange={e=>select(e.target.value)}>
     <option value="">选择走廊预览</option>{blueprints.map(line=><option key={line.id} value={line.id} disabled={used.has(line.id)}>{line.label}{used.has(line.id)?' · 已通车':''}</option>)}
    </select></label>
    <button className="draw-corridor" onClick={()=>s.editFuture(futureDraft(network))} data-testid="future-free"><PenLine size={15}/> 自由新建未来线路</button>
   </div>
   {draft?<div className="future-work">
    {draft.id==='free'?<div className="future-fields"><label>线路名称 <input aria-label="新线名称" value={draft.key} maxLength={18} onChange={e=>s.editFuture({...draft,key:e.target.value})}/></label>
     <label>主题色 <input aria-label="新线颜色" type="color" value={draft.color} onChange={e=>s.editFuture({...draft,color:e.target.value})}/></label></div>
    :<strong>{draft.label}</strong>}
    <div className="future-edit">
     {draft.id!=='free'&&<button className="draw-corridor" aria-pressed={draft.editing} onClick={()=>s.editFuture({...draft,editing:!draft.editing,replace:null})}><PenLine size={13}/>{draft.editing?'完成微调':'手电筒微调'}</button>}
     {draft.editing&&draft.id!=='free'&&<select aria-label="微调车站" value={draft.replace??''} onChange={e=>s.editFuture({...draft,replace:e.target.value===''?null:+e.target.value})}>
      <option value="">末端加站</option>{draft.stations.map((st,i)=><option key={st.id} value={i}>移动 {st.name}</option>)}</select>}
     {draft.editing&&<small>750 m 探客流 · 点击地图落站{draft.id==='free'?' · 右键撤回':''}</small>}
    </div>
   </div>:<p className="future-notice" role="status">{s.futureNotice||'先在地图上预览蓝图，也可以自己落站。'}</p>}
   {draft&&<div className="future-build">
    <output>{estimate?<> {draft.stations.length+(draft.branches??[]).flat().length} 站 · {(estimate.length/1000).toFixed(1)} km<br/>投资 ¥{estimate.cost.toFixed(1)} 亿 · 覆盖奖励 ¥{estimate.incentive.toFixed(1)} 亿</>:<>已落 {draft.stations.length} 站 · 至少落两站</>}</output>
    <div><button className="journey-primary" disabled={!estimate} onClick={s.commissionFuture} data-testid="future-commission">投资铺轨并通车 <TrainFront size={16}/></button>
    <button className="future-cancel" aria-label="取消线路预览" onClick={()=>s.editFuture(null)}><X size={18}/></button></div>
    {s.futureError&&<span role="alert">{s.futureError}</span>}
   </div>}
  </section>
 </>;
}
