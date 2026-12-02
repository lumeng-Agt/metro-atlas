import {contourBands} from './contours';
import {Simulation} from './kernel';
import type {Input,Output} from './types';
const ctx=self as unknown as {postMessage:(v:Output,transfer?:Transferable[])=>void;onmessage:(e:MessageEvent<Input>)=>void};
let simulation:Simulation|null=null,speed=0,last=performance.now(),debt=0,lastSnapshot=0,computeMs=0;
const buffers:ArrayBuffer[]=[];
ctx.onmessage=e=>{try{const m=e.data;if(m.type==='init'){simulation=new Simulation(m.blueprint,m.buildings,m.year,m.revision,m.schedules,m.roads);debt=0;last=performance.now();ctx.postMessage({type:'coverage',ids:simulation.coverageIds});lastSnapshot=0;}else if(m.type==='speed'){speed=[0,1,30,120,240].includes(m.speed)?m.speed:0;last=performance.now();}else if(m.type==='recycle'){if(buffers.length<3)buffers.push(m.buffer);}else if(m.type==='follow')simulation?.follow(m.point,m.station);else if(m.type==='iso'&&simulation){const circles=simulation.isochrone(m.point);ctx.postMessage({type:'iso',point:m.point,circles,bands:contourBands(circles)});};}catch(e){ctx.postMessage({type:'error',message:String(e)});}};
// Fixed 1 s physics; wall-clock budget prevents even the worker message queue starving.
setInterval(()=>{if(!simulation)return;const now=performance.now();debt+=(now-last)/1000*speed;last=now;const begin=performance.now();while(debt>=1&&performance.now()-begin<9){simulation.step();debt--;}computeMs=performance.now()-begin;if(now-lastSnapshot>160){const snapshot=simulation.snapshot(speed,buffers.pop());snapshot.fareRevenue=simulation.fareRevenue;snapshot.energyYuan=simulation.energyYuan;snapshot.computeMs=computeMs;snapshot.debt=debt;ctx.postMessage({type:'snapshot',snapshot},[snapshot.trains.buffer as ArrayBuffer,snapshot.queues.buffer as ArrayBuffer]);lastSnapshot=now;}},16);
