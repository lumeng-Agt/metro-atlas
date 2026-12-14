import {segmentControl,stationPreview} from './smartPreview';
import {HOTSPOTS} from './cityData';
import {connectMagnet,magneticStation} from './intuitive';
import {create} from 'zustand';
import type {Blueprint,Formation,Point,Selection,Tool,Method,Trackwork,Line} from './types';
import {stationBoundary,trackBoundary,qianhaiTunnel,belowIcGap,IC_SPACING_HINT,blank,uid,makeStation,nearbyStationName,midpoint,validateBlueprint,defaultExits,stationPolygon,distance,depotSite,depotConnection,snapRoad,isLoop,bayTunnel,curve,evaluateSegment} from './engine';
interface State {
 buildMethod:Method;preferNewLine:boolean;cityColors:boolean;blueprint:Blueprint;past:Blueprint[];future:Blueprint[];tool:Tool;activeLine:string|null;selection:Selection;xray:boolean;theme:'dark'|'light';ghost:boolean;year:number;formation:Formation;color:string;notice:string;depotDraft:Point[];depotLine:string|null;passageStart:string|null;
 edit:(fn:(b:Blueprint)=>void)=>void;undo:()=>void;redo:()=>void;set:(p:Partial<State>)=>void;newLine:(name?:string)=>void;extendLine:(line:Line,stationId:string)=>void;addStation:(p:Point)=>void;withdraw:()=>void;cancelBuild:()=>void;finish:()=>void;load:(v:unknown)=>void;stationEdit:(id:string,patch:{name?:string;angle?:number;trackwork?:Trackwork})=>void;segmentEdit:(id:string,patch:{method?:Method;control?:Point})=>void;infillStation:()=>void;passage:(from:string,p:Point,to?:string)=>void;finishDepot:()=>void;connectDepot:(depotId:string,stationId:string)=>void;
 applyBuildMethod:()=>string|undefined; toggleDraftSegment:(id:string)=>string|undefined;
 branchLine:(line:Line,stationId:string)=>void;
 moveDraftStation:(stationId:string,point:Point)=>string|undefined;
 draggingStation?:string;
}
export function previewDraftMove(s:State,id:string,p:Point):{blueprint?:Blueprint;reason?:string}{
 const campaign=window.__SZ_CAMPAIGN?.state();
 const active=s.blueprint.lines.find(l=>l.id===s.activeLine);
 const index=active?.stations.findIndex(st=>st.id===id)??-1;
 if(!active||index<0||s.tool!=='build'||campaign?.opening)return {reason:'仅可移动正在修筑的草稿站'};
 if(active.extension&&index===0)return {reason:'延伸首站已锁定，不能移动'};
 const raw=stationBoundary(p);
 if(raw)return {reason:raw};
 const bp=structuredClone(s.blueprint),line=bp.lines.find(l=>l.id===active.id)!;
 const st=line.stations[index],road=snapRoad(p);
 const candidates=[...(campaign?.game?.network.lines||[]),...bp.lines].filter(l=>l.id!==line.extension?.lineId);
 const target=magneticStation({...bp,lines:candidates},p,line.id);
 st.position=target?[...target.position]:road.point;
 const reason=stationBoundary(st.position);
 if(reason)return {reason};
 st.angle=target?.angle??road.angle;
 st.exits=defaultExits(st.position,st.angle);
 for(const [i,segment] of line.segments.entries()){
  const a=line.stations[i],b=line.stations[(i+1)%line.stations.length];
  if(a.id===id||b.id===id){
   if(line.formation==='IC'?belowIcGap(a.position,b.position):distance(a.position,b.position)<350)
    return {reason:line.formation==='IC'?IC_SPACING_HINT:'相邻站间距不能少于 350 米'};
   segment.control=qianhaiTunnel(a.position,b.position)?midpoint(a.position,b.position):segmentControl(a.position,b.position);
  }
  // Only the two incident sections and their neighbouring tangents can change.
  if(a.id!==id&&b.id!==id&&line.stations[i-1]?.id!==id&&
     line.stations[i===line.stations.length-1?1:i+2]?.id!==id)continue;
  const points=curve(line,segment).points;
  if(bayTunnel(points))segment.method='tunnel';
  const blocked=trackBoundary(points,segment.method);
  if(blocked)return {reason:blocked};
 }
 bp.passages=bp.passages.filter(link=>link.kind!=='transfer'||link.from!==id&&link.to!==id);
 for(const link of bp.passages)if(link.from===id)link.points[0]=stationPolygon(st)[1];
 for(const depot of bp.depots)if(depot.connection?.stationId===id)depot.connection.point=st.position;
 if(target)connectMagnet(bp,st,target);
 if(bp.anchors)bp.anchors=bp.anchors.filter(anchor=>bp.passages.some(link=>link.from===anchor.id||link.to===anchor.id)||
  bp.depots.some(depot=>depot.connection?.stationId===anchor.id));
 return {blueprint:bp};
}
function restore(){try{return validateBlueprint(JSON.parse(localStorage.getItem('sz-blueprint-v1')||'null'));}catch{return blank();}}
export const useStore=create<State>((set,get)=>({
 buildMethod:'auto',preferNewLine:false,cityColors:true,blueprint:restore(),past:[],future:[],tool:'select',activeLine:null,selection:null,xray:false,theme:'dark',ghost:true,year:2026,formation:'6A',color:'#72efd0',notice:'从一条线路开始，连接这座城市。',depotDraft:[],depotLine:null,passageStart:null,
 set:p=>set(p),
 edit:fn=>{const s=get(),b=structuredClone(s.blueprint);fn(b);set({blueprint:b,past:[...s.past.slice(-79),s.blueprint],future:[]});},
 undo:()=>{const s=get();if(s.past.length){const target=s.past.at(-1)!,exists=target.lines.some(l=>l.id===s.activeLine);set({blueprint:target,past:s.past.slice(0,-1),future:[s.blueprint,...s.future],activeLine:exists?s.activeLine:null,tool:s.tool==='build'&&!exists?'select':s.tool,selection:null,passageStart:null,notice:'已撤销上一步'});}},
 redo:()=>{const s=get();if(s.future.length){const target=s.future[0],exists=target.lines.some(l=>l.id===s.activeLine);set({blueprint:target,past:[...s.past,s.blueprint],future:s.future.slice(1),activeLine:exists?s.activeLine:null,tool:s.tool==='build'&&!exists?'select':s.tool,selection:null,passageStart:null,notice:'已重做'});}},
 extendLine:(line,stationId)=>{if(isLoop(line)||window.__SZ_CAMPAIGN?.state().opening)return;window.dispatchEvent?.(new Event('sz-plan-before-build'));const s=get(),end=line.stations.find(st=>st.id===stationId);if(!end||![line.stations[0].id,line.stations.at(-1)!.id].includes(stationId))return;const id=uid();s.edit(b=>b.lines.push({id,name:line.name+' · 延伸段',color:line.color,formation:line.formation,extension:{lineId:line.id,stationId,prepend:stationId===line.stations[0].id},stations:[{...structuredClone(end),id:uid()}],segments:[]}));set({activeLine:id,tool:'build',selection:null,xray:false,notice:'延伸 '+line.name+' · 竣工后贯通原线运营'});},
 branchLine:(line,stationId)=>{
  const station=line.stations.slice(1,-1).find(st=>st.id===stationId);
  if(!station||isLoop(line)||window.__SZ_CAMPAIGN?.state().opening)return;
  window.dispatchEvent?.(new Event('sz-plan-before-build'));
  const s=get(),id=uid(),name=line.name+'支线';
  const names=new Set([...s.blueprint.lines,...(window.__SZ_CAMPAIGN?.state().game?.network.lines||[])].map(l=>l.name));
  let uniqueName=name,n=2;
  while(names.has(uniqueName))uniqueName=name+n++;
  s.edit(b=>{
   const first={...structuredClone(station),id:uid(),trackwork:'double' as const,civilCost:undefined};
   connectMagnet(b,first,station);
   b.lines.push({id,name:uniqueName,color:line.color,formation:line.formation,stations:[first],segments:[]});
  });
  set({activeLine:id,tool:'build',preferNewLine:true,formation:line.formation,color:line.color,selection:null,xray:false,
   notice:'已接入 '+station.name+' 付费区 · 继续落站修筑支线'});
 },
 newLine:name=>{if(window.__SZ_CAMPAIGN?.state().opening)return;window.dispatchEvent?.(new Event('sz-plan-before-build'));const s=get(),id=uid();
 const network=window.__SZ_CAMPAIGN?.state().game?.network;
 const names=new Set([...s.blueprint.lines,...(network?.lines||[])].map(l=>l.name));
 const available=Array.from({length:32},(_,i)=>(i+1)+'号线').find(value=>!names.has(value));
 s.edit(b=>b.lines.push({id,name:name||available||'新建线路',color:s.color,formation:s.formation,stations:[],segments:[]}));
 set({activeLine:id,tool:'build',selection:null,xray:false,notice:'移动鼠标预览客流 · 点击落站 · 底部一键建成通车'});},
 addStation:p=>{const s=get();if(window.__SZ_CAMPAIGN?.state().opening)return;if(!s.activeLine){if(s.tool==='build'){s.newLine();get().addStation(p);}return;}const g=window.__SZ_CAMPAIGN?.state(),active=s.blueprint.lines.find(l=>l.id===s.activeLine);if(!active)return;
 const v=stationPreview({...s.blueprint,lines:[...(g?.game?.network.lines||[]),...s.blueprint.lines]},p,active,active.formation,g?.game?.year||s.year,s.preferNewLine,s.buildMethod,!!g?.game?.mandates||!!g?.game?.infinite);
 if(v.extension&&g?.game?.network.lines.some(l=>l.id===v.extension!.line.id)){s.edit(b=>{b.lines=b.lines.filter(l=>l.id!==active.id);});get().extendLine(v.extension.line,v.extension.station.id);return;}
 if(v.reason){set({notice:v.reason});return;}
 if(v.closing&&v.segment){
  const closure={...v.segment,id:uid()};
  s.edit(b=>b.lines.find(l=>l.id===active.id)!.segments.push(closure));
  set({notice:'环线已合龙 · 点击底部「✓ 建成通车」'});
  return;
 }
 let name='';s.edit(b=>{const l=b.lines.find(l=>l.id===s.activeLine)!,station=v.station;
 if(v.target)connectMagnet(b,station,v.target);name=station.name;
 const last=l.stations.at(-1);if(last&&v.segment){if(l.stations.length>1)last.trackwork='none';l.segments.push({...v.segment,id:uid()});}l.stations.push(station);});
 window.dispatchEvent?.(new CustomEvent('sz-station-placed',{detail:v.position}));set({notice:v.target?`${name} · 共站换乘已自动连通站内通道`:`${name} 已落位 · 继续落站，或点击底部「✓ 建成通车」`});},
 moveDraftStation:(id,p)=>{
  const s=get(),{blueprint,reason}=previewDraftMove(s,id,p);
  if(!blueprint){set({notice:reason});return reason;}
  set({blueprint,past:[...s.past.slice(-79),s.blueprint],future:[],notice:'车站已移动 · 相邻区间已重算'});
 },
 withdraw:()=>{const s=get(),line=s.blueprint.lines.find(l=>l.id===s.activeLine);if(!line||line.stations.length<=(line.extension?1:0))return;
 if(isLoop(line)){s.edit(b=>b.lines.find(l=>l.id===line.id)!.segments.pop());set({notice:'已撤回合龙区间'});return;}
 s.edit(b=>{const l=b.lines.find(l=>l.id===s.activeLine)!,st=l.stations.pop()!;l.segments.pop();if(l.stations.length)l.stations.at(-1)!.trackwork='double';b.passages=b.passages.filter(p=>p.from!==st.id&&p.to!==st.id);b.depots.forEach(d=>{if(d.connection?.stationId===st.id)delete d.connection;});});set({notice:'已撤回上一站'});},
 cancelBuild:()=>{const s=get(),line=s.blueprint.lines.find(l=>l.id===s.activeLine);if(line)s.edit(b=>{const ids=new Set(line.stations.map(st=>st.id));b.lines=b.lines.filter(l=>l.id!==line.id);b.passages=b.passages.filter(p=>!ids.has(p.from)&&!ids.has(p.to||''));b.depots.forEach(d=>{if(d.connection&&ids.has(d.connection.stationId))delete d.connection;});});set({tool:'select',activeLine:null,selection:null,notice:'已取消本次建线'});},
 finish:()=>{const s=get();if(s.tool==='depot'){s.finishDepot();return;}set({tool:'select',depotDraft:[],passageStart:null,notice:'点击车站或区间，进入地下 X-Ray 精修'});},
 load:v=>{const b=validateBlueprint(v);get().edit(current=>Object.assign(current,b));set({selection:null,activeLine:null,tool:'select',notice:'蓝图已读取，撤销可恢复读取前的方案'});},
 stationEdit:(id,patch)=>get().edit(b=>{for(const l of b.lines){const s=l.stations.find(s=>s.id===id);if(s){Object.assign(s,patch);if(patch.angle!==undefined){s.exits=defaultExits(s.position,s.angle);for(const p of b.passages)if(p.from===s.id)p.points[0]=stationPolygon(s)[1];}}}}),
 segmentEdit:(id,patch)=>get().edit(b=>{for(const l of b.lines){const s=l.segments.find(s=>s.id===id);if(s)Object.assign(s,patch);}}),
 applyBuildMethod:()=>{
  const s=get(),line=s.blueprint.lines.find(l=>l.id===s.activeLine);
  if(s.tool!=='build'||!line?.segments.length)return;
  const protectedIds=new Set(line.segments.filter(segment=>bayTunnel(curve(line,segment).points)).map(segment=>segment.id));
  const changes=line.segments.filter(segment=>!protectedIds.has(segment.id)&&segment.method!==s.buildMethod);
  if(changes.length)s.edit(bp=>{
   for(const segment of bp.lines.find(l=>l.id===line.id)!.segments){
    if(!protectedIds.has(segment.id))segment.method=s.buildMethod;
   }
  });
  return '已套用至 '+changes.length+' 段'+(protectedIds.size?' · 跨湾区间保留地下盾构':'');
 },
 toggleDraftSegment:id=>{
  const s=get(),line=s.blueprint.lines.find(l=>l.id===s.activeLine),segment=line?.segments.find(e=>e.id===id);
  if(s.tool!=='build'||!line||!segment)return;
  const before=evaluateSegment(line,segment);
  if(bayTunnel(before.points)){
   if(segment.method!=='tunnel'&&segment.method!=='auto')s.segmentEdit(id,{method:'tunnel'});
   return '跨湾海底区间保留地下盾构';
  }
  const method=before.method==='elevated'?'tunnel':'elevated';
  const after=evaluateSegment(line,{...segment,method}),diff=after.cost-before.cost;
  s.segmentEdit(id,{method});
  return '已切为'+(method==='elevated'?'顺路高架':'地下盾构')+' · '+
   (diff<0?'节省 ':diff>0?'增加 ':'造价持平 ')+'¥'+Math.abs(diff).toFixed(1)+' 亿';
 },
 infillStation:()=>{const selection=get().selection;if(selection?.kind==='segment')
  window.__SZ_CAMPAIGN?.state().infill(selection.id,selection.point);},
 passage:(from,p,to)=>{const s=get(),all=s.blueprint.lines.flatMap(l=>l.stations),a=all.find(s=>s.id===from),b=all.find(s=>s.id===to);if(!a)return;if(to===from){set({notice:'请选择另一条线路上的邻近站厅'});return;}if(to&&!b)return;
 if(b&&s.blueprint.lines.some(l=>l.stations.some(v=>v.id===from)&&l.stations.some(v=>v.id===to))){set({notice:'付费换乘通道应连接另一条线路的站厅'});return;}
 const poly=stationPolygon(a),edge=poly[1],end=b?.position||p;const points=[edge,midpoint(edge,end),end];
 s.edit(bp=>bp.passages.push({id:uid(),from,to,kind:to?'transfer':'entrance',points}));set({tool:'select',passageStart:null,notice:to?distance(edge,end)<=600?'付费区换乘通道已连接':'通道超过 600m，按出闸步行换乘计':'地下出入口通道已建成，步行覆盖已扩大'});},
 finishDepot:()=>{const s=get(),poly=s.depotDraft,reason=depotSite(poly);if(reason){set({notice:reason});return;}
 const id=uid(),line=s.blueprint.lines.find(l=>l.id===s.depotLine),connection=line?depotConnection(poly,line):undefined;
 s.edit(b=>b.depots.push({id,name:`车辆段 ${b.depots.length+1}`,polygon:poly,connection}));
 if(window.__SZ_CAMPAIGN?.state().error)return;
 set({tool:'select',depotDraft:[],depotLine:null,selection:{kind:'depot',id},notice:connection?'车辆段已建成并接入 '+line!.name:'车辆段已圈定 · 选择「连接正线」后点击接轨车站'});},
 connectDepot:(depotId,stationId)=>{const s=get(),station=[...s.blueprint.lines.flatMap(l=>l.stations),...(window.__SZ_CAMPAIGN?.state().game?.network.lines.flatMap(l=>l.stations)||[])].find(v=>v.id===stationId);if(!station)return;s.edit(b=>{if(!b.lines.some(l=>l.stations.some(st=>st.id===stationId))){b.anchors??=[];if(!b.anchors.some(st=>st.id===stationId))b.anchors.push(structuredClone(station));}const d=b.depots.find(d=>d.id===depotId);if(d)d.connection={stationId,point:station.position};});set({tool:'select',notice:'入段线已接入正线'});}
}));
let timer:ReturnType<typeof setTimeout>;
useStore.subscribe((s,p)=>{if(s.blueprint!==p.blueprint){clearTimeout(timer);timer=setTimeout(()=>{try{localStorage.setItem('sz-blueprint-v1',JSON.stringify(s.blueprint));}catch{useStore.setState({notice:'本地存储空间不足，请导出 JSON 蓝图'});}},200);}});
// Read-only diagnostic bridge used by the Electron acceptance runner.
declare global {interface Window {desktop?:{saveBlueprint:(json:string)=>Promise<{path:string}>;renderSettings?:()=>Promise<{highRefresh:boolean}>;setHighRefresh?:(value:boolean)=>Promise<{highRefresh:boolean}>};__SZ_READY?:boolean;__SZ_MAP?:import('maplibre-gl').Map;__SZ_STATE?:()=>Pick<State,'blueprint'|'tool'|'selection'|'notice'>;}}
window.__SZ_STATE=()=>{const {blueprint,tool,selection,notice}=useStore.getState();return {blueprint,tool,selection,notice};};
