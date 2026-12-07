import type {Blueprint,Line,Point,Station} from './types';
import {distance,curve,defaultExits,uid,depotSite,offset,isLoop} from './engine';

export const MONTH_SECONDS=45;
export function clockStep(progress:number,simulatedSeconds:number){const total=progress+Math.max(0,simulatedSeconds)/(MONTH_SECONDS*60);return {months:Math.floor(total),progress:total-Math.floor(total)};}
export const FORMATION_LABELS={
 '4A':['经济编组','短站台 · 低成本起步'],
 '6B':['轻巧支线','好拐弯 · 最省钱'],
 '6A':['市区干线','均衡主力'],
 '8A':['跨区快线','超长车 · 飞驰关外'],
 IC:['城际快轨','远距直达'],
};
export function magneticStation(b:Blueprint,p:Point,active:string|null):Station|undefined {
 return b.lines.filter(l=>l.id!==active).flatMap(l=>l.stations).map(s=>({s,d:distance(p,s.position)})).filter(v=>v.d<220).sort((a,b)=>a.d-b.d)[0]?.s;
}
export function connectMagnet(b:Blueprint,station:Station,target:Station){
 station.name=target.name;station.position=[...target.position];station.exits=defaultExits(station.position,station.angle);
 if(!b.lines.some(l=>l.stations.some(s=>s.id===target.id))){b.anchors??=[];if(!b.anchors.some(s=>s.id===target.id))b.anchors.push(structuredClone(target));}
 b.passages.push({id:uid(),from:station.id,to:target.id,kind:'transfer',points:[station.position,target.position]});
}
// Merge the commissioned extension into its original route, including reversed
// first-terminal extensions. Existing station, line and schedule IDs survive.
export function commission(live:Blueprint,built:Blueprint):Blueprint {
 const next=structuredClone(live),remap=new Map<string,string>();
 for(const line of built.lines){
  const extension=line.extension,target=next.lines.find(l=>l.id===extension?.lineId);
  if(!extension){next.lines.push(structuredClone(line));continue;}
  if(!target)throw Error('延伸线路已不存在');
  if(isLoop(target))throw Error('闭环线路没有延伸终点');
  const anchor=line.stations[0],end=extension.prepend?target.stations[0]:target.stations.at(-1);
  if(!anchor||end?.id!==extension.stationId||distance(anchor.position,end.position)>1||line.formation!==target.formation)throw Error('延伸终点已变化，请重新规划');
  remap.set(anchor.id,end.id);
  const segments=structuredClone(line.segments).map(s=>({...s,from:s.from===anchor.id?end.id:s.from,to:s.to===anchor.id?end.id:s.to}));
  const stations=structuredClone(line.stations.slice(1));
  if(extension.prepend){target.stations.unshift(...stations.reverse());target.segments.unshift(...segments.reverse().map(s=>({...s,from:s.to,to:s.from})));}
  else{target.stations.push(...stations);target.segments.push(...segments);}
 }
 next.passages.push(...structuredClone(built.passages).map(p=>({...p,from:remap.get(p.from)||p.from,to:p.to?(remap.get(p.to)||p.to):undefined})));
 next.depots.push(...structuredClone(built.depots).map(d=>{if(d.connection)d.connection.stationId=remap.get(d.connection.stationId)||d.connection.stationId;return d;}));
 return next;
}
export function requiredFleet(line:Line,headway:number){
 const seconds=line.segments.reduce((n,s)=>{const c=curve(line,s);return n+c.length/Math.max(5,c.speed/3.6)+30;},0)*2+120;
 return Math.max(2,Math.ceil(seconds/Math.max(30,headway)));
}
export function recommendedDepotSites():Point[][]{
 const sites:Point[][]=[];
 for(let x=113.84;x<114.35&&sites.length<5;x+=.012)for(let y=22.61;y<22.76&&sites.length<5;y+=.012){
  const p:Point=[x,y],poly=[offset(p,-200,-150),offset(p,200,-150),offset(p,200,150),offset(p,-200,150)];
  if(!depotSite(poly)&&sites.every(s=>distance(s[0],p)>3000))sites.push(poly);
 }
 return sites;
}
