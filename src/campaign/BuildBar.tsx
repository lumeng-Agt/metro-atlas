import {useMemo} from 'react';
import {useStore} from '../store';
import {useCampaign} from './state';
import {quote} from './model';
export default function BuildBar(){
 const s=useStore(),g=useCampaign(),q=useMemo(()=>quote(s.blueprint),[s.blueprint]);
 if(!g.game||g.menu)return null;
 if(g.opening)return <section className="build-bar opening-bar glass" role="status"><i className="opening-orbit"/><div><strong>正在点亮新轨道…</strong><small>约 3 秒 · 6 列基础列车即将发车</small></div><div className="opening-progress"/></section>;
 if(s.tool!=='build')return null;
 const line=s.blueprint.lines.find(l=>l.id===s.activeLine),count=line?.stations.length||0,total=s.blueprint.lines.reduce((n,l)=>n+l.stations.length-(l.extension?1:0),0),ready=count>=2&&!s.blueprint.lines.some(l=>l.stations.length===1),gap=g.game.infinite?0:Math.max(0,q.total-g.game.cash);
 return <section className="build-bar glass" aria-label="建线操作条">
 {count<2?<strong>{count===0?'点击发光热点或大马路放置【起点站】':'继续点击下一站连成线路（靠近已有站可换乘）'}</strong>:<button className="open-line" data-testid="open-line" disabled={!ready||gap>0} onClick={()=>g.adopt(g.game!.active)}>✓ 建成通车（共 {total} 站 · ¥{q.total.toFixed(1)} 亿）</button>}
 {gap>0&&count>=2&&<button className="fund-opening" onClick={g.fundOpening}>一键发债补足 ¥{gap.toFixed(1)} 亿</button>}
 {count>(line?.extension?1:0)&&<button onClick={s.withdraw}>{count===1?'撤回起点':'撤回上一站'}</button>}
 {count>=2&&<button onClick={()=>window.dispatchEvent(new Event('sz-open-comparison'))}>备选 A/B 试跑</button>}
 <button onClick={s.cancelBuild}>✕ 取消</button>
 </section>;
}
