import type {FeatureCollection,Geometry} from 'geojson';
import type {HistoryData,Point} from './types';
import {distance,local,offset,pointSegment} from './engine';
import {ALL_HOTSPOTS} from './cityData';

export interface Place {name:string;position:Point;district:string;tier:1|2|3;initials?:string;kind?:string}
// WGS84; station-backed names are refined against the bundled history archive.
// Neighbourhood anchors describe an area, rather than an administrative boundary.
const neighbourhoods:Record<string,string>={
 南山:`蛇口,113.925,22.489,sk;海上世界,113.915,22.486,hs sj;赤湾,113.898,22.480,cw;太子湾,113.914,22.475,tzw;妈湾,113.887,22.499,mw;前海,113.893,22.528,qh;桂湾,113.900,22.538,gw;南头,113.923,22.542,nt;南油,113.925,22.509,ny;后海,113.941,22.518,hh;粤海,113.940,22.531,yh;科技园,113.946,22.540,kjy;高新园,113.952,22.540,gxy;深大,113.937,22.538,sd;白石洲,113.967,22.539,bsz;西丽,113.953,22.580,xl;大学城,113.966,22.583,dxc;留仙洞,113.946,22.581,lxd;华侨城,113.987,22.540,hqc;侨城东,113.996,22.533,qcd;桃源,113.973,22.577,ty;深圳湾口岸,113.946,22.502,szwka`,
 福田:`竹子林,114.010,22.535,zzl;香蜜湖,114.031,22.540,xmh;车公庙,114.025,22.536,cgm;下沙,114.029,22.524,xs;沙尾,114.046,22.518,sw;石厦,114.053,22.523,sx;皇岗,114.073,22.526,hg;福田口岸,114.070,22.516,ftka;福民,114.065,22.520,fm;岗厦,114.068,22.535,gx;市民中心,114.060,22.543,smzx;莲花村,114.068,22.549,lhc;梅林,114.056,22.571,ml;八卦岭,114.091,22.563,bgl;园岭,114.100,22.557,yl;华强北,114.086,22.546,hqb;福田保税区,114.057,22.508,ftbsq;景田,114.044,22.558,jt;莲花北,114.049,22.568,lhb`,
 罗湖:`笋岗,114.112,22.569,sg;红岭,114.106,22.551,hl;蔡屋围,114.107,22.542,cww;国贸,114.114,22.542,gm;人民南,114.114,22.536,rmn;东门,114.123,22.548,dm;湖贝,114.120,22.547,hb;黄贝岭,114.135,22.548,hbl;水贝,114.126,22.582,sb;田贝,114.126,22.573,tb;布心,114.136,22.588,bx;翠竹,114.127,22.558,cz;莲塘,114.172,22.564,lt;莲塘口岸,114.153,22.555,ltka;罗湖口岸,114.118,22.532,lhka;清水河,114.112,22.587,qsh;梧桐山村,114.190,22.587,wtsc`,
 宝安:`宝安中心,113.884,22.554,bazx;新安,113.906,22.560,xa;翻身,113.892,22.565,fs;西乡,113.863,22.581,xx;坪洲,113.872,22.570,pz;固戍,113.839,22.600,gs;机场东,113.831,22.654,jcd;航城,113.853,22.617,hc;福永,113.824,22.676,fy;沙井,113.837,22.731,sj;海上田园,113.779,22.733,hsty;松岗,113.831,22.774,sg;燕罗,113.861,22.795,yl;石岩,113.927,22.677,sy;福海,113.809,22.699,fh;深圳机场,113.815,22.637,szjc;碧头,113.819,22.795,bt;塘尾,113.830,22.707,tw;后亭,113.835,22.752,ht;新桥,113.857,22.739,xq`,
 龙华:`民治,114.037,22.618,mz;红山,114.023,22.625,hs;上塘,114.015,22.638,st;龙华中心,114.022,22.657,lhzx;清湖,114.035,22.668,qh;大浪,114.002,22.680,dl;观澜,114.055,22.720,gl;观澜湖,114.067,22.742,glh;深圳北站,114.029,22.609,szbz;白石龙,114.043,22.605,bsl;龙胜,114.010,22.650,ls;福城,114.038,22.704,fc;牛湖,114.081,22.742,nh;九龙山,113.995,22.711,jls`,
 龙岗:`坂田,114.062,22.633,bt;五和,114.061,22.626,wh;贝尔路,114.064,22.649,bel;布吉,114.118,22.602,bj;木棉湾,114.129,22.606,mmw;大芬,114.138,22.614,df;丹竹头,114.151,22.619,dzt;南湾,114.153,22.602,nw;平湖,114.126,22.693,ph;华南城,114.123,22.674,hnc;横岗,114.207,22.644,hg;荷坳,114.225,22.672,ha;大运,114.233,22.697,dy;爱联,114.248,22.707,al;龙城广场,114.261,22.719,lcgc;龙岗老街,114.274,22.728,lglj;双龙,114.285,22.732,sl;坪地,114.301,22.774,pd;吉华,114.111,22.632,jh;雪象,114.074,22.661,xx;坂雪岗,114.063,22.658,bxg;园山,114.219,22.630,ys;龙岗中心城,114.247,22.723,lgzxc`,
 光明:`光明城,113.943,22.736,gmc;凤凰城,113.930,22.748,fhc;公明,113.902,22.780,gm;合水口,113.889,22.773,hsk;马田,113.894,22.790,mt;光明科学城,113.939,22.777,gmkxc;新湖,113.941,22.799,xh;玉塘,113.904,22.733,yt;楼村,113.924,22.790,lc;长圳,113.919,22.722,cz`,
 坪山:`坪山中心,114.343,22.699,pszx;燕子湖,114.373,22.687,yzh;坑梓,114.380,22.748,kz;竹坑,114.393,22.696,zk;坪山高新区,114.366,22.698,psgxq;碧岭,114.297,22.678,bl;石井,114.391,22.680,sj;马峦,114.335,22.670,ml;坪山站,114.328,22.708,psz;沙田,114.409,22.748,st`,
 盐田:`沙头角,114.228,22.550,stj;盐田港,114.263,22.583,ytg;大梅沙,114.307,22.596,dms;小梅沙,114.326,22.601,xms;海山,114.235,22.557,hs;盐田墟,114.254,22.596,ytx;梧桐山南,114.209,22.557,wtsn`,
 大鹏:`葵涌,114.422,22.632,kc;大鹏所城,114.522,22.596,dpsc;南澳,114.490,22.534,na;较场尾,114.520,22.591,jcw;桔钓沙,114.566,22.553,jds;大鹏中心,114.475,22.595,dpzx;土洋,114.409,22.606,ty;溪涌,114.367,22.617,xc;官湖,114.427,22.604,gh;西涌,114.550,22.474,xc;东涌,114.587,22.478,dc;杨梅坑,114.576,22.549,ymk`
};
export const DISTRICTS:Place[]=[['南山',113.940,22.554],['福田',114.047,22.560],['罗湖',114.130,22.570],['宝安',113.865,22.625],['龙华',114.035,22.680],['龙岗',114.250,22.735],['光明',113.940,22.765],['坪山',114.350,22.700],['盐田',114.250,22.590],['大鹏',114.490,22.610]].map(([name,x,y])=>({name:String(name),district:String(name),position:[Number(x),Number(y)],tier:1,kind:'行政区'}));
export const AREAS:Place[]=Object.entries(neighbourhoods).flatMap(([district,rows])=>rows.split(';').map(row=>{const [name,x,y,initials]=row.split(',');return {name,district,position:[+x,+y] as Point,tier:2 as const,initials:initials.replaceAll(' ',''),kind:'片区'};}));
const naturalRows=`深圳湾,113.985,22.495;大鹏湾,114.415,22.540;大亚湾,114.643,22.616;珠江口,113.740,22.610;前海湾,113.875,22.523;深圳河,114.120,22.528;茅洲河,113.813,22.787;龙岗河,114.297,22.732;观澜河,114.052,22.732;梧桐山,114.213,22.577;塘朗山,113.998,22.582;阳台山,113.973,22.668;马峦山,114.332,22.644;七娘山,114.550,22.527;大南山,113.907,22.499`;
export const LANDSCAPES:Place[]=naturalRows.split(';').map(row=>{const [name,x,y]=row.split(',');return {name,position:[+x,+y],district:'',tier:1,kind:'山水'};});
const parks=`莲花山公园,114.055,22.552;笔架山公园,114.082,22.562;深圳湾公园,113.974,22.521;中心公园,114.080,22.543;中山公园,113.922,22.553;荔枝公园,114.102,22.548;洪湖公园,114.120,22.570;东湖公园,114.148,22.570;仙湖植物园,114.180,22.580;人才公园,113.943,22.510;大沙河公园,113.959,22.562`;
let micro:Place[]=parks.split(';').map(row=>{const [name,x,y]=row.split(',');return {name,position:[+x,+y],district:'',tier:3,kind:'公园'};});
export const areaDistrict=(p:Point)=>AREAS.reduce((best,v)=>distance(p,v.position)<distance(p,best.position)?v:best,AREAS[0]).district;
export function setPlaces(history:HistoryData,geography?:FeatureCollection){
 const known=new Map(history.records.filter(r=>r.status==='operated').flatMap(r=>r.stations).map(s=>[s.name,s.position]));
 for(const a of AREAS){const p=known.get(a.name);if(p&&distance(p,a.position)<1800)a.position=p;}
 const names=new Set([...AREAS,...micro,...LANDSCAPES].map(v=>v.name));
 const add=(name:string,position:Point,kind:string)=>{if(!name||names.has(name)||/[（(a-zA-Z]|规划|预留|待定/.test(name)||name.length>14||position[0]<113.7||position[0]>114.7||position[1]<22.43||position[1]>22.88||position[0]>113.98&&position[0]<114.2&&position[1]<22.522||position[0]>=114.2&&position[0]<114.4&&position[1]<22.54)return;names.add(name);micro.push({name,position,district:areaDistrict(position),tier:3,kind});};
 for(const [name,position] of known)add(name,position,'地标');
 for(const f of geography?.features||[]){if(!['park','hill'].includes(f.properties?.kind))continue;const coords=(f.geometry as Geometry&{coordinates:unknown}).coordinates;const points:Point[]=[];const walk=(v:unknown)=>{if(!Array.isArray(v))return;if(typeof v[0]==='number')points.push(v as Point);else v.forEach(walk);};walk(coords);if(points.length){const position:Point=[points.reduce((n,p)=>n+p[0],0)/points.length,points.reduce((n,p)=>n+p[1],0)/points.length];add(f.properties?.name,position,'公园');}}
}
export const allPlaces=()=>[...DISTRICTS,...LANDSCAPES,...AREAS,...micro];
export const microPlaces=()=>micro;
export function areaAt(p:Point){const near=AREAS.reduce((a,b)=>distance(p,a.position)<distance(p,b.position)?a:b);return {district:near.district,name:near.name,text:near.district+'·'+near.name};}
export function stationName(p:Point,stations:{name:string;position:Point}[],road='',target?:string,year=2026){
 if(target)return target;
 const used=new Set(stations.map(s=>s.name)),available=(name:string)=>!used.has(name)&&!used.has(name+'站');
 const hot=ALL_HOTSPOTS.filter(h=>h.year<=year&&distance(h.position,p)<=450&&available(h.name)).sort((a,b)=>distance(a.position,p)-distance(b.position,p))[0];if(hot)return hot.name;
 const place=[...AREAS,...micro].filter(v=>distance(v.position,p)<=600&&available(v.name)).sort((a,b)=>distance(a.position,p)-distance(b.position,p))[0];if(place)return place.name;
 const area=areaAt(p),base=road&&road!=='道路走廊'?road:area.name;if(available(base))return base;
 const combined=base===area.name?area.district+'·'+base:area.name+'·'+base;if(available(combined))return combined;
 let n=2;while(!available(combined+'·'+n))n++;return combined+'·'+n;
}
const collator=new Intl.Collator('zh-CN-u-co-pinyin'),initialCache=new Map<string,string>();
const initialBoundaries=[...'阿八嚓哒妸发旮哈讥咔垃妈拿噢趴七呥仨他哇夕丫帀'],initialLetters='abcdefghjklmnopqrstwxyz';
export function pinyinInitials(name:string){if(initialCache.has(name))return initialCache.get(name)!;const value=[...name].map(c=>{if(/[a-z0-9]/i.test(c))return c.toLowerCase();for(let i=initialBoundaries.length-1;i>=0;i--)if(collator.compare(c,initialBoundaries[i])>=0)return initialLetters[i];return '';}).join('');initialCache.set(name,value);return value;}
export function searchPlaces(query:string,stations:{name:string;position:Point}[]=[]){const q=query.trim().toLowerCase();if(!q)return [];const unique=new Map<string,Place>();for(const st of stations)unique.set(st.name,{...st,district:areaAt(st.position).district,tier:2,kind:'已建车站',initials:AREAS.find(a=>a.name===st.name)?.initials});for(const p of allPlaces())if(!unique.has(p.name))unique.set(p.name,p);return [...unique.values()].filter(p=>p.name.includes(q)||(p.initials||pinyinInitials(p.name)).includes(q)).sort((a,b)=>Number(b.name===q)-Number(a.name===q)||Number(b.kind==='已建车站')-Number(a.kind==='已建车站')||a.tier-b.tier).slice(0,12);}
// Select one anchor per 2.7 km of each named road, across fragmented OSM ways.
export function roadPlaceLabels(roads:FeatureCollection){const grouped=new Map<string,Point[][]>();for(const f of roads.features){const name=f.properties?.name;if(!name||f.geometry.type!=='LineString'||!['road_major','road_primary','road_secondary'].includes(f.properties?.kind))continue;if(!/深南|滨海大道|北环大道|宝安大道|107国道|广深公路|龙岗大道|南海大道|沙河西路|科苑|留仙大道|侨香路|香蜜湖路|彩田路|皇岗路|新洲路|红岭|文锦|笋岗|梅观路|布龙路|龙华大道|观澜大道|坂雪岗|丹平|盐坝|坪山大道|光明大道/.test(name))continue;const paths=grouped.get(name)||[];paths.push(f.geometry.coordinates as Point[]);grouped.set(name,paths);}
 const labels:{name:string;position:Point}[]=[];
 for(const [name,paths] of grouped){const anchors:Point[]=[];for(const path of paths)for(let i=1;i<path.length;i++){const a=path[i-1],b=path[i],d=local(b,a),steps=Math.max(1,Math.ceil(Math.hypot(...d)/1500));for(let n=0;n<=steps;n++){const p=offset(a,d[0]*n/steps,d[1]*n/steps);if(anchors.every(v=>distance(v,p)>=2700)){anchors.push(p);labels.push({name,position:p});}}}}
 return labels;
}
export function nearbyCrossing(p:Point,roads:{name:string;a:Point;b:Point}[]){return [...new Set(roads.filter(r=>pointSegment(p,r.a,r.b).distance<140).map(r=>r.name).filter(Boolean))].slice(0,2).join('·');}
