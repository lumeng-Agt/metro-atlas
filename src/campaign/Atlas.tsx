import {useEffect,useMemo,useRef,useState} from 'react';
import {useShallow} from 'zustand/react/shallow';
import {ArrowRight,BookOpen,Compass,FastForward,Landmark,Layers3,MapPin,Moon,Redo2,Route,SlidersHorizontal,Sun,TrainFront,Undo2,Wallet,X} from 'lucide-react';
import {QuickSearch,RenderControls,NetworkOverview} from '../CityControls';
import PitchControl from '../PitchControl';
import {editing} from '../camera';
import {blank,distance} from '../engine';
import {useStore} from '../store';
import {estimatedDailyNet,follow,useOperations} from '../simulation/client';
import type {HistoryData,HistoryRecord,HistoryStation,Method,Formation,Point} from '../types';
import {lineKey,uniqueStations,type SpatialContext} from '../historyJourney/model';
import {createStationStories} from '../historyJourney/stationStory';
import {connectionProgress,currentMandate,MANDATES,mandateTargets,nextMandateMonth,referenceRecords,monthNumber,type HistoricalMandate} from './mandates';
import {useReference} from './reference';
import {ERAS,quote,recordLine,snapshot} from './model';
import {loadSlot,resumeConstruction,saveSlot,showNetwork,useCampaign} from './state';
import {AtlasDispatch} from './AtlasDispatch';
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
 const station=pinned||hover?.station;
 if(!station)return null;
 const s=lookup(station);
 return <aside className={'atlas-card atlas-story'+(pinned?' pinned':'')} data-testid="station-story"
   style={pinned?undefined:{left:Math.max(15,Math.min(innerWidth-328,hover!.x)),top:Math.max(155,hover!.y-38)}}>
   <header><span><MapPin size={15}/>{s.name}</span>{pinned&&<button aria-label="关闭站点史料" onClick={()=>useReference.setState({pinned:null})}><X size={14}/></button>}</header><p>{s.text}</p>
 </aside>;
}

function Clock(){
 const {year,month,infinite,next}=useCampaign(useShallow(g=>({year:g.game?.year,month:g.game?.month,infinite:g.game?.infinite,next:g.game?nextMandateMonth(g.game):undefined})));
 const speed=useOperations(o=>o.speed);
 return <div className="atlas-toolbar atlas-clock" data-atlas-chrome>
   <time data-testid="world-date">{year}.{String((month||0)+1).padStart(2,'0')}{year===2026&&month===9?'.01':''}</time>
   {[0,1,2,4].map(v=><button key={v} aria-pressed={speed===v} onClick={()=>useOperations.getState().set({speed:v})}>{v?v+'×':'暂停'}</button>)}
   {!infinite&&<button className="atlas-next" data-testid="fast-forward" disabled={next===undefined} onClick={()=>useCampaign.getState().fastForward()}><FastForward size={15}/>下一使命</button>}
 </div>;
}
function LiveMetrics({open}:{open:()=>void}){
 const cash=useCampaign(g=>g.game?.cash||0),infinite=useCampaign(g=>g.game?.infinite);
 const metrics=useOperations(useShallow(o=>({riders:o.snapshot?.dailyRail||0,share:o.snapshot?.dailyGenerated?(o.snapshot.dailyRail||0)*100/o.snapshot.dailyGenerated:0,net:estimatedDailyNet()*30})));
 return <div className="atlas-toolbar atlas-live" data-atlas-chrome>
   <button onClick={open}><Wallet size={15}/><span>{infinite?'无限资金':yuan(cash)}<small>月净收支 {metrics.net>=0?'+':''}{metrics.net.toFixed(2)} 亿</small></span></button>
   <div><TrainFront size={15}/><span>{(metrics.riders/10000).toFixed(2)} 万人<small>今日客流 · 轨道分担 {metrics.share.toFixed(1)}%</small></span></div>
 </div>;
}
function BuildRibbon({openLine}:{openLine:()=>void}){
 const s=useStore(useShallow(s=>({tool:s.tool,active:s.activeLine,bp:s.blueprint,method:s.buildMethod,color:s.color,formation:s.formation})));
 const {cash,infinite,opening,pendingDraft}=useCampaign(useShallow(g=>({
  cash:g.game?.cash||0,infinite:g.game?.infinite,opening:g.opening,
  pendingDraft:g.game?.drafts[g.game.active].lines.some(line=>line.stations.length>0),
 })));
 const cost=useMemo(()=>s.tool==='build'?quote(s.bp):null,[s.bp,s.tool]);
 if(opening)return <div className="atlas-toolbar atlas-ribbon" data-atlas-chrome role="status"><i className="atlas-opening-dot"/>轨道点亮中 · 基础列车即将发车</div>;
 if(!cost){
  if(!pendingDraft||s.tool!=='select')return null;
  return <section className="atlas-toolbar atlas-ribbon" data-atlas-chrome aria-label="建线操作条">
   <span>建线草稿已保留</span>
   <button className="atlas-primary" onClick={()=>resumeConstruction()}>返回修轨</button>
  </section>;
 }
 const line=s.bp.lines.find(l=>l.id===s.active),n=line?.stations.length||0,ready=n>=2,gap=infinite?0:Math.max(0,cost.total-cash);
 return <section className="atlas-toolbar atlas-ribbon" data-atlas-chrome aria-label="建线操作条">
   <input type="color" aria-label="线路颜色" disabled={!!line?.extension} value={line?.color||s.color} onChange={e=>{
    const color=e.target.value;const st=useStore.getState();st.set({color});if(line)st.edit(bp=>{bp.lines.find(l=>l.id===line.id)!.color=color;});
   }}/>
   <select aria-label="车辆制式" value={line?.formation||s.formation} disabled={!!line?.extension} onChange={e=>{
     const formation=e.target.value as Formation,st=useStore.getState();st.set({formation});
     if(line)st.edit(bp=>{const l=bp.lines.find(l=>l.id===line.id)!;l.formation=formation;for(const station of l.stations)station.platform=formation==='8A'?186:formation==='6B'?120:140;});
   }}><option value="6B">6B 轻巧线</option><option value="6A">6A 标准干线</option><option value="8A">8A 120km/h 快线</option></select>
   <select aria-label="敷设偏好" value={s.method} onChange={e=>{const method=e.target.value as Method,st=useStore.getState();st.set({buildMethod:method});
    if(line?.segments.length)st.edit(bp=>{for(const seg of bp.lines.find(l=>l.id===line.id)!.segments)seg.method=method;});
   }}><option value="auto">智能自动</option><option value="tunnel">地下盾构</option><option value="elevated">顺路高架</option></select>
   {ready?<button className="atlas-primary" data-testid="open-line" disabled={gap>0} onClick={openLine}>✓ 建成通车 · {cost.stations===0?0:n-(line?.extension?1:0)} 站 · {yuan(cost.total)}</button>:<span>{n===0?'左键短按放置起点站':'继续落站，右键短按撤回'}</span>}
   {ready&&gap>0&&<button onClick={()=>useCampaign.getState().fundOpening()}>发债补足 {yuan(gap)}</button>}
   <button aria-label="取消建线" onClick={()=>{useStore.getState().cancelBuild();showNetwork();}}><X size={16}/></button>
 </section>;
}

export default function Atlas({history,spatial}:{history:HistoryData;spatial:SpatialContext}){
 const g=useCampaign(useShallow(g=>({menu:g.menu,game:g.game,error:g.error,opening:g.opening})));
 const s=useStore(useShallow(s=>({theme:s.theme,tool:s.tool,selection:s.selection,undo:s.past.length,redo:s.future.length,xray:s.xray})));
 const [drawer,setDrawer]=useState<Drawer>(null),[more,setMore]=useState(false),[fold,setFold]=useState(false),[reference,setReference]=useState(true);
 const [chosen,setChosen]=useState<HistoryRecord|null>(null),[filter,setFilter]=useState(''),[record,setRecord]=useState<HistoryRecord|null>(null),[eventId,setEventId]=useState('');
 const [station,setStation]=useState<HistoryStation|null>(null),[growthLine,setGrowthLine]=useState('1号线'),[compareYear,setCompareYear]=useState(2011);
 const [slot,setSlot]=useState('我的深圳'),[slotTick,setSlotTick]=useState(0),[notice,setNotice]=useState(''),[paper,setPaper]=useState<{lines:ReturnType<typeof lineStats>;reference:ReturnType<typeof lineStats>|null;journey:ReturnType<typeof journeyEstimate>;title:string;context:string}|null>(null);
 const timeout=useRef<ReturnType<typeof setTimeout>|undefined>(undefined),pending=useRef<typeof paper>(null);
 const lookup=useMemo(()=>createStationStories(history,spatial),[history,spatial]);
 const allStations=useMemo(()=>uniqueStations(history),[history]),future=useMemo(()=>history.records.filter(r=>futureNames.test(r.id)),[history]);
 const c=g.game,m=c?currentMandate(c):undefined;
 const refs=useMemo(()=>m?referenceRecords(history,m):[],[history,m]);
 const targets=useMemo(()=>m?mandateTargets(history,m):[],[history,m]);
 const progress=useMemo(()=>c&&m?connectionProgress(c.network,targets,c.mandates?.traffic):null,[c?.network,c?.mandates?.traffic,m,targets]);
 const selectedLine=c?.network.lines.find(l=>l.stations.some(st=>st.id===s.selection?.id)||l.segments.some(seg=>seg.id===s.selection?.id));
 const selectedStation=selectedLine?.stations.find(st=>st.id===s.selection?.id);
 const depot=c?.network.depots.find(d=>d.id===s.selection?.id);
 useEffect(()=>{useReference.setState({records:g.menu||!reference?[]:chosen?[chosen]:refs,hover:null,pinned:null});},[g.menu,reference,refs,chosen]);
 useEffect(()=>{if(!g.opening&&pending.current){setPaper(pending.current);pending.current=null;clearTimeout(timeout.current);timeout.current=setTimeout(()=>setPaper(null),6000);}},[g.opening]);
 useEffect(()=>{if(!notice)return;const id=setTimeout(()=>setNotice(''),5000);return()=>clearTimeout(id);},[notice]);
 const navigate=(value:Drawer)=>{setMore(false);setDrawer(value);setFilter('');setRecord(null);setStation(null);setEventId('');};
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
   st.newLine();
   if(r){const current=useStore.getState();current.edit(bp=>{const l=bp.lines.find(l=>l.id===current.activeLine);if(l)l.name=lineKey(r);});}
 };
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
   const start=()=>{const game=useCampaign.getState();if(game.game&&!game.planning)game.switchBranch('A');};
   const key=(e:KeyboardEvent)=>{
     if(editing(e.target)||g.menu)return;
     if(e.key==='Escape'){
       if(drawer){navigate(null);return;}
       const st=useStore.getState();
       if((st.xray||st.tool==='depot'||st.tool==='depot-connect')&&resumeConstruction())return;
       st.set({tool:'select',selection:null,xray:false,passageStart:null,depotDraft:[]});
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
 const timeline=history.events.filter(e=>!filter||[e.date,e.title,e.opening].some(x=>x.includes(filter)));
 const archiveRecords=history.records.filter(r=>!filter||[r.name,r.title,r.date].some(x=>x.includes(filter)));
 const saved=useMemo(()=>Object.keys(localStorage).filter(k=>k.startsWith('sz-save3-')&&!k.endsWith('-backup')).map(k=>k.slice(9)),[drawer,slotTick]);
 const file=useRef<HTMLInputElement>(null);
 const reportTable=(a:ReturnType<typeof lineStats>,b:ReturnType<typeof lineStats>,left='你的线网',right='史实线网')=><table className="atlas-table"><thead><tr><th>指标</th><th>{left}</th><th>{right}</th></tr></thead><tbody>
   <tr><th>站数</th><td>{a.stations}</td><td>{b.stations}</td></tr><tr><th>里程</th><td>{(a.meters/1000).toFixed(1)} km</td><td>{(b.meters/1000).toFixed(1)} km</td></tr>
   <tr><th>步行圈人口</th><td>{(a.people/1e4).toFixed(1)} 万</td><td>{(b.people/1e4).toFixed(1)} 万</td></tr>
   <tr><th>运行用时</th><td>{a.minutes.toFixed(1)} 分</td><td>{b.minutes.toFixed(1)} 分</td></tr>
 </tbody></table>;
 const drawers={archive:'1992—2026 历史档案',growth:'单线生长履历',report:'阶段对比白皮书',save:'存档中心',network:'我的线网与调车',advanced:'进阶精修',finance:'城市资金账本'};
 return <>
 {g.menu?<StartMenu enter={enter} open={()=>navigate('archive')} onRestore={()=>restore('自动保存')}/>:c&&<>
   <div className="atlas-top"><Clock/><LiveMetrics open={()=>navigate('finance')}/><div className="atlas-toolbar atlas-tools" data-atlas-chrome>
    <QuickSearch/><button aria-label={s.theme==='light'?'切换夜景':'切换日景'} data-testid="theme" onClick={toggleTheme}>{s.theme==='light'?<Moon size={17}/>:<Sun size={17}/>}</button>
    <RenderControls/><button aria-label="打开收纳" aria-expanded={more} onClick={()=>setMore(!more)}><Layers3 size={18}/></button>
   </div></div>
   {more&&<div className="atlas-card atlas-more">{(['archive','growth','report','save'] as const).map(k=><button key={k} onClick={()=>navigate(k)}>{drawers[k]}<ArrowRight size={15}/></button>)}<button onClick={()=>{saveSlot('自动保存');useCampaign.getState().set({menu:true});navigate(null);}}>返回主菜单</button></div>}
   {m&&progress&&!paper&&<aside className="atlas-card atlas-mandate" data-atlas-chrome data-testid="mandate-card">
    <header><span><Landmark size={15}/>历史使命</span><button aria-label={fold?'展开使命':'折叠使命'} onClick={()=>setFold(!fold)}>{fold?'+':'−'}</button></header>
    <h2>{m.title}</h2>{!fold&&<>
    <p>{m.background}</p>
    <details className="atlas-targets"><summary>查看目标站区</summary>{m.targets.map(group=><p key={group.join('|')}>{group.join(' → ')}</p>)}</details>
    <div className="atlas-progress"><span>目标站区 {progress.connected}/{progress.required}</span><span>乘车 {Math.min(m.riders,progress.riders)}/{m.riders}</span></div>
    <progress value={progress.connected} max={progress.required}/>
    <small>{m.deadline.replace('-','.')} 考核 · 专项 {yuan(m.grant)} · 奖金 {yuan(m.reward)}</small>
    <div className="atlas-actions"><button onClick={()=>{setChosen(null);focus();}}>定位走廊</button><button className="atlas-primary" data-testid="mandate-build" onClick={()=>build(m)}>动工修筑</button></div>{refs.length>1&&<select aria-label="切换使命参考线路" value={chosen?.id||''} onChange={e=>{const r=refs.find(r=>r.id===e.target.value)||null;setChosen(r);setReference(true);if(r)focus([r]);}}><option value="">全部使命走廊</option>{refs.map(r=><option value={r.id} key={r.id}>{r.name}</option>)}</select>}</>}
   </aside>}
   {selectedLine&&!drawer&&<AtlasDispatch key={selectedStation?.id||selectedLine.id} line={selectedLine} station={selectedStation} onClose={()=>useStore.getState().set({selection:null})}/>}
   {depot&&!drawer&&<aside className="atlas-card atlas-dispatch"><header><b>{depot.name}</b><button onClick={()=>useStore.getState().set({selection:null})}>关闭</button></header><button onClick={()=>useStore.getState().set({tool:'depot-connect'})}>连接正线</button></aside>}
   {paper&&<aside className="atlas-card atlas-paper" data-atlas-chrome data-testid="opening-report"><header><span>通车史实印证简报</span><button aria-label="收起通车简报" onClick={()=>setPaper(null)}><X size={16}/></button></header><h2>{paper.title}</h2>
     {paper.reference?reportTable(paper.lines,paper.reference,'亲手建成','当年方案'):<p>{paper.lines.stations} 站 · {(paper.lines.meters/1000).toFixed(1)} km</p>}
     {paper.journey&&<p>从{paper.journey.from}到{paper.journey.to}，通勤估算 {paper.journey.ground} → {paper.journey.rail} 分钟。</p>}{paper.context&&<footer>{paper.context.slice(0,75)}</footer>}</aside>}
   <StoryBubble lookup={lookup}/>
   <BuildRibbon openLine={openLine}/>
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
 {(notice||g.error)&&<div className="atlas-card atlas-toast" role="status">{notice||g.error}</div>}
 {drawer&&<aside className="atlas-card atlas-drawer" role="dialog" aria-label={drawers[drawer]}><header><h2>{drawers[drawer]}</h2><button aria-label="关闭抽屉" onClick={()=>navigate(null)}><X size={20}/></button></header>
 <div className="atlas-drawer-content">
 {drawer==='archive'&&<>
   <input className="atlas-search" aria-label="查找历史档案" placeholder="查年份、线路或站名" value={filter} onChange={e=>{setFilter(e.target.value);setRecord(null);setStation(null);setEventId('');}}/>
   {record?<><button onClick={()=>{setRecord(null);setStation(null);}}>← 返回档案</button><h3>{station?.name||record.title}</h3><time>{record.date} · {record.name}</time>
   <p>{station?lookup(station).text:record.opening}</p><p>{!station&&record.outcome}</p>
   <small>{record.sourceTitle}</small><div className="atlas-actions"><button onClick={()=>showOnMap(record)}>地图查阅</button>{+record.date.slice(0,4)>=1998&&<button onClick={()=>{saveSlot('自动保存');enter(+record.date.slice(0,4),false,record.date);}}>接管该年代</button>}{!g.menu&&<button className="atlas-primary" onClick={()=>{showOnMap(record);build(undefined,record);}}>按此史实动工</button>}</div>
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
 {drawer==='report'&&report&&<><label className="atlas-field">史实断面<select value={compareYear} onChange={e=>setCompareYear(+e.target.value)}>{ERAS.map(e=><option key={e.year} value={e.year}>{e.year} · {e.title}</option>)}</select></label>
  {reportTable(report.live,report.real)}<p>步行圈按站区 650 米内的建筑体量估算。运行用时为各线端到端用时合计。</p>
  <h3>使命履历</h3>{MANDATES.filter(m=>c?.mandates?.granted[m.id]!==undefined).map(m=><p key={m.id}>{m.title} · {c?.mandates?.completed[m.id]!==undefined?'已完成':'建设中'}</p>)}</>}
 {drawer==='network'&&<><NetworkOverview onResume={()=>navigate(null)}/>{c?.network.lines.map(l=><button className="atlas-archive-row" key={l.id} onClick={()=>{navigate(null);useStore.getState().set({selection:{kind:'station',id:l.stations[0].id}});safeFly(l.stations[0].position);}}>调度 {l.name}</button>)}</>}
 {drawer==='advanced'&&<>
   <button className="atlas-list-button" onClick={()=>{navigate(null);toggleXRay();}}>X-Ray 站厅与配线</button>
   <button className="atlas-list-button" onClick={()=>{navigate(null);showNetwork();useStore.getState().set({tool:'depot',depotDraft:[]});setNotice('点击圈定车辆段，Enter 闭合边界');}}>圈建车辆段</button>
   <button className="atlas-list-button" onClick={()=>{navigate(null);useOperations.getState().set({layer:'iso',followMode:false});setNotice('在地图点选起点，计算 15 / 30 / 45 分钟等时圈');}}>通勤等时圈</button>
   <button className="atlas-list-button" onClick={()=>{navigate(null);follow();setNotice('点击街区，跟随一位市民');}}>跟随一位市民</button>
   <button className="atlas-list-button" onClick={()=>{navigate(null);useOperations.getState().set({layer:'none',followMode:false});}}>清除分析图层</button>
 </>}
 {drawer==='finance'&&c&&<><h3>{c.infinite?'无限资金':yuan(c.cash)}</h3><p>城建债余额 {yuan(c.debt)}</p><button onClick={()=>useCampaign.getState().bond()}>发行城建债 · ¥100 亿</button>{c.entries.slice(-45).reverse().map((e,i)=><p className="atlas-ledger" key={i}><span>{e.label}</span><b>{e.amount>=0?'+':''}{e.amount.toFixed(2)} 亿</b></p>)}</>}
 {drawer==='save'&&<><label className="atlas-field">存档名称<input value={slot} onChange={e=>setSlot(e.target.value)}/></label><div className="atlas-actions"><button disabled={!slot.trim()||!c} onClick={()=>{try{saveSlot(slot.trim());setSlotTick(v=>v+1);setNotice('已保存 '+slot.trim());}catch(e){setNotice(String(e));}}}>保存至此槽位</button><button onClick={()=>file.current?.click()}>导入 JSON</button><button disabled={!c} onClick={()=>{
   if(!c)return;const data=new Blob([JSON.stringify({...c,clockProgress:useCampaign.getState().clockProgress})],{type:'application/json'}),url=URL.createObjectURL(data),a=document.createElement('a');
   a.href=url;a.download=(slot.trim()||'深圳')+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 }}>导出 JSON</button></div>
 <input hidden ref={file} type="file" accept=".json" onChange={async e=>{try{const f=e.target.files?.[0];if(f){useCampaign.getState().restore(JSON.parse(await f.text()));navigate(null);}}catch(err){setNotice(String(err));}}}/>
 {saved.map(id=><button className="atlas-archive-row" key={id} onClick={()=>restore(id)}>{id}<span>读取</span></button>)}</>}
 </div></aside>}
 </>;
}
