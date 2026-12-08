import {useMemo} from 'react';
import {useStore} from '../store';
import {useCampaign} from './state';
import {quote} from './model';
import {useShallow} from 'zustand/react/shallow';
import {LINE_COLORS} from '../CityControls';
import {defaultExits,FORMATIONS} from '../engine';
import type {Formation} from '../types';
export default function BuildBar(){
 const s=useStore(),g=useCampaign(useShallow(({menu,opening,adopt,fundOpening})=>({menu,opening,adopt,fundOpening}))),c=useCampaign(useShallow(s=>({exists:!!s.game,cash:s.game?.cash||0,infinite:s.game?.infinite,active:s.game?.active||'A'}))),q=useMemo(()=>quote(s.blueprint),[s.blueprint]);
 if(!c.exists||g.menu)return null;
 if(g.opening)return <section className="build-bar opening-bar glass" role="status"><i className="opening-orbit"/><div><strong>正在点亮新轨道…</strong><small>约 3 秒 · 6 列基础列车即将发车</small></div><div className="opening-progress"/></section>;
 if(s.tool!=='build')return null;
 const line=s.blueprint.lines.find(l=>l.id===s.activeLine),count=line?.stations.length||0,total=s.blueprint.lines.reduce((n,l)=>n+l.stations.length-(l.extension?1:0),0),ready=count>=2&&!s.blueprint.lines.some(l=>l.stations.length===1),gap=c.infinite?0:Math.max(0,q.total-c.cash);
 return <section className="build-bar glass" aria-label="建线操作条">
 <div className="build-options"><div className="build-colors" role="group" aria-label="建线颜色">{LINE_COLORS.map(color=><button key={color} aria-label={'线路颜色 '+color} aria-pressed={(line?.color||s.color)===color} style={{background:color}} disabled={!!line?.extension} onClick={()=>{s.set({color});if(line)s.edit(b=>{b.lines.find(l=>l.id===line.id)!.color=color;});}}/>)}</div><div className="build-formations" role="group" aria-label="车辆制式">{(['6B','6A','8A','IC'] as Formation[]).map(formation=><button key={formation} data-testid={'bar-formation-'+formation} aria-pressed={(line?.formation||s.formation)===formation} disabled={!!line?.extension} onClick={()=>{s.set({formation});if(line)s.edit(b=>{const l=b.lines.find(l=>l.id===line.id)!;l.formation=formation;for(const st of l.stations){st.platform=FORMATIONS[formation].platform;st.exits=defaultExits(st.position,st.angle);}});}}>{formation}</button>)}</div></div>
 {count<2?<strong>{count===0?'点击发光热点或大马路放置【起点站】':'继续点击下一站连成线路（靠近已有站可换乘）'}</strong>:<button className="open-line" data-testid="open-line" disabled={!ready||gap>0} onClick={()=>g.adopt(c.active)}>✓ 建成通车（共 {total} 站 · ¥{q.total.toFixed(1)} 亿）</button>}
 {gap>0&&count>=2&&<button className="fund-opening" onClick={()=>g.fundOpening()}>一键发债补足 ¥{gap.toFixed(1)} 亿</button>}
 {count>(line?.extension?1:0)&&<button onClick={s.withdraw}>{count===1?'撤回起点':'撤回上一站'}</button>}
 {count>=2&&<button onClick={()=>window.dispatchEvent(new Event('sz-open-comparison'))}>备选 A/B 试跑</button>}
 {(count===0||line?.extension&&count===1)&&<button aria-pressed={s.preferNewLine} onClick={()=>{s.set({preferNewLine:!s.preferNewLine});if(line?.extension){const anchor=line.stations[0];s.cancelBuild();s.newLine();useStore.getState().set({preferNewLine:true});useStore.getState().addStation(anchor.position);}}}>{s.preferNewLine?'恢复终点顺延':'改建新线换乘'}</button>}
 <button onClick={s.cancelBuild}>✕ 取消</button>
 </section>;
}
