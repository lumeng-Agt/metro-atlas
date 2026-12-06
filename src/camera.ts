import type {Map as MLMap} from 'maplibre-gl';
export const editing=(target:EventTarget|null)=>target instanceof HTMLElement&&!!target.closest('input,textarea,select,[contenteditable="true"]');
export function cameraStep(keys:Set<string>,dt:number,bearing:number,zoom:number){
 const axis=(a:string[],b:string[])=>Number(a.some(k=>keys.has(k)))-Number(b.some(k=>keys.has(k)));
 let right=axis(['d','arrowright'],['a','arrowleft']),forward=axis(['w','arrowup'],['s','arrowdown']);
 const norm=Math.max(1,Math.hypot(right,forward));right/=norm;forward/=norm;
 const speed=480*dt*(keys.has('shift')?2.5:1),r=bearing*Math.PI/180;
 return {east:(right*Math.cos(r)+forward*Math.sin(r))*speed,north:(forward*Math.cos(r)-right*Math.sin(r))*speed,bearing:axis(['e'],['q'])*50*dt,pitch:axis(['r'],['f'])*32*dt,zoom:axis(['z'],['c'])*1.3*dt,metersPerPixel:40075016.686*Math.cos(22.55*Math.PI/180)/(512*2**zoom)};
}
export function attachCamera(map:MLMap){
 const keys=new Set<string>(),element=map.getCanvasContainer();let frame=0,last=0,orbit:{x:number;y:number}|null=null,right:{x:number;y:number;max:number;done:boolean}|null=null;
 map.keyboard.disable();map.dragRotate.disable();map.touchPitch.disable();map.scrollZoom.setZoomRate(1/180);
 const down=(e:KeyboardEvent)=>{if(editing(e.target)||e.ctrlKey||e.metaKey||e.altKey||document.querySelector('.atlas-menu,.era-menu,.stage-modal'))return;const k=e.key.toLowerCase();if(/^(w|a|s|d|q|e|r|f|z|c|shift|arrowup|arrowdown|arrowleft|arrowright)$/.test(k)){e.preventDefault();keys.add(k);if(!frame){last=0;frame=requestAnimationFrame(tick);}}};
 const up=(e:KeyboardEvent)=>keys.delete(e.key.toLowerCase());const clear=()=>{keys.clear();orbit=null;right=null;};
 const tick=(now:number)=>{frame=0;const dt=Math.min(.04,(now-(last||now))/1000);last=now;if(keys.size&&!editing(document.activeElement)){
  const v=cameraStep(keys,dt,map.getBearing(),map.getZoom()),c=map.getCenter();
  map.jumpTo({center:[c.lng+v.east*v.metersPerPixel/(111320*Math.cos(c.lat*Math.PI/180)),c.lat+v.north*v.metersPerPixel/111320],bearing:map.getBearing()+v.bearing,pitch:Math.max(0,Math.min(60,map.getPitch()+v.pitch)),zoom:map.getZoom()+v.zoom});
 }if(keys.size)frame=requestAnimationFrame(tick);};
 const mouseDown=(e:MouseEvent)=>{if(e.button===1){e.preventDefault();map.stop();orbit={x:e.clientX,y:e.clientY};}if(e.button===2)right={x:e.clientX,y:e.clientY,max:0,done:false};};
 const move=(e:MouseEvent)=>{if(right){right.max=Math.max(right.max,Math.hypot(e.clientX-right.x,e.clientY-right.y));if(right.max>=5){if(!right.done){map.stop();orbit={x:right.x,y:right.y};right.done=true;}}}if(orbit){map.jumpTo({bearing:map.getBearing()+(e.clientX-orbit.x)*.35,pitch:Math.max(0,Math.min(60,map.getPitch()-(e.clientY-orbit.y)*.3))});orbit={x:e.clientX,y:e.clientY};}};
 const finishRight=(e:MouseEvent)=>{if(!right)return;right.max=Math.max(right.max,Math.hypot(e.clientX-right.x,e.clientY-right.y));if(!right.done&&right.max<5){right.done=true;window.dispatchEvent(new Event('sz-right-short'));}};
 const mouseUp=(e:MouseEvent)=>{if(e.button===1)orbit=null;if(e.button===2){finishRight(e);right=null;orbit=null;}};
 const context=(e:MouseEvent)=>{e.preventDefault();};const aux=(e:MouseEvent)=>{if(e.button===1)e.preventDefault();};
 window.addEventListener('keydown',down);window.addEventListener('keyup',up);window.addEventListener('blur',clear);element.addEventListener('mousedown',mouseDown,true);window.addEventListener('mousemove',move);window.addEventListener('mouseup',mouseUp);element.addEventListener('contextmenu',context);element.addEventListener('auxclick',aux);
 return()=>{cancelAnimationFrame(frame);window.removeEventListener('keydown',down);window.removeEventListener('keyup',up);window.removeEventListener('blur',clear);element.removeEventListener('mousedown',mouseDown,true);window.removeEventListener('mousemove',move);window.removeEventListener('mouseup',mouseUp);element.removeEventListener('contextmenu',context);element.removeEventListener('auxclick',aux);};
}
