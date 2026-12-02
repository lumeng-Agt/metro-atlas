import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const source=path.resolve(process.env.SHENZHEN_SOURCE||'D:/gam1/metro-atlas-desktop');
if(source===root||source.startsWith(root+path.sep))throw Error('Source must be a separate read-only repository');
const out=path.join(root,'public');
for(const dir of ['data','data/archive','data/buildings','audio','fonts'])fs.mkdirSync(path.join(out,dir),{recursive:true});
const read=n=>JSON.parse(fs.readFileSync(path.join(source,'data',n+'.json'),'utf8').replace(/^\uFEFF/,''));
const write=(n,d)=>fs.writeFileSync(path.join(out,'data',n+'.json'),JSON.stringify(d));
const names=['history_city','history_coast','history_journey','network_baselines_2026-10-01','reference_alignments','transfer_evidence_review','line_formations','announcement_manifest'];
const raw=Object.fromEntries(names.map(n=>[n,read(n)]));
const hashes={};
for(const n of names){const p=path.join(source,'data',n+'.json');hashes[n]=createHash('sha256').update(fs.readFileSync(p)).digest('hex');if(!['history_city','history_coast'].includes(n))write('archive/'+n,raw[n]);}
const xy=p=>[+p[1].toFixed(7),+p[0].toFixed(7)];
const ring=points=>{const p=points.map(xy);if(p.length&&String(p[0])!==String(p.at(-1)))p.push(p[0]);return p;};
const feature=(type,coordinates,properties)=>({type:'Feature',properties,geometry:{type,coordinates}});
const fc=features=>({type:'FeatureCollection',features});
const env=[],roads=[],buildings=[],seen=new Set(),buckets={};
const city=raw.history_city,coast=raw.history_coast;
for(const polygons of Object.values(coast.landTiles||{}))for(const p of polygons)env.push(feature('Polygon',[ring(p.outer),...(p.holes||[]).map(ring)],{kind:'land'}));
const add=f=>{
 if(!f.points?.length||seen.has(f.id||f.kind+JSON.stringify(f.points)))return;
 seen.add(f.id||f.kind+JSON.stringify(f.points));
 const b=f.bbox;if(b&&(b[2]<22.43||b[0]>22.91||b[3]<113.7||b[1]>114.65))return;
 const prop={id:f.id||String(seen.size),kind:f.kind,name:f.name||''};
 if(f.kind.startsWith('building')){
  if(f.points.length<3)return;
  const height=Number(f.height||f.tags?.height)|| (f.kind==='building_major'?45:12)+(parseInt(createHash('md5').update(prop.id).digest('hex').slice(0,4),16)%35);
  const item=feature('Polygon',[ring(f.points)],{...prop,height,heightSource:f.height?'source':'illustrative'});
  const box=b||[Math.min(...f.points.map(p=>p[0])),Math.min(...f.points.map(p=>p[1])),Math.max(...f.points.map(p=>p[0])),Math.max(...f.points.map(p=>p[1]))];
  buildings.push([prop.id,box[1],box[0],box[3],box[2],height]);
  const key=Math.floor((box[1]+box[3])/2*20)+'_'+Math.floor((box[0]+box[2])/2*20);(buckets[key]??=[]).push(item);
 }else if(f.kind.startsWith('road'))roads.push(feature('LineString',f.points.map(xy),prop));
 else env.push(feature(f.kind==='water_line'?'LineString':'Polygon',f.kind==='water_line'?f.points.map(xy):[ring(f.points)],prop));
};
const gzdir=path.join(source,'data/basemap/shenzhen');
const gzfiles=fs.readdirSync(gzdir).filter(n=>n.endsWith('.json.gz')).sort();
for(const n of gzfiles){const bytes=fs.readFileSync(path.join(gzdir,n));hashes['basemap/'+n]=createHash('sha256').update(bytes).digest('hex');for(const f of JSON.parse(gunzipSync(bytes)).features)add(f);}
for(const f of city.features||[])if(f.kind==='park')add(f);
// Source explicitly identifies mountain outlines as schematic. No fabricated DEM.
const hills=[['南山',113.913,22.49,0.018,0.013,336],['塘朗山',114.002,22.597,0.041,0.025,430],['梧桐山',114.215,22.588,0.045,0.032,944],['羊台山',113.994,22.683,0.037,0.028,587],['七娘山',114.553,22.544,0.038,0.027,869]];
for(const [name,x,y,rx,ry,h] of hills)for(let i=1;i<=7;i++){
 const s=(8-i)/8,points=Array.from({length:65},(_,n)=>{const a=n/64*Math.PI*2,w=1+0.13*Math.sin(a*5)+0.07*Math.cos(a*3);return [x+Math.cos(a)*rx*s*w,y+Math.sin(a)*ry*s*w];});
 env.push(feature('Polygon',[points],{kind:'hill',name,elevation:Math.round(h*i/8),height:i*20,schematic:true}));
}
const bucketIndex=[];
for(const [key,features] of Object.entries(buckets)){write('buildings/'+key,fc(features));const [x,y]=key.split('_').map(Number);bucketIndex.push({key,bounds:[x/20,y/20,(x+1)/20,(y+1)/20],count:features.length});}
write('geography',fc(env));write('roads',fc(roads));write('building-tiles',bucketIndex);
write('engineering',{buildings,land:env.filter(f=>f.properties.kind==='land').map(f=>f.geometry.coordinates),hills: hills.map(([name,x,y,rx,ry])=>({name,x,y,rx,ry})),roads:roads.filter(f=>['road_primary','road_major'].includes(f.properties.kind)).map(f=>({name:f.properties.name,points:f.geometry.coordinates}))});
const journey=raw.history_journey;
const verification=JSON.parse(fs.readFileSync(path.join(root,'tools/verified-history.json'),'utf8'));
write('archive/verified-history',verification);
const records=[];
for(const e of journey.events){
 const groups=e.groups?.length?e.groups:(e.versions||[]).flatMap(v=>(v.lineGroups||[]).map(g=>({...g,stations:g.stationIds.map(id=>journey.referenceStations[id]).filter(Boolean)})));
 for(const [i,g] of groups.entries()){
  const stations=(g.stations||[]).filter(s=>s.latlng).map(s=>({...s,position:xy(s.latlng)}));
  for(const s of stations)if(s.reasonStatus==='sourced_network_context_and_explicit_spatial_inference'){
    const spans=[s.previous&&s.previousM?`${s.previous}—${s.name}约 ${s.previousM}m`:null,s.next&&s.nextM?`${s.name}—${s.next}约 ${s.nextM}m`:null].filter(Boolean);
    s.explanation=`${s.name}属于${g.name}的站区。${spans.length?'相邻站区：'+spans.join('；')+'。':''}${s.peerLines?.length?'在本期与'+s.peerLines.join('、')+'号线形成线网交会。':''}`;
  }
  for(const s of stations)if(s.name==='日出剧场'){
    s.explanation='地下四层哑铃形站体位于临海填海区。歌剧院—日出剧场区间下穿后海河入海口，施工采用钢套筒始发与接收；2025年4月施工方记录盾构从歌剧院始发、在日出剧场接收。';
    s.contextSource='https://tl.powerchina.cn/col/col9356/art/2025/art_5fffe8256b054fc2b42d6c44a79350aa.html';
  }
  if(stations.length<2)continue;
  records.push({id:e.id+':'+i,eventId:e.id,name:g.name,date:e.date,status:e.status,color:g.color||'#9a9cff',title:e.title,opening:e.opening,outcome:e.outcome,source:e.source,sourceTitle:e.sourceTitle,precision:e.precision,stations});
 }
 if(e.corridor?.anchors)records.push({id:e.id,eventId:e.id,name:e.corridor.line+'号线远期走廊',date:e.date,status:'corridor',color:'#a5a2d4',title:e.title,opening:e.opening,outcome:e.outcome,source:e.source,sourceTitle:e.sourceTitle,precision:'area_anchor_schematic',stations:e.corridor.anchors.map((p,i)=>({id:e.id+'-'+i,name:i===0?e.corridor.from:i===e.corridor.anchors.length-1?e.corridor.to:'走廊锚点',position:xy(p)}))});
}
const clips=raw.announcement_manifest.clips.map(clip=>{
 const src=path.resolve(source,clip.path);if(!src.startsWith(source+path.sep))throw Error('Invalid audio path');
 const bytes=fs.readFileSync(src),hash=createHash('sha256').update(bytes).digest('hex');if(hash!==clip.sha256)throw Error('Audio hash mismatch: '+clip.name);
 const filename=path.basename(src);fs.writeFileSync(path.join(out,'audio',filename),bytes);return {...clip,path:'audio/'+filename};
});
write('history',{cutoff:'2026-10-01',records,events:journey.events.map(({groups,versions,...e})=>e),stations:journey.referenceStations,transfers:raw.transfer_evidence_review,baseline:raw['network_baselines_2026-10-01'].cities.shenzhen,formations:raw.line_formations,clips,voiceNotice:raw.announcement_manifest.voiceNotice,openGaps:journey.openGaps});
fs.copyFileSync(path.join(source,'fonts/NotoSansSC.ttf'),path.join(out,'fonts/NotoSansSC.ttf'));
fs.copyFileSync(path.join(source,'fonts/OFL.txt'),path.join(out,'fonts/OFL.txt'));
const report={schema:1,cutoff:'2026-10-01',sourceReadOnly:source,geography:env.length,roads:roads.length,buildings:buildings.length,buildingTiles:bucketIndex.length,gzipFiles:gzfiles.length,historyEvents:journey.events.length,historyGroups:records.length,audio:clips.length,heightPolicy:'Source polygons; missing heights are deterministic illustrative white models.',terrainPolicy:'Named mountain contour schematics, no surveyed DEM.',historicalPolicy:city.note,hashes};
write('manifest',report);fs.writeFileSync(path.join(root,'docs/data-report.json'),JSON.stringify(report,null,2));
console.log(JSON.stringify({...report,hashes:undefined},null,2));
