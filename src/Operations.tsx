import {useState} from 'react';
import {Users,Timer,X,LocateFixed} from 'lucide-react';
import {useStore} from './store';
import {useCampaign,operativeBlueprint} from './campaign/state';
import {book} from './campaign/model';
import {useOperations,updateSchedule,follow} from './simulation/client';
import {defaultSchedule} from './simulation/types';
import {scheduleError} from './simulation/kernel';
import {requiredFleet} from './intuitive';
import {depotCapacity} from './engine';
const duration=(n:number)=>`${Math.floor(n/60)}分${Math.round(n%60)}秒`;
const phases={walk:'步行中',queue:'站台候车',ride:'车内通勤',transfer:'换乘步行',arrived:'已抵达',ground:'转地面'};
export default function Operations(){
 const o=useOperations(),s=useStore(),g=useCampaign(),[selected,setSelected]=useState(''),[short,setShort]=useState(''),[express,setExpress]=useState(false),bp=operativeBlueprint();
 const line=bp.lines.find(l=>l.id===selected)||bp.lines[0],cfg=line?(o.schedules.find(c=>c.lineId===line.id)||defaultSchedule(line.id)):null,snap=o.snapshot,citizen=snap?.citizen;
 const target=line?.stations.find(st=>st.id===(short||cfg?.shortTurn)),needsTurn=target&&!['turnback','double'].includes(target.trackwork),needsPassing=express&&!line?.stations.some(st=>st.trackwork==='passing');
 const slots=line?Math.max(6,bp.depots.filter(d=>line.stations.some(st=>st.id===d.connection?.stationId)).reduce((n,d)=>n+depotCapacity(d.polygon),0)):6,required=line&&cfg?requiredFleet(line,cfg.peak):6;
 const upgrade=(kind:'turnback'|'passing')=>{const st=kind==='turnback'?target:(line?.stations.slice(1,-1).find(st=>st.id!==target?.id&&st.trackwork!=='turnback')||line?.stations.find(st=>st.id!==target?.id&&st.trackwork!=='turnback'));if(!st||!line)return;g.mutate(c=>{const cost=kind==='turnback'?.6:1.2;if(!c.infinite&&c.cash<cost)throw Error('配线升级资金不足，请点击资金账本融资');const station=c.network.lines.flatMap(l=>l.stations).find(x=>x.id===st.id);if(!station)throw Error('请选择通车车站');station.trackwork=kind;book(c,'CAPEX',station.name+(kind==='turnback'?' · 折返渡线':' · 四线越行站台'),-cost);});if(useCampaign.getState().error)return;updateSchedule(line.id,kind==='turnback'?{shortTurn:st.id}:{express:true});};
 return <>
 {o.panel&&<aside className="schedule-drawer glass" aria-label="运力与交路"><header><div><small>每一班，刚刚好</small><h2>运力与交路</h2></div><button aria-label="关闭调度面板" onClick={()=>o.set({panel:false})}><X size={18}/></button></header>
 <select aria-label="运营线路" value={line?.id||''} onChange={e=>{setSelected(e.target.value);setShort('');setExpress(false);}}>{bp.lines.map(l=><option key={l.id} value={l.id}>{l.name} · {l.formation}</option>)}</select>
 {!line&&<p className="schedule-note">首条线路竣工后，就可以在这里调整发车密度。</p>}
 {line&&cfg&&<>
 <div className="density-hero"><span>发车密度</span><strong>每 {duration(cfg.peak)} 一班</strong><input aria-label="发车密度" type="range" min="30" max="600" step="15" value={630-cfg.peak} onChange={e=>{const peak=630-Number(e.target.value),fleet=requiredFleet(line,peak);updateSchedule(line.id,{peak,normal:Math.min(3600,peak*2),low:Math.min(3600,peak*3),purchased:Math.max(cfg.purchased,fleet)});}}/><div><small>稀疏省电</small><small>密集高运量</small></div><p>自动配齐所需车辆 · 需 {required} 列 / 可上线 {slots} 列</p></div>
 {required>slots&&<div className="depot-guidance"><b>基础正线存车可上线 6 列</b><p>接入车辆基地，解锁 20–40+ 列高密度配属与上盖 TOD。</p><button onClick={()=>{o.set({panel:false});s.set({tool:'depot',depotDraft:[],selection:null,notice:'外围金色推荐圈为空地候选 · 圈建车辆段后连接正线'});}}>在推荐空地圈建车辆段 →</button></div>}
 <div className="schedule-live">{snap?.lines.filter(l=>l.id===line.id).map(l=><div key={l.id}><b>{l.trains} 列运行 · 准点 {l.punctuality.toFixed(0)}%</b><p>满载 {l.peakLoad.toFixed(0)}% · {l.bottleneck}候车 {l.waiting} 人</p></div>)}</div>
 <h4>区间小交路</h4><select aria-label="小交路折返点" value={short||cfg.shortTurn} onChange={e=>{setShort(e.target.value);const st=line.stations.find(s=>s.id===e.target.value);if(!st||['turnback','double'].includes(st.trackwork))updateSchedule(line.id,{shortTurn:e.target.value});}}><option value="">全程运行</option>{line.stations.slice(1,-1).map(st=><option key={st.id} value={st.id}>{st.name}</option>)}</select>
 {needsTurn&&<button className="infrastructure-upgrade" onClick={()=>upgrade('turnback')}>一键加建折返渡线 · ¥0.6亿</button>}
 <label className="check-row"><input aria-label="大站快车" type="checkbox" checked={express||cfg.express} onChange={e=>{setExpress(e.target.checked);if(!e.target.checked||line.stations.some(st=>st.trackwork==='passing'))updateSchedule(line.id,{express:e.target.checked});}}/>大站快车越行</label>
 {needsPassing&&<button className="infrastructure-upgrade" onClick={()=>upgrade('passing')}>一键扩建四线越行站台 · ¥1.2亿</button>}
 {scheduleError(bp,line,cfg)&&<p className="schedule-warning">{scheduleError(bp,line,cfg)}</p>}
 <details className="fine-tuning"><summary>精细分时段、跨线与票价微调</summary><h4>发车间隔 / 秒</h4><div className="schedule-grid">{(['peak','normal','low'] as const).map((k,i)=><label key={k}>{['高峰','平峰','低峰'][i]}<input aria-label={['高峰间隔','平峰间隔','低峰间隔'][i]} type="number" min="30" max="3600" value={cfg[k]} onChange={e=>updateSchedule(line.id,{[k]:Math.max(30,Math.min(3600,+e.target.value))})}/></label>)}</div>
 <div className="schedule-grid two"><label>编组节数<select aria-label="编组节数" value={cfg.cars} onChange={e=>updateSchedule(line.id,{cars:+e.target.value})}>{[4,6,8].map(n=><option key={n}>{n}</option>)}</select></label><label>已购车辆 / 列<input aria-label="已购车辆" type="number" min="0" max="300" value={cfg.purchased} onChange={e=>updateSchedule(line.id,{purchased:Math.max(0,Math.min(300,+e.target.value))})}/></label></div>
 <label>跨线贯通<select aria-label="跨线贯通" value={cfg.through} onChange={e=>updateSchedule(line.id,{through:e.target.value})}><option value="">本线独立运营</option>{bp.lines.filter(l=>l.id!==line.id).map(l=><option key={l.id} value={l.id}>{l.name} · {l.formation}</option>)}</select></label>
 <h4>分段票价</h4><select aria-label="计价方式" value={cfg.fareMode} onChange={e=>updateSchedule(line.id,{fareMode:e.target.value as 'flat'|'distance'})}><option value="flat">一票制</option><option value="distance">按里程分段计价</option></select><div className="schedule-grid two"><label>起步票价 / 元<input aria-label="起步票价" type="number" min="0" step=".5" value={cfg.fare} onChange={e=>updateSchedule(line.id,{fare:Math.max(0,+e.target.value)})}/></label><label>里程单价 / 元/km<input aria-label="里程单价" disabled={cfg.fareMode==='flat'} type="number" min="0" step=".05" value={cfg.perKm} onChange={e=>updateSchedule(line.id,{perKm:Math.max(0,+e.target.value)})}/></label></div></details>
 </>}</aside>}
 {o.followMode&&<aside className="commuter-card glass" aria-label="市民通勤跟随卡"><header><Users size={18}/><h3>跟随一位深圳市民</h3><button aria-label="关闭市民跟随" onClick={()=>o.set({followMode:false})}><X size={16}/></button></header>{citizen?<><div className="citizen-heading"><span>市民 #{citizen.id} · {citizen.district}</span><b>{phases[citizen.phase]}</b></div><div className="citizen-summary"><span><Timer size={14}/>{duration(citizen.elapsed)}</span><span>票价 ¥{citizen.fare.toFixed(1)}</span></div><p className="saving">{citizen.advice}</p><div className="journey-chain">{citizen.legs.map((l,i)=><div key={i} className={i===citizen.stage?'current':''}><i/><span>{l.label}</span><b>{duration(l.seconds)}</b></div>)}</div><footer>地面公交 {duration(citizen.ground)} · 第 {citizen.missed+1} 趟上车</footer><div className="follow-actions"><button onClick={()=>follow()}>抽选痛点市民</button><button onClick={()=>o.set({cameraFollow:!o.cameraFollow})}><LocateFixed size={14}/>{o.cameraFollow?'暂停镜头':'跟随镜头'}</button></div></>:<><p>点击建筑或站台队列，查看完整通勤链。</p><button onClick={()=>follow()}>抽选痛点市民</button></>}</aside>}
 </>;
}
