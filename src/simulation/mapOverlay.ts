import type {Map as MLMap,GeoJSONSource} from 'maplibre-gl';
import type {Feature,FeatureCollection} from 'geojson';
import {useOperations,currentSnapshot,previousSnapshot,snapshotAt,send,follow} from './client';
import {useStore} from '../store';
import type {Point} from '../types';
const fc=(features:Feature[]):FeatureCollection=>({type:'FeatureCollection',features});
export function attachOperations(map:MLMap){
 const canvas=document.createElement('canvas');canvas.className='simulation-canvas';map.getContainer().appendChild(canvas);const ctx=canvas.getContext('2d')!;
 for(const id of ['sim-flow','sim-iso','sim-journey'])map.addSource(id,{type:'geojson',data:fc([])});
 map.addLayer({id:'sim-iso-fill',type:'fill',source:'sim-iso',paint:{'fill-color':['match',['get','minutes'],15,'#72efd0',30,'#70bcff','#ad97ef'],'fill-opacity':.15}},'rail-shadow');
 map.addLayer({id:'sim-iso-outline',type:'line',source:'sim-iso',paint:{'line-color':['match',['get','minutes'],15,'#72efd0',30,'#70bcff','#ad97ef'],'line-width':1,'line-opacity':.48}},'rail-shadow');
 map.addLayer({id:'sim-flow-line',type:'line',source:'sim-flow',paint:{'line-color':['get','color'],'line-width':['get','width'],'line-opacity':.45}});
 map.addLayer({id:'sim-journey-line',type:'line',source:'sim-journey',paint:{'line-color':'#fff0ac','line-width':4,'line-dasharray':[2,1]}});
 map.addLayer({id:'sim-demand-heat',type:'heatmap',source:'sim-flow',filter:['==',['geometry-type'],'Point'],paint:{'heatmap-radius':38,'heatmap-weight':['get','people'],'heatmap-opacity':.35,'heatmap-color':['interpolate',['linear'],['heatmap-density'],0,'rgba(0,0,0,0)',.3,'#2b8f92',.7,'#ffbc69',1,'#ff746b']}},'buildings');
 let frame=0,lastGeo=0,lastCamera=0;
 const data=(id:string,features:Feature[])=>(map.getSource(id) as GeoJSONSource).setData(fc(features));
 const coverage=()=>{const o=useOperations.getState();if(map.getLayer('buildings'))map.setPaintProperty('buildings','fill-extrusion-opacity',o.enabled&&(o.layer==='coverage'||o.layer==='iso')?.8:.43);if(map.getLayer('buildings'))map.setPaintProperty('buildings','fill-extrusion-color',o.enabled&&(o.layer==='coverage'||o.layer==='iso')?['case',['in',['get','id'],['literal',[...o.coverage]]],'#ffcb77','#607b8a']:useStore.getState().theme==='dark'?'#c5dce6':'#a5adb3');};
 const unsubscribe=useOperations.subscribe((s,p)=>{if(s.coverage!==p.coverage||s.layer!==p.layer||s.enabled!==p.enabled)coverage();});
 const animate=(now:number)=>{frame=requestAnimationFrame(animate);const o=useOperations.getState(),snap=currentSnapshot;if(!snap)return;const w=map.getContainer().clientWidth,h=map.getContainer().clientHeight,ratio=devicePixelRatio;if(canvas.width!==w*ratio||canvas.height!==h*ratio){canvas.width=w*ratio;canvas.height=h*ratio;canvas.style.width=w+'px';canvas.style.height=h+'px';}ctx.setTransform(ratio,0,0,ratio,0,0);ctx.clearRect(0,0,w,h);
  document.querySelector('.map-caption')?.classList.toggle('caption-hidden',o.enabled||o.layer!=='none'||useStore.getState().tool!=='select'||useStore.getState().ghost||map.getZoom()>12.1);
  if(!o.enabled)return;
  const interpolation=Math.max(0,Math.min(1,(now-snapshotAt)/160)),prev=previousSnapshot?.trains,positions=new Map<number,Point>();if(prev)for(let i=0;i<prev.length;i+=8)positions.set(prev[i],[prev[i+1],prev[i+2]]);
  if(o.layer==='od')for(const c of snap.corridors){const a=map.project(c.from),b=map.project(c.to),f=(now/3500)%1;ctx.globalAlpha=c.covered?.8:.25+.25*Math.sin(now/500);ctx.fillStyle=c.covered?'#72efd0':'#ffbc69';ctx.beginPath();ctx.arc(a.x+(b.x-a.x)*f,a.y+(b.y-a.y)*f,c.covered?2.5:2,0,7);ctx.fill();}ctx.globalAlpha=1;
  const tr=snap.trains;for(let i=0;i<tr.length;i+=8){const old=positions.get(tr[i])||[tr[i+1],tr[i+2]],p:Point=[old[0]+(tr[i+1]-old[0])*interpolation,old[1]+(tr[i+2]-old[1])*interpolation],q=map.project(p);ctx.fillStyle=tr[i+5]>60?'#ff746b':tr[i+4]>.85?'#ffbc69':'#e4fff6';ctx.shadowColor=ctx.fillStyle;ctx.shadowBlur=9;ctx.beginPath();ctx.roundRect(q.x-7,q.y-3.5,14,7,2);ctx.fill();ctx.shadowBlur=0;}
  const q=snap.queues;for(let i=0;i<q.length;i+=4)if(q[i+2]>0){const p=map.project([q[i],q[i+1]]);ctx.strokeStyle=q[i+2]>q[i+3]?'#ff746b':'#ffbc69';ctx.lineWidth=2;ctx.beginPath();ctx.arc(p.x,p.y,7+Math.min(14,q[i+2]/60),0,Math.PI*2);ctx.stroke();if(q[i+2]>q[i+3]){ctx.fillStyle=ctx.strokeStyle;ctx.font='11px Metro Sans';ctx.fillText(`${Math.round(q[i+2])} 人`,p.x+15,p.y-12);}}
  if(o.followMode&&snap.citizen){const p=map.project(snap.citizen.position);ctx.fillStyle='#fff0ac';ctx.beginPath();ctx.arc(p.x,p.y,6,0,7);ctx.fill();ctx.strokeStyle='#fff0ac';ctx.lineWidth=1;ctx.beginPath();ctx.arc(p.x,p.y,12,0,7);ctx.stroke();if(o.cameraFollow&&now-lastCamera>900){map.easeTo({center:snap.citizen.position,duration:950,essential:false});lastCamera=now;}}
  if(now-lastGeo>330){lastGeo=now;const flow:Feature[]=[];if(o.layer==='od'){for(const c of snap.corridors){flow.push({type:'Feature',geometry:{type:'Point',coordinates:c.from},properties:{people:c.people/120}});}for(const c of snap.corridors)flow.push({type:'Feature',geometry:{type:'LineString',coordinates:[c.from,c.to]},properties:{color:c.covered?'#72efd0':'#ffbc69',width:1+c.people*.15}});}for(const s of snap.sections)if(s.delay>=60||o.layer==='od'&&s.people>0)flow.push({type:'Feature',geometry:{type:'LineString',coordinates:s.points},properties:{color:s.delay>=60?'#ff746b':'#72efd0',width:Math.min(16,2+Math.sqrt(s.people)/8)}});data('sim-flow',flow);data('sim-iso',o.layer==='iso'?o.bands.flatMap(c=>c.rings.map(ring=>({type:'Feature' as const,geometry:{type:'Polygon' as const,coordinates:[ring]},properties:{minutes:c.minutes}}))):[]);data('sim-journey',o.followMode&&snap.citizen?snap.citizen.legs.filter(l=>l.points.length>1).map(l=>({type:'Feature',geometry:{type:'LineString',coordinates:l.points},properties:{}})):[]);}
 };
 frame=requestAnimationFrame(animate);
 map.on('click',e=>{const o=useOperations.getState();if(!o.enabled||useStore.getState().tool!=='select')return;const point:Point=[e.lngLat.lng,e.lngLat.lat];if(o.layer==='iso')send({type:'iso',point});if(o.followMode){const hit=map.queryRenderedFeatures(e.point,{layers:['stations']})[0];follow(point,hit?.properties?.id);}});
 map.on('dragstart',()=>useOperations.setState({cameraFollow:false}));
 return ()=>{cancelAnimationFrame(frame);unsubscribe();canvas.remove();};
}
