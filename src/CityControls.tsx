import {memo,useEffect,useMemo,useRef,useState} from 'react';
import {useShallow} from 'zustand/react/shallow';
import {Search,X} from 'lucide-react';
import {searchPlaces,type Place} from './places';
import {useStore} from './store';
import {resumeConstruction,useCampaign} from './campaign/state';
import {unpaidInterchangeGaps} from './interchanges';
import {stitchAllInterchangeGaps,stitchInterchangeGap,activePhasedProjects,activeEngineeringWorks,projectInstallment,type Project} from './campaign/model';
import {useOperations} from './simulation/client';
import {lineSchedule,type LineStats} from './simulation/types';
import {DIAGNOSTIC_QUEUE,rankLines,type LineOrder} from './simulation/diagnostics';
import {curve,isLoop} from './engine';
import type {EngineeringWork,Line,Station} from './types';
import {useRenderSettings} from './rendering';
export const LINE_COLORS=['#72efd0','#ffb96b','#9da9ff','#ff7b96','#70caff','#d3a5f7'];

export function TopCashControl({onClick}:{onClick:()=>void}){const cash=useCampaign(g=>g.game?.cash||0);return <button className="cash-control" aria-label="资金与收支账本" onClick={onClick}><small>可用资金</small><b>¥{cash.toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2})} 亿</b></button>;}

export const TopLiveMetrics=memo(function TopLiveMetrics(){const stats=useOperations(s=>s.snapshot?.stats),panel=useOperations(s=>s.panel);return <button className="rail-summary" aria-label="打开运力调度" onClick={()=>{useOperations.getState().set({panel:!panel});useCampaign.getState().set({panel:'none'});useStore.getState().set({selection:null});}}><span>轨道分担 <b>{stats?.share.toFixed(1)||'0.0'}%</b></span><small>在途 {((stats?.ride||0)+(stats?.walk||0)+(stats?.transfer||0)).toLocaleString()} 人 · 运力调度 ↗</small></button>;});

export function QuickSearch(){const [open,setOpen]=useState(false),[query,setQuery]=useState(''),[index,setIndex]=useState(0),input=useRef<HTMLInputElement>(null),trigger=useRef<HTMLButtonElement>(null),box=useRef<HTMLDivElement>(null);const network=useCampaign(s=>s.game?.network),blueprint=useStore(s=>s.blueprint),results=searchPlaces(query,[...(network?.lines||[]),...blueprint.lines].flatMap(l=>l.stations));
 const close=()=>{setOpen(false);trigger.current?.focus();};const choose=(place:Place)=>{window.__SZ_MAP?.easeTo({center:place.position,zoom:14,pitch:42,padding:{left:0,right:0,top:0,bottom:0},duration:850});useStore.getState().set({notice:'已定位 '+place.district+'·'+place.name});close();};
 useEffect(()=>{const fn=(e:KeyboardEvent)=>{const editing=(e.target as HTMLElement).closest('input,textarea,select,[contenteditable="true"]');if(((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k')||(!editing&&e.key==='/')){e.preventDefault();setOpen(true);}};const outside=(e:PointerEvent)=>{if(box.current&&!box.current.contains(e.target as Node))setOpen(false);};window.addEventListener('keydown',fn);window.addEventListener('pointerdown',outside);return()=>{window.removeEventListener('keydown',fn);window.removeEventListener('pointerdown',outside);};},[]);
 useEffect(()=>{if(open)input.current?.focus();},[open]);
 return <div className="quick-search" ref={box}><button ref={trigger} aria-label="搜地名 / 搜车站" aria-expanded={open} onClick={()=>setOpen(!open)}><Search size={15}/><span>搜地名 / 车站</span><kbd>/</kbd></button>{open&&<div className="search-popover glass"><div className="search-input"><Search size={16}/><input ref={input} role="combobox" aria-label="搜地名 / 搜车站" aria-expanded={open} aria-controls="place-results" aria-autocomplete="list" aria-activedescendant={results[index]?'place-result-'+index:undefined} placeholder="中文或拼音首字母，如 蛇口 / sk" value={query} onChange={e=>{setQuery(e.target.value);setIndex(0);}} onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close();}else if(e.key==='ArrowDown'){e.preventDefault();setIndex(i=>Math.min(results.length-1,i+1));}else if(e.key==='ArrowUp'){e.preventDefault();setIndex(i=>Math.max(0,i-1));}else if(e.key==='Enter'&&results[index]){e.preventDefault();choose(results[index]);}}}/><button aria-label="关闭地名搜索" onClick={close}><X size={16}/></button></div><div id="place-results" role="listbox">{results.map((r,i)=><button id={'place-result-'+i} role="option" aria-selected={index===i} key={r.name} onMouseEnter={()=>setIndex(i)} onClick={()=>choose(r)}><b>{r.name}</b><span>{r.district} · {r.kind}</span></button>)}{!results.length&&<p>{query?'未找到匹配地点，试试片区名或站名。':'深圳十区的片区、地标与已建车站'}</p>}</div></div>}</div>;
}

function FpsBadge(){const node=useRef<HTMLOutputElement>(null);useEffect(()=>{let frame=0,start=0,count=0;const tick=(now:number)=>{if(!start)start=now;count++;if(now-start>=500){if(node.current)node.current.textContent=Math.round(count*1000/(now-start))+' FPS';start=now;count=0;}frame=requestAnimationFrame(tick);};frame=requestAnimationFrame(tick);return()=>cancelAnimationFrame(frame);},[]);return <output className="fps-badge" aria-label="实时帧率" ref={node}>… FPS</output>;}
export function RenderControls(){const r=useRenderSettings(),[busy,setBusy]=useState(false);return <div className="render-controls"><details><summary aria-label="渲染设置">高刷{r.highRefresh?' 开':' 关'}</summary><div className="render-menu glass"><label><input type="checkbox" checked={r.highRefresh} disabled={busy} onChange={async e=>{const highRefresh=e.target.checked;if(window.desktop?.setHighRefresh){setBusy(true);window.__SZ_CAMPAIGN?.saveSlot('自动保存');await window.desktop.setHighRefresh(highRefresh);}else r.set({highRefresh});}}/>高刷模式（90FPS+）</label><small>切换时保存城市并重新打开窗口</small><label><input type="checkbox" checked={r.showFps} onChange={e=>r.set({showFps:e.target.checked})}/>实时 FPS 徽标</label></div></details>{r.showFps&&<FpsBadge/>}</div>;}

function NetworkCard({line,live,stats,onResume,onDispatch}:{
 line:Line;live:boolean;stats?:LineStats;onResume?:()=>void;onDispatch?:(station:Station)=>void;
}){
 const store=useStore.getState(),[expanded,setExpanded]=useState(false);
 const length=useMemo(()=>line.segments.reduce((n,segment)=>n+curve(line,segment).length,0),[line]);
 const cars=useOperations(s=>lineSchedule(line,s.schedules).cars);
 const patch=(value:Partial<Pick<Line,'name'|'color'>>)=>{
  if(live)useCampaign.getState().mutate(c=>{const target=c.network.lines.find(l=>l.id===line.id);if(target)Object.assign(target,value);});
  else store.edit(b=>{const target=b.lines.find(l=>l.id===line.id);if(target)Object.assign(target,value);});
 };
 const bottleneck=stats&&stats.waiting>=DIAGNOSTIC_QUEUE?line.stations.find(st=>st.id===stats.bottleneckId):undefined;
 const load=stats?.peakLoad??0,net=stats?.monthlyNet??0;
 return <article className="line-card" data-line-id={line.id}>
  <div className="line-card-head">
   <input type="color" aria-label={line.name+'颜色'} value={line.color} onChange={e=>patch({color:e.target.value})}/>
   <input aria-label={line.name+'名称'} value={line.name} onChange={e=>patch({name:e.target.value})}/><small>{line.formation}</small>
  </div>
  <div className="line-stats">{line.stations.length} 站 · {(length/1000).toFixed(1)} km {isLoop(line)&&<span>内外环</span>}
   {live&&<span>{cars} 节 · 配车 {stats?.trains||0} 列</span>}</div>
  {live&&stats&&<div className="line-health">
   <div><label htmlFor={'load-'+line.id}>峰值满载 {load.toFixed(0)}%</label>
    <meter id={'load-'+line.id} min={0} max={100} high={85} optimum={50} value={Math.min(100,load)}/></div>
   <div><span title="按线路统计登车人次，换乘在多条线上各计一次。顶栏为选择轨道出行的人数。">今日登车 {Math.round(stats.dailyRiders).toLocaleString('zh-CN')} 人次</span>
    <b className={net<0?'line-loss':'line-profit'}>{net<0?'亏损':net>0?'盈利':'净额'} {net<0?'−':net>0?'+':''}¥{Math.abs(net).toFixed(2)} 亿/月</b></div>
  </div>}
  <div className="network-card-actions">
   {live?(!isLoop(line)&&line.stations.length>0&&<><button onClick={()=>store.extendLine(line,line.stations[0].id)}>从首站延伸</button>
    <button onClick={()=>store.extendLine(line,line.stations.at(-1)!.id)}>从末站延伸</button></>):
    <button onClick={()=>{if(resumeConstruction(line.id))onResume?.();}}>继续规划</button>}
   {live&&onDispatch&&line.stations[0]&&<button aria-label={'调度 '+line.name} onClick={()=>onDispatch(line.stations[0])}>调度</button>}
   <button aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>{expanded?'收起车站':'定位车站'}</button>
  </div>
  {onDispatch&&bottleneck&&<button className="atlas-list-button line-bottleneck" onClick={()=>onDispatch(bottleneck)}>
   瓶颈站 · {bottleneck.name} · {stats!.waiting.toLocaleString('zh-CN')} 人候车 ↗
  </button>}
  {expanded&&line.stations.map(st=><button className="station-row" key={st.id} onClick={()=>onDispatch&&live?onDispatch(st):
   window.__SZ_MAP?.easeTo({center:st.position,zoom:15,padding:{left:340,right:0,top:0,bottom:0},duration:750})}>
   <span className="station-node" style={{borderColor:line.color}}/>{st.name}<span>↗</span>
  </button>)}
 </article>;
}

export const NetworkOverview=memo(function NetworkOverview({onResume,onDispatch,onProject,onWork,onNotice}:{onResume?:()=>void;onDispatch?:(station:Station)=>void;onProject?:(project:Project)=>void;onWork?:(work:EngineeringWork)=>void;onNotice?:(message:string)=>void}){
 const live=useCampaign(s=>s.game?.network.lines),drafts=useCampaign(s=>s.game?.drafts),bp=useStore(s=>s.blueprint),planning=useCampaign(s=>s.planning);
 const city=useCampaign(s=>s.game),projects=city?activePhasedProjects(city):[];
 const works=city?activeEngineeringWorks(city):[];
 const sample=useOperations(s=>s.snapshot?.lines),[order,setOrder]=useState<LineOrder>('number');
 const stats=useMemo(()=>new Map(sample?.map(line=>[line.id,line])),[sample]);
 const draft=planning?bp:drafts?.[useCampaign.getState().game?.active||'A'];
 const gaps=useMemo(()=>city?unpaidInterchangeGaps(city.network):[],[city?.network]);
 const stitch=(gap?:typeof gaps[number])=>{
  let cost=0;
  useCampaign.getState().dispatch(c=>{cost=gap?stitchInterchangeGap(c,gap.from.id,gap.to.id):stitchAllInterchangeGaps(c).cost;});
  onNotice?.(useCampaign.getState().error||'付费区已接通 · ¥'+cost.toFixed(2)+' 亿');
 };
 return <div className="network-list">
  {gaps.length>0&&<section className="gap-radar" data-testid="interchange-gaps">
   <h3>出闸换乘断点 · {gaps.length} 处</h3>
   <button className="atlas-primary" data-testid="stitch-all-gaps" onClick={()=>stitch()}>一键缝合全部</button>
   {gaps.map(gap=><div key={gap.from.id+'-'+gap.to.id}>
    <div><b>{gap.from.name}{!gap.sameName&&' ↔ '+gap.to.name}</b>
     <small>{gap.fromLine.name} / {gap.toLine.name} · {Math.round(gap.distance)} m</small></div>
    <button onClick={()=>onDispatch?.(gap.from)}>定位 ↗</button>
    <button title={'¥'+gap.cost.toFixed(3)+' 亿'} onClick={()=>stitch(gap)}>接通</button>
   </div>)}
  </section>}
  {!!(projects.length+works.length)&&<section className="atlas-projects" aria-label="在建工程">
   <h3>在建工程 · {projects.length+works.length}</h3>
   {projects.map(project=>{
    const remaining=project.cost-project.paid,monthly=projectInstallment(project);
    return <article key={project.id} className="line-card atlas-project" data-testid="phased-project">
     <div><b>{project.name}</b><small>{project.elapsed}/{project.months} 月</small></div>
     <progress aria-label={project.name+'工程进度'} max={project.months} value={project.elapsed}/>
     <small>已付 ¥{project.paid.toFixed(1)} / {project.cost.toFixed(1)} 亿 · 月付 ¥{monthly.toFixed(1)} 亿</small>
     {!city!.infinite&&city!.cash<monthly&&<small className="atlas-alert">待补款暂停</small>}
     <div className="atlas-project-actions">
      {onProject&&<button onClick={()=>onProject(project)}>定位工地 ↗</button>}
      <button className="atlas-list-button" disabled={!city!.infinite&&city!.cash<remaining} onClick={()=>{
       useCampaign.getState().complete(project.id);
       if(!useCampaign.getState().error)onNotice?.(project.name+' · 已结清并通车');
      }}>结清抢工通车 · ¥{remaining.toFixed(1)} 亿</button>
     </div>
    </article>;
   })}
   {works.map(work=>{
    const remaining=work.cost-work.paid,monthly=Math.min(work.cost/work.months,remaining);
    return <article key={work.id} className="line-card atlas-project" data-testid="engineering-work">
     <div><b>{work.name}</b><small>{work.elapsed}/{work.months} 月</small></div>
     <small>{work.mode==='night'?'半幅慢行':'封闭抢修'} · 已付 ¥{work.paid.toFixed(2)} / {work.cost.toFixed(2)} 亿</small>
     <progress aria-label={work.name+'工程进度'} max={work.months} value={work.elapsed}/>
     <small>月付 ¥{monthly.toFixed(2)} 亿</small>
     {!city!.infinite&&city!.cash+1e-9<monthly&&<small className="atlas-alert">待补款暂停</small>}
     <div className="atlas-project-actions">
      {onWork&&<button onClick={()=>onWork(work)}>定位工地 ↗</button>}
      <button className="atlas-list-button" disabled={!city!.infinite&&city!.cash+1e-9<remaining} onClick={()=>{
       useCampaign.getState().completeWork(work.id);
       if(!useCampaign.getState().error)onNotice?.('改造竣工 · '+work.name);
      }}>结清抢工竣工 · ¥{remaining.toFixed(2)} 亿</button>
     </div>
    </article>;
   })}
  </section>}
  <h3>已通车运营线路 · {live?.length||0}</h3>
  {!!live?.length&&<label className="atlas-field">线网体检排序<select aria-label="线网体检排序" value={order} onChange={e=>setOrder(e.target.value as LineOrder)}>
   <option value="number">按线号</option><option value="peakLoad">峰值满载 ↓</option>
   <option value="dailyRiders">日客流 ↓</option><option value="monthlyNet">单线盈亏 ↓</option>
  </select></label>}
  {rankLines(live||[],stats,order).map(line=><NetworkCard key={line.id} line={line} live stats={stats.get(line.id)} onDispatch={onDispatch}/>)}
  {!live?.length&&<p className="muted">第一条轨道，从你的一笔开始。</p>}
  <h3>规划草稿线路 · {draft?.lines.length||0}</h3>
  {draft?.lines.map(line=><NetworkCard key={line.id} line={line} live={false} onResume={onResume}/>)}
 </div>;
});

let resumeSpeed=1;
export function installSpeedKeys(){const fn=(e:KeyboardEvent)=>{if((e.target as HTMLElement).closest('input,textarea,select,[contenteditable="true"]')||e.ctrlKey||e.metaKey||e.altKey||document.querySelector('.atlas-menu,.era-menu,.stage-modal')||document.documentElement.dataset.journeyMode)return;const o=useOperations.getState();if(e.code==='Space'){e.preventDefault();if(e.repeat)return;if(o.speed)resumeSpeed=o.speed;o.set({speed:o.speed?0:resumeSpeed,enabled:true});}else if(['1','2','3'].includes(e.key)){const speed=({'1':1,'2':2,'3':4} as Record<string,number>)[e.key];resumeSpeed=speed;o.set({speed,enabled:true});}};window.addEventListener('keydown',fn);return()=>window.removeEventListener('keydown',fn);}
