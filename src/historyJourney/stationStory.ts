import type {HistoryData,HistoryRecord,HistoryStation} from '../types';
import {AREAS,microPlaces} from '../places';
import {distance,pointSegment} from '../engine';
import {SpatialContext,lineKey,stationKey} from './model';

const stories:Record<string,string>={
 '罗湖':'把罗湖口岸与深圳站的跨境、铁路到达客流带上城市东西向骨干，让进城的第一段路从这里开始。',
 '国贸':'扎进人民南路与国贸商圈的密集岗位，口岸客流在这里转为购物、商务和上下班的短程出行。',
 '老街':'北绕进入东门步行街，把老城商圈接上轨道。1、3 号线在两层岛式站台组织同台换乘。',
 '草埔':'沿龙岗大道抬高轨道出关，接续布吉站区并跨越广深铁路，减少地下工程。',
 '白石洲':'将深南大道北侧高密住区与南侧华侨城片区接入轨道，分担科技园方向的短途通勤。',
 '大剧院':'服务蔡屋围商务区与大剧院，将老城的工作、文化和换乘客流汇到深南路一带。',
 '会展中心':'在福田中心区让东西向1号线与南北向4号线相交，把会展活动与中心区通勤接成十字网络。',
 '世界之窗':'一期终点继续向西，把世界之窗景区、华侨城西部和南山方向的接驳客流纳入首通走廊。',
 '车公庙':'香蜜湖路与深南大道附近的商务岗位汇聚，1、7、9、11号线在这里接力，让机场快线接上中心区的细密站网。',
 '岗厦北':'让深南大道与彩田路一带的中心区接上东部快线，把14号线的长距离通勤分配到多条市内线路。',
 '湖贝':'贴近东门与湖贝老城街巷；5号线西延将新增轨道带到这里，站位与出入口是否衔接决定了换乘最后一段路。',
 '红岭南':'深南路南侧的老城就业与居住街区需要新的接入点；11号线东延与9号线在这一站区衔接。',
 '福田口岸':'把皇岗一带的轨道接到福田口岸，跨境步行通道与车站接轨的先后决定了客流何时真正贯通。',
 '深圳北站':'把高铁到达客流分送龙华与中心城区，枢纽换乘让关内外的通勤不必全部挤上地面道路。',
 '布吉':'在既有铁路枢纽与布吉高密度居住区之间接轨，分流穿越布吉关的潮汐通勤。',
 '前海湾':'为前海开发与跨区出行建立换乘接口，中心区轨道与机场方向在同一片站区接力。',
 '五和':'坂田居住与产业通勤在这里交汇，环线与南北线路衔接，缓解单一过关通道的压力。',
 '大运':'将龙岗中心城的赛事、居住与就业接上轨道，东部快线与既有线网在这里重新分配远距离客流。',
 '华强北':'把电子商圈的密集采购、办公与生活出行带入地下，为深南路骨干分担中心城区客流。',
 '深大':'连接深圳大学与南山科技就业片区，2009年的西延首通让轨道从华侨城继续向大学和产业区生长。',
 '机场':'把航站楼的航空到达客流直接接上11号线快线，缩短机场与福田、前海之间的跨区旅程。',
 '深圳湾口岸':'面向口岸的跨境步行客流与后海就业区，为南北向13号线提供清晰的客流起点。',
 '小梅沙':'将海滨休闲目的地接入城市线网，周末看海的出行可以避开沿海道路的拥堵。',
 '大梅沙':'让海滨公园与周边居民共享轨道入口，把集中到达的旅游客流从沿海公路分流。',
 '溪涌':'把轨道服务从盐田继续带向大鹏入口的滨海片区，让海岸居住和休闲出行获得公共交通接驳。',
 '科学馆':'服务上步路与深南路一带的办公、居住和科普设施，中心区的短程出行在这里汇入骨干。',
 '华强路':'沿深南中路承接华强商圈与周边岗位，让中心区高密度街区拥有步行可达的地铁入口。',
 '少年宫':'把莲花山南侧的公共文化设施与福田中心区接到南北骨干，首通期就在这里形成清晰的北端接驳。',
 '福民':'服务福民路一带的居住、政务与口岸方向接驳，首通南北线路从这里进入福田中心区。',
 '清湖':'将龙华中轴的居住和产业通勤接到4号线，让穿越梅林关的出行拥有轨道选择。',
 '沙田':'在坪山东北部承接居住、产业和地面公交接驳，14号线快线让外围片区直接连向福田。'
};
export interface StationStory {name:string;text:string;basis:'档案解读'|'空间解读';nearby:string[];roads:string[];buildings:number;source:string}
export function createStationStories(h:HistoryData,spatial:SpatialContext){
 const cache=new Map<string,StationStory>();
 const contexts=new Map<string,HistoryRecord>();for(const r of h.records)for(const s of r.stations)if(!contexts.has(s.name))contexts.set(s.name,r);
 // Road segments are indexed spatially, rather than scanning 12k roads for every station.
 const roadGrid=new Map<string,{name:string;a:[number,number];b:[number,number]}[]>();
 for(const r of spatial.engineering.roads)for(let i=1;i<r.points.length;i++){
  const a=r.points[i-1],b=r.points[i];if(!r.name||r.name==='道路走廊')continue;
  const x0=Math.floor(Math.min(a[0],b[0])*200),x1=Math.floor(Math.max(a[0],b[0])*200),y0=Math.floor(Math.min(a[1],b[1])*200),y1=Math.floor(Math.max(a[1],b[1])*200);
  for(let x=x0;x<=x1;x++)for(let y=y0;y<=y1;y++){const k=x+':'+y,group=roadGrid.get(k)||[];group.push({name:r.name,a,b});roadGrid.set(k,group);}
 }
 return (s:HistoryStation):StationStory=>{
  const key=s.name+'|'+s.position.join(',');if(cache.has(key))return cache.get(key)!;
  const nearby=[...AREAS,...microPlaces()].filter(p=>p.kind!=='地标'&&distance(p.position,s.position)<=600).sort((a,b)=>distance(a.position,s.position)-distance(b.position,s.position));
  const roads=new Set<string>(),x=Math.floor(s.position[0]*200),y=Math.floor(s.position[1]*200);
  for(let a=x-1;a<=x+1;a++)for(let b=y-1;b<=y+1;b++)for(const r of roadGrid.get(a+':'+b)||[])if(pointSegment(s.position,r.a,r.b).distance<180)roads.add(r.name);
  const roadNames=[...roads].slice(0,2),boxes=spatial.nearby(s.position),r=contexts.get(s.name);
  const nearest=AREAS.reduce((a,b)=>distance(a.position,s.position)<distance(b.position,s.position)?a:b);
  const subject=nearby.slice(0,2).map(p=>p.name).join('、')||(distance(nearest.position,s.position)<1800?nearest.name+'一带':s.name+'周边街区');
  const street=roadNames.length?`沿${roadNames.join('与')}接入步行街区`:'把片区内的地面接驳汇到轨道入口';
  const density=boxes.length>120?`，图集中600米内${boxes.length}栋建筑形成密集生活与工作需求`:boxes.length>10?`，步行圈内${boxes.length}栋建筑与街区共享入口`:'，为外围街区保留集中接驳的落点';
  const text=(stories[stationKey(s.name)] ? stories[stationKey(s.name)]+(stationKey(s.name)!==s.name?'（当年站名：'+s.name+'。）':'') : undefined)||`服务${subject}，${street}${density}${r?'；'+lineKey(r)+'把'+s.name+'接入'+r.date.slice(0,4)+'年的走廊。':'。'}`;
  const story={name:s.name,text,basis:stories[stationKey(s.name)]?'档案解读' as const:'空间解读' as const,nearby:nearby.map(p=>p.name),roads:roadNames,buildings:boxes.length,source:r?.source||''};cache.set(key,story);return story;
 };
}
