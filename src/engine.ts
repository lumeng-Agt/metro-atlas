import {isInsideShenzhenMainland,isInsideShenzhenAdministration,trackInsideShenzhenAdministration,isBuildableRoadName,trackInsideShenzhen,tracksCross,SHENZHEN_BOUNDARY_HINT} from './shenzhenBorder';
import type {Blueprint,Depot,Point,Line,Segment,EngineeringData,BuildingBox,Station,HistoryRecord,Formation,Method} from './types';
export const FORMATIONS:Record<Formation,{label:string;speed:number;platform:number;description:string}>={
 '4A':{label:'4节经济编组',speed:100,platform:100,description:'短站台起步 · 4 辆 A 型'},
 '6B':{label:'6B 局域线',speed:80,platform:120,description:'轻巧灵活 · 6 辆 B 型'},
 '6A':{label:'6A 标准干线',speed:100,platform:140,description:'城市骨架 · 6 辆 A 型'},
 '8A':{label:'8A 市域快线',speed:120,platform:186,description:'大运量快线 · 8 辆 A 型'},
 'IC':{label:'IC 160km/h 城际快线',speed:160,platform:200,description:'跨城联通 · 城际动车'}
};
export const IC_MIN_GAP=1200;
export const IC_SPACING_HINT='📏 城际快线最小站距 1.2 km，请拉远设站';
export const icAvailable=(year:number,sandbox=false)=>sandbox||year>=2016;
export const belowIcGap=(a:Point,b:Point)=>distance(a,b)<IC_MIN_GAP-1e-6;
export function icSpacingError(line:Line){
 const stations=line.stations;
 const tooClose=stations.some((s,i)=>i>0&&belowIcGap(stations[i-1].position,s.position))||
  isLoop(line)&&belowIcGap(stations.at(-1)!.position,stations[0].position);
 return tooClose?IC_SPACING_HINT:'';
}
export const METHODS:Record<Exclude<Method,'auto'>,{label:string;rate:number;color:string}>={elevated:{label:'高架',rate:3,color:'#9ad6ff'},surface:{label:'地面',rate:2,color:'#c1bdff'},cut:{label:'明挖浅埋',rate:7,color:'#f2c66b'},tunnel:{label:'深埋盾构',rate:8,color:'#6de1cc'}};
export const TRACKS={none:'无配线普通站',single:'单渡线',double:'双渡线',turnback:'中间折返存车线',passing:'四线越行站台',link:'跨线联络线'};
export const blank=():Blueprint=>({version:1,lines:[],passages:[],depots:[]});
export const uid=()=>crypto.randomUUID();
const DEG=111320;
export const local=(p:Point,o:Point):Point=>[(p[0]-o[0])*DEG*Math.cos(o[1]*Math.PI/180),(p[1]-o[1])*DEG];
export const offset=(p:Point,x:number,y:number):Point=>[p[0]+x/(DEG*Math.cos(p[1]*Math.PI/180)),p[1]+y/DEG];
export const distance=(a:Point,b:Point)=>Math.hypot(...local(a,b));
export const midpoint=(a:Point,b:Point):Point=>[(a[0]+b[0])/2,(a[1]+b[1])/2];
export function pointSegment(p:Point,a:Point,b:Point){const ab=local(b,a),ap=local(p,a),n=ab[0]**2+ab[1]**2,t=n?Math.max(0,Math.min(1,(ab[0]*ap[0]+ab[1]*ap[1])/n)):0;return {distance:Math.hypot(ap[0]-ab[0]*t,ap[1]-ab[1]*t),point:offset(a,ab[0]*t,ab[1]*t),t};}
export function inRing(p:Point,ring:Point[]){let hit=false;for(let i=0,j=ring.length-1;i<ring.length;j=i++){const a=ring[i],b=ring[j];if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])hit=!hit;}return hit;}
const landGrid=new Map<string,Point[][][]>(),waterGrid=new Map<string,Point[][][]>();
function indexPolygons(polygons:Point[][][],index:Map<string,Point[][][]>){index.clear();for(const poly of polygons){if(!poly[0]?.length)continue;let west=Infinity,east=-Infinity,south=Infinity,north=-Infinity;for(const p of poly[0]){west=Math.min(west,p[0]);east=Math.max(east,p[0]);south=Math.min(south,p[1]);north=Math.max(north,p[1]);}for(let x=Math.floor(west*100);x<=Math.floor(east*100);x++)for(let y=Math.floor(south*100);y<=Math.floor(north*100);y++){const key=x+'_'+y,list=index.get(key)||[];list.push(poly);index.set(key,list);}}}
const polygonsAt=(p:Point,index:Map<string,Point[][][]>)=>index.get(Math.floor(p[0]*100)+'_'+Math.floor(p[1]*100))||[];
export const onLand=(p:Point)=>polygonsAt(p,landGrid).some(poly=>inRing(p,poly[0])&&!poly.slice(1).some(h=>inRing(p,h)));
let data:EngineeringData={buildings:[],land:[],hills:[],roads:[]};
export const allBuildingBoxes=()=>data.buildings;
const grid=new Map<string,BuildingBox[]>();
type RoadSegment={a:Point;b:Point;name:string;order:number};
const roadGrid=new Map<string,RoadSegment[]>();
export function roadCandidates(p:Point){const x=Math.floor(p[0]*200),y=Math.floor(p[1]*200),found=new Set<RoadSegment>();for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++)for(const segment of roadGrid.get((x+dx)+'_'+(y+dy))||[])found.add(segment);return [...found].sort((a,b)=>a.order-b.order);}
export function setEngineering(d:EngineeringData){data=d;indexPolygons(d.land,landGrid);waterGrid.clear();setRoadCorridors(d.roads);stationWaters=[];grid.clear();for(const b of d.buildings){for(let x=Math.floor(b[1]*200);x<=Math.floor(b[3]*200);x++)for(let y=Math.floor(b[2]*200);y<=Math.floor(b[4]*200);y++){const k=x+'_'+y;const arr=grid.get(k)||[];arr.push(b);grid.set(k,arr);}}}
export function nearbyBuildings(p:Point,r=150){const q=offset(p,r,r),s=offset(p,-r,-r),found=new Map<string,BuildingBox>();for(let x=Math.floor(s[0]*200);x<=Math.floor(q[0]*200);x++)for(let y=Math.floor(s[1]*200);y<=Math.floor(q[1]*200);y++)for(const b of grid.get(x+'_'+y)||[])if(b[1]<=q[0]&&b[3]>=s[0]&&b[2]<=q[1]&&b[4]>=s[1])found.set(b[0],b);return [...found.values()];}
export function snapRoad(p:Point){let best={distance:140,point:p,angle:0,name:''};if(!isInsideShenzhenMainland(p))return best;for(const {a,b,name} of roadCandidates(p)){const v=pointSegment(p,a,b);if(v.distance<best.distance&&isInsideShenzhenMainland(v.point)){const d=local(b,a);best={...v,angle:Math.atan2(d[1],d[0])*180/Math.PI,name};}}return best;}
export function defaultExits(p:Point,angle:number):Point[]{const a=angle*Math.PI/180;return [[-1,-1],[-1,1],[1,-1],[1,1]].map(([x,y])=>offset(p,x*95*Math.cos(a)-y*45*Math.sin(a),x*95*Math.sin(a)+y*45*Math.cos(a)));}
export function makeStation(p:Point,formation:Formation,n:number):Station{const road=snapRoad(p);return {id:uid(),name:road.name?road.name.replace(/大道|道路|公路|路/g,'')+'站':`新城 ${String(n).padStart(2,'0')} 站`,position:road.point,angle:road.angle,trackwork:'double',platform:FORMATIONS[formation].platform,exits:defaultExits(road.point,road.angle)};}
export function stationPolygon(s:Station){const a=s.angle*Math.PI/180,l=s.platform/2,w=s.trackwork==='passing'?27:17;return [...[[-l,-w],[l,-w],[l,w],[-l,w],[-l,-w]]].map(([x,y])=>offset(s.position,x*Math.cos(a)-y*Math.sin(a),x*Math.sin(a)+y*Math.cos(a)));}
export function isLoop(line:Line){
 return line.stations.length>=3&&line.segments.length===line.stations.length&&line.segments.at(-1)?.to===line.stations[0].id;
}

export function bayTunnel(points: Point[]) {
 const a=points[0],b=points.at(-1);
 return !!a&&!!b&&isInsideShenzhenMainland(a)&&isInsideShenzhenMainland(b)
  &&distance(a,b)<=2800&&pathLength(points)<=2800
  &&!trackInsideShenzhen(points)&&trackInsideShenzhenAdministration(points)
  &&points.every(p=>pointSegment(p,a,b).distance<=220);
}

// Preserve the endpoint-based preview API used by existing callers.
export function qianhaiTunnel(a:Point,b:Point){
 if(distance(a,b)>2800||!isInsideShenzhenMainland(a)||!isInsideShenzhenMainland(b))return false;
 const delta=local(b,a);
 if(trackInsideShenzhen([a,b]))return false;
 return bayTunnel(Array.from({length:65},(_,i)=>offset(a,delta[0]*i/64,delta[1]*i/64)));
}

export function trackBoundary(points:Point[],method:Method){
 if(trackInsideShenzhen(points))return '';
 if(bayTunnel(points))return method==='auto'||method==='tunnel'?'':'📍 跨湾区间需采用地下盾构';
 return '📍 轨道将越出深圳陆域，请在陆地上加一站转向';
}

interface CurveResult {points:Point[];length:number;radius:number;speed:number}
const curveCache=new WeakMap<Segment,{key:string;value:CurveResult}>();
export function curve(line:Line,segment:Segment):CurveResult{
 const i=line.stations.findIndex(s=>s.id===segment.from),closing=i===line.stations.length-1&&segment.to===line.stations[0].id;
 const a=line.stations[i].position,b=line.stations[closing?0:i+1].position;
 const previous=line.stations[Math.max(0,i-1)].position,next=line.stations[closing?1:Math.min(line.stations.length-1,i+2)].position;
 const cacheKey=[line.formation,segment.easement?1:0,...a,...b,...previous,...next,...segment.control].join(','),cached=curveCache.get(segment);if(cached?.key===cacheKey)return cached.value;
 const d=local(b,a),len=Math.hypot(...d),mid=midpoint(a,b),bend=local(segment.control,mid);
 const tangent=(p:Point,q:Point)=>{const d=local(q,p),l=Math.hypot(...d)||1;return [d[0]/l,d[1]/l] as Point;};
 const crossing=qianhaiTunnel(a,b),t0=tangent(crossing?a:previous,b),t1=tangent(a,crossing?b:next);
 const c1:Point=[t0[0]*len/3+bend[0]*4/3,t0[1]*len/3+bend[1]*4/3],c2:Point=[d[0]-t1[0]*len/3+bend[0]*4/3,d[1]-t1[1]*len/3+bend[1]*4/3];
 const points:Point[]=[];let radius=1e6;
 for(let k=0;k<=64;k++){const t=k/64,u=1-t;const x=3*u*u*t*c1[0]+3*u*t*t*c2[0]+t*t*t*d[0],y=3*u*u*t*c1[1]+3*u*t*t*c2[1]+t*t*t*d[1];points.push(offset(a,x,y));
 const dx=3*u*u*c1[0]+6*u*t*(c2[0]-c1[0])+3*t*t*(d[0]-c2[0]),dy=3*u*u*c1[1]+6*u*t*(c2[1]-c1[1])+3*t*t*(d[1]-c2[1]);
 const ddx=6*u*(c2[0]-2*c1[0])+6*t*(d[0]-2*c2[0]+c1[0]),ddy=6*u*(c2[1]-2*c1[1])+6*t*(d[1]-2*c2[1]+c1[1]);
 const cross=Math.abs(dx*ddy-dy*ddx);if(cross>1e-8)radius=Math.min(radius,Math.max(1,(dx*dx+dy*dy)**1.5/cross));}
 const length=points.slice(1).reduce((s,p,i)=>s+distance(points[i],p),0);
 const value={points,length,radius,speed:Math.min(FORMATIONS[line.formation].speed,Math.max(5,Math.floor(Math.sqrt(127*radius*(segment.easement?.32:.18)))))};curveCache.set(segment,{key:cacheKey,value});return value;
}
export const isCurveBottleneck=(line:Line,segment:Segment)=>curve(line,segment).speed<FORMATIONS[line.formation].speed-5;
export function affectedBuildings(points:Point[]){const candidates=new Map<string,BuildingBox>();for(let i=0;i<points.length;i+=2)for(const b of nearbyBuildings(points[i],100))candidates.set(b[0],b);return [...candidates.values()].filter(b=>{const c:Point=[(b[1]+b[3])/2,(b[2]+b[4])/2],half=distance([b[1],b[2]],[b[3],b[4]])/2;return points.some((p,i)=>i>0&&pointSegment(c,points[i-1],p).distance<half+12);});}
export function evaluateSegment(line:Line,s:Segment){
 const c=curve(line,s),hits=affectedBuildings(c.points);
 const samples=c.points.filter((_,i)=>i%8===0);
 const crossing=c.length<=2800&&bayTunnel(c.points);
 const sea=crossing||samples.some(p=>!onLand(p));
 const mountain=samples.some(p=>data.hills.some(h=>((p[0]-h.x)/h.rx)**2+((p[1]-h.y)/h.ry)**2<1));
 const dense=hits.length>0||samples.some(p=>nearbyBuildings(p,90).length>14);
 const central=samples.some(p=>p[0]>113.89&&p[0]<114.16&&p[1]<22.59);
 const automatic:Exclude<Method,'auto'>=sea||mountain||dense?'tunnel':central?'cut':'elevated';
 const method=s.method==='auto'?automatic:s.method;
 const demolition=s.method!=='auto'&&(method==='cut'||method==='surface')?hits.reduce((sum,b)=>{const size=local([b[3],b[4]],[b[1],b[2]]);return sum+Math.abs(size[0]*size[1])*Math.ceil(b[5]/3)*16000/1e8;},0):0;
 const reason=crossing?'跨湾海底盾构':sea?'跨海 / 水域':mountain?'山体走廊':dense?'密集建筑地基':central?'城区道路走廊':'外围低密度走廊';
 return {...c,method,automatic,reason,hits,demolition,cost:c.length/1000*(crossing&&method==='tunnel'?12:METHODS[method].rate)*(line.formation==='IC'?1.25:1)+demolition};
}
export function area(p:Point[]){if(p.length<3)return 0;const q=p.map(v=>local(v,p[0]));return Math.abs(q.reduce((sum,v,i)=>{const n=q[(i+1)%q.length];return sum+v[0]*n[1]-n[0]*v[1];},0)/2);}
export const depotCapacity=(p:Point[])=>Math.max(0,Math.floor(area(p)/2200+1e-7));
export function depotSite(poly:Point[]){
 if(poly.length<3||area(poly)<100)return '请圈画至少三个顶点，形成有效车辆段用地';
 const cross=(a:Point,b:Point,c:Point)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
 const intersects=(a:Point,b:Point,c:Point,d:Point)=>cross(a,b,c)*cross(a,b,d)<0&&cross(c,d,a)*cross(c,d,b)<0;
 for(let i=0;i<poly.length;i++)for(let j=i+2;j<poly.length;j++)if((j+1)%poly.length!==i&&intersects(poly[i],poly[(i+1)%poly.length],poly[j],poly[(j+1)%poly.length]))return '圈地边界交叉，请右键撤回顶点后重新圈画';
 const samples=poly.flatMap((p,i)=>Array.from({length:5},(_,j)=>{const q=poly[(i+1)%poly.length],t=j/5;return [p[0]*(1-t)+q[0]*t,p[1]*(1-t)+q[1]*t] as Point;}));
 if(!trackInsideShenzhen([...poly,poly[0]])||[...samples,midpoint(poly[0],poly[Math.floor(poly.length/2)])].some(p=>!isInsideShenzhenMainland(p)||!onLand(p)))return '车辆段需要陆地空地，请避开海域与水岸';
 const min:Point=[Math.min(...poly.map(p=>p[0])),Math.min(...poly.map(p=>p[1]))],max:Point=[Math.max(...poly.map(p=>p[0])),Math.max(...poly.map(p=>p[1]))],center=midpoint(min,max);
 const conflict=nearbyBuildings(center,distance(min,max)/2+10).some(b=>{const corners:Point[]=[[b[1],b[2]],[b[3],b[2]],[b[3],b[4]],[b[1],b[4]]];return corners.some(p=>inRing(p,poly))||poly.some(p=>p[0]>=b[1]&&p[0]<=b[3]&&p[1]>=b[2]&&p[1]<=b[4])||poly.some((p,i)=>corners.some((q,j)=>intersects(p,poly[(i+1)%poly.length],q,corners[(j+1)%4])));});
 if(conflict)return '圈地占用建筑，请调整顶点到地面空地；右键撤回顶点';
 return null;
}
export function depotConnection(poly:Point[],line:Line){
 const terminals=[line.stations[0],line.stations.at(-1)].filter((s):s is Station=>!!s);
 const nearest=terminals.flatMap(station=>poly.map((a,i)=>{
  const b=poly[(i+1)%poly.length],gap=pointSegment(station.position,a,b).distance;
  return {station,gap:inRing(station.position,poly)?0:gap};
 })).sort((a,b)=>a.gap-b.gap)[0];
 return nearest&&nearest.gap<=600?{stationId:nearest.station.id,point:nearest.station.position}:undefined;
}
export function standardDepot(bp:Blueprint,line:Line):Depot|undefined{
 for(const station of [line.stations[0],line.stations.at(-1)]){
  if(!station)continue;
  for(const radius of [180,300,420,540,620])for(let angle=0;angle<360;angle+=30){
   const a=angle*Math.PI/180;
   const center=offset(station.position,radius*Math.cos(a),radius*Math.sin(a));
   const polygon:Point[]=[offset(center,-112.5,-60),offset(center,112.5,-60),offset(center,112.5,60),offset(center,-112.5,60)];
   const connection=depotConnection(polygon,line);
   if(!connection||!trackInsideShenzhen([...polygon,polygon[0]])||depotSite(polygon))continue;
   const overlap=bp.depots.some(d=>d.polygon.some(p=>inRing(p,polygon))||polygon.some(p=>inRing(p,d.polygon))||
    polygon.some((p,i)=>d.polygon.some((q,j)=>tracksCross(p,polygon[(i+1)%polygon.length],q,d.polygon[(j+1)%d.polygon.length]))));
   if(overlap||bp.lines.some(l=>l.stations.some(s=>inRing(s.position,polygon))))continue;
   return {id:uid(),name:line.name+'标准车辆段',polygon,connection};
  }
 }
}
export const pathLength=(points:Point[])=>points.slice(1).reduce((s,p,i)=>s+distance(points[i],p),0);
export const stationCivilCost=(s:Station)=>s.platform/140*1.8+({none:0,single:.12,double:.24,turnback:.6,passing:1.2,link:.8}[s.trackwork]);
export const passageCost=(length:number)=>length*.00065;
export function totals(b:Blueprint){const portions={elevated:0,surface:0,cut:0,tunnel:0};let length=0,demolition=0,track=0,stations=0;for(const l of b.lines){for(const s of l.segments){const v=evaluateSegment(l,s);length+=v.length;demolition+=v.demolition;track+=v.cost;portions[v.method]+=v.length;}for(const s of l.stations)stations+=stationCivilCost(s);}const passages=b.passages.reduce((sum,p)=>sum+passageCost(pathLength(p.points)),0),depots=b.depots.reduce((sum,d)=>sum+area(d.polygon)*.000008+(d.connection?distance(d.connection.point,d.polygon[0])*.0003:0),0);return {length,demolition,portions,track,stations,passages,depots,cost:track+stations+passages+depots};}
export function paidTransfers(bp:Blueprint){
 const links=new Map<string,{length:number;points:Point[]}>();
 for(const passage of bp.passages){
  if(passage.kind!=='transfer'||!passage.to)continue;
  const length=pathLength(passage.points),key=transferKey(passage.from,passage.to);
  if((length<=600||passage.atrium===true)&&length<(links.get(key)?.length??Infinity))links.set(key,{length,points:passage.points});
 }
 return links;
}
export const transferKey=(a:string,b:string)=>JSON.stringify(a<b?[a,b]:[b,a]);
export function transferStatus(b:Blueprint,s:Station){
 const line=b.lines.find(l=>l.stations.some(x=>x.id===s.id));
 const paid=paidTransfers(b);
 const peers=b.lines.filter(l=>l!==line).flatMap(l=>l.stations.map(v=>({...v,lineId:l.id})))
  .filter(p=>p.id!==s.id&&(distance(s.position,p.position)<900||paid.has(transferKey(s.id,p.id))));
 return peers.map(p=>{
  const key=transferKey(s.id,p.id),link=paid.get(key);
  const tooLong=!link&&b.passages.some(c=>c.kind==='transfer'&&c.to&&transferKey(c.from,c.to)===key);
  return {station:p,paid:!!link,distance:link?Math.round(link.length):Math.ceil(distance(s.position,p.position)*1.35+120),tooLong};
 });
}
export const dateForYear=(y:number)=>y===2026?'2026-10-01':`${y}-12-31`;
export function visibleHistory(records:HistoryRecord[],date:string){
 const candidates=records.filter(r=>r.date<=date);
 const opened=new Set<string>();
 const key=(a:string,b:string)=>[a,b].sort().join('|');
 for(const r of candidates.filter(r=>r.status==='operated'))r.stations.slice(1).forEach((s,i)=>opened.add(key(r.stations[i].name,s.name)));
 return candidates.map(r=>({...r,segments:r.stations.slice(1).map((s,i)=>({a:r.stations[i],b:s,key:key(r.stations[i].name,s.name)})).filter(s=>r.status==='operated'||!opened.has(s.key))})).filter(r=>r.segments.length);
}
export function validateBlueprint(value:unknown):Blueprint{
 if(!value||typeof value!=='object')throw Error('存档必须是 JSON 对象');
 const b=value as Blueprint;if(b.version!==1||!Array.isArray(b.lines)||!Array.isArray(b.passages)||!Array.isArray(b.depots))throw Error('不支持的存档格式或版本');
 if(b.lines.length>100||b.passages.length>5000||b.depots.length>100)throw Error('存档规模超过上限');
 const validBasis=(value:number|undefined)=>value===undefined||Number.isFinite(value)&&value>=0;
 const ids=new Set<string>(),stationIds=new Set<string>();const id=(v:unknown)=>{if(typeof v!=='string'||!v||ids.has(v))throw Error('存档 ID 重复或无效');ids.add(v);};
 const pt=(p:unknown)=>{if(!Array.isArray(p)||p.length!==2||!p.every(Number.isFinite)||p[0]<113.5||p[0]>114.85||p[1]<22.15||p[1]>23.1)throw Error('坐标超出深圳沙盘范围');};
 for(const l of b.lines){id(l.id);if(typeof l.name!=='string'||!/^#[0-9a-f]{6}$/i.test(l.color)||!FORMATIONS[l.formation]||!Array.isArray(l.stations)||!Array.isArray(l.segments)||l.stations.length>1000)throw Error('线路字段无效');
 if(l.extension&&(typeof l.extension.lineId!=='string'||typeof l.extension.stationId!=='string'||typeof l.extension.prepend!=='boolean'||!l.stations.length))throw Error('延伸段引用无效');
 for(const s of l.stations){id(s.id);stationIds.add(s.id);pt(s.position);if(typeof s.name!=='string'||!Number.isFinite(s.angle)||!Number.isFinite(s.platform)||s.platform<60||s.platform>400||!validBasis(s.civilCost)||!Object.hasOwn(TRACKS,s.trackwork)||!Array.isArray(s.exits)||s.exits.length!==4)throw Error('车站字段无效');s.exits.forEach(pt);}
 const closed=isLoop(l);
 if(closed&&l.extension||l.segments.length!==Math.max(0,l.stations.length-1)+(closed?1:0))throw Error('区间数量与车站不一致');
 l.segments.forEach((s,i)=>{id(s.id);pt(s.control);if(!validBasis(s.civilCost)||s.easement!==undefined&&typeof s.easement!=='boolean'||s.from!==l.stations[i].id||s.to!==l.stations[(i+1)%l.stations.length].id||!['auto',...Object.keys(METHODS)].includes(s.method))throw Error('区间引用或敷设方式无效');});}
 if(b.anchors!==undefined&&!Array.isArray(b.anchors))throw Error('既有站锚点无效');for(const s of b.anchors||[]){id(s.id);stationIds.add(s.id);pt(s.position);if(typeof s.name!=='string'||!Number.isFinite(s.angle)||!Number.isFinite(s.platform)||s.platform<60||s.platform>400||!validBasis(s.civilCost)||!Object.hasOwn(TRACKS,s.trackwork)||!Array.isArray(s.exits)||s.exits.length!==4)throw Error('既有站锚点无效');s.exits.forEach(pt);}
 for(const p of b.passages){id(p.id);if(!stationIds.has(p.from)||!['entrance','transfer'].includes(p.kind)||!Array.isArray(p.points)||p.points.length<2||p.points.length>100||p.atrium!==undefined&&(p.atrium!==true||p.kind!=='transfer')||p.kind==='transfer'&&(!p.to||!stationIds.has(p.to)||p.from===p.to))throw Error('通道引用无效');p.points.forEach(pt);const start=[...b.lines.flatMap(l=>l.stations),...(b.anchors||[])].find(s=>s.id===p.from)!;if(distance(start.position,p.points[0])>300)throw Error('通道起点偏离站体');if(p.to){const end=[...b.lines.flatMap(l=>l.stations),...(b.anchors||[])].find(s=>s.id===p.to)!;if(distance(end.position,p.points.at(-1)!)>5)throw Error('换乘通道终点未接入站体');}}
 for(const d of b.depots){id(d.id);if(typeof d.name!=='string'||!Array.isArray(d.polygon)||d.polygon.length<3||d.polygon.length>100)throw Error('车辆段多边形无效');d.polygon.forEach(pt);if(area(d.polygon)<100)throw Error('车辆段面积过小');if(d.connection){if(!stationIds.has(d.connection.stationId))throw Error('车辆段接轨引用无效');pt(d.connection.point);}}
 return structuredClone(b);
}

let namingStations:{name:string;position:Point}[]=[];
export function setStationNames(stations:{name:string;position:Point}[]){namingStations=stations;}
export function nearbyStationName(p:Point,stations:{name:string;position:Point}[]){return [...stations,...namingStations].map(s=>({s,d:distance(p,s.position)})).filter(v=>v.d<200).sort((a,b)=>a.d-b.d)[0]?.s.name;}

// Station placement uses the same offline geography as the visible map.
let stationWaters:Point[][][]=[];
export function setStationWaters(waters:Point[][][]){stationWaters=waters.filter(poly=>area(poly[0])>=100000);indexPolygons(stationWaters,waterGrid);}
export function stationBoundary(p:Point){
 if(!isInsideShenzhenMainland(p))return (isInsideShenzhenAdministration(p)||!onLand(p))?'🌊 海域无法建站':SHENZHEN_BOUNDARY_HINT;
 if(polygonsAt(p,waterGrid).some(poly=>inRing(p,poly[0])&&!poly.slice(1).some(h=>inRing(p,h))))return '🌊 海域无法建站';
 if(data.hills.some(h=>((p[0]-h.x)/h.rx)**2+((p[1]-h.y)/h.ry)**2<.5)&&!nearbyBuildings(p,400).length)return '⛰️ 山体无人区无法建站';
 return '';
}

export function setRoadCorridors(roads:EngineeringData['roads']){data.roads=roads;roadGrid.clear();let order=0;for(const road of roads)if(isBuildableRoadName(road.name))for(let i=1;i<road.points.length;i++){const a=road.points[i-1],b=road.points[i];if(!trackInsideShenzhen([a,b]))continue;const segment={a,b,name:road.name,order:order++};for(let x=Math.floor(Math.min(a[0],b[0])*200);x<=Math.floor(Math.max(a[0],b[0])*200);x++)for(let y=Math.floor(Math.min(a[1],b[1])*200);y<=Math.floor(Math.max(a[1],b[1])*200);y++){const key=x+'_'+y,list=roadGrid.get(key)||[];list.push(segment);roadGrid.set(key,list);}}}
