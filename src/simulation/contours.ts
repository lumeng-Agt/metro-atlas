import type {Point} from '../types';
import {local,offset} from '../engine';
import type {IsoCircle} from './types';
// Union the walking reachability discs on a 120m physical grid in the worker.
// Only exposed boundary edges are traced, avoiding hundreds of overlapping rings.
export function contourBands(circles:IsoCircle[]){
 if(!circles.length)return [];
 const origin=circles[0].center,step=120;
 return [45,30,15].map(minutes=>{const band=circles.filter(c=>c.minutes===minutes).map(c=>({p:local(c.center,origin),r:c.radius})),cells=new Set<string>();
  for(const {p,r} of band){for(let x=Math.floor((p[0]-r)/step);x<=Math.ceil((p[0]+r)/step);x++)for(let y=Math.floor((p[1]-r)/step);y<=Math.ceil((p[1]+r)/step);y++)if(Math.hypot((x+.5)*step-p[0],(y+.5)*step-p[1])<=r)cells.add(x+','+y);}
  const edges=new Map<string,string[]>(),add=(ax:number,ay:number,bx:number,by:number)=>{const key=ax+','+ay;edges.set(key,[...(edges.get(key)||[]),bx+','+by]);};
  for(const key of cells){const [x,y]=key.split(',').map(Number);if(!cells.has(x+','+(y-1)))add(x,y,x+1,y);if(!cells.has((x+1)+','+y))add(x+1,y,x+1,y+1);if(!cells.has(x+','+(y+1)))add(x+1,y+1,x,y+1);if(!cells.has((x-1)+','+y))add(x,y+1,x,y);}
  const rings:Point[][]=[];while(edges.size){const start=edges.keys().next().value!;let key=start;const ring:Point[]=[];let limit=edges.size*2+1;do {const [x,y]=key.split(',').map(Number);ring.push(offset(origin,x*step,y*step));const ends=edges.get(key);if(!ends?.length)break;const next=ends.pop()!;if(!ends.length)edges.delete(key);key=next;}while(key!==start&&limit-->0);if(ring.length>3){ring.push(ring[0]);rings.push(ring);}}
  return {minutes,rings};
 });
}
