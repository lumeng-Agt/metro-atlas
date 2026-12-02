import {useMemo} from 'react';
import {useCampaign} from './state';
import {useStore} from '../store';
import {provision,quote} from './model';
export default function BuildAction(){const g=useCampaign(),s=useStore(),q=useMemo(()=>quote(s.blueprint),[s.blueprint]);if(!g.game||!g.planning)return null;const ready=!s.blueprint.lines.some(l=>l.stations.length===1)&&(s.blueprint.lines.some(l=>l.stations.length>1)||s.blueprint.passages.length>0||s.blueprint.depots.length>0);
 return <button className="build-action" disabled={!ready} onClick={()=>{s.finish();g.adopt(g.game!.active);}}>正式动工建设（¥{q.total.toFixed(2)} 亿 · {q.months} 个月）</button>;
}
