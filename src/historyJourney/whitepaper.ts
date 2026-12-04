import {distance,pathLength} from '../engine';
import type {HistoryData,Point} from '../types';
import {journeyNetwork,population,STARTING_RESERVE,transferRisks,type Overrides} from './decisions';
import {isOpen,lineKey,stationKey,type Episode,type JourneyLine,type SpatialContext} from './model';
import {sitePoint,stationStories} from './stationSites';

const CITY_POPULATION = 18_248_499;
const populationWeights = new WeakMap<SpatialContext,number>();

function cityWeight(spatial:SpatialContext){
 const cached=populationWeights.get(spatial);
 if(cached!==undefined)return cached;
 const boxes=new Map(spatial.engineering.buildings.map(box=>[box[0],box]));
 const weight=[...boxes.values()].reduce((sum,box)=>sum+population(box),0);
 populationWeights.set(spatial,weight);
 return weight;
}
const hubName=(name:string)=>stationKey(name).replace(/^深圳北站$/,'深圳北');

function assessments(history:HistoryData,e:Episode,network:JourneyLine[],edits:Overrides,retrofits:string[],spatial:SpatialContext){
 const points=network.flatMap(line=>line.stations.map(st=>st.position));
 const hubs=new Map<string,{line:string;point:Point}[]>();
 const time=new Map<string,number>();
 for(const line of network){
  const speed=['11号线','14号线'].includes(line.key)?25:17;
  time.set(line.key,(pathLength(line.points)/speed+Math.max(0,line.stations.length-2)*28)/60);
  for(const station of line.stations){
   const name=hubName(station.name),refs=hubs.get(name)??[];
   refs.push({line:line.key,point:station.position});hubs.set(name,refs);
  }
 }
 const interchange=new Map<string,number>();
 for(const [name,refs] of hubs){
  if(new Set(refs.map(r=>r.line)).size<2)continue;
  interchange.set(name,Math.max(65,...refs.flatMap((a,i)=>refs.slice(i+1).filter(b=>a.line!==b.line).map(b=>distance(a.point,b.point)))));
 }
 const siteNames:string[]=[];
 for(const story of stationStories.filter(story=>story.date<=e.date).sort((a,b)=>a.date.localeCompare(b.date))){
  const record=history.records.find(r=>isOpen(r)&&r.date===story.date&&lineKey(r)===story.record&&r.stations.some(st=>stationKey(st.name)===story.station));
  const station=record?.stations.find(st=>stationKey(st.name)===story.station);
  if(!record||!station||!time.has(story.record))continue;
  const choice=edits[record.id]?.sites?.[story.id];
  const option=choice&&story.options?.[choice.option??1];
  const name=story.id==='caopu-buji'?'布吉':hubName(story.station);
  const base=story.historicalMeters??interchange.get(name)??distance(station.position,sitePoint(station.position,story.links[0]));
  const connections=hubs.get(name)?.filter(ref=>ref.line!==story.record)??[];
  const streetWalk=choice?.position?Math.max(...(connections.length?connections.map(ref=>distance(choice.position!,ref.point)):story.links.map(link=>distance(choice.position!,sitePoint(station.position,link))))):undefined;
  const meters=option?.meters??streetWalk??base;
  if(option)points.push(...option.exits.map(link=>sitePoint(station.position,link)));
  if(choice)siteNames.push(option?story.name+'「'+option.label+'」':story.name+'的出入口');
  if(interchange.has(name)||story.options||story.id==='futian-port'||story.id==='shenzhen-bay')interchange.set(name,meters);
  time.set(story.record,time.get(story.record)!+(meters/1.2+(option?.rideSeconds??0))/60);
 }
 const risks=transferRisks(history,e,network,edits,[]);
 for(const risk of risks)interchange.set(hubName(risk.name),risk.meters);
 for(const raw of retrofits){
  const name=hubName(raw),walk=interchange.get(name);
  if(walk===undefined||walk<=110)continue;
  interchange.set(name,75);
  const line=risks.find(r=>hubName(r.name)===name)?.line??hubs.get(name)?.[0]?.line;
  if(line&&time.has(line))time.set(line,time.get(line)!-(walk-75)/72);
 }
 const coveredWeight=spatial.covered(points).reduce((sum,box)=>sum+population(box),0);
 const people=Math.round(CITY_POPULATION*coveredWeight/Math.max(1,cityWeight(spatial)));
 const fast=[...interchange.values()].filter(m=>m<=110).length;
 const minutes=[...time.values()].reduce((sum,t)=>sum+t,0)/Math.max(1,time.size);
 return {people,coverage:100*people/CITY_POPULATION,minutes,fast,fastRate:100*fast/Math.max(1,interchange.size),interchange,siteNames};
}

export function whitepaperComparison(history:HistoryData,e:Episode,spatial:SpatialContext,overrides:Overrides,retrofits:string[],fund:number,retrofitDates:Record<string,string>={}){
 const baseline=assessments(history,e,journeyNetwork(history,e.date,true),{},[],spatial);
 const parallel=assessments(history,e,journeyNetwork(history,e.date,true,overrides),overrides,retrofits.filter(name=>!retrofitDates[name]||retrofitDates[name]<=e.date),spatial);
 const resolved=[...baseline.interchange].filter(([name,meters])=>meters>180&&parallel.interchange.has(name)&&parallel.interchange.get(name)!<=110).map(([name])=>name);
 const people=parallel.people-baseline.people,minutes=parallel.minutes-baseline.minutes;
 const coverage=people===0?'':`步行圈${people>0?'多':'少'}覆盖 ${(Math.abs(people)/10000).toFixed(1)} 万人`;
 const retrofit=resolved.length?`你缩短了${resolved.join('、')}的换乘路程`:'';
 const site=parallel.siteNames.length?`你采用了${parallel.siteNames.slice(-2).join('、')}的方案`:'';
 const commute=Math.abs(minutes)<.05?'':`走廊平均${minutes<0?'节省':'增加'} ${Math.abs(minutes).toFixed(1)} 分钟`;
 const summary=[retrofit||site,coverage,commute].filter(Boolean).join('，');
 return {parallel,baseline,resolved,fund,baseFund:STARTING_RESERVE,fundDelta:fund-STARTING_RESERVE,people,minutes,summary:summary?summary+'。':'你沿用了这一期的线路与换乘安排。'};
}
