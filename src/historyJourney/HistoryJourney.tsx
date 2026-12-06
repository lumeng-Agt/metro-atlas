import {useEffect,useMemo,useRef,useState} from 'react';
import {ArrowRight,ArrowUpRight,ArrowLeft,Sun,Moon,Pause,Play,Menu,X,Clock3,Route,MapPin,Volume2,FolderOpen,ChevronDown,Check,TrainFront,PenLine,RotateCcw,Layers3} from 'lucide-react';
import type {HistoryData} from '../types';
import {useStore} from '../store';
import {useCampaign} from '../campaign/state';
import {QuickSearch,RenderControls} from '../CityControls';
import {decisionView,useJourney,readJourney,tourCorridor} from './state';
import {visibleChapters,uniqueStations,growth,lineTransfers,lineKey,statusLabel,SpatialContext} from './model';
import {DecisionStage,Whitepaper} from './DecisionStage';
import {createStationStories} from './stationStory';
import {focusStation} from './cameraDirector';
import FutureStage from './FutureStage';
import {isFinalNetwork} from './decisions';

function Fps(){
 const ref=useRef<HTMLOutputElement>(null);
 useEffect(()=>{
  let start=performance.now(),previous=window.__SZ_JOURNEY.render?.frames||0;
  const timer=setInterval(()=>{
   const now=performance.now(),count=window.__SZ_JOURNEY.render?.frames||0;
   if(ref.current&&count>=previous)ref.current.textContent=Math.round((count-previous)*1000/(now-start))+' FPS';
   start=now;previous=count;
  },700);
  return()=>clearInterval(timer);
 },[]);
 return <output ref={ref} className="journey-fps" aria-label="地图绘制帧率">… FPS</output>;
}
export default function HistoryJourney({history,spatial}:{history:HistoryData;spatial:SpatialContext}){
 const s=useJourney(),theme=useStore(st=>st.theme),e=useMemo(()=>decisionView(s.episodes[s.index],s),[s.episodes,s.index,s.recordId,s.phase]),[filter,setFilter]=useState(''),[timelineLine,setTimelineLine]=useState('all'),[menuOpen,setMenuOpen]=useState(false);
 const story=useMemo(()=>createStationStories(history,spatial),[history,spatial]);
 const selected=s.selected||s.hovered,station=selected?story(selected):null;
 const hiddenAnswer=e.archetype==='blind_corridor'&&s.phase==='corridor';
 const tour=useMemo(()=>s.phase==='tour'?tourCorridor(e,s):null,[e,s.phase,s.draw,s.choice,s.anchor,s.overrides,s.historicalOnly,s.draft]);
 const tourStop=tour?.stations[Math.min(tour.stations.length-1,s.tourIndex)];
 const service=tourStop?story(tourStop):null;
 const lines=useMemo(()=>[...new Set(history.records.map(lineKey))].sort((a,b)=>parseInt(a)-parseInt(b)),[history]);
 const visible=useMemo(()=>visibleChapters(s.episodes,s.view),[s.episodes,s.view]);
 const chapterNumber=visible.findIndex(row=>row.index===s.index)+1;
 const viewSwitch=(place:string)=><div className="chapter-view" role="group" aria-label={place+'章节视图'}><button aria-pressed={s.view==='campaign'} onClick={()=>s.setView('campaign')}>精选战役</button><button aria-pressed={s.view==='chronicle'} onClick={()=>s.setView('chronicle')}>完整编年<span className="chapter-total"> 78 幕</span></button></div>;
 const save=s.mode==='menu'?readJourney(s.episodes):null;
 useEffect(()=>{document.documentElement.dataset.journeyMode=s.mode;document.documentElement.dataset.atlasTheme=theme;localStorage.setItem('sz-atlas-theme',theme);return()=>{delete document.documentElement.dataset.journeyMode;};},[s.mode,theme]);
 useEffect(()=>{window.__SZ_JOURNEY.coverage={records:history.records.length,events:s.episodes.length,stations:uniqueStations(history).length};},[history,s.episodes]);
 useEffect(()=>{if(s.mode!=='history')return;const fn=(event:KeyboardEvent)=>{
  if((event.target as HTMLElement).closest('input,textarea,select')||event.ctrlKey||event.metaKey)return;
  if(event.code==='Space'){event.preventDefault();if(!event.repeat)s.set({speed:s.speed?0:1});}
  if(['1','2','3'].includes(event.key))s.set({speed:({'1':1,'2':2,'3':4} as Record<string,number>)[event.key]});
  if(event.key==='Escape'){if(s.drawing)s.set({drawing:false});else if(s.whitepaper)s.set({whitepaper:false});else if(s.selected)s.set({selected:null});else s.set({drawer:'none'});setMenuOpen(false);}
 };window.addEventListener('keydown',fn);return()=>window.removeEventListener('keydown',fn);},[s.mode,s.speed,s.drawing,s.selected,s.whitepaper]);
 const sandbox=()=>{useJourney.getState().set({mode:'sandbox',drawer:'none'});useCampaign.getState().set({menu:true});localStorage.setItem('sz-last-mode','sandbox');};
 const toggleTheme=()=>useStore.getState().set({theme:theme==='light'?'dark':'light'});
 const drawer=(value:typeof s.drawer)=>{if(value==='archive'&&hiddenAnswer)return;s.set({drawer:s.drawer===value?'none':value});};
 const play=(name:string)=>{s.set({subtitle:name});const clip=history.clips.find(c=>c.name===name);if(clip){voice.current?.pause();voice.current=new Audio('./'+clip.path);void voice.current.play().catch(()=>{});}};
 const voice=useRef<HTMLAudioElement|null>(null);useEffect(()=>()=>voice.current?.pause(),[]);
 const go=(index:number)=>{s.jump(index);setFilter('');};
 if(s.mode==='future'&&s.future)return <FutureStage history={history} spatial={spatial} s={s} save={s.future} theme={theme} toggleTheme={toggleTheme} fps={<Fps/>}/>;
 if(s.mode==='menu')return <main className="journey-menu" data-testid="dual-menu">
  <div className="menu-kicker"><span className="atlas-mark"><TrainFront size={19}/></span> SHENZHEN CITY ATLAS <span>VOL. 02 / 2026</span></div>
  <div className="menu-title"><small>一座城市，三十四年的选择。</small><h1>跟着深圳<br/>一起决定<span>。</span></h1><p>从口岸的一条线，到千万人的日常。<br/>回到每一个转折，亲手决定城市下一程。</p></div>
  <section className="mode-cards"><article className="story-entry"><div><small>01 / THE CITY WE BUILT</small><h2>跟着深圳建地铁</h2><p>1992—2026 建设史主线</p></div><button className="journey-primary" data-testid="start-history" onClick={()=>s.begin(false)}>从 1992 年开始 <ArrowRight size={19}/></button><footer>{save&&<button onClick={()=>s.begin(true)}>继续上次 · {save.episodeId===e.id?e.date:s.episodes.find(e=>e.id===save.episodeId)?.date} <ArrowUpRight size={14}/></button>}<button onClick={()=>drawer('timeline')}>全时间轴任选章节 <Clock3 size={14}/></button></footer></article>
   <button className="sandbox-entry" data-testid="start-sandbox" onClick={sandbox}><small>02 / THE CITY YOU IMAGINE</small><h2>平行深圳</h2><p>自由规划沙盒</p><span>一笔新线路，另一种可能。<br/>自由建设 · 地下精修 · 运营试跑</span><ArrowUpRight size={23}/></button>
  </section>
  {(s.future||save?.completed.some(id=>s.episodes.some(ep=>ep.id===id&&isFinalNetwork(ep))))&&<button className="journey-primary future-resume" data-testid="resume-future" onClick={s.enterFuture}>我的 2026+ 深圳 <ArrowRight size={16}/></button>}
  {s.futureError&&<p role="alert">{s.futureError}</p>}
  <div className="menu-edition"><span>纯离线城市图集 · 540 个站点与站区</span><span>1992.07 <i/> 2026.10.01</span><b>v2.4.0</b></div>
  {s.drawer==='timeline'&&renderTimeline()}
 </main>;
 function renderTimeline(){const list=visible.filter(({episode})=>(timelineLine==='all'||episode.records.some(r=>lineKey(r)===timelineLine))&&[episode.title,episode.date,...episode.records.flatMap(r=>[r.name,...r.stations.map(st=>st.name)])].join(' ').includes(filter));return <aside className="journey-drawer timeline-drawer" role="dialog" aria-label="全时间轴章节"><header><div><small>1992—2026 / CHAPTERS</small><h2>一座城市的下一程</h2></div><button aria-label="关闭抽屉" onClick={()=>s.set({drawer:'none'})}><X size={19}/></button></header>{viewSwitch('时间轴')}<div className="timeline-search"><input autoFocus aria-label="搜索历史章节" placeholder="年份、线路、车站，如 2016 / 湖贝" value={filter} onChange={ev=>setFilter(ev.target.value)}/><select aria-label="按线路筛选时间轴" value={timelineLine} onChange={ev=>setTimelineLine(ev.target.value)}><option value="all">全市时间序</option>{lines.map(l=><option key={l}>{l}</option>)}</select></div><div className="chapter-scroll">{list.map(({episode,index})=><button className={'chapter-row '+(s.index===index?'current':'')} key={episode.id} data-testid={'chapter-'+index} onClick={()=>go(index)}><time>{episode.date.replaceAll('-','.')}</time><span><b>{episode.title}</b><small>{episode.records.map(r=>r.name).slice(0,3).join(' · ')||'城市序章'}</small></span><i>{s.completed.includes(episode.id)?<Check size={15}/>:String(visible.findIndex(row=>row.index===index)+1).padStart(2,'0')}</i></button>)}</div><footer>{visible.length} 幕{s.view==='chronicle'?' · 109 条分期 · 540 个站点与站区':' · 精选建设与通车节点'}</footer></aside>;}
 return <>
  <header className="journey-top"><div className="chapter-controls"><button className="chapter-pill" aria-label="历史进度与章节" onClick={()=>drawer('timeline')}><span className="chapter-icon"><Route size={19}/></span><span><small>{e.date.replaceAll('-','.')} · {chapterNumber?'第 '+chapterNumber+' / '+visible.length+' 幕':'编年节点'}</small><strong>{e.title}</strong></span><ChevronDown size={15}/></button>{viewSwitch('顶栏')}<div className="journey-speed"><button aria-label={s.speed?'暂停历史动画':'继续历史动画'} onClick={()=>s.set({speed:s.speed?0:1})}>{s.speed?<Pause size={15}/>:<Play size={15}/>}</button><button aria-label="历史动画倍速" onClick={()=>s.set({speed:s.speed===1?2:s.speed===2?4:1})}>{s.speed||1}×</button></div></div>
   <div className="journey-tools"><output className="city-fund" data-testid="city-fund" aria-label="城建机动金">💰 机动金 <b>¥{s.fund.toFixed(1)} 亿</b></output><QuickSearch/>{Object.keys(s.overrides).length>0&&<button className="rewrite-badge" data-testid="rewrite-toggle" aria-pressed={s.historicalOnly} title="切换史实线网并叠出改写对比" onClick={()=>s.set({historicalOnly:!s.historicalOnly})}>{s.historicalOnly?'史实线网 · 对比改写':'✦ 平行改写（'+Object.keys(s.overrides).length+' 处）'}</button>}<button aria-label="切换日夜沙盘" title={theme==='light'?'深海夜光':'日光城市图集'} onClick={toggleTheme}>{theme==='light'?<Moon size={18}/>:<Sun size={18}/>}</button><RenderControls/><Fps/><button aria-label="规划档案夹" disabled={hiddenAnswer} onClick={()=>drawer('archive')}><FolderOpen size={18}/></button><button aria-label="历史主线菜单" aria-expanded={menuOpen} onClick={()=>setMenuOpen(!menuOpen)}><Menu size={19}/></button></div>
  </header>
  <div className="journey-coordinate"><span>{theme==='light'?'WARM CITY ATLAS':'NIGHT PULSE'}</span><small>SHENZHEN / {e.date.slice(0,4)}</small></div>
  {s.subtitle&&s.phase!=='tour'&&<div className="journey-announcement"><TrainFront size={15}/><span>深圳地铁 · {s.subtitle}</span></div>}
  {menuOpen&&<nav className="journey-popover"><button onClick={()=>{setMenuOpen(false);drawer('growth');}}>线路生长履历 <Route size={15}/></button><button onClick={()=>{setMenuOpen(false);s.set({audio:!s.audio});}}>{s.audio?'关闭':'开启'}进站语音 <Volume2 size={15}/></button><button onClick={sandbox}>平行深圳 · 自由规划沙盒 <ArrowUpRight size={15}/></button><button onClick={()=>{setMenuOpen(false);s.set({mode:'menu',drawer:'none'});}}>返回主菜单 <ArrowLeft size={15}/></button></nav>}
  {station&&<aside className="station-story" aria-live="polite"><header><span><MapPin size={15}/> {station.name}</span><button aria-label="关闭车站解读" onClick={()=>s.set({selected:null,hovered:null})}><X size={15}/></button></header><p>{station.text}</p><footer><small>{station.basis} · {station.buildings} 栋步行圈建筑</small>{history.clips.some(c=>c.name===station.name)&&<button aria-label={'试听'+station.name+'报站'} onClick={()=>play(station.name)}><Volume2 size={15}/></button>}</footer></aside>}
  {!s.whitepaper&&<DecisionStage e={e} s={s} history={history} spatial={spatial}/>}
  {service&&<div id="journey-tour-stop" className="tour-stop" data-testid="tour-stop"><div key={service.name}><small>首班车 · 第 {s.tourIndex+1} 站</small><strong>{service.name}</strong><p>{service.text.split(/[；。]/)[0]}。</p></div></div>}
  {s.whitepaper&&<Whitepaper e={e} s={s} history={history} spatial={spatial}/>}
  <div className="journey-footer"><span>深圳 / 一起决定</span><button disabled={hiddenAnswer} onClick={()=>drawer('archive')}>规划档案 <ArrowUpRight size={12}/></button><span>{chapterNumber||'—'} <i/> {visible.length}</span></div>
  {s.drawer==='timeline'&&renderTimeline()}
  {s.drawer==='growth'&&<aside className="journey-drawer growth-drawer" role="dialog" aria-label="线路生长履历"><header><div><small>A LINE THROUGH TIME</small><h2>线路生长履历</h2></div><button aria-label="关闭抽屉" onClick={()=>s.set({drawer:'none'})}><X size={19}/></button></header><select aria-label="选择线路履历" value={s.line} onChange={ev=>s.set({line:ev.target.value})}>{lines.map(l=><option key={l}>{l}</option>)}</select><div className="chapter-scroll">{growth(history,s.line).map(r=><button className="growth-row" key={r.id} onClick={()=>go(s.episodes.findIndex(e=>e.records.some(x=>x.id===r.id)))}><time>{r.date.replaceAll('-','.')}</time><i style={{background:r.color}}/><div><b>{r.name}</b><span>{r.stations[0]?.name} — {r.stations.at(-1)?.name}</span><small>{statusLabel(r)} · {r.stations.length} 个站点与站区</small></div><ArrowRight size={15}/></button>)}<section className="transfer-growth"><h3>换乘接入履历</h3>{lineTransfers(history,s.line).map(t=><button key={t.station+t.date+t.lines.join(',')} className="growth-row" title={t.source} onClick={()=>go(Math.max(0,s.episodes.findIndex(e=>e.date>=t.date)))}><time>{t.date.replaceAll('-','.')}</time><div><b>{t.station}</b><span>{t.lines.join(' ↔ ')}</span><small>{t.walk?'出闸步行衔接':'换乘接入记录'}</small></div><ArrowRight size={15}/></button>)}</section></div></aside>}
  {s.drawer==='archive'&&!hiddenAnswer&&<aside className="journey-drawer archive-drawer" role="dialog" aria-label="规划档案夹"><header><div><small>THE PLANNING ARCHIVE</small><h2>规划档案夹</h2></div><button aria-label="关闭抽屉" onClick={()=>s.set({drawer:'none'})}><X size={19}/></button></header><div className="chapter-scroll"><time>{e.date}</time><h3>{e.title}</h3><p>{e.opening}</p><h3>当年的下一步</h3><p>{e.outcome}</p><h3>这一幕的线路</h3>{e.records.map(r=><article key={r.id}><b>{r.name} · {statusLabel(r)}</b><p>{r.stations.map(s=>s.name).join(' → ')||'走廊范围'}</p>{s.blueprints[r.id]?.stations&&<p>保留的试演蓝图 · {s.blueprints[r.id].stations?.map(st=>st.name).join(' → ')}</p>}<small>{r.sourceTitle}</small><code>{r.source}</code></article>)}<h3>比选如何计算</h3><p>覆盖人数按车站可达范围内本地图集的建筑面积、层高与每人42平方米折算。以600米为参照，按出入口密度与站区步行条件调整服务半径，重复建筑去重。通勤时间由走廊长度、快慢速度与停站时间计算；步行按1.2米/秒与站厅连接距离计算。均为同一底图上的游戏试演数值。</p><p>当年定案来自随包历史记录；空间解读使用现代底图的片区、道路与建筑，不把空间推断写成原始选址批文。走廊级项目按走廊呈现，工程接口不增设车站。</p><small>{e.sourceTitle}</small><code>{e.source}</code><h3>资料覆盖</h3><p>78 个事件 · 109 条分期 · 540 个具名站点与站区 · 449 段本地报站。每一条档案均可在全时间轴回看。</p></div></aside>}
 </>;
}
