import {distance,paidTransfers} from './engine';
import type {Blueprint} from './types';

export const HUB_UPGRADE_PRICE=4.5;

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

export function transferSeconds(length:number,a:string,b:string,paid:boolean,atria:ReadonlyMap<string,string>){
 if(!paid)return length/1.25+180;
 const group=atria.get(a);
 return group!==undefined&&group===atria.get(b)?length/1.8+12:length/1.25+30;
}
