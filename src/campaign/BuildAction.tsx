import {useMemo} from 'react';
import {useCampaign} from './state';
import {useStore} from '../store';
import {quote} from './model';
export default function BuildAction(){const g=useCampaign(),s=useStore(),q=useMemo(()=>quote(s.blueprint),[s.blueprint]);if(!g.game||!g.planning)return null;const ready=!s.blueprint.lines.some(l=>l.stations.length===1)&&s.blueprint.lines.some(l=>l.stations.length>1);
 return <button className="build-action" disabled={!ready||!!g.opening||!g.game.infinite&&g.game.cash<q.total} onClick={()=>g.adopt(g.game!.active)}>✓ 建成通车（¥{q.total.toFixed(1)} 亿）</button>;
}
