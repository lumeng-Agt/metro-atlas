import {distance} from './engine';
import type {Point} from './types';

// Perspective projection can place off-screen geometry millions of pixels away.
// Clip BEFORE enumerating cells, so grid work is bounded by viewport area.
export function screenCells(x:number,y:number,width:number,height:number,viewportWidth:number,viewportHeight:number){
 if(![x,y,width,height,viewportWidth,viewportHeight].every(Number.isFinite)||width<0||height<0||viewportWidth<=0||viewportHeight<=0)return [];
 const left=Math.max(0,x-width/2),right=Math.min(viewportWidth,x+width/2),top=Math.max(0,y-height/2),bottom=Math.min(viewportHeight,y+height/2);
 if(left>right||top>bottom)return [];
 const keys:string[]=[];for(let a=Math.floor(left/96);a<=Math.floor(right/96);a++)for(let b=Math.floor(top/32);b<=Math.floor(bottom/32);b++)keys.push(a+'_'+b);return keys;
}

export function indexStationNames(stations:{name:string;position:Point}[]){
 const named=new Map<string,Point[]>();
 for(const station of stations){
  const points=named.get(station.name)||[];
  points.push(station.position);
  named.set(station.name,points);
 }
 return named;
}
export function hasNearbyStationName(named:Map<string,Point[]>,name:string,position:Point){
 return named.get(name)?.some(p=>distance(position,p)<280)??false;
}
