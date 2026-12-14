import {ALL_MANDATES,nextMandateMonth,updateMandates} from './mandates';
import {create} from 'zustand';
import {useStore} from '../store';
import {useOperations,estimatedDailyNet,estimatedDailyAccounts,currentSnapshotBlueprint} from '../simulation/client';
import {useReference} from './reference';
import {blank} from '../engine';
import {draftFromReference,infillStation,newCampaign,newAtlasCampaign,validateNewRail,validateSave,combine,adopt,advance,addTod,book,applyImmediateEdit,completeProject,completeWork,beginOpening,OPENING_MS,fundOpening,issueBond,repayBond,advanceCampaignTime,buildStandardDepot,type Campaign} from './model';
import type {HistoryRecord,HistoryData,Blueprint,Point,WorkMode} from '../types';
import {trainPrice,type TodTier} from '../simulation/types';
let atlasHistory:HistoryData|null=null;
export function configureAtlasCampaign(history:HistoryData){atlasHistory=history;}
export const isAtlasCampaign=()=>!!atlasHistory;
export function settleMandateTraffic(traffic:Record<string,number>,inactive:ReadonlySet<string>,queues:Record<string,number>){
 const g=useCampaign.getState(),current=g.game;if(!atlasHistory||g.menu||!current?.mandates)return;
 const before=current.mandates.traffic;
 const changed=Object.keys(before).length!==Object.keys(traffic).length||Object.entries(traffic).some(([id,n])=>before[id]!==n);
 const c={...current,mandates:structuredClone(current.mandates),entries:[...current.entries]};
 const showFinale=updateMandates(c,atlasHistory,(label,amount)=>book(c,'融资',label,amount),changed?traffic:before,inactive,queues);
 if(c.entries.length===current.entries.length){
  if(!changed&&!showFinale)return;
  c.entries=current.entries;
 }
 useCampaign.setState({game:c,...(showFinale&&{finaleOpen:true})});
 if(showFinale){
  try{saveSlot('自动保存');}catch{useCampaign.setState({error:'自动保存失败，请导出存档'});}
 }
}
export const hasDraftContent=(draft:Blueprint)=>!!(draft.lines.length||draft.passages.length||draft.depots.length);

interface State {loadReferenceDraft:(record?:HistoryRecord)=>boolean;finaleOpen:boolean;copyAtoB:()=>boolean;clockProgress:number;opening:{id:string;startedAt:number;blueprint:Blueprint}|null;fundOpening:(first?:boolean)=>void;startProject:(id:'A'|'B')=>string;game:Campaign|null;menu:boolean;panel:'none'|'economy'|'saves';planning:boolean;error:string;set:(p:Partial<State>)=>void;start:(h:HistoryData,y:number,sandbox?:boolean,asOf?:string)=>void;fastForward:()=>void;advanceTime:(months:1|12)=>string;repayBond:(amount:number)=>void;switchBranch:(id:'A'|'B')=>void;dispatch:(fn:(c:Campaign)=>void)=>void;infill:(id:string,point?:Point,mode?:WorkMode)=>string;completeWork:(id:string)=>void;mutate:(fn:(c:Campaign)=>void)=>void;restore:(v:unknown)=>void;adopt:(id:'A'|'B')=>void;advance:(dailyNet?:number)=>void;tod:(id:string,tier?:TodTier,applyDiscount?:boolean)=>void;standardDepot:(id:string)=>void;bond:(amount?:number)=>void;complete:(id:string)=>void}
let loading=false;
function syncSchedules(c:Campaign){
 const state=useOperations.getState();
 if(JSON.stringify(state.schedules)===JSON.stringify(c.schedules))return;
 const previous=loading;
 loading=true;
 useOperations.setState({schedules:c.schedules});
 loading=previous;
}
function display(c:Campaign,planning=true,resetClock=false){loading=true;if(resetClock)useCampaign.setState({clockProgress:c.clockProgress||0});useStore.setState({blueprint:planning?c.drafts[c.active]:c.network,year:c.year,selection:null,activeLine:null,past:[],future:[],tool:'select',depotLine:null,depotDraft:[],ghost:false,xray:false});useOperations.setState({enabled:true,schedules:JSON.stringify(c.schedules)===JSON.stringify(useOperations.getState().schedules)?useOperations.getState().schedules:c.schedules,speed:useOperations.getState().speed,followMode:false});loading=false;}
export const useCampaign=create<State>((set,get)=>({finaleOpen:false,clockProgress:0,opening:null,fundOpening:first=>get().mutate(c=>fundOpening(c,first)),game:null,menu:true,panel:'none',planning:true,error:'',set:p=>set(p),start:(h,y,sandbox=false,asOf)=>{clearTimeout(openingTimer);set({opening:null});const c=atlasHistory?newAtlasCampaign(h,y,sandbox,asOf):newCampaign(h,y),planning=!atlasHistory&&y===1998;display(c,planning,true);useOperations.setState({speed:1,layer:'none',panel:false,isoPoint:null,iso:[],bands:[],followMode:false,cameraFollow:false});set({game:c,menu:false,panel:'none',planning,error:'',finaleOpen:false});window.dispatchEvent?.(new Event('sz-city-start'));window.__SZ_MAP?.easeTo({center:y===1998?[114.087,22.542]:[114.04,22.61],zoom:y===1998?12.6:11.1,pitch:atlasHistory?38:48,bearing:-18,padding:{left:0,right:0,top:0,bottom:0},duration:800});},switchBranch:id=>{
 const {game,opening}=get();
 if(!game||opening)return;
 const c={...game,active:id};display(c);set({game:c,planning:true});
 const line=draftLine(c.drafts[id]);
 useStore.setState({tool:'build',activeLine:line?.id||null});
 },loadReferenceDraft:(record=useReference.getState().records[0])=>{
 const {game,opening}=get();
 if(!game||opening)return false;
 if(!record){set({error:'请先选择一条史实参考线'});return false;}
 try{
  const draft=draftFromReference(game.network,record,game.year,game.infinite);
  const previous=game.drafts[game.active],line=draft.lines[0];
  const next={...game,drafts:{...game.drafts,[game.active]:draft}};
  display(next);
  set({game:next,planning:true,error:''});
  useStore.setState({tool:'build',activeLine:line.id,formation:line.formation,color:line.color,
   past:hasDraftContent(previous)?[previous]:[],preferNewLine:true,notice:'已载入参考走线 · 可拖动车站微调'});
  useOperations.setState({layer:'none',followMode:false});
  return true;
 }catch(error){set({error:(error as Error).message});return false;}
 },copyAtoB:()=>{
 const {game,opening,planning}=get();
 if(!game||opening||!hasDraftContent(game.drafts.A)||hasDraftContent(game.drafts.B))return false;
 set({game:{...game,drafts:{...game.drafts,B:structuredClone(game.drafts.A)}}});
 if(planning&&game.active==='B')get().switchBranch('B');
 return true;
 },mutate:fn=>{try{const c=structuredClone(get().game!);fn(c);const previous=get().game!;if(JSON.stringify(c.network)===JSON.stringify(previous.network))c.network=previous.network;set({game:c,error:''});}catch(e){set({error:(e as Error).message});}},dispatch:fn=>{
 const before=get().game?.network;
 get().mutate(fn);
 if(get().error)return;
 const {game,planning}=get(),network=game!.network;
 loading=true;
 if(network!==before){
  const {activeLine,selection,tool}=useStore.getState();
  const blueprint=planning?game!.drafts[game!.active]:network;
  const lostDraft=!!activeLine&&!blueprint.lines.some(l=>l.id===activeLine);
  const lostSelection=selection?.kind==='station'&&!network.lines.some(l=>l.stations.some(s=>s.id===selection.id))||
   selection?.kind==='segment'&&!network.lines.some(l=>l.segments.some(s=>s.id===selection.id));
  useStore.setState({blueprint,past:[],future:[],...(lostSelection&&{selection:null}),...(lostDraft&&{activeLine:null,tool:tool==='build'?'select':tool})});
 }
 syncSchedules(game!);
 loading=false;
 },completeWork:id=>get().dispatch(c=>{completeWork(c,id);}),infill:(id,point,mode)=>{
 let result:ReturnType<typeof infillStation>|undefined;
 get().mutate(c=>{result=infillStation(c,id,point,mode);});
 if(!result)return get().error;
 const {station,cost,transfers,work}=result;
 if(work)return work.name+' · 已动工 · '+work.months+' 个月';
 useStore.setState({...(!get().planning&&{past:[],future:[]}),selection:{kind:'station',id:station.id},
  notice:'✓ '+station.name+'已投入运营 · ¥'+cost.toFixed(2)+' 亿'+(transfers?' · 接通 '+transfers+' 条付费区通道':'')});
 return useStore.getState().notice;
 },startProject:id=>{
 if(get().opening||!get().game)return '';
 get().mutate(c=>{
  if(atlasHistory)validateNewRail(c.drafts[id],c.year,c.infinite);
  adopt(c,c.drafts[id]);c.guideDismissed=true;
 });
 if(get().error)return get().error;
 const c=get().game!,project=c.projects.at(-1)!;
 display(c,false);set({planning:false});
 return '🚧 已分期动工 · 月付 ¥'+(project.cost/project.months).toFixed(1)+' 亿 · 预计 '+project.months+' 个月通车';
 },restore:v=>{const c=validateSave(v);clearTimeout(openingTimer);set({opening:null});c.operatingHour=0;const pending=c.projects.some(p=>p.openingAt!==undefined&&p.elapsed<p.months);const planning=atlasHistory?(c.drafts[c.active].lines.some(l=>l.stations.length>0)&&!pending):!pending;display(c,planning,true);if(planning&&atlasHistory)useStore.setState({activeLine:draftLine(c.drafts[c.active])?.id||null,tool:'build'});set({game:c,menu:false,planning,error:'',finaleOpen:false});window.dispatchEvent?.(new Event('sz-city-start'));resumeOpening();},adopt:id=>{if(get().opening)return;get().mutate(c=>{if(atlasHistory)validateNewRail(c.drafts[id],c.year,c.infinite);beginOpening(c,c.drafts[id]);c.guideDismissed=true;});if(get().error)return;const c=get().game!;display(c,false);set({planning:false});resumeOpening();},fastForward:()=>{
 const c=get().game,target=c?nextMandateMonth(c,ALL_MANDATES):undefined;if(!c||target===undefined)return;
 const ops=useOperations.getState(),accounts=estimatedDailyAccounts(),traffic=ops.snapshot?.stationTraffic||{};
 get().mutate(world=>{
  while(world.year*12+world.month<target)advance(world,0,traffic,accounts,currentSnapshotBlueprint===c.network?ops.snapshot:null);
  if(world.mandates)world.mandates.focus=Object.keys(world.mandates.granted).at(-1);
  world.clockProgress=0;
  if(atlasHistory){updateMandates(world,atlasHistory,(label,amount)=>book(world,'融资',label,amount));if(world.mandates)world.mandates.focus=Object.keys(world.mandates.granted).at(-1);}
 });
 set({clockProgress:0});syncSchedules(get().game!);useStore.setState({year:get().game!.year});
 },advanceTime:months=>{
 const previous=get().game;
 if(!previous)return '';
 const snapshot=currentSnapshotBlueprint===previous.network?useOperations.getState().snapshot:null;
 const accounts=estimatedDailyAccounts();
 let result:ReturnType<typeof advanceCampaignTime>|undefined;
 get().mutate(world=>{result=advanceCampaignTime(world,months,atlasHistory,accounts,snapshot);});
 if(!result)return get().error;
 const {notice,paused,finale}=result;
 set({clockProgress:0,...(finale&&{finaleOpen:true})});
 if(paused)useOperations.getState().set({speed:0});
 syncSchedules(get().game!);
 useStore.setState({year:get().game!.year});
 if(finale)try{saveSlot('自动保存');}catch{set({error:'自动保存失败，请导出存档'});}
 return notice;
 },repayBond:amount=>get().mutate(c=>repayBond(c,amount)),advance:dailyNet=>{get().mutate(c=>{const sample=useOperations.getState().snapshot;
 advance(c,dailyNet??estimatedDailyNet(),sample?.stationTraffic||{},dailyNet===undefined?estimatedDailyAccounts():undefined,sample);if(atlasHistory)updateMandates(c,atlasHistory,(label,amount)=>book(c,'融资',label,amount));});
 if(atlasHistory&&useStore.getState().year!==get().game!.year)useStore.setState({year:get().game!.year});const c=get().game!;syncSchedules(c);if(!get().planning){loading=true;if(useStore.getState().blueprint!==c.network)useStore.setState({blueprint:c.network});loading=false;}},tod:(id,tier,applyDiscount)=>get().mutate(c=>addTod(c,id,tier,applyDiscount)),standardDepot:id=>get().mutate(c=>buildStandardDepot(c,id)),complete:id=>{get().mutate(c=>completeProject(c,id));if(!get().planning){loading=true;useStore.setState({blueprint:get().game!.network});loading=false;}},bond:(amount=100)=>get().mutate(c=>issueBond(c,amount))}));
useStore.subscribe((s,p)=>{const g=useCampaign.getState();if(!loading&&g.game&&s.blueprint!==p.blueprint){if(g.planning)g.mutate(c=>{c.drafts[c.active]=s.blueprint;});else{let paid=0;g.mutate(c=>{if(atlasHistory){const changed={...s.blueprint,depots:s.blueprint.depots.filter(d=>!p.blueprint.depots.some(old=>JSON.stringify(old)===JSON.stringify(d))),lines:s.blueprint.lines.filter(l=>{const old=p.blueprint.lines.find(v=>v.id===l.id);return !old||JSON.stringify(l.segments)!==JSON.stringify(old.segments);})};validateNewRail(changed,c.year,c.infinite);}paid=applyImmediateEdit(c,s.blueprint,p.blueprint);});loading=true;useStore.setState({blueprint:useCampaign.getState().game!.network,notice:useCampaign.getState().error||('✓ 已即时更新运营线网'+(paid?' · 扣款 ¥'+paid.toFixed(2)+' 亿':''))});loading=false;}}});
function draftLine(blueprint:Blueprint, activeId?:string|null) {
 const active=blueprint.lines.find(line=>line.id===activeId);
 return active?.stations.length?active:blueprint.lines.filter(line=>line.stations.length>0).at(-1)||active||blueprint.lines.at(-1);
}

export function resumeConstruction(requestedId?:string){
 const campaign=useCampaign.getState(),state=useStore.getState(),game=campaign.game;
 if(!game||campaign.menu||campaign.opening)return false;
 const blueprint=campaign.planning?state.blueprint:game.drafts[game.active];
 const line=requestedId?blueprint.lines.find(line=>line.id===requestedId):draftLine(blueprint,state.activeLine);
 if(!line)return false;
 if(!campaign.planning){
  display(game);
  campaign.set({planning:true});
 }
 const method=line.segments.at(-1)?.method;
 useStore.getState().set({
  tool:'build',activeLine:line.id,xray:false,selection:null,passageStart:null,depotDraft:[],depotLine:null,
  ...(method&&{buildMethod:method}),notice:'继续修筑 '+line.name,
 });
 useOperations.getState().set({layer:'none',followMode:false});
 return true;
}

export function showNetwork(){const g=useCampaign.getState();if(!g.game)return;display(g.game,false);g.set({planning:false});}
export function importDraft(b:Blueprint){const g=useCampaign.getState();g.mutate(c=>{c.drafts.B=b;c.active='B';});display(useCampaign.getState().game!);g.set({planning:true});}
let timer:ReturnType<typeof setTimeout>;
export function saveSlot(name:string){const c=useCampaign.getState().game;if(!c)return;const value=JSON.stringify({...c,clockProgress:useCampaign.getState().clockProgress,schedules:useOperations.getState().schedules}),key='sz-save3-'+name,old=localStorage.getItem(key);if(old){try{validateSave(JSON.parse(old));localStorage.setItem(key+'-backup',old);}catch{}}localStorage.setItem(key,value);}
export function loadSlot(name:string){const key='sz-save3-'+name;try{useCampaign.getState().restore(JSON.parse(localStorage.getItem(key)||'null'));}catch(e){const backup=localStorage.getItem(key+'-backup');if(!backup)throw e;useCampaign.getState().restore(JSON.parse(backup));useCampaign.setState({error:'主存档损坏，已恢复上一份有效备份'});}}
useCampaign.subscribe((s,p)=>{if(s.game&&s.game!==p.game){if(timer)return;timer=setTimeout(()=>{timer=undefined as unknown as ReturnType<typeof setTimeout>;try{saveSlot('自动保存');}catch{useCampaign.setState({error:'自动保存失败，请导出存档'});}},3000);}});
export function operativeBlueprint():Blueprint {const g=useCampaign.getState();return g.game?g.game.network:useStore.getState().blueprint;}
export const blankDraft=blank;
window.__SZ_CAMPAIGN={state:useCampaign.getState,start:(h,y,sandbox,asOf)=>useCampaign.getState().start(h,y,sandbox,asOf),fastForward:()=>useCampaign.getState().fastForward(),importDraft,showNetwork,saveSlot,loadSlot};
declare global {interface Window {__SZ_CAMPAIGN: {state:typeof useCampaign.getState;start:(h:HistoryData,y:number,sandbox?:boolean,asOf?:string)=>void;fastForward:()=>void;importDraft:typeof importDraft;showNetwork:typeof showNetwork;saveSlot:typeof saveSlot;loadSlot:typeof loadSlot}}}

setTimeout(()=>useOperations.subscribe((s,p)=>{if(loading||s.schedules===p.schedules)return;const g=useCampaign.getState();if(!g.game)return;const purchase=s.schedules.reduce((n,v)=>n+Math.max(0,v.purchased-(p.schedules.find(x=>x.lineId===v.lineId)?.purchased??6))*trainPrice(v.cars,g.game?.network.lines.find(l=>l.id===v.lineId)?.formation),0);if(purchase){if(!g.game.infinite&&g.game.cash<purchase){loading=true;useOperations.setState({schedules:p.schedules});loading=false;g.set({error:'购车资金不足，请发行城建债券'});}else g.mutate(c=>{book(c,'CAPEX','购置新列车',-purchase);c.schedules=s.schedules;});}else g.mutate(c=>{c.schedules=s.schedules;});}));

useCampaign.subscribe((s,p)=>{if(!loading&&s.game&&s.game.network!==p.game?.network&&!s.planning){loading=true;useStore.setState({blueprint:s.game.network});loading=false;}});

let openingTimer:ReturnType<typeof setTimeout>;
function resumeOpening(){
 clearTimeout(openingTimer);const g=useCampaign.getState(),p=g.game?.projects.find(p=>p.openingAt!==undefined&&p.elapsed<p.months);
 if(!p){g.set({opening:null});return;}
 g.set({opening:{id:p.id,startedAt:p.openingAt!,blueprint:p.blueprint}});
 openingTimer=setTimeout(()=>{const st=useCampaign.getState();if(!st.game?.projects.some(v=>v.id===p.id))return;st.complete(p.id);st.set({opening:null});useStore.getState().set({notice:'✓ 已建成通车 · 6 列基础列车已自动上线'});resumeOpening();},Math.max(0,OPENING_MS-(Date.now()-p.openingAt!)));
}
