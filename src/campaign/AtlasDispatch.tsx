import {useState} from 'react';
import {TrainFront,X,GitBranch,Building2} from 'lucide-react';
import {distance,transferStatus,TRACKS,depotCapacity} from '../engine';
import {lineStorageSlots} from '../simulation/kernel';
import {TOD_TIERS,TRAIN_PRICE,defaultSchedule,type TodTier} from '../simulation/types';
import {updateSchedule,useOperations} from '../simulation/client';
import {useStore} from '../store';
import type {Line,Station,Trackwork} from '../types';
import {showNetwork,useCampaign} from './state';
import {todMonthlyIncome} from './model';

export function TodInvestment({id,tiers}:{id:string;tiers:TodTier[]}){
 const game=useCampaign(g=>g.game)!;
 const traffic=useOperations(o=>o.snapshot?.stationTraffic);
 const existing=game.tod.find(t=>t.stationId===id);
 return <section className="dispatch-tod" aria-label="轨道加物业 TOD">
  <small>TOD 物业{existing?' · 月收益 ¥'+todMonthlyIncome(game.network,existing,traffic||{}).toFixed(2)+' 亿':''}</small>
  {tiers.map(tier=>{
   const option=TOD_TIERS[tier],price=option.cost-(existing?.cost||0);
   if(price<0)return null;
   return <button key={tier} className="atlas-list-button" disabled={price===0}
    onClick={()=>useCampaign.getState().tod(id,tier)}>
    <Building2 size={14}/>{option.label} · {price===0?'已运营':(existing?'补差 ':'')+'¥'+price.toFixed(1)+' 亿'}
   </button>;
  })}
 </section>;
}

export function AtlasDispatch({line,station,onClose}:{line:Line;station?:Station;onClose:()=>void}){
  const game=useCampaign(g=>g.game)!;
  const snapshot=useOperations(o=>o.snapshot);
  const schedule=useOperations(o=>o.schedules.find(s=>s.lineId===line.id));
  const cfg=schedule||{...defaultSchedule(line.id),cars:line.formation==='8A'?8:6};
  const stats=snapshot?.lines.find(l=>l.id===line.id);
  const [interval,setInterval]=useState<number|null>(null);
  const shown=interval??cfg.peak;
  const central=station&&line.stations.indexOf(station)>0&&line.stations.indexOf(station)<line.stations.length-1
    ?station:line.stations[Math.floor(line.stations.length/2)];
  const canShort=line.stations.length>=3;
  const canExpress=line.stations.length>=5;
  const patch=(value:Parameters<typeof updateSchedule>[1])=>updateSchedule(line.id,{cars:cfg.cars,...value});
  const upgrade=(id:string,trackwork:Trackwork)=>{
    if(useCampaign.getState().planning){const selection=useStore.getState().selection;showNetwork();useStore.getState().set({selection});}
    useStore.getState().stationEdit(id,{trackwork});
    return !useCampaign.getState().error;
  };
  const waiting=station?snapshot?.stationQueues?.[station.id]||0:stats?.waiting||0;
  const depots=game.network.depots.filter(d=>line.stations.some(s=>s.id===d.connection?.stationId));
  const peers=station?transferStatus(game.network,station).filter(peer=>distance(station.position,peer.station.position)<=500):[];
  return <aside className="atlas-card atlas-dispatch" data-testid="dispatch-card" data-atlas-chrome>
    <header><span className="atlas-line" style={{color:line.color}}><TrainFront size={16}/>{line.name}</span><button aria-label="关闭调车" onClick={onClose}><X size={16}/></button></header>
    <h2>{station?.name||'线路调度'}</h2>
    <div className="dispatch-metrics"><b>{waiting.toLocaleString()} 人候车</b></div>
    <small className="dispatch-storage">运行 {stats?.trains||0} 列 / 配属 {cfg.purchased} 列 · 存车位上限 {lineStorageSlots(game.network,line)} 列</small>
    <label className="atlas-slider">高峰发车间隔 <output>{shown} 秒</output>
      <input aria-label="高峰发车间隔" type="range" min="30" max="480" step="15" value={shown}
        onChange={e=>setInterval(+e.target.value)} onPointerUp={()=>{if(interval!==null){patch({peak:interval,normal:interval*2,low:interval*3});setInterval(null);}}}
        onKeyUp={()=>{if(interval!==null){patch({peak:interval,normal:interval*2,low:interval*3});setInterval(null);}}}/>
    </label>
    <div className="atlas-actions"><button disabled={cfg.purchased>=300} onClick={()=>patch({purchased:cfg.purchased+1})}>增购 1 列 · ¥{TRAIN_PRICE.toFixed(2)} 亿</button></div>
    <label className="atlas-field">运行方式
      <select value={cfg.express?'express':cfg.shortTurn?'short':'local'} onChange={e=>{
        if(e.target.value==='local'){patch({shortTurn:'',express:false});return;}
        if(e.target.value==='short'&&central){
          if(['turnback','double'].includes(central.trackwork)||upgrade(central.id,'turnback'))patch({shortTurn:central.id,express:false});
        }else if(e.target.value==='express'&&central){
          if(line.stations.some(s=>s.trackwork==='passing')||upgrade(central.id,'passing'))patch({shortTurn:'',express:true});
        }
      }}><option value="local">全程站站停</option><option value="short" disabled={!canShort}>核心段小交路 · 自动配置折返</option><option value="express" disabled={!canExpress}>大站快车 · 自动配置越行</option></select>
    </label>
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
      {peers.map(peer=><button className="atlas-list-button" key={peer.station.id} disabled={peer.paid} onClick={()=>{showNetwork();useStore.getState().passage(station.id,peer.station.position,peer.station.id);}}>
        <GitBranch size={15}/>{peer.paid?'已接通':'接通付费区'} · {peer.station.name}
      </button>)}
      <TodInvestment id={station.id} tiers={['community','hub']}/>
      {useStore.getState().xray&&<label className="atlas-field">站厅配线<select value={station.trackwork} onChange={e=>{const mode=e.target.value as Trackwork;useStore.getState().stationEdit(station.id,{trackwork:mode});}}>
        {Object.entries(TRACKS).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>}
    </>}
    <footer><button onClick={()=>{showNetwork();useStore.getState().set({xray:true,selection:station?{kind:'station',id:station.id}:null});if(station)window.__SZ_MAP?.easeTo({center:station.position,zoom:15.5,pitch:38,duration:550});}}>精修站厅 / 配线</button></footer>
  </aside>;
}
