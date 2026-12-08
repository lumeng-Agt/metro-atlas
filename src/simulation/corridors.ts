import {ALL_HOTSPOTS} from '../cityData';
import {distance} from '../engine';
import {AREAS,DISTRICTS} from '../places';
import type {Point} from '../types';
import {MACRO_RIDER_SCALE} from './accounts';
import type {Corridor} from './types';

export type TripPlaces=[string,string];
interface Cohort {
 origin:Point;destination:Point;places?:TripPlaces;
 weight:number;dailySpawnRate?:number;pulseWeight?:number;covered:boolean;rail:number;ground:number;
}

function closestName(point:Point,places:readonly {name:string;position:Point}[],limit:number){
 let name='';
 for(const place of places){
  const gap=distance(point,place.position);
  if(gap<=limit){name=place.name;limit=gap;}
 }
 return name;
}

export function tripPlaces(origin:Point,destination:Point,year:number):TripPlaces{
 const active=ALL_HOTSPOTS.filter(h=>h.year<=year);
 const place=(point:Point)=>closestName(point,active,1800)||closestName(point,AREAS,2800)||closestName(point,DISTRICTS,Infinity);
 return [place(origin),place(destination)];
}

export function namedCorridors(pops:readonly Cohort[],year:number,scale:number):Corridor[]{
 const groups=new Map<string,{corridor:Corridor;representative:number}>();
 // Four cohorts spawn every 15 simulated seconds. Their weights describe one spawn.
 const dayFactor=pops.length?4*86400/15/pops.length*MACRO_RIDER_SCALE:0;
 for(const pop of pops){
  const [a,b]=pop.places||tripPlaces(pop.origin,pop.destination,year);
  if(a===b)continue;
  const forward=a<b,fromName=forward?a:b,toName=forward?b:a;
  const covered=pop.covered&&pop.rail<pop.ground;
  const key=JSON.stringify([fromName,toName,covered]);
  const people=pop.weight*scale*(pop.pulseWeight??1),daily=people*(pop.dailySpawnRate===undefined?dayFactor:pop.dailySpawnRate*MACRO_RIDER_SCALE);
  const from=forward?pop.origin:pop.destination,to=forward?pop.destination:pop.origin;
  const current=groups.get(key);
  if(!current){
   groups.set(key,{representative:people,corridor:{from,to,fromName,toName,people,covered,dailyPeople:daily}});
  }else{
   current.corridor.people+=people;
   current.corridor.dailyPeople=(current.corridor.dailyPeople??0)+daily;
   if(current.representative<people){
    current.representative=people;
    Object.assign(current.corridor,{from,to});
   }
  }
 }
 const byDemand=(a:Corridor,b:Corridor)=>(b.dailyPeople??0)-(a.dailyPeople??0);
 const corridors=[...groups.values()].map(({corridor})=>({...corridor,dailyPeople:Math.round(corridor.dailyPeople??0)}));
 const pain=corridors.filter(c=>!c.covered).sort(byDemand);
 const served=corridors.filter(c=>c.covered).sort(byDemand);
 const painCount=Math.min(pain.length,Math.max(24,32-served.length));
 return [...pain.slice(0,painCount),...served.slice(0,32-painCount)];
}

export const corridorTitle=(c:Corridor)=>c.fromName+' ↔ '+c.toName;
export const corridorDemand=(c:Corridor)=>((c.dailyPeople??0)/10000).toFixed(1)+'万/日';
export function corridorPoint(c:Corridor,t:number):Point{
 const dx=c.to[0]-c.from[0],dy=c.to[1]-c.from[1],bend=.18*Math.sin(Math.PI*t);
 return [c.from[0]+dx*t-dy*bend,c.from[1]+dy*t+dx*bend];
}
