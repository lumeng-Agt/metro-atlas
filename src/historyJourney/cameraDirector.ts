import type {Map as MLMap} from 'maplibre-gl';
import type {Episode,JourneyLine} from './model';
import type {Point} from '../types';
import {distance} from '../engine';

export function directCamera(map:MLMap,episode:Episode,network:JourneyLine[]){
 const points=episode.corridorPoints||episode.focus.flatMap(r=>r.stations.map(s=>s.position));if(!points.length)return ()=>{};
 const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
 const focus=()=>{
  const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
  const camera=map.cameraForBounds([[Math.min(...xs)-.003,Math.min(...ys)-.003],[Math.max(...xs)+.003,Math.max(...ys)+.003]],{padding:{top:150,bottom:205,left:140,right:140},maxZoom:14.4,bearing:-12});
  if(camera)map.flyTo({...camera,pitch:36,duration:reduced?0:1300,essential:false,padding:{top:0,bottom:70,left:0,right:0}});
 };
 const interchange=network.flatMap(l=>l.stations).find(s=>points.some(p=>distance(p,s.position)<500));
 let timer:ReturnType<typeof setTimeout>|undefined;
 if(interchange&&!reduced){map.easeTo({center:interchange.position,zoom:13.2,pitch:38,duration:440,padding:{top:0,bottom:0,left:0,right:0}});timer=setTimeout(focus,450);}else focus();
 return ()=>{clearTimeout(timer);map.stop();};
}
export function focusStation(map:MLMap,p:Point){map.flyTo({center:p,zoom:15.65,pitch:40,bearing:-16,padding:{top:0,bottom:130,left:0,right:0},duration:matchMedia('(prefers-reduced-motion: reduce)').matches?0:850});}
