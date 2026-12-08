import {distance,paidTransfers,transferKey} from './engine';
import type {Blueprint} from './types';

export const HUB_UPGRADE_PRICE=4.5;
export const CROSS_PLATFORM_PRICE=1.8;
export const CROSS_PLATFORM_MAX_GAP=120;

function paidNeighbours(links:ReturnType<typeof paidTransfers>){
 const neighbours=new Map<string,string[]>();
 for(const key of links.keys()){
  const [a,b]=JSON.parse(key) as [string,string];
  for(const [from,to] of [[a,b],[b,a]]){
   const connected=neighbours.get(from);
   if(connected)connected.push(to);
   else neighbours.set(from,[to]);
  }
 }
 return neighbours;
}

function paidCluster(seeds:string[],neighbours:Map<string,string[]>){
 const visited=new Set(seeds);
 for(const stationId of visited)
  for(const peer of neighbours.get(stationId)||[])visited.add(peer);
 return visited;
}

export function hubCluster(bp:Blueprint,stationId:string,links=paidTransfers(bp)){
 const stations=bp.lines.filter(line=>line.stations.length>=2)
  .flatMap(line=>line.stations.map(station=>({...station,lineId:line.id})));
 const anchor=stations.find(station=>station.id===stationId);
 if(!anchor)return {members:[],lineCount:0};
 const near=stations.filter(station=>distance(station.position,anchor.position)<=300).map(station=>station.id);
 const cluster=paidCluster(near,paidNeighbours(links));
 const members=stations.filter(station=>cluster.has(station.id));
 return {members,lineCount:new Set(members.map(station=>station.lineId)).size};
}

export function atriumGroups(bp:Blueprint,hubs:readonly string[]|undefined,links=paidTransfers(bp)){
 const groups=new Map<string,string>();
 if(!hubs?.length)return groups;
 const neighbours=paidNeighbours(links);
 const stations=new Map(bp.lines.flatMap(line=>line.stations.map(station=>[station.id,line.id] as const)));
 for(const anchor of hubs){
  if(groups.has(anchor)||!stations.has(anchor))continue;
  const members=[...paidCluster([anchor],neighbours)].filter(id=>stations.has(id));
  if(new Set(members.map(id=>stations.get(id))).size<3)continue;
  for(const stationId of members)groups.set(stationId,anchor);
 }
 return groups;
}

function operatingStations(bp:Blueprint){
 return bp.lines.filter(line=>line.stations.length>=2).flatMap(line=>line.stations.map(station=>({station,line})));
}

export function crossPlatformSet(bp:Blueprint,keys?:readonly string[]){
 const qualified=new Set<string>();
 if(!keys?.length)return qualified;
 const stations=new Map(operatingStations(bp).map(entry=>[entry.station.id,entry]));
 for(const key of keys){
  if(typeof key!=='string')continue;
  let pair:unknown;
  try{pair=JSON.parse(key);}catch{continue;}
  if(!Array.isArray(pair)||pair.length!==2||pair.some(id=>typeof id!=='string'))continue;
  const [from,to]=pair,[a,b]=[stations.get(from),stations.get(to)];
  if(a&&b&&a.line!==b.line&&key===transferKey(from,to)&&
     distance(a.station.position,b.station.position)<=CROSS_PLATFORM_MAX_GAP+1e-6)qualified.add(key);
 }
 return qualified;
}

export function crossPlatformPeers(bp:Blueprint,stationId:string,keys?:readonly string[]){
 const stations=operatingStations(bp),anchor=stations.find(entry=>entry.station.id===stationId);
 if(!anchor)return [];
 const upgraded=crossPlatformSet(bp,keys);
 return stations.filter(entry=>entry.line!==anchor.line).map(entry=>({
  ...entry,distance:distance(anchor.station.position,entry.station.position),
  upgraded:upgraded.has(transferKey(stationId,entry.station.id)),
 })).filter(entry=>entry.distance<=CROSS_PLATFORM_MAX_GAP+1e-6).sort((a,b)=>a.distance-b.distance);
}

export function crossPlatformStations(keys:ReadonlySet<string>){
 return new Set([...keys].flatMap(key=>JSON.parse(key) as [string,string]));
}

export function transferSeconds(length:number,a:string,b:string,paid:boolean,atria:ReadonlyMap<string,string>,crossPlatforms?:ReadonlySet<string>){
 if(!paid)return length/1.25+180;
 if(crossPlatforms?.has(transferKey(a,b)))return 10;
 const group=atria.get(a);
 return group!==undefined&&group===atria.get(b)?length/1.8+12:length/1.25+30;
}
