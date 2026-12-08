import {referenceStation} from './campaign/reference';
import type {Blueprint,Formation,Line,Method,Point,Segment,Station} from './types';
import {distance,local,nearbyBuildings,snapRoad,stationBoundary,makeStation,defaultExits,midpoint,evaluateSegment,isLoop,bayTunnel,qianhaiTunnel,trackBoundary,belowIcGap,IC_SPACING_HINT} from './engine';
import {magneticStation} from './intuitive';
import {ALL_HOTSPOTS} from './cityData';
import {areaAt,stationName,nearbyCrossing} from './places';
import {roadCandidates} from './engine';
import {extensionTarget} from './interactions';
export const WALK_RADIUS=750;
export function stationPreview(network:Blueprint,p:Point,active:Line|undefined,formation:Formation,year=2026,preferNewLine=false,method:Method='auto',strict=false){
 const rawReason=stationBoundary(p),first=active?.stations[0],closed=active&&isLoop(active);
 const closing=!!(first&&active&&active.stations.length>=3&&!active.extension&&!closed&&distance(p,first.position)<180);
 const target=closing?undefined:magneticStation({...network,lines:network.lines.filter(l=>l.id!==active?.id)},p,active?.extension?.lineId||active?.id||null);
 const road=snapRoad(p),reference=referenceStation(p);
 const position:Point=closing?first!.position:target?[...target.position]:reference&&!stationBoundary(reference.position)?reference.position:road.point;
 const angle=target?.angle??road.angle;
 const last=active?.stations.at(-1);
 let reason=rawReason||stationBoundary(position)||(closed?'环线已合龙，可建成通车或撤回合龙':last?(formation==='IC'?(belowIcGap(last.position,position)?IC_SPACING_HINT:''):distance(last.position,position)<350?'📏 离上一站太近啦，再往外拉一点':''):'');
 const buildings=nearbyBuildings(position,WALK_RADIUS).filter(b=>distance(position,[(b[1]+b[3])/2,(b[2]+b[4])/2])<=WALK_RADIUS);
 const residents=buildings.reduce((n,b)=>{const size=local([b[3],b[4]],[b[1],b[2]]);return n+Math.abs(size[0]*size[1])*Math.max(1,b[5]/3)/38;},0);
 const hotspot=ALL_HOTSPOTS.filter(h=>h.year<=year).reduce((n,h)=>n+h.heat*.3*Math.max(0,1-distance(h.position,position)/1200),0);
 const people=Math.round(residents+hotspot),heat=people>=30000?'🔥 客流极旺':people>=7000?'👍 客流良好':'🍃 客流稀少';
 const message=reason||(people>=7000?heat+' · 覆盖约 '+(people/10000).toFixed(1)+' 万人':heat+' · 建议移向发光楼群');
 const station:Station=closing?first!:{...makeStation(position,formation,(active?.stations.length||0)+1),name:target?.name||reference?.name||stationName(position,network.lines.flatMap(l=>l.stations),nearbyCrossing(position,roadCandidates(position))||road.name,target?.name,year),position,angle,exits:defaultExits(position,angle),...(active?.extension&&first&&{platform:first.platform})};
 const extension=!reason&&!preferNewLine&&active?.stations.length===0?extensionTarget(network.lines.filter(l=>l.id!==active.id&&!l.extension),p):undefined;
 let rubber:{points:Point[];length:number;cost:number;reason:string;method:Exclude<Method,'auto'>}|null=null;
 let segment:Segment|undefined;
 if(last&&active&&!closed){
  const crossing=qianhaiTunnel(last.position,position);
  segment={id:'hover',from:last.id,to:station.id,control:crossing?midpoint(last.position,position):segmentControl(last.position,position),method:crossing&&method==='auto'?'tunnel':method};
  const line={...active,formation,stations:closing?active.stations:[...active.stations,station],segments:[...active.segments,segment]};
  const v=evaluateSegment(line,segment);
  if(method==='auto'&&bayTunnel(v.points))segment.method='tunnel';
  if(strict&&!reason)reason=trackBoundary(v.points,segment.method);
  rubber={points:v.points,length:v.length,reason:v.reason,method:v.method,cost:v.cost+(closing?0:station.platform/140*1.8+.24)};
 }
 const closureHint=closing?'点击首站合龙 · '+(segment?.method==='tunnel'&&qianhaiTunnel(last!.position,position)?'跨湾海底盾构':'连接首末站'):'';
 return {position,station,target,extension,closing,segment,area:areaAt(position),reference,road:!target&&!!road.name,reason,message:reason||closureHint||message,buildings,people,rubber};
}

export function segmentControl(a:Point,b:Point){const mid=midpoint(a,b);return distance(a,b)<1200?mid:snapRoad(mid).point;}
