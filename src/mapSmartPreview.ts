import type {Map as MLMap,GeoJSONSource,MapMouseEvent} from 'maplibre-gl';
import type {Feature,FeatureCollection} from 'geojson';
import type {Point} from './types';
import {useStore} from './store';
import {useCampaign} from './campaign/state';
import {curve,distance,offset,stationPolygon} from './engine';
import {stationPreview,WALK_RADIUS} from './smartPreview';
export interface HoverHint {x:number;y:number;message:string;detail:string;blocked:boolean;transfer:boolean;rubber?:{x:number;y:number;text:string}}
export function attachSmartPreview(map:MLMap,hint:(v:HoverHint|null)=>void){
 const empty:FeatureCollection={type:'FeatureCollection',features:[]};
 for(const id of ['smart-preview','opening-flow'])map.addSource(id,{type:'geojson',data:empty,tolerance:0});
 map.addLayer({id:'smart-walk',type:'fill',source:'smart-preview',filter:['==','kind','walk'],paint:{'fill-color':'#ffd578','fill-opacity':.08}});
 map.addLayer({id:'smart-walk-ring',type:'line',source:'smart-preview',filter:['==','kind','walk'],paint:{'line-color':'#ffdc8b','line-opacity':.5,'line-width':1.5,'line-dasharray':[2,3]}});
 map.addLayer({id:'smart-rubber-glow',type:'line',source:'smart-preview',filter:['==','kind','rubber'],paint:{'line-color':['get','color'],'line-opacity':.16,'line-width':14}});
 map.addLayer({id:'smart-rubber',type:'line',source:'smart-preview',filter:['==','kind','rubber'],layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':['get','color'],'line-opacity':.9,'line-width':4,'line-dasharray':[3,2]}});
 map.addLayer({id:'smart-platform',type:'fill',source:'smart-preview',filter:['==','kind','station'],paint:{'fill-color':['get','color'],'fill-opacity':.5}});
 map.addLayer({id:'smart-platform-edge',type:'line',source:'smart-preview',filter:['==','kind','station'],paint:{'line-color':['get','color'],'line-width':2.5}});
 map.addLayer({id:'smart-interchange',type:'circle',source:'smart-preview',filter:['==','kind','transfer'],paint:{'circle-radius':26,'circle-color':'#72efd0','circle-opacity':.2,'circle-stroke-color':'#98ffe1','circle-stroke-width':3}});
 map.addLayer({id:'opening-glow',type:'line',source:'opening-flow',paint:{'line-color':['get','color'],'line-opacity':.3,'line-width':20}});
 map.addLayer({id:'opening-light',type:'line',source:'opening-flow',layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':'#defff2','line-width':5}});
 let pointer:Point|null=null,frame=0,last=0,lit=false,flowing=false;
 const source=(id:string,features:Feature[])=>{(map.getSource(id) as GeoJSONSource)?.setData({type:'FeatureCollection',features});};
 const geo=(type:'Point'|'Polygon'|'LineString',coordinates:unknown,properties:Record<string,unknown>):Feature=>({type:'Feature',geometry:{type,coordinates} as Feature['geometry'],properties});
 const reset=()=>{source('smart-preview',[]);hint(null);if(lit){lit=false;window.dispatchEvent(new Event('sz-building-paint'));}};
 const refresh=()=>{
 const s=useStore.getState(),g=useCampaign.getState();if(s.tool!=='build'||!pointer||g.opening||g.menu){reset();return;}
 const active=s.blueprint.lines.find(l=>l.id===s.activeLine),v=stationPreview({...s.blueprint,lines:[...(g.game?.network.lines||[]),...s.blueprint.lines]},pointer,active,active?.formation||s.formation,g.game?.year||s.year),color=v.reason?'#ec9c9f':v.target?'#90ffd1':active?.color||s.color;
 const features=[geo('Polygon',[stationPolygon(v.station)],{kind:'station',color})];
 if(!v.reason){features.push(geo('Polygon',[Array.from({length:65},(_,i)=>offset(v.position,Math.cos(i/64*Math.PI*2)*WALK_RADIUS,Math.sin(i/64*Math.PI*2)*WALK_RADIUS))],{kind:'walk'}));
 map.setPaintProperty('buildings','fill-extrusion-color',['case',['<=',['distance',{type:'Point',coordinates:v.position}],WALK_RADIUS],'#ffdc87',s.cityColors?['case',['==',['get','cityUse'],'home'],'#8dbec9','#d4ad78']:s.theme==='dark'?'#c5dce6':'#a5adb3']);lit=true;
 }else if(lit){lit=false;window.dispatchEvent(new Event('sz-building-paint'));}
 if(v.target&&!v.reason)features.push(geo('Point',v.position,{kind:'transfer'}));
 let rubber:HoverHint['rubber'];if(v.rubber){features.push(geo('LineString',v.rubber.points,{kind:'rubber',color}));const q=map.project(v.rubber.points[32]);rubber={x:q.x,y:q.y,text:'+'+(v.rubber.length/1000).toFixed(1)+' km · 约 ¥'+v.rubber.cost.toFixed(1)+' 亿'};}
 source('smart-preview',features);const q=map.project(v.position),width=map.getContainer().clientWidth,height=map.getContainer().clientHeight;
 const hintX=Math.max(180,Math.min(width-190,q.x)),hintY=Math.max(150,Math.min(height-240,q.y-64));if(rubber&&Math.abs(rubber.x-hintX)<270&&rubber.y+20>hintY-85&&rubber.y+20<hintY+10)rubber.y=hintY+8;
 hint({x:hintX,y:hintY,message:v.message,detail:v.reason?'移向陆地上的发光楼群即可继续':v.target?'⇄ 与【'+v.target.name+'】共站换乘':v.road?'顺着道路设站 · 自动对齐 · 零拆迁费':'深埋地下设站 · 零拆迁费',blocked:!!v.reason,transfer:!!v.target,rubber});
 };
 const move=(e:MapMouseEvent)=>{pointer=[e.lngLat.lng,e.lngLat.lat];refresh();};const leave=()=>{pointer=null;reset();};
 map.on('mousemove',move);map.on('move',refresh);map.getCanvas().addEventListener('mouseleave',leave);
 const unsub=useStore.subscribe((s,p)=>{if(s.tool!==p.tool||s.blueprint!==p.blueprint||s.theme!==p.theme||s.cityColors!==p.cityColors)refresh();});
 const unsubCampaign=useCampaign.subscribe((g,p)=>{if(g.opening!==p.opening||g.menu!==p.menu)refresh();});
 const draw=(now:number)=>{frame=requestAnimationFrame(draw);if(now-last<32)return;last=now;const opening=useCampaign.getState().opening;if(!opening){if(flowing){source('opening-flow',[]);flowing=false;}return;}flowing=true;
 const progress=Math.min(1,(Date.now()-opening.startedAt)/2500),features:Feature[]=[];
 for(const line of opening.blueprint.lines){const points=line.segments.flatMap(s=>curve(line,s).points);if(points.length>1){const end=Math.max(2,Math.ceil(points.length*progress));features.push(geo('LineString',points.slice(0,end),{color:line.color}));}}
 source('opening-flow',features);
 };frame=requestAnimationFrame(draw);
 return()=>{cancelAnimationFrame(frame);unsub();unsubCampaign();map.off('mousemove',move);map.off('move',refresh);map.getCanvas().removeEventListener('mouseleave',leave);};
}
