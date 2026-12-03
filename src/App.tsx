import BuildBar from './campaign/BuildBar';
import MicroGuide,{WorldClock} from './campaign/LiveWorld';
import {FORMATION_LABELS,recommendedDepotSites} from './intuitive';
import PitchControl from './PitchControl';
import {useCampaign} from './campaign/state';
import {combine} from './campaign/model';
import BuildAction from './campaign/BuildAction';
import {useEffect,useMemo,useRef,useState} from 'react';
import {TrainFront,Plus,MousePointer2,Route,Waypoints,Warehouse,Undo2,Redo2,Download,FolderOpen,Sun,Moon,Layers3,ScanLine,X,ArrowUpRight,Volume2,MapPin,ChevronRight,Check,Maximize,Compass,Settings2,GitBranch,CornerDownRight,Trash2,Info,Search,Landmark,MoveUpRight} from 'lucide-react';
import Stage3 from './campaign/Stage3';
import MapView from './MapView';
import Operations from './Operations';
import {startSimulation,useOperations} from './simulation/client';
import {setStationNames} from './engine';
import {useStore} from './store';
import type {HistoryData,EngineeringData,HistoryRecord,Point,Formation,Method,Trackwork} from './types';
import {FORMATIONS,METHODS,TRACKS,curve,setEngineering,totals,evaluateSegment,transferStatus,pathLength,area,depotCapacity,dateForYear,distance,stationPolygon,midpoint} from './engine';
const money=(n:number)=>n.toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2});
const colors=['#72efd0','#ffb96b','#9da9ff','#ff7b96','#70caff','#d3a5f7'];
export default function App(){
 const operations=useOperations(),campaign=useCampaign();
 const [hud,setHud]=useState<'none'|'build'|'history'|'analysis'>('none');
 const closePanels=()=>{setHud('none');useStore.getState().set({selection:null});useOperations.getState().set({panel:false,followMode:false});useCampaign.getState().set({panel:'none'});};
 useEffect(()=>{if(safeBuild())setHud('build');function safeBuild(){return useStore.getState().tool==='build';}const resetHud=()=>setHud('none');window.addEventListener('sz-city-start',resetHud);const unsub=useStore.subscribe((st,p)=>{if(st.tool==='build'&&p.tool!=='build'){setHud('build');useOperations.setState({panel:false,followMode:false});useCampaign.setState({panel:'none'});}if(st.selection&&st.selection!==p.selection){setHud('none');useOperations.setState({panel:false,followMode:false});useCampaign.setState({panel:'none'});}});return()=>{unsub();window.removeEventListener('sz-city-start',resetHud);};},[]);
 useEffect(()=>{if(!campaign.planning)setHud('none');},[campaign.planning]);
 const [engineering,setEngineeringState]=useState<EngineeringData|null>(null);
 const s=useStore(),file=useRef<HTMLInputElement>(null);
 const [history,setHistory]=useState<HistoryData|null>(null),[error,setError]=useState(''),[tab,setTab]=useState<'build'|'history'>('build'),[search,setSearch]=useState(''),[audioState,setAudioState]=useState(''),[showHelp,setShowHelp]=useState(false),[archiveFilter,setArchiveFilter]=useState('all');
 const audio=useRef<HTMLAudioElement|null>(null);
 const [dragMetrics,setDragMetrics]=useState<ReturnType<typeof totals>|null>(null);
 const archive=useMemo<HistoryRecord[]>(()=>history?[...history.records,...history.events.filter(e=>!history.records.some(r=>r.eventId===e.id)).map(e=>({...e,id:e.id+':event',eventId:e.id,name:e.title,color:'#9fb3bd',precision:'no_build_geometry',stations:[]}))].sort((a,b)=>a.date.localeCompare(b.date)):[],[history]);
 useEffect(()=>{let canceled=false;Promise.all([fetch('./data/history.json').then(r=>r.json()),fetch('./data/engineering.json').then(r=>r.json()),document.fonts.load('12px "Metro Sans"')]).then(([h,e])=>{if(!canceled){setEngineering(e as EngineeringData);setEngineeringState(e as EngineeringData);setStationNames((h as HistoryData).records.flatMap(r=>r.stations));startSimulation((e as EngineeringData).buildings,(e as EngineeringData).roads);setHistory(h as HistoryData);}}).catch(e=>setError(String(e)));return()=>{canceled=true;};},[]);
 useEffect(()=>{const fn=(e:KeyboardEvent)=>{if((e.target as HTMLElement).matches('input,textarea,select'))return;const st=useStore.getState();if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();e.shiftKey?st.redo():st.undo();}else if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='y'){e.preventDefault();st.redo();}else if(e.key==='Enter'){if(st.tool==='build'){const g=useCampaign.getState();if(g.game)g.adopt(g.game.active);}else st.finish();}else if(e.key==='Escape'){if(st.tool==='build')st.cancelBuild();else st.set({tool:'select',depotDraft:[],passageStart:null,selection:null});}else if(e.key.toLowerCase()==='b'){if(window.__SZ_CAMPAIGN?.state().planning&&st.activeLine)st.set({tool:'build'});else st.newLine();}else if(e.key.toLowerCase()==='v')st.set({tool:'select'});else if(e.key.toLowerCase()==='x'||e.key.toLowerCase()==='h')st.set({xray:!st.xray});};window.addEventListener('keydown',fn);const metrics=(e:Event)=>setDragMetrics((e as CustomEvent).detail);window.addEventListener('sz-preview',metrics);return()=>{window.removeEventListener('keydown',fn);window.removeEventListener('sz-preview',metrics);};},[]);
 const total=useMemo(()=>totals(s.blueprint),[s.blueprint,history]);const metrics=dragMetrics||total;
 const lineLengths=useMemo(()=>new Map(s.blueprint.lines.map(l=>[l.id,l.segments.reduce((sum,seg)=>sum+curve(l,seg).length,0)])),[s.blueprint]);
 const activeLine=s.blueprint.lines.find(l=>l.id===s.activeLine);
 const selectedStation=s.selection?.kind==='station'?s.blueprint.lines.flatMap(l=>l.stations).find(st=>st.id===s.selection?.id):undefined;
 const selectedLine=s.blueprint.lines.find(l=>l.stations.some(st=>st.id===s.selection?.id)||l.segments.some(sg=>sg.id===s.selection?.id));
 const segment=s.selection?.kind==='segment'?selectedLine?.segments.find(sg=>sg.id===s.selection?.id):undefined;
 const segmentInfo=segment&&selectedLine?evaluateSegment(selectedLine,segment):undefined;
 const depot=s.selection?.kind==='depot'?s.blueprint.depots.find(d=>d.id===s.selection?.id):undefined;
 const record=s.selection?.kind==='history'?archive.find(r=>r.id===s.selection?.id):undefined;
 const hs=record?.stations.find(st=>st.id===(s.selection?.kind==='history'?s.selection.stationId:undefined))||record?.stations[0];
 const transfers=selectedStation?transferStatus(campaign.planning&&campaign.game?combine(campaign.game.network,s.blueprint):s.blueprint,selectedStation):[];
 const historicalEvidence=hs?Array.from(new Map([...(history?.transfers.transferAccessions.filter(t=>t.station===hs.name).flatMap(t=>t.officialPairOpenings)||[]),...(history?.transfers.crossReferenceIdTransferSupplement.filter(t=>t.station===hs.name).flatMap(t=>t.pairEvidence)||[])].filter(e=>e.date<=dateForYear(s.year)).map(e=>[e.source+e.lines.join(','),e])).values()):[];
 const stationSelect=(id:string)=>{const st=s.blueprint.lines.flatMap(l=>l.stations).find(v=>v.id===id);if(st){s.set({selection:{kind:'station',id},xray:true,tool:'select'});window.__SZ_MAP?.easeTo({center:st.position,zoom:15.35,pitch:40,padding:{left:0,right:330,top:0,bottom:0},duration:700});}};
 const historySelect=(r:HistoryRecord)=>{s.set({selection:{kind:'history',id:r.id},ghost:true,year:Math.max(s.year,Number(r.date.slice(0,4))),tool:'select',xray:false});const p=r.stations[Math.floor(r.stations.length/2)]?.position;if(p)window.__SZ_MAP?.easeTo({center:p,zoom:12.1,padding:{right:200,left:0,top:0,bottom:0},duration:700});};
 const save=async()=>{try{const json=JSON.stringify(s.blueprint,null,2);if(window.desktop){await window.desktop.saveBlueprint(json);}else{const blob=new Blob([json],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='深圳地铁蓝图-'+new Date().toISOString().slice(0,10)+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}s.set({notice:'蓝图 JSON 已导出至项目 saves 文件夹'});}catch(err){s.set({notice:'导出失败：'+(err as Error).message});}};
 const play=(name:string)=>{const clip=history?.clips.find(c=>c.name===name);if(!clip){setAudioState('此站尚无报站');return;}audio.current?.pause();const a=new Audio('./'+clip.path);audio.current=a;setAudioState('正在播放');a.onended=()=>setAudioState('');a.play().catch(()=>setAudioState('播放失败，请重试'));};
 const removeSelection=()=>{const sel=s.selection;if(!sel)return;s.edit(b=>{if(sel.kind==='depot')b.depots=b.depots.filter(d=>d.id!==sel.id);if(sel.kind==='station'){for(const l of b.lines){const i=l.stations.findIndex(st=>st.id===sel.id);if(i<0)continue;l.stations.splice(i,1);l.segments=l.stations.slice(1).map((st,j)=>({id:crypto.randomUUID(),from:l.stations[j].id,to:st.id,control:[(st.position[0]+l.stations[j].position[0])/2,(st.position[1]+l.stations[j].position[1])/2] as Point,method:'auto'}));}b.passages=b.passages.filter(p=>p.from!==sel.id&&p.to!==sel.id);b.depots.forEach(d=>{if(d.connection?.stationId===sel.id)delete d.connection;});}});s.set({selection:null,notice:'已移除，可按 Ctrl+Z 恢复'});};
 const filteredRecords=archive.filter(r=>r.date<=dateForYear(s.year)&&(archiveFilter==='all'||archiveFilter==='open'&&r.status==='operated'||archiveFilter==='build'&&r.status==='under_construction'||archiveFilter==='plan'&&!['operated','under_construction'].includes(r.status))&&(!search||[r.name,r.title,...r.stations.map(st=>st.name)].join(' ').includes(search)));
 const stationCount=s.blueprint.lines.reduce((sum,l)=>sum+l.stations.length,0);
 if(error)return <div className="fatal"><h1>本地资源加载失败</h1><p>{error}</p><p>请运行启动预览.cmd，或重新编译数据。</p></div>;
 return <div className={`app ${s.theme} ${operations.enabled?"operating":""}`}>
  {history&&<MapView history={history}/>}<Operations/><BuildBar/>{history&&engineering&&<Stage3 history={history} engineering={engineering}/>}
  <header className="topbar glass">
   <div className="brand-mark"><TrainFront size={22}/></div><div className="brand"><strong>造一座地铁<span>：深圳</span></strong><small>一座持续生长的城市</small></div><span className="world-mode"><i className="live-dot"/>实时世界</span><WorldClock/>
   <button className="cash-control" aria-label="资金与收支账本" onClick={()=>{closePanels();campaign.set({panel:campaign.panel==='economy'?'none':'economy'});}}><small>可用资金</small><b>¥{money(campaign.game?.cash||0)} 亿</b></button>
   <button className="rail-summary" aria-label="打开运力调度" onClick={()=>{closePanels();operations.set({panel:!operations.panel});}}><span>轨道分担 <b>{operations.snapshot?.stats.share.toFixed(1)||'0.0'}%</b></span><small>在途 {((operations.snapshot?.stats.ride||0)+(operations.snapshot?.stats.walk||0)+(operations.snapshot?.stats.transfer||0)).toLocaleString()} 人 · 运力调度 ↗</small></button>
   <div className="top-actions"><button aria-label="职住建筑着色" aria-pressed={s.cityColors} onClick={()=>s.set({cityColors:!s.cityColors})}>职住着色</button><button aria-label="切换主题" onClick={()=>s.set({theme:s.theme==='dark'?'light':'dark'})}>{s.theme==='dark'?<Sun size={18}/>:<Moon size={18}/>}</button><button onClick={()=>{closePanels();campaign.set({panel:'saves'});}}>存档中心</button><button aria-label="操作指南" onClick={()=>setShowHelp(!showHelp)}><Info size={17}/></button><button onClick={()=>campaign.set({menu:true})}>主菜单</button></div>
   <input type="file" ref={file} accept=".json" hidden onChange={async e=>{const f=e.target.files?.[0];if(f)try{s.load(JSON.parse(await f.text()));}catch(err){s.set({notice:'读取失败：'+(err as Error).message});}e.target.value='';}}/>
  </header>
  {(hud==='build'||hud==='history')&&!s.selection&&!operations.panel&&!operations.followMode&&campaign.panel==='none'&&<aside className="left-panel glass"><button className="panel-close" aria-label="关闭工坊" onClick={()=>setHud('none')}><X size={16}/></button>
   <div className="tabs"><button className={hud==='build'?'active':''} onClick={()=>setHud('build')}><Route size={15}/>线路工坊</button><button className={hud==='history'?'active':''} onClick={()=>setHud('history')}><Landmark size={15}/>史实档案</button></div>
   {hud==='build'?<>
    <div className="panel-section"><div className="eyebrow">YOUR NEXT CONNECTION</div><h2>把城市，连在一起。</h2><p className="muted">选择制式，沿地图连续落站。</p>
     <label className="field-label">车辆制式 <span>站台自动适配</span></label>
     <div className="formation-grid">{Object.entries(FORMATIONS).map(([key,f])=><button key={key} data-testid={'formation-'+key} className={s.formation===key?'chosen':''} onClick={()=>s.set({formation:key as Formation})}><strong>{FORMATION_LABELS[key as Formation][0]}</strong><small>{key==='IC'?'IC':key} · {f.speed} km/h</small><small>{FORMATION_LABELS[key as Formation][1]}</small>{s.formation===key&&<Check size={12}/>}</button>)}</div>
     <div className="formation-detail">{FORMATIONS[s.formation].description}<span>{FORMATIONS[s.formation].platform}m 站台</span></div>
     <div className="color-row"><span>线路色</span>{colors.map(color=><button key={color} className={s.color===color?'selected':''} style={{background:color}} aria-label={'线路颜色 '+color} onClick={()=>s.set({color})}/>)}</div>
     <button className="primary new-line" onClick={s.newLine} data-testid="new-line-secondary"><Plus size={17}/>新建线路<kbd>B</kbd></button>
    </div>
    <div className="network-head"><span>我的线网</span><small>{s.blueprint.lines.length} 条线 · {stationCount} 座站</small></div>
    <div className="network-list">{!s.blueprint.lines.length?<div className="empty-network"><Waypoints size={31}/><strong>第一站，由你决定</strong><p>从深南大道到深圳湾<br/>画出属于你的轨道网络。</p></div>:s.blueprint.lines.map(l=><div key={l.id} className={'line-card '+(s.activeLine===l.id?'selected-line':'')}>
     <div className="line-card-head"><i style={{background:l.color}}/><button onClick={()=>{s.set({activeLine:l.id});if(l.stations[0])window.__SZ_MAP?.easeTo({center:l.stations[0].position,zoom:13,padding:{right:0,left:0,top:0,bottom:0}});}}>{l.name}</button><small>{l.formation}</small><button className="small-icon" title="删除此线路" onClick={()=>{s.edit(b=>{const ids=new Set(l.stations.map(st=>st.id));b.lines=b.lines.filter(v=>v.id!==l.id);b.passages=b.passages.filter(p=>!ids.has(p.from)&&!ids.has(p.to||''));b.depots.forEach(d=>{if(d.connection&&ids.has(d.connection.stationId))delete d.connection;});});s.set({activeLine:null,selection:null,tool:'select'});}}><Trash2 size={12}/></button></div>
     <div className="line-stats">{l.stations.length} 站 <span>·</span> {((lineLengths.get(l.id)||0)/1000).toFixed(2)} km<button onClick={()=>campaign.game?.network.lines.some(v=>v.id===l.id)?s.extendLine(l,l.stations.at(-1)!.id):s.set({tool:'build',activeLine:l.id,selection:null,notice:'连续点击地图，延伸当前线路'})}>延伸 <ArrowUpRight size={12}/></button></div>
     {l.stations.map((st,i)=><button key={st.id} className={'station-row '+(selectedStation?.id===st.id?'current':'')} onClick={()=>stationSelect(st.id)}><span className="station-node" style={{borderColor:l.color}}/><span>{st.name}</span>{(i===0||i===l.stations.length-1)&&<small>终点</small>}<ChevronRight size={12}/></button>)}
    </div>)}</div>
    <div className="left-bottom"><span className="live-dot"/>蓝图自动保存在本机<small>每次编辑，自动保存</small></div>
   </>:<>
    <div className="archive-search"><Search size={15}/><input placeholder="线路 / 站名 / 分期" aria-label="搜索史实档案" value={search} onChange={e=>setSearch(e.target.value)}/></div>
    <div className="archive-filters">{[['all','全部'],['open','开通'],['build','在建'],['plan','规划']].map(([v,t])=><button className={archiveFilter===v?'active':''} key={v} onClick={()=>setArchiveFilter(v)}>{t}</button>)}</div>
    <div className="archive-count">截至 {dateForYear(s.year)} <span>{filteredRecords.length} 项档案</span></div>
    <div className="archive-list">{filteredRecords.map(r=><button className={'archive-card '+(record?.id===r.id?'current':'')} key={r.id} onClick={()=>historySelect(r)}><div><i style={{background:r.color}}/><strong>{r.name}</strong><ChevronRight size={13}/></div><p>{r.title}</p><small>{r.date} <span>{r.status==='operated'?'已开通':r.status==='under_construction'?'在建':'公开方案'}</span></small></button>)}{!filteredRecords.length&&<p className="muted empty-archive">这个年代尚无匹配线路档案。<br/>可拖动底部年代滑块继续探索。</p>}</div>
   </>}
  {hud==='build'&&campaign.planning&&<section className={'cost-card glass '+(s.selection?'compact-cost':'')} data-testid="cost-summary">
   <div className="cost-top"><span><Layers3 size={15}/>工程蓝图概算</span><small>实时</small></div>
   <div className="cost-main"><div><strong>{money(metrics.cost)}</strong><span>亿元</span></div><small>预估总造价</small></div>
   <div className="cost-stats"><div><strong>{(metrics.length/1000).toFixed(2)}<small> km</small></strong><span>线网里程</span></div><div><strong>{stationCount}<small> 座</small></strong><span>规划车站</span></div><div><strong>{money(metrics.demolition)}</strong><span>拆迁补偿 / 亿</span></div></div>
   <div className="method-bar">{Object.entries(METHODS).map(([k,v])=><span key={k} style={{background:v.color,width:(metrics.length?metrics.portions[k as keyof typeof metrics.portions]/metrics.length*100:25)+'%'}}/>)}</div>
   <div className="method-legend">{Object.entries(METHODS).map(([k,v])=><span key={k}><i style={{background:v.color}}/>{v.label.replace('明挖','').replace('深埋','')}{metrics.length>0&&<small>{Math.round(metrics.portions[k as keyof typeof metrics.portions]/metrics.length*100)}%</small>}</span>)}</div>
   {!s.selection&&<div className="cost-breakdown"><span>轨道 {money(metrics.track-metrics.demolition)}</span><span>站体配线 {money(metrics.stations)}</span><span>通道段场 {money(metrics.passages+metrics.depots)}</span></div>}
   <BuildAction/>
  </section>}
  </aside>}
  <div className="map-caption"><span>SHENZHEN, CHINA</span><h1>{s.xray?'城市之下，精修每一米。':'让每一段路，都有新的可能。'}</h1><p>{s.xray?'UNDERGROUND / X-RAY ENGINEERING':'22° 32′ N   114° 03′ E'}</p></div>
  {s.selection&&<aside className="inspector glass" data-testid="inspector">
   <div className="inspector-head"><span>{record?<><Landmark size={15}/>史实深圳 · 档案</>:<><ScanLine size={15}/>地下 X-Ray · 精修</>}</span><button title="关闭检视" aria-label="关闭检视" onClick={()=>s.set({selection:null,tool:'select',passageStart:null})}><X size={17}/></button></div>
   <div className="inspector-body">
   {selectedStation&&<>
    {selectedLine&&campaign.game?.network.lines.some(l=>l.id===selectedLine.id)&&(selectedLine.stations[0].id===selectedStation.id||selectedLine.stations.at(-1)?.id===selectedStation.id)&&<button className="extend-line primary" onClick={()=>s.extendLine(selectedLine,selectedStation.id)}>+ 延伸此线</button>}<span className="mini-badge" style={{color:selectedLine?.color}}>{selectedLine?.name} · {selectedLine?.formation}</span>
    <input className="station-name-input" aria-label="车站名称" value={selectedStation.name} onChange={e=>s.stationEdit(selectedStation.id,{name:e.target.value})}/>
    <div className="detail-inline"><span>{selectedStation.platform}m 站台</span><span>默认 4 出入口</span></div>
    <div className="section-title"><Settings2 size={14}/>站厅布局</div>
    <div className="range-label"><span>站厅朝向</span><b>{Math.round(selectedStation.angle)}°</b></div><input type="range" min="-180" max="180" value={selectedStation.angle} aria-label="站厅朝向" onChange={e=>s.stationEdit(selectedStation.id,{angle:Number(e.target.value)})}/>
    <div className="section-title"><CornerDownRight size={14}/>通道手绘</div>
    <div className="two-buttons"><button className={s.tool==='entrance'?'chosen':''} onClick={()=>s.set({tool:'entrance',passageStart:selectedStation.id,notice:'点击道路另一侧落出口；或从站厅边缘按住鼠标拉出地下通道'})}><MoveUpRight size={15}/>拉出入口</button><button className={s.tool==='transfer'?'chosen':''} onClick={()=>s.set({tool:'transfer',passageStart:selectedStation.id,notice:'点击另一条线路站厅，或从本站拖至目标站厅'})}><GitBranch size={15}/>付费区换乘</button></div>
    <div className="passage-list">{s.blueprint.passages.filter(p=>p.from===selectedStation.id||p.to===selectedStation.id).map(p=><div key={p.id}><i className={p.kind}/><span>{p.kind==='transfer'?'付费换乘':'地下出入口'}</span><b>{Math.round(pathLength(p.points))}m</b><button title="删除通道" onClick={()=>s.edit(b=>{b.passages=b.passages.filter(v=>v.id!==p.id);})}><X size={12}/></button></div>)}</div>
    {campaign.planning&&campaign.game?.network.lines.flatMap(l=>l.stations).filter(st=>distance(st.position,selectedStation.position)<200&&!s.blueprint.passages.some(p=>p.from===selectedStation.id&&p.to===st.id)).map(st=><button className="connect-existing" key={st.id} onClick={()=>s.edit(b=>{b.anchors??=[];if(!b.anchors.some(a=>a.id===st.id))b.anchors.push(structuredClone(st));const from=stationPolygon(selectedStation)[1];b.passages.push({id:crypto.randomUUID(),from:selectedStation.id,to:st.id,kind:'transfer',points:[from,midpoint(from,st.position),st.position]});})}>连接既有 {st.name} · 付费换乘通道</button>)}
    {transfers.map(t=><div className={'transfer-status '+(t.paid?'paid':'')} key={t.station.id}><GitBranch size={14}/><span>{t.station.name}<small>{t.paid?'站内付费区换乘':t.tooLong?'通道过长 · 出闸步行换乘':'需出闸地面步行换乘'}</small></span><b>{t.distance}m</b>{!t.paid&&<button aria-label={'连接 '+t.station.name+' 付费换乘'} onClick={()=>{s.passage(selectedStation.id,t.station.position,t.station.id);s.set({notice:campaign.planning?'付费换乘已加入蓝图':'换乘改造已动工 · 点击快进施工至通车'});}}>接通</button>}</div>)}
    <div className="section-title"><Waypoints size={14}/>车站配线升级</div><div className="track-options">{Object.entries(TRACKS).map(([key,label])=><button key={key} className={selectedStation.trackwork===key?'selected':''} onClick={()=>s.stationEdit(selectedStation.id,{trackwork:key as Trackwork})}><span className="radio">{selectedStation.trackwork===key&&<i/>}</span>{label}{selectedStation.trackwork===key&&<Check size={13}/>}</button>)}</div>
    <button className="danger-text" onClick={removeSelection}><Trash2 size={13}/>移除此站</button>
   </>}
   {segment&&segmentInfo&&selectedLine&&<>
    <span className="mini-badge" style={{color:selectedLine.color}}>{selectedLine.name}</span><h2>区间曲线精修</h2><p className="muted segment-names">{selectedLine.stations.find(st=>st.id===segment.from)?.name} <span>→</span> {selectedLine.stations.find(st=>st.id===segment.to)?.name}</p>
    <div className="engineering-grid"><div><small>最小曲线半径</small><strong>{segmentInfo.radius>99999?'∞':Math.round(segmentInfo.radius)}<span>m</span></strong></div><div><small>曲线限速</small><strong>{segmentInfo.speed}<span>km/h</span></strong></div><div><small>区间长度</small><strong>{(segmentInfo.length/1000).toFixed(2)}<span>km</span></strong></div><div><small>区间概算</small><strong>{money(segmentInfo.cost)}<span>亿</span></strong></div></div>
    <div className="hint-row"><Waypoints size={16}/><span>拖动地图上的青色控制点<br/>调整曲线、限速与造价</span></div>
    <div className="section-title">敷设方式</div><button className={'auto-method '+(segment.method==='auto'?'chosen':'')} onClick={()=>s.segmentEdit(segment.id,{method:'auto'})}><Check size={14}/><span>智能判定<strong>{METHODS[segmentInfo.automatic].label}</strong></span><small>{segmentInfo.reason}</small></button>
    <div className="method-options">{Object.entries(METHODS).map(([key,v])=><button key={key} className={segment.method===key?'chosen':''} onClick={()=>s.segmentEdit(segment.id,{method:key as Method})}><i style={{background:v.color}}/><span>{v.label}</span><small>{v.rate} 亿/km</small></button>)}</div>
    {segmentInfo.demolition>0&&<div className="demolition"><strong>{segmentInfo.hits.length} 栋建筑受影响</strong><p>地图已标红拆迁范围</p><div>拆迁补偿<b>{money(segmentInfo.demolition)} 亿</b></div></div>}
   </>}
   {depot&&<><span className="mini-badge">DEPOT / 车辆基地</span><h2>{depot.name}</h2><div className="engineering-grid"><div><small>用地面积</small><strong>{(area(depot.polygon)/10000).toFixed(1)}<span>万 m²</span></strong></div><div><small>最大驻车</small><strong>{depotCapacity(depot.polygon)}<span>列</span></strong></div></div><p className="muted">{depot.connection?'入段线已连接正线':'连接正线后，车辆段即可接收列车。'}</p><button className="primary" onClick={()=>s.set({tool:'depot-connect',notice:'点击正线车站，拉出车辆段入段线'})}><GitBranch size={16}/>{depot.connection?'调整入段线':'连接正线'}</button><button className="danger-text" onClick={removeSelection}><Trash2 size={13}/>移除此车辆段</button></>}
   {record&&<>
    <span className="mini-badge" style={{color:record.color}}>{record.name}</span><h2>{s.selection?.kind==='history'&&s.selection.stationId?hs?.name:record.title}</h2><div className="detail-inline"><span>{record.date}</span><span>{record.status==='operated'?'已开通':record.status==='under_construction'?'在建工程':record.status==='historical_context'?'历史节点':'公开规划方案'}</span></div>
    <div className="section-title">分期档案</div><p className="history-copy">{record.opening}</p>
    <div className="section-title">{hs?'站区与工程':'城市轨道记事'}</div><p className="history-copy">{hs?.explanation||record.outcome}</p>
    {historicalEvidence.length>0&&<><div className="section-title">换乘组织</div>{historicalEvidence.map((e,i)=><div className={'evidence '+(e.open===false?'restricted':'')} key={i}><strong>{e.lines.join(' / ')} 号线 {e.open===false?'· 非付费区换乘':''}</strong><p>{e.note||e.confirmed||e.boundary}</p></div>)}</>}
    {hs&&<button className="audio-button" onClick={()=>play(hs.name)} disabled={!history?.clips.some(c=>c.name===hs.name)}><Volume2 size={17}/><span>{audioState||'播放普通话报站'}</span><small>OGG</small></button>}
    <details className="sources"><summary>查看官方出处 <ArrowUpRight size={12}/></summary><a href={record.source} target="_blank" rel="noreferrer">{record.sourceTitle||'分期官方资料'} <ArrowUpRight size={12}/></a>{hs?.contextSource&&hs.contextSource!==record.source&&<a href={hs.contextSource} target="_blank" rel="noreferrer">站点 / 施工资料 <ArrowUpRight size={12}/></a>}{historicalEvidence.filter(e=>e.source).map((e,i)=><a href={e.source} target="_blank" rel="noreferrer" key={i}>{e.lines.join('/')} 号线换乘记录 <ArrowUpRight size={12}/></a>)}</details>
    <div className="record-stations">{record.stations.map(st=><button key={st.id} className={hs?.id===st.id?'current':''} onClick={()=>{s.set({selection:{kind:'history',id:record.id,stationId:st.id}});window.__SZ_MAP?.easeTo({center:st.position,zoom:14,padding:{right:350,left:0,top:0,bottom:0},duration:700});}}><MapPin size={12}/>{st.name}</button>)}</div>
   </>}
   </div>
  </aside>}
  <div className="vertical-tools glass"><button title="深圳全景" aria-label="深圳全景" onClick={()=>{s.set({selection:null,xray:false});window.__SZ_MAP?.easeTo({center:[114.04,22.61],zoom:11.1,pitch:48,bearing:-18,padding:{left:0,right:0,top:0,bottom:0},duration:900});}}><Maximize size={17}/></button><button title="正北朝向" aria-label="正北朝向" onClick={()=>window.__SZ_MAP?.easeTo({bearing:0,duration:500})}><Compass size={19}/></button><button title="放大" aria-label="放大" onClick={()=>window.__SZ_MAP?.zoomIn()}>+</button><button title="缩小" aria-label="缩小" onClick={()=>window.__SZ_MAP?.zoomOut()}>−</button></div>
  <PitchControl/>
  <div className="tool-dock glass">
   <button data-testid="new-line" className={s.tool==='build'?'active':''} onClick={()=>{closePanels();setHud('build');if(campaign.planning&&activeLine)s.set({tool:'build',selection:null});else s.newLine();}}><Route size={20}/>修地铁 <kbd>B</kbd></button>
   <button className={s.tool==='depot'?'active':''} onClick={()=>{closePanels();s.set({tool:'depot',depotDraft:[],xray:false,notice:'在金色推荐圈附近空地圈建车辆段 · Enter 闭合'});}}><Warehouse size={20}/>建车辆段</button>
   <button className={s.xray?'active':''} aria-label="地下 X-Ray" onClick={()=>s.set({xray:!s.xray})}><ScanLine size={20}/>地下透视 <kbd>X</kbd></button><div className="dock-divider"/>
   <button className={hud==='analysis'?'active':''} onClick={()=>{closePanels();setHud(hud==='analysis'?'none':'analysis');}}><Waypoints size={20}/>客流 / 等时圈 / 覆盖</button>
   <button className={s.ghost?'active':''} aria-label="史实深圳透视镜" aria-pressed={s.ghost} onClick={()=>{closePanels();setHud(hud==='history'?'none':'history');s.set({ghost:!s.ghost});}}><Landmark size={20}/>史实深圳透视镜</button><div className="dock-divider"/>
   <button aria-label="撤销" disabled={!s.past.length} onClick={s.undo}><Undo2 size={18}/></button><button aria-label="重做" disabled={!s.future.length} onClick={s.redo}><Redo2 size={18}/></button>
  </div>
  {hud==='analysis'&&<div className="analysis-popover glass"><small>看见城市如何流动</small>{([['none','收起客流图层'],['od','客流与断面'],['iso','15 / 30 / 45 分钟等时圈'],['coverage','800m 车站覆盖']] as const).map(([layer,label])=><button key={layer} className={operations.layer===layer?'active':''} onClick={()=>operations.set({layer})}>{label}</button>)}<button onClick={()=>{closePanels();operations.set({followMode:true});window.__SZ_OPS?.follow();}}>跟随一位市民 →</button></div>}
  {hud==='history'&&!s.selection&&<div className="history-years glass"><span>史实年份 {s.year}</span><input type="range" min="1992" max="2026" value={s.year} aria-label="史实年代" onChange={e=>s.set({year:+e.target.value,ghost:true})}/><button onClick={save}>导出蓝图</button><button onClick={()=>file.current?.click()}>读取蓝图</button></div>}
  {s.tool==='depot'&&<div className="depot-site-guide glass"><b>车辆基地扩容</b><p>金色推荐圈已避开水域与建筑。圈建空地，连接正线，即可提升配属。</p><button onClick={()=>{const sites=recommendedDepotSites(),p=sites[0]?.[0];if(p)window.__SZ_MAP?.flyTo({center:p,zoom:13,pitch:42,padding:{left:0,right:0,top:0,bottom:0},duration:800});}}>查看外围推荐空地 →</button></div>}
  <MicroGuide/>
  <div className="statusbar"><div><span className="status-indicator"/>{s.notice}{s.tool==='depot'&&<button onClick={s.finish}>完成圈地 <kbd>Enter</kbd></button>}</div><span>© OpenStreetMap contributors <b>·</b> 深圳离线城市包</span></div>
  {showHelp&&<div className="help-card glass"><div><h3>在深圳，画下一条新线路</h3><button aria-label="关闭指南" onClick={()=>setShowHelp(false)}><X size={16}/></button></div><p><kbd>B</kbd> 新建线路，移动鼠标点亮楼群，点击落站后用底部「✓ 建成通车」开通。<kbd>Enter</kbd> 也可确认通车。</p><p>点击蓝图车站或区间进入 X-Ray。拖动控制点改曲线；旋转站厅，拉出入口和付费换乘通道。</p><p>WASD / 方向键平移 · Shift 加速；Q/E 旋转 · R/F 俯仰 · Z/C 缩放 · X 地下透视。按住中键拖动旋转与俯仰，滚轮围绕光标缩放。</p><p><kbd>Ctrl+Z</kbd> 撤销 · <kbd>Ctrl+Y</kbd> 重做 · <kbd>Esc</kbd> 退出当前工具。</p><p>车辆段：点击圈地，Enter 闭合，再连接正线车站。</p></div>}
  {!history&&!error&&<div className="boot"><TrainFront size={42}/><h1>造一座地铁：深圳</h1><p>正在打开本地城市包…</p></div>}
 </div>;
}
