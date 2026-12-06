import {curve,distance,isLoop,nearbyBuildings} from '../engine';
import {runningTime} from '../simulation/kernel';
import type {Line,Point} from '../types';

export function lineStats(lines:Line[]){
  const buildings=new Map<string,number>();
  let stations=0,meters=0,minutes=0;
  for(const line of lines){
    stations+=line.stations.length;
    for(const s of line.stations)for(const box of nearbyBuildings(s.position,650)){
      const [,x,y,e,n,h]=box;
      if(distance(s.position,[(x+e)/2,(y+n)/2])>650)continue;
      buildings.set(box[0],Math.max(1,distance([x,y],[e,y])*distance([x,y],[x,n])*h/110));
    }
    for(const seg of line.segments){
      const track=curve(line,seg);
      meters+=track.length;
      minutes+=(runningTime(track.length,track.speed)+25)/60;
    }
  }
  return {stations,meters,minutes,people:Math.round([...buildings.values()].reduce((a,b)=>a+b,0))};
}

export function journeyEstimate(line:Line){
  const from=line.stations[0],to=line.stations.at(-1);
  if(!from||!to)return null;
  const a:Point=from.position,b:Point=to.position;
  const ground=Math.ceil(distance(a,b)*1.35/(25/3.6)*1.35/60+8);
  const endToEnd=(segments:Line['segments'])=>segments.reduce((sum,seg)=>{
    const track=curve(line,seg);
    return sum+runningTime(track.length,track.speed)+25;
  },0);
  const seconds=isLoop(line)
    ?Math.min(endToEnd(line.segments.slice(0,-1)),endToEnd(line.segments.slice(-1)))
    :endToEnd(line.segments);
  const rail=Math.ceil(Math.max(0,seconds-25)/60+6);
  return {from:from.name,to:to.name,ground,rail};
}
