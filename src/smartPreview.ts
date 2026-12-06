import {referenceStation} from './campaign/reference';
import {trackInsideShenzhen} from './shenzhenBorder';
import type {Blueprint,Formation,Line,Method,Point,Station} from './types';
import {distance,local,nearbyBuildings,snapRoad,stationBoundary,makeStation,defaultExits,midpoint,curve,evaluateSegment} from './engine';
import {magneticStation} from './intuitive';
import {HOTSPOTS} from './cityData';
import {areaAt,stationName,nearbyCrossing} from './places';
import {roadCandidates} from './engine';
import {extensionTarget} from './interactions';
export const WALK_RADIUS=750;
export function stationPreview(network:Blueprint,p:Point,active:Line|undefined,formation:Formation,year=2026,preferNewLine=false,method:Method='auto',strict=false){
 const rawReason=stationBoundary(p),target=magneticStation({...network,lines:network.lines.filter(l=>l.id!==active?.id)},p,active?.extension?.lineId||active?.id||null),road=snapRoad(p);
 const reference=referenceStation(p);
 const position:Point=target?[...target.position]:reference&&!stationBoundary(reference.position)?reference.position:road.point;
 const angle=target?.angle??road.angle;
 const last=active?.stations.at(-1);
 let reason=rawReason||stationBoundary(position)||(last&&distance(last.position,position)<350?'📏 离上一站太近啦，再往外拉一点':'');
 const buildings=nearbyBuildings(position,WALK_RADIUS).filter(b=>distance(position,[(b[1]+b[3])/2,(b[2]+b[4])/2])<=WALK_RADIUS);
 const residents=buildings.reduce((n,b)=>{const size=local([b[3],b[4]],[b[1],b[2]]);return n+Math.abs(size[0]*size[1])*Math.max(1,b[5]/3)/38;},0);
 const hotspot=HOTSPOTS.filter(h=>h.year<=year).reduce((n,h)=>n+h.heat*.3*Math.max(0,1-distance(h.position,position)/1200),0);
 const people=Math.round(residents+hotspot),heat=people>=30000?'🔥 客流极旺':people>=7000?'👍 客流良好':'🍃 客流稀少';
 const message=reason||(people>=7000?heat+' · 覆盖约 '+(people/10000).toFixed(1)+' 万人':heat+' · 建议移向发光楼群');
 const station:Station={...makeStation(position,formation,(active?.stations.length||0)+1),name:target?.name||reference?.name||stationName(position,network.lines.flatMap(l=>l.stations),nearbyCrossing(position,roadCandidates(position))||road.name,target?.name),position,angle,exits:defaultExits(position,angle)};
 const extension=!reason&&!preferNewLine&&active?.stations.length===0?extensionTarget(network.lines.filter(l=>l.id!==active.id&&!l.extension),p):undefined;
 let rubber:{points:Point[];length:number;cost:number}|null=null;
 if(last&&active){const segment={id:'hover',from:last.id,to:station.id,control:segmentControl(last.position,position),method},line={...active,stations:[...active.stations,station],segments:[...active.segments,segment]};const c=curve(line,segment),v=evaluateSegment(line,segment);if(strict&&!reason&&!trackInsideShenzhen(c.points))reason='📍 轨道将越出深圳陆域，请在陆地上加一站转向';rubber={points:c.points,length:c.length,cost:v.cost+station.platform/140*1.8+.24};}
 return {position,station,target,extension,area:areaAt(position),reference,road:!target&&!!road.name,reason,message:reason||message,buildings,people,rubber};
}

export function segmentControl(a:Point,b:Point){const mid=midpoint(a,b);return distance(a,b)<1200?mid:snapRoad(mid).point;}
