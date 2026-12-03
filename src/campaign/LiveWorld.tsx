import {useShallow} from 'zustand/react/shallow';
import {useEffect,useState} from 'react';
import {useCampaign} from './state';
import {useOperations} from '../simulation/client';
import {useStore} from '../store';
import {HOTSPOTS} from './objectives';

export function WorldClock(){
 const date=useCampaign(useShallow(g=>({year:g.game?.year,month:g.game?.month}))),progress=useCampaign(g=>g.clockProgress),speed=useOperations(o=>o.speed);
 return <div className="world-clock" aria-label="统一世界时钟"><div><b>{date.year?`${date.year}.${String((date.month||0)+1).padStart(2,'0')}`:'深圳'}</b><progress aria-label="本月进度" value={progress} max={1}/></div><div className="speed-control">{[0,1,2,4].map(value=><button key={value} aria-pressed={speed===value} className={speed===value?'active':''} onClick={()=>useOperations.getState().set({speed:value,enabled:true})}>{value?`${value}×`:'暂停'}</button>)}</div></div>;
}

export default function MicroGuide(){
 const g=useCampaign(useShallow(g=>({game:g.game,menu:g.menu,planning:g.planning,mutate:g.mutate}))),s=useStore(),[skipped,setSkipped]=useState(()=>localStorage.getItem('sz-guide12-dismissed')==='1'),c=g.game;
 const active=!!c&&!g.menu&&c.grants[0]===1998&&!c.network.lines.length&&!c.projects.length&&!c.guideDismissed&&!skipped;
 const count=g.planning?s.blueprint.lines.reduce((n,l)=>n+l.stations.length,0):0,step=s.tool==='build'?2:count>=2?3:1;
 useEffect(()=>{document.documentElement.dataset.guide=active?String(step):'';if(!active||step!==2){window.dispatchEvent(new CustomEvent('sz-guide-targets',{detail:[]}));return;}
 const targets=['罗湖口岸','华强北','福田中心区'].map(name=>HOTSPOTS.find(h=>h.name===name)!.position);window.dispatchEvent(new CustomEvent('sz-guide-targets',{detail:targets}));return()=>{window.dispatchEvent(new CustomEvent('sz-guide-targets',{detail:[]}));};},[active,step]);
 useEffect(()=>{if(c?.guideDismissed||c?.projects.length){localStorage.setItem('sz-guide12-dismissed','1');setSkipped(true);}},[c?.guideDismissed,c?.projects.length]);
 if(!active)return null;
 return <div className={`micro-guide glass guide-step-${step}`} role="status"><div><small>60 秒 · 你的第一条地铁</small><button onClick={()=>{localStorage.setItem('sz-guide12-dismissed','1');setSkipped(true);g.mutate(c=>{c.guideDismissed=true;});}}>跳过</button></div><b>{step===1?'① 点击底部「修地铁」':step===2?'② 沿发光热区依次落站':'③ 点击底部「✓ 建成通车」'}</b><p>{step===1?'从深南大道开始，让第一条轨道连接深圳。':step===2?'罗湖口岸 → 华强北 → 福田中心区 · 底部一键通车':'约 3 秒点亮轨道，6 列基础列车自动发车。'}</p><div className="guide-dots">{[1,2,3].map(n=><i key={n} className={step===n?'active':''}/>)}</div></div>;
}
