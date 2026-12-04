import {create} from 'zustand';
interface Settings {highRefresh:boolean;showFps:boolean;set:(patch:Partial<Pick<Settings,'highRefresh'|'showFps'>>)=>void}
export const useRenderSettings=create<Settings>(set=>({highRefresh:false,showFps:localStorage.getItem('sz-fps')==='1',set:patch=>{if(patch.showFps!==undefined)localStorage.setItem('sz-fps',patch.showFps?'1':'0');set(patch);}}));
window.desktop?.renderSettings?.().then(v=>useRenderSettings.setState({highRefresh:v.highRefresh}));
interface Probe {frames:{at:number;cpu:number}[];renders:Record<string,number>;reset:()=>void}
declare global {interface Window {__SZ_PERF?:Probe;__SZ_LABELS?:{text:string;x:number;y:number;station?:boolean}[];__SZ_PLANS?:string[]}}
// Capture mode measures all rAF callbacks, including MapLibre's JS + WebGL
// command submission. GPU/compositor timing is reported separately by the runner.
export function installFrameProbe(){if(!(navigator.webdriver||/[?&](capture|probe)=1/.test(location.search))||window.__SZ_PERF)return;const probe:Probe={frames:[],renders:{},reset:()=>{probe.frames=[];probe.renders={};}};window.__SZ_PERF=probe;const native=window.requestAnimationFrame.bind(window);window.requestAnimationFrame=cb=>native(at=>{const start=performance.now();try{cb(at);}finally{let row=probe.frames.at(-1);if(row?.at!==at){row={at,cpu:0};probe.frames.push(row);if(probe.frames.length>15000)probe.frames.shift();}row.cpu+=performance.now()-start;}});}
export function markRender(name:string){if(window.__SZ_PERF)window.__SZ_PERF.renders[name]=(window.__SZ_PERF.renders[name]||0)+1;}
