import type {Map as MLMap} from 'maplibre-gl';
import type {Point} from '../types';
import type {StationSite,stationMetrics} from './decisions';

type ScreenPoint={x:number;y:number};
type Mark={name:string;position:Point};
type Label=(text:string,x:number,y:number,size?:number)=>void;

export function paintSiteDiagram(ctx:CanvasRenderingContext2D,map:MLMap,site:StationSite,anchor:Point,walk:ReturnType<typeof stationMetrics>,
 exits:Mark[],anchors:{label:string;position:Point}[],optionIndex:number,paper:string,label:Label){
 const p=map.project(anchor),story=site.story,option=story.options?.[optionIndex];
 const jade='#358e73',gold='#cb8f38',blue='#4b759d';
 const ring=(x:number,y:number,r:number,fill:string,stroke:string,width=2)=>{
  ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fillStyle=fill;ctx.fill();
  ctx.strokeStyle=stroke;ctx.lineWidth=width;ctx.stroke();
 };
 const rail=(points:ScreenPoint[],color:string,width:number)=>{
  ctx.beginPath();ctx.moveTo(points[0].x,points[0].y);
  for(let i=1;i<points.length;i++)ctx.lineTo(points[i].x,points[i].y);
  ctx.strokeStyle=color;ctx.lineWidth=width;ctx.lineCap='round';ctx.stroke();
 };
 const xy=(x:number,y:number)=>({x:p.x+x,y:p.y+y});
 const flow=(x:number,y:number,a:number,b:number,color:string,width=3)=>rail([xy(x,y),xy(a,b)],color,width);
 if(story.layout==='viaduct'){
  const [cross,end]=exits,q=map.project(cross.position),b=map.project(end.position);
  for(const off of [-18,-9,0,9,18])rail([{x:q.x-78,y:q.y+off+37},{x:q.x+78,y:q.y+off-37}],blue,2);
  if(optionIndex===0)ctx.setLineDash([8,6]);
  const track=[p,{x:q.x-24,y:q.y+44},{x:q.x,y:q.y-15},b];
  rail(track,paper,12);rail(track,optionIndex===0?blue:gold,6);ctx.setLineDash([]);
  if(optionIndex===1)for(const t of track.slice(1,3))rail([t,{x:t.x,y:t.y+24}],gold,4);
  ring(b.x,b.y,10,paper,jade,3);label(end.name,b.x,b.y-17,14);
  label('广深铁路',q.x+88,q.y-32,13);label(option!.label,q.x-75,q.y+60,13);
 }else{
  ctx.setLineDash([5,5]);
  for(const target of walk.landmarks)rail([p,map.project(target.position)],jade+'88',2);
  for(const target of walk.links)rail([p,map.project(target.position)],gold,2);
  for(const target of exits)rail([p,map.project(target.position)],blue,2);
  ctx.setLineDash([]);
  for(const target of exits){
   const q=map.project(target.position);ring(q.x,q.y,5,paper,blue);
   if(Math.hypot(q.x-p.x,q.y-p.y)>40)label(target.name,q.x,q.y-11,12);
  }
  if(story.layout==='stack'&&(!option||optionIndex===1)){
   for(const y of [-25,25]){
    flow(-74,y-12,74,y-12,jade,5);flow(-74,y+12,74,y+12,blue,5);
    flow(-42,y,42,y,gold,8);label(y<0?'上层站台':'下层站台',p.x+106,p.y+y+4,11);
   }
  }else if(story.layout==='stack'){
   flow(-75,-28,65,-28,jade,6);flow(-65,33,72,33,blue,6);
   rail([xy(-28,-28),xy(-28,6),xy(32,6),xy(32,33)],gold,5);
  }else if(story.layout==='concourse'){
   for(const [y,name,color] of [[-55,'高铁进站层',blue],[-15,'地铁站厅',gold],[32,'4 / 5 号线站台',jade]] as const){
    flow(-70,y,70,y,color,8);label(name,p.x+128,p.y+y+4,12);
   }
   rail(optionIndex===1?[xy(0,-55),xy(0,32)]:[xy(60,-55),xy(118,-15),xy(60,32)],optionIndex===1?jade:blue,4);
  }else if(story.layout==='atrium'){
   ring(p.x,p.y,45,'#d9bb6150',gold,4);
   for(const [x,y] of [[0,-60],[60,0],[0,60],[-60,0]])flow(x*.65,y*.65,x,y,jade,5);
   label('深圳之眼 · 中庭',p.x,p.y-57,13);
  }else if(story.layout==='parallel'){
   for(const [i,y] of [-23,0,23].entries())flow(-70,y,70,y,[blue,gold,jade][i],5);
   flow(22,-24,22,24,paper,6);
  }else if(story.layout==='shore'){
   for(const target of exits){
    const q=map.project(target.position);
    rail([p,{x:(p.x+q.x)/2,y:p.y+(q.y-p.y)*.7},q],blue,5);
   }
  }else if(story.layout==='bridge'||story.layout==='offset'){
   const q=map.project(exits[0].position);
   rail([p,{x:p.x,y:(p.y+q.y)/2},{x:q.x,y:(p.y+q.y)/2},q],gold,5);
  }else{
   flow(-42,0,42,0,jade,5);flow(0,-35,0,35,blue,5);
  }
 }
 if(option){
  ring(p.x,p.y,9,paper,gold,3);
  label(option.meters+' m · '+story.name,p.x,p.y-(story.layout==='stack'?59:story.layout==='concourse'?72:21),14);
  return;
 }
 for(const [i,a] of anchors.entries()){
  const q=map.project(a.position);
  if(Math.hypot(q.x-p.x,q.y-p.y)<15)continue;
  ring(q.x,q.y,10,paper,'#9b8258');label('ABC'[i],q.x,q.y+4,11);
 }
 ring(p.x,p.y,22,'#4c9b7f38','#4c9b7f55');
 ring(p.x,p.y,11,paper,walk.cost>=.6?'#c36d4a':jade,4);
 label('拖动站位 · '+story.name,p.x,p.y-21,13);
}
