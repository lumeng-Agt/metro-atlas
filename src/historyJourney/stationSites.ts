import {offset} from '../engine';
import type {Point} from '../types';

interface Exit {
 name: string;
 east: number;
 north: number;
}
interface EngineeringOption {
 label: string;
 detail: string;
 meters: number;
 fund: number;
 rideSeconds: number;
 exits: Exit[];
 formation?: {label:string;capacityFactor:number};
}
export interface SiteStory {
 id: string;
 date: string;
 name: string;
 record: string;
 station: string;
 layout: 'cross'|'bridge'|'stack'|'viaduct'|'concourse'|'parallel'|'atrium'|'shore'|'offset';
 brief: string;
 links: Exit[];
 options?: [EngineeringOption, EngineeringOption];
 historicalMeters?: number;
}
const exit=(name:string,east:number,north:number):Exit=>({name,east,north});
export const stationStories: SiteStory[] = [
 {id:'convention',date:'2004-12-28',name:'会展中心',record:'1号线',station:'会展中心',layout:'cross',
  brief:'把福田中轴的东西向 1 号线和南北向 4 号线接在同一个街口。',
  links:[exit('会展北广场',0,-165),exit('福华路办公街区',170,30)]},
 {id:'futian-port',date:'2007-06',name:'福田口岸',record:'4号线',station:'福田口岸',layout:'bridge',
  brief:'沿皇岗社区街道布站，把过关人流送上联检廊桥。',
  links:[exit('联检廊桥',35,-215),exit('皇岗社区',-170,120)]},
 {id:'laojie',date:'2011-06-28',name:'老街',record:'3号线',station:'老街',layout:'stack',
  brief:'3 号线接入东门。上下两层双岛四线，每层都能让同向乘客横过站台。',
  links:[exit('东门步行街',145,115)],historicalMeters:18,
  options:[
   {label:'保留常规通道',detail:'经楼梯和付费区通道换乘，高峰客流在楼梯口交汇。',meters:215,fund:.9,rideSeconds:0,exits:[]},
   {label:'重构双岛四线',detail:'让 1 / 3 号线同向列车对开车门，横过站台即可换乘。',meters:18,fund:-1.7,rideSeconds:0,exits:[exit('东门直达口',145,115)]},
  ]},
 {id:'caopu-buji',date:'2011-06-28',name:'草埔—布吉',record:'3号线',station:'草埔',layout:'viaduct',
  brief:'3 号线接入二线关外。顺龙岗大道爬升跨过广深铁路，再接深圳东站站区。',
  links:[exit('广深铁路股道',320,1020),exit('布吉 · 深圳东站',514,1925)],historicalMeters:85,
  options:[
   {label:'全程地下盾构 · 预留 6A',detail:'深层穿越铁路，站厅步行更长。一次投入换取日后 6A 大编组运能。',meters:245,fund:-5.6,rideSeconds:35,formation:{label:'6A',capacityFactor:1},exits:[exit('草埔社区口',-170,115)]},
   {label:'龙岗大道高架跨铁路 · 6B',detail:'高架施工节省机动金。紧凑站台限定 6B，后续高峰单列运力少约两成。',meters:85,fund:2.8,rideSeconds:0,formation:{label:'6B',capacityFactor:.8},exits:[exit('布吉铁路接驳口',514,1820)]},
  ]},
 {id:'north',date:'2011-06-22',name:'深圳北站',record:'5号线',station:'深圳北站',layout:'concourse',
  brief:'让高铁站房上进下出。4 号线、5 号线和铁路客流在不同楼层分流。',
  links:[exit('高铁候车层',-130,115),exit('东广场',235,-60)],historicalMeters:70,
  options:[
   {label:'站外广场步行',detail:'出地铁站后穿过东广场，再经铁路进站层安检。',meters:345,fund:1.5,rideSeconds:0,exits:[exit('广场地面口',235,-60)]},
   {label:'高铁站房立体共构',detail:'站厅直连进出站层，电梯和扶梯消化跨层人流。',meters:38,fund:-2.6,rideSeconds:0,exits:[exit('站房直达口',-130,115)]},
  ]},
 {id:'qianhai',date:'2016-06-28',name:'前海湾',record:'11号线',station:'前海湾',layout:'parallel',
  brief:'把 1 / 5 / 11 号线的站厅并排布置，留出机场快线转普线的客流带。',
  links:[exit('前海站厅',-140,125),exit('机场快线入口',150,-100)]},
 {id:'chegongmiao',date:'2016-10-28',name:'车公庙',record:'7号线',station:'车公庙',layout:'stack',
  brief:'在 1 / 7 / 9 / 11 号线交会处分开办公客流，给 7 / 9 号线同台换乘留足站位。',
  links:[exit('泰然办公区',-150,-110),exit('7 / 9 号线同台',0,55)]},
 {id:'wuhe',date:'2020-08-18',name:'五和',record:'10号线',station:'五和',layout:'cross',
  brief:'把 5 / 10 号线接在坂田街区的十字路口，分担往梅林关的通勤流量。',
  links:[exit('坂田居住区',155,95),exit('华为基地方向',215,-100)]},
 {id:'gangxia',date:'2022-10-28',name:'岗厦北',record:'14号线',station:'岗厦北',layout:'atrium',
  brief:'让 14 号线进入「深圳之眼」，把换乘客流分配到地下中庭的不同方向。',
  links:[exit('中庭垂直交通',20,30),exit('深南大道入口',165,-70)]},
 {id:'dameisha',date:'2023-12-27',name:'大梅沙',record:'8号线',station:'大梅沙',layout:'shore',
  brief:'海滩散场时，沙滩广场和栈道同时涌来乘客。让出口朝向两股人流。',
  links:[exit('沙滩广场',80,-215),exit('滨海栈道',245,-45)]},
 {id:'shenzhen-bay',date:'2024-12-28',name:'深圳湾口岸',record:'13号线',station:'深圳湾口岸',layout:'bridge',
  brief:'把 13 号线站厅接进联检大厅，打通口岸与科苑南产业走廊的第一段。',
  links:[exit('口岸联检大厅',105,-210),exit('科苑南方向',-110,235)]},
 {id:'hubei',date:'2025-12-28',name:'湖贝',record:'5号线',station:'湖贝',layout:'offset',
  brief:'2 / 5 号线在罗湖老城错位相遇。沿深南东路寻找更短的通道。',
  links:[exit('湖贝旧村',-165,105),exit('东门南路街区',135,-115)]},
 {id:'hongling-south',date:'2025-12-28',name:'红岭南',record:'11号线',station:'红岭南',layout:'offset',
  brief:'11 号线接近 9 号线。老城街区里一条短通道，就能少一次过街。',
  links:[exit('红岭南路口',-130,-110),exit('大剧院街区',170,105)],historicalMeters:245},
];
export const siteStoryById = new Map(stationStories.map(story=>[story.id,story]));
export const sitePoint=(origin:Point,link:Exit):Point=>offset(origin,link.east,link.north);

export interface SiteChoice {
 option?: number;
 position?: Point;
}
