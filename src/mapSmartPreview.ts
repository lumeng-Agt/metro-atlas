import {OPENING_MS} from './campaign/model';
import {useReference} from './campaign/reference';
import type {Map as MLMap,GeoJSONSource,MapMouseEvent} from 'maplibre-gl';
import type {Feature,FeatureCollection} from 'geojson';
import type {HistoryStation,Point,Line} from './types';
import {useStore} from './store';
import {useCampaign} from './campaign/state';
import {curve,distance,offset,stationPolygon,isLoop,METHODS} from './engine';
import {stationPreview,WALK_RADIUS} from './smartPreview';
import {litFootprints} from './buildingFootprints';
export interface HoverHint {x:number;y:number;message:string;detail:string;blocked:boolean;transfer:boolean;reference?:HistoryStation;rubber?:{x:number;y:number;text:string}}
type ScreenPoint={x:number;y:number};
export function layoutBuildHints(width:number,height:number,stationScreen:ScreenPoint,rubberScreen?:ScreenPoint){
 // The station transforms from its bottom centre, the cost label from its top centre.
 const clamp=(value:number,min:number,max:number)=>Math.max(min,Math.min(max,value));
 const bottom=height-182,stationHeight=112,rubberHeight=38;
 const station={x:clamp(stationScreen.x,182,width-182),y:clamp(stationScreen.y-64,84+stationHeight,bottom)};
 const rubber=rubberScreen?{x:clamp(rubberScreen.x,152,width-152),y:clamp(rubberScreen.y+20,84,bottom-rubberHeight)}:undefined;
 if(rubber&&Math.abs(station.x-rubber.x)<334&&rubber.y<station.y+8&&rubber.y+rubberHeight>station.y-stationHeight-8){
  rubber.y=station.y+8+rubberHeight<=bottom?station.y+8:station.y-stationHeight-8-rubberHeight;
 }
 return {station,rubber};
}
export function draftStationAt(map:MLMap,line:Line|undefined,point:Point){
 let best=14,station;
 for(const candidate of line?.stations||[]){
  const q=map.project(candidate.position),distance=Math.hypot(q.x-point[0],q.y-point[1]);
  if(distance<best){best=distance;station=candidate;}
 }
 return station;
}
export function attachSmartPreview(map:MLMap,hint:(v:HoverHint|null)=>void,positionHint:(v:HoverHint)=>void){
 const empty:FeatureCollection={type:'FeatureCollection',features:[]};
 for(const id of ['smart-preview','opening-flow','smart-lit-buildings'])map.addSource(id,{type:'geojson',data:empty,maxzoom:id==='smart-lit-buildings'?13:12,buffer:16,tolerance:.2});
 map.addLayer({id:'smart-lit-buildings',type:'fill-extrusion',source:'smart-lit-buildings',paint:{'fill-extrusion-color':'#ffdc87','fill-extrusion-height':['get','height'],'fill-extrusion-base':['get','base'],'fill-extrusion-opacity':.85}});
 map.addLayer({id:'smart-walk',type:'fill',source:'smart-preview',filter:['==','kind','walk'],paint:{'fill-color':'#ffd578','fill-opacity':.08}});
 map.addLayer({id:'smart-walk-ring',type:'line',source:'smart-preview',filter:['==','kind','walk'],paint:{'line-color':'#ffdc8b','line-opacity':.5,'line-width':1.5,'line-dasharray':[2,3]}});
 map.addLayer({id:'smart-rubber-glow',type:'line',source:'smart-preview',filter:['==','kind','rubber'],paint:{'line-color':['get','color'],'line-opacity':.16,'line-width':14}});
 map.addLayer({id:'smart-rubber',type:'line',source:'smart-preview',filter:['==','kind','rubber'],layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':['get','color'],'line-opacity':.9,'line-width':4,'line-dasharray':['case',['==',['get','underground'],true],['literal',[2.2,1.4]],['literal',[1,0]]]}});
 map.addLayer({id:'smart-platform',type:'fill',source:'smart-preview',filter:['==','kind','station'],paint:{'fill-color':['get','color'],'fill-opacity':.5}});
 map.addLayer({id:'smart-platform-edge',type:'line',source:'smart-preview',filter:['==','kind','station'],paint:{'line-color':['get','color'],'line-width':2.5}});
 map.addLayer({id:'smart-interchange',type:'circle',source:'smart-preview',filter:['==','kind','transfer'],paint:{'circle-radius':26,'circle-color':'#72efd0','circle-opacity':.2,'circle-stroke-color':'#98ffe1','circle-stroke-width':3}});
 map.addLayer({id:'opening-glow',type:'line',source:'opening-flow',filter:['==',['geometry-type'],'LineString'],paint:{'line-color':['get','color'],'line-opacity':.3,'line-width':20}});
 map.addLayer({id:'opening-light',type:'line',source:'opening-flow',filter:['==',['geometry-type'],'LineString'],layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':'#defff2','line-width':5}});
 map.addLayer({id:'opening-badges',type:'circle',source:'opening-flow',filter:['==',['geometry-type'],'Point'],paint:{'circle-color':'#fff5d8','circle-radius':['get','size'],'circle-stroke-color':['get','color'],'circle-stroke-width':3}});
 let pointer:Point|null=null,screen:Point|null=null,processed:Point|null=null,dirty=false,frame=0,lit=false,flowing=false,visible=false,lastHint='',lastPreview=0,litAt:Point|null=null;
 let openingId='',openingPaths:{points:Point[];stations:Point[];color:string}[]=[];
 const source=(id:string,features:Feature[])=>{(map.getSource(id) as GeoJSONSource)?.setData({type:'FeatureCollection',features});};
 const geo=(type:'Point'|'Polygon'|'LineString',coordinates:unknown,properties:Record<string,unknown>):Feature=>({type:'Feature',geometry:{type,coordinates} as Feature['geometry'],properties});
 const reset=()=>{if(visible){source('smart-preview',[]);hint(null);visible=false;lastHint='';}if(lit){lit=false;litAt=null;source('smart-lit-buildings',[]);}};
 const refresh=()=>{
 const s=useStore.getState(),g=useCampaign.getState();if(s.tool!=='build'||s.draggingStation||!pointer||g.opening||g.menu){reset();return;}
 const active=s.blueprint.lines.find(l=>l.id===s.activeLine);
 const existing=screen&&draftStationAt(map,active,screen);
 if(existing&&active){
  const locked=active.extension&&existing===active.stations[0];
  const canClose=!active.extension&&existing===active.stations[0]&&active.stations.length>=3&&!isLoop(active);
  if(!canClose){
   const container=map.getContainer();
   const {station}=layoutBuildHints(container.clientWidth,container.clientHeight,map.project(existing.position));
   const value:HoverHint={...station,message:existing.name,blocked:false,transfer:false,
    detail:locked?'延伸首站已锁定':existing===active.stations.at(-1)&&active.stations.length>=2?
     '拖动微调站位 · 双击查看动工方式':'拖动微调站位 · 松手后可撤销'};
   const key='draft:'+existing.id+value.message+value.detail;
   if(lastHint!==key){reset();lastHint=key;hint(value);visible=true;}
   positionHint(value);
   return;
  }
 }
 if(active&&isLoop(active)){reset();return;}
 const v=stationPreview({...s.blueprint,lines:[...(g.game?.network.lines||[]),...s.blueprint.lines]},pointer,active,active?.formation||s.formation,g.game?.year||s.year,s.preferNewLine,s.buildMethod,!!g.game?.mandates||!!g.game?.infinite),color=v.reason?'#ec9c9f':v.target?'#90ffd1':active?.color||s.color;
 const features=[geo('Polygon',[stationPolygon(v.station)],{kind:'station',color})];
 if(!v.reason){features.push(geo('Polygon',[Array.from({length:65},(_,i)=>offset(v.position,Math.cos(i/64*Math.PI*2)*WALK_RADIUS,Math.sin(i/64*Math.PI*2)*WALK_RADIUS))],{kind:'walk'}));
 if(!litAt||distance(litAt,v.position)>24){
  litAt=v.position;source('smart-lit-buildings',litFootprints(v.buildings.slice(0,480)));lit=true;
 }
 }else if(lit){lit=false;litAt=null;source('smart-lit-buildings',[]);}
 if(v.target&&!v.reason)features.push(geo('Point',v.position,{kind:'transfer'}));
 let rubber:HoverHint['rubber'];if(v.rubber){features.push(geo('LineString',v.rubber.points,{kind:'rubber',color,underground:v.rubber.method==='tunnel'||v.rubber.method==='cut'}));const q=map.project(v.rubber.points[32]);rubber={x:q.x,y:q.y,text:(v.rubber.reason==='跨湾海底盾构'?v.rubber.reason:METHODS[v.rubber.method].label)+' · +'+(v.rubber.length/1000).toFixed(1)+' km · 约 ¥'+v.rubber.cost.toFixed(1)+' 亿'};}
 source('smart-preview',features);const q=map.project(v.position),width=map.getContainer().clientWidth,height=map.getContainer().clientHeight;
 const layout=layoutBuildHints(width,height,q,rubber);
 const {x:hintX,y:hintY}=layout.station;
 if(rubber)Object.assign(rubber,layout.rubber);
 const value:HoverHint={x:hintX,y:hintY,message:v.extension?'↗ 点击顺延【'+v.extension.line.name+'】（贯通运营）':v.message,detail:'📍 '+v.area.text+' · '+(v.reason?'移向陆地上的发光楼群即可继续':v.target?'⇄ 与【'+v.target.name+'】共站换乘':v.road?'顺路设站 · 零拆迁费':'深埋地下设站 · 零拆迁费'),blocked:!!v.reason,transfer:!!v.target,reference:v.reference,rubber};
 positionHint(value);const key=[value.message,value.detail,value.blocked,value.transfer,value.reference?.id,rubber?.text].join('|');if(key!==lastHint){lastHint=key;hint(value);}visible=true;
 };
 const schedule=()=>{dirty=true;if(!frame)frame=requestAnimationFrame(draw);};
 const move=(e:MapMouseEvent)=>{pointer=[e.lngLat.lng,e.lngLat.lat];screen=[e.point.x,e.point.y];if(!processed||Math.hypot(screen[0]-processed[0],screen[1]-processed[1])>=3)schedule();};const leave=()=>{pointer=null;screen=null;processed=null;dirty=false;reset();};
 const cameraMove=()=>{if(screen){const p=map.unproject(screen);pointer=[p.lng,p.lat];schedule();}};
 map.on('mousemove',move);map.on('move',cameraMove);const loaded=(e:{sourceId?:string;isSourceLoaded?:boolean})=>{if(e.sourceId==='buildings'&&e.isSourceLoaded)schedule();};map.on('sourcedata',loaded);map.getCanvas().addEventListener('mouseleave',leave);
 const unsub=useStore.subscribe((s,p)=>{if(s.draggingStation!==p.draggingStation||s.tool!==p.tool||s.blueprint!==p.blueprint||s.preferNewLine!==p.preferNewLine||s.buildMethod!==p.buildMethod) schedule();});
 const unsubCampaign=useCampaign.subscribe((g,p)=>{if(g.opening!==p.opening||g.menu!==p.menu)schedule();});
 const unsubReference=useReference.subscribe((s,p)=>{if(s.records!==p.records)schedule();});
 const draw=(now:number)=>{frame=0;if(document.hidden)return;if(dirty&&now-lastPreview<26){frame=requestAnimationFrame(draw);return;}if(dirty){lastPreview=now;dirty=false;processed=screen;refresh();}const opening=useCampaign.getState().opening;if(!opening){if(flowing){source('opening-flow',[]);flowing=false;openingId='';}return;}flowing=true;
 if(openingId!==opening.id){openingId=opening.id;openingPaths=opening.blueprint.lines.map(line=>({points:line.segments.flatMap(s=>curve(line,s).points),stations:line.stations.map(s=>s.position),color:line.color}));}
 const progress=Math.min(1,(Date.now()-opening.startedAt)/OPENING_MS),features:Feature[]=[];
 for(const line of openingPaths){if(line.points.length>1){const end=Math.max(2,Math.ceil(line.points.length*progress));features.push(geo('LineString',line.points.slice(0,end),{color:line.color}));
 line.stations.forEach((p,i)=>{const age=progress-i/Math.max(1,line.stations.length)*.86;if(age>=0)features.push(geo('Point',p,{color:line.color,size:4+5*Math.sin(Math.min(1,age*8)*Math.PI/2)}));});}}
 source('opening-flow',features);frame=requestAnimationFrame(draw);
 };frame=requestAnimationFrame(draw);
 return()=>{cancelAnimationFrame(frame);unsub();unsubCampaign();unsubReference();map.off('mousemove',move);map.off('move',cameraMove);map.off('sourcedata',loaded);map.getCanvas().removeEventListener('mouseleave',leave);};
}
