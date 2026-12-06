import {distance,pathLength} from '../engine';
import type {HistoryData,Point} from '../types';
import {chapterSites,journeyNetwork,siteOutcome,transferRisks,type Overrides} from './decisions';
import {isOpen,lineKey,stationKey,type Episode,type SpatialContext} from './model';

interface Story {
 person:string;
 moment:string;
 line:string;
 from:string;
 to:string;
 ground:number;
 via?:string;
}
const story=(person:string,moment:string,line:string,from:string,to:string,ground:number,via?:string):Story=>({person,moment,line,from,to,ground,via});
const stories:Record<string,Story>={
 '1992-07':story('小林 · 人民南外贸员','清晨在口岸接货，打完电话还要穿城送单。','1号线','罗湖','科学馆',38),
 '1998-05':story('阿梅 · 东门柜台店员','开档前要从口岸把新货送进东门商场。','1号线','罗湖','香蜜湖',49),
 '2004-12-28':story('小林 · 人民南外贸员','早上在罗湖接到客人，约了九点到福田展馆。','1号线','罗湖','会展中心',43,'convention'),
 '2007-06':story('阿娟 · 皇岗跨境上班族','过了联检大厅，她把换车的零钱收回包里。','4号线','会展中心','福田口岸',28,'futian-port'),
 '2009-09-28':story('小梁 · 科技园程序员','每天经过深大南门，最怕公交在白石洲排队。','1号线','世界之窗','深大',30),
 '2010-12-28':story('阿鹏 · 龙岗仓库理货员','天亮前从双龙出门，到草埔转车进关。','3号线','双龙','草埔',82),
 '2011-06-15':story('小许 · 宝安机场地勤','飞机落地前得赶到旧航站区交班。','1号线','深大','机场东',75),
 '2011-06-16':story('陈姐 · 民治通勤客','孩子送进校门，她赶着过梅林关去福田。','4号线','深圳北站','福田口岸',64),
 '2011-06-22':story('阿建 · 北站接站志愿者','在宝安交完早班，再坐车去北站迎接运动员。','5号线','前海湾','深圳北站',71,'north'),
 '2011-06-28':story('小谭 · 布吉进关白领','早上带着保温饭盒，在老街转车去公司。','3号线','布吉','老街',51,'laojie'),
 '2016-06-28':story('陈女士 · 赶早班机的旅客','从后海出门，行李箱里装着给家里的礼物。','11号线','后海','机场',61),
 '2016-10-28':story('阿敏 · 华强北档口店员','暴雨里提着货，过车公庙时得换一趟车。','7号线','西丽湖','华强北',67,'chegongmiao'),
 '2020-08-18':story('小杨 · 坂田研发工程师','写字楼亮灯前，他已经背着电脑出了福田口岸站。','10号线','福田口岸','五和',62,'wuhe'),
 '2020-10-28':story('郑叔 · 盐田港轮班工人','下了夜班想在早市收摊前，赶到莲塘买菜。','8号线','盐田路','莲塘',45),
 '2022-10-28':story('小周 · 坪山进城青年','在沙田上车，九点前要到福田参加第一场面试。','14号线','沙田','岗厦北',110,'gangxia'),
 '2022-11-28':story('小叶 · 宝安会展搭建工','从南头出发，要在第一批客商到来前布完展位。','12号线','南头古城','海上田园东',92),
 '2022-12-28':story('阿杰 · 坪山设备工程师','带着工具包从大运出发，去田心接早班。','16号线','大运','田心',66),
 'sz-line15-build':story('小董 · 前海社区护士','交班时跨过前海湾，盼着南山和宝安之间多一条回家路。','15号线','前海湾','桂湾',36),
 '2023-12-27':story('罗家三口 · 周末去看海','孩子一路提着小铲子，只问还有几站到沙滩。','8号线','盐田路','大梅沙',46,'dameisha'),
 '2024-12-28':story('阿仪 · 深圳湾跨境通勤客','过关后去科苑南上班，站厅门口就是联检大厅。','13号线','深圳湾口岸','高新中',42,'shenzhen-bay'),
 '2025-12-28':story('梁姨 · 湖贝老街坊','买完菜去大剧院看孙女彩排，换车少走一段路。','5号线','黄贝岭','大剧院',33,'hubei'),
 '2026-06-28':story('小何 · 光明实验室助理','抱着样品从李松蓢去石岩，赶上第一轮实验。','13号线','李松蓢','上屋',39),
 'shenzhen-network-reconciliation-2026-10-01':story('小顾 · 深南大道插画师','从科技园收工后，去老城和朋友吃一碗粥。','11号线','后海','红岭南',72,'hongling-south'),
};
const normalize=(name:string)=>stationKey(name).replace(/^深圳北站$/,'深圳北');

export function commuterStory(episode:Episode){return stories[episode.id]??stories[episode.date];}

export function commuterTrip(history:HistoryData,episode:Episode,spatial:SpatialContext,edits:Overrides,retrofits:string[]=[]){
 const scene=commuterStory(episode);
 if(!scene||episode.kind!=='opening')return null;
 const network=journeyNetwork(history,episode.date,true,edits);
 const line=network.find(l=>l.key===scene.line);
 const archive=journeyNetwork(history,episode.date,true).find(l=>l.key===scene.line);
 if(!line||!archive)return null;
 const station=(name:string)=>archive.stations.find(st=>normalize(st.name)===normalize(name));
 const from=station(scene.from)?.position??archive.stations[0].position;
 const to=station(scene.to)?.position??archive.stations.at(-1)!.position;
 const nearest=(point:Point)=>line.stations.reduce((best,st,i)=>distance(point,st.position)<distance(point,line.stations[best].position)?i:best,0);
 const a=nearest(from),b=nearest(to),lo=Math.min(a,b),hi=Math.max(a,b);
 const track=line.points.slice(lo*12,hi*12+1);
 if(a>b)track.reverse();
 const sectionRecords=history.records.filter(r=>r.date<=episode.date&&isOpen(r)&&lineKey(r)===scene.line&&edits[r.id]?.stations?.length);
 const segmentTiming=new Map<string,{speed?:number;dwell?:number}>();
 for(const record of sectionRecords){
  const edit=edits[record.id];
  for(const stop of edit.stations??[])segmentTiming.set(stop.id,edit);
 }
 const speed=['11号线','14号线'].includes(scene.line)?900:620;
 let ride=0;
 for(let i=lo;i<hi;i++){
  const timing=segmentTiming.get(line.stations[i].id)??segmentTiming.get(line.stations[i+1].id);
  ride+=pathLength(line.points.slice(i*12,(i+1)*12+1))/(timing?.speed??speed)+(i>lo?(timing?.dwell??.65):0);
 }
 const puzzle=scene.via&&chapterSites(episode,history,edits).find(site=>site.story.id===scene.via);
 const choice=puzzle&&edits[puzzle.record.id]?.sites?.[puzzle.story.id];
 const engineering=puzzle&&choice?siteOutcome(puzzle,choice,spatial):null;
 const viaName=puzzle?puzzle.story.id==='caopu-buji'?'布吉':normalize(puzzle.station.name):scene.via==='hongling-south'?'红岭南':undefined;
 const risk=viaName?transferRisks(history,episode,network,edits,[]).find(r=>r.name===viaName):undefined;
 const transferMeters=viaName&&retrofits.includes(viaName)?75:(engineering?.meters??risk?.meters??(puzzle?puzzle.story.historicalMeters??110:viaName?245:0));
 const minutes=Math.round(ride+2.5+(distance(from,line.stations[a].position)+distance(to,line.stations[b].position)+transferMeters)/72+(engineering?.rideSeconds??0)/60);
 return {...scene,minutes,saved:scene.ground-minutes,transferSeconds:Math.round(transferMeters/1.2),points:[from,...track,to],endpoints:[from,to] as [Point,Point]};
}
