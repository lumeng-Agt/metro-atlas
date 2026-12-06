import {distance,midpoint,pathLength,snapRoad,stationBoundary,stationPolygon} from '../engine';
import {areaAt} from '../places';
import {WALK_RADIUS} from '../smartPreview';
import type {HistoryStation,Point} from '../types';
import {population} from './decisions';
import {drawnStations,namedStation,referenceCorridor,smoothTrack,type Episode,type SpatialContext} from './model';

export function sketchPreview(e:Episode,p:Point,draw:Point[],existing:HistoryStation[],spatial:SpatialContext){
 const base=referenceCorridor(e),first=base.stations[0],last=base.stations.at(-1)!;
 const reserved=base.loop?[first]:[first,last];
 const prior=draw.at(-1)||(!base.loop&&distance(p,last.position)<distance(p,first.position)?last.position:first.position);
 return probeStation(p,[...reserved.map(st=>st.position),...draw],existing.filter(st=>reserved.every(anchor=>anchor.name!==st.name)),
  drawnStations(base,draw,existing),spatial,prior,base.costBasis);
}

export function probeStation(p:Point,occupied:Point[],targets:HistoryStation[],placed:HistoryStation[],spatial:SpatialContext,prior?:Point,costBasis=10.5){
 const road=snapRoad(p);
 let target:HistoryStation|undefined;
 let nearest=220;
 for(const st of targets){
  const meters=distance(p,st.position);
  if(meters<nearest){nearest=meters;target=st;}
 }
 const position=target?.position||road.point;
 const close=occupied.some(st=>distance(st,position)<350);
 const reason=stationBoundary(p)||stationBoundary(position)||(close?'📏 与已落点或起讫枢纽至少相距 350 m':'');
 const name=namedStation(position,placed,target?.name);
 const buildings=reason?[]:spatial.nearby(position,WALK_RADIUS);
 const people=Math.round(buildings.reduce((total,b)=>total+population(b),0));
 const heat=people>=30000?'🔥 客流极旺':people>=7000?'👍 客流良好':'🍃 客流较少';
 const area=areaAt(position);
 const alignment=prior&&distance(prior,position)>10?smoothTrack([prior,snapRoad(midpoint(prior,position)).point,position]):[];
 const length=pathLength(alignment);
 const cost=costBasis*(length/1000*.94+.2);
 const platform=stationPolygon({id:'sketch',position,name,angle:road.angle,platform:140,trackwork:'double',exits:[]});
 return {name,position,road:road.name,target,reason,people,buildings,platform,rubber:{alignment,length,cost},
  message:reason||heat+' · 覆盖约 '+(people/10000).toFixed(1)+' 万人',
  detail:area.text+' · '+(target?'与 '+target.name+' 共站换乘':road.distance<140?'顺路设站':'地下设站')};
}
