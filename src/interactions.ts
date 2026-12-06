import type {Line,Point} from './types';
import {distance,isLoop} from './engine';
export const isShortClick=(start:Point,end:Point,maxDistance=0)=>Math.max(maxDistance,Math.hypot(end[0]-start[0],end[1]-start[1]))<5;
export function extensionTarget(lines:Line[],p:Point){let best:{line:Line;station:Line['stations'][number];distance:number}|undefined;for(const line of lines.filter(line=>!isLoop(line)))for(const station of [line.stations[0],line.stations.at(-1)]){if(!station)continue;const d=distance(station.position,p);if(d<240&&(!best||d<best.distance))best={line,station,distance:d};}return best;}
