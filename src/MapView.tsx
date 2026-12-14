import {createStationStories} from './historyJourney/stationStory';
import type {SpatialContext} from './historyJourney/model';
import {isInsideShenzhenMainland,isBuildableRoadName} from './shenzhenBorder';
import {referencePath,referenceStation,useReference} from './campaign/reference';
import {isAtlasCampaign} from './campaign/state';
import {screenCells,indexStationNames,hasNearbyStationName} from './labelCollision';
import {markRender} from './rendering';
import {attachSmartPreview,draftStationAt,type HoverHint} from './mapSmartPreview';
import {magneticStation,recommendedDepotSites} from './intuitive';
import {showNetwork} from './campaign/state';
import {attachCamera} from './camera';
import {isCurveBottleneck} from './engine';
import {attachLivingCity,buildingJobYear} from './livingCity';
import {useCampaign} from './campaign/state';
import {attachOperations} from './simulation/mapOverlay';
import {useOperations} from './simulation/client';
import {memo,useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {AREAS,DISTRICTS,LANDSCAPES,microPlaces,setPlaces,roadPlaceLabels} from './places';
import {registerFootprints} from './buildingFootprints';
import {isShortClick} from './interactions';
import maplibregl,{type Map as MLMap,type GeoJSONSource,type MapMouseEvent} from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import type {Feature,FeatureCollection,Geometry} from 'geojson';
import type {HistoryData,HistoryStation,Point,Blueprint,Line,HistoryRecord} from './types';
import {previewDraftMove,useStore} from './store';
import {allBuildingBoxes,setRoadCorridors,setStationWaters,stationPolygon,curve,evaluateSegment,offset,midpoint,visibleHistory,dateForYear,TRACKS,defaultExits,distance,totals,isLoop} from './engine';
const collection=(features:Feature[]):FeatureCollection=>({type:'FeatureCollection',features});
const geo=(type:Geometry['type'],coordinates:unknown,properties:Record<string,unknown>):Feature=>({type:'Feature',geometry:{type,coordinates} as Geometry,properties});
const setData=(m:MLMap,id:string,features:Feature[])=> (m.getSource(id) as GeoJSONSource|undefined)?.setData(collection(features));
const palette={dark:{sea:'#0b1d2b',land:'#192e39',park:'#203f3e',hill:'#294948',road:'#39515c',artery:'#72818a',building:'#c5dce6',text:'#c1d5df'},light:{sea:'#b8d8e6',land:'#f3efe6',park:'#cde0c9',hill:'#cde0c9',road:'#d8d2c5',artery:'#b6ac98',building:'#e5dfd3',text:'#485b52'}};
type Tile={key:string;bounds:[number,number,number,number];count:number};
function MapView({history,spatial}:{history:HistoryData;spatial?:SpatialContext}){
 markRender('MapView');
 const container=useRef<HTMLDivElement>(null),canvas=useRef<HTMLCanvasElement>(null),map=useRef<MLMap|null>(null),historyRef=useRef(history),refresh=useRef<()=>void>(()=>{});
 const storyLookup=useMemo(()=>spatial?createStationStories(history,spatial):null,[history,spatial]);
 const [hover,setHover]=useState<HoverHint|null>(null),hoverNode=useRef<HTMLDivElement>(null),rubberNode=useRef<HTMLDivElement>(null),hoverPosition=useRef<HoverHint|null>(null);
 const positionHint=(v:HoverHint)=>{hoverPosition.current=v;if(hoverNode.current)hoverNode.current.style.transform=`translate3d(${v.x}px,${v.y}px,0) translate(-50%,-100%)`;if(rubberNode.current&&v.rubber)rubberNode.current.style.transform=`translate3d(${v.rubber.x}px,${v.rubber.y}px,0) translateX(-50%)`;};
 useLayoutEffect(()=>{if(hoverPosition.current)positionHint(hoverPosition.current);},[hover]);
 const [ready,setReady]=useState(false),[magnet,setMagnet]=useState<{x:number;y:number;name:string}|null>(null),[terminal,setTerminal]=useState<{x:number;y:number;line:Line;id:string}|null>(null);
 historyRef.current=history;
 useEffect(()=>{
  let cleanupSmart:(()=>void)|undefined;let cleanupLiving:(()=>void)|undefined;let cleanupOperations:(()=>void)|undefined;let canceled=false;const markers:Feature[]=[];let roadLabels:{name:string;position:Point}[]=[];
  let visibleBuildings:Feature[]=[],tiles:Tile[]=[],buildGeneration=0,lastBuildingView='',preview:Blueprint|null=null,drag:{id:string;p:Point}|null=null,dragPassage:{from:string;end:Point}|null=null,dragAngle:{id:string;angle:number}|null=null;
  let terminalDrag:{line:Line;id:string;start:Point}|null=null,skipClick=false;
  const cache=new Map<string,FeatureCollection>(),pendingTiles=new Map<string,Promise<FeatureCollection>>();let cachedFeatures=0;
  const m=new maplibregl.Map({container:container.current!,style:{version:8,sources:{},layers:[{id:'background',type:'background',paint:{'background-color':palette.dark.sea}}]},center:[114.087,22.542],zoom:12.6,pitch:38,bearing:-18,maxPitch:60,maxTileCacheSize:48,maxTileCacheZoomLevels:2,minZoom:9,maxZoom:18,attributionControl:false,clickTolerance:5,canvasContextAttributes:{antialias:true,preserveDrawingBuffer:Boolean(window.location.search.includes('capture'))}});
  map.current=m;window.__SZ_MAP=m;m.doubleClickZoom.disable();const cleanupCamera=attachCamera(m);
  const widths=new Map<string,number>();let labelFrame=0,buildingTimer:ReturnType<typeof setTimeout>;
  const drawLabels=()=>{if(!labelFrame)labelFrame=requestAnimationFrame(()=>{labelFrame=0;paintLabels();});};
  const paintLabels=()=>{
   if(window.__SZ_PERF)window.__SZ_LABELS=[];
   const c=canvas.current;if(!c)return;const ratio=window.devicePixelRatio||1,w=container.current!.clientWidth,h=container.current!.clientHeight;if(c.width!==w*ratio||c.height!==h*ratio){c.width=w*ratio;c.height=h*ratio;}const ctx=c.getContext('2d')!;ctx.setTransform(ratio,0,0,ratio,0,0);ctx.clearRect(0,0,w,h);
   const shownStations:{name:string;position:Point}[]=[];
   const s=useStore.getState(),p=palette[s.theme],zoom=m.getZoom(),buckets=new Map<string,{x:number;y:number;w:number;h:number}[]>(),bounds=m.getBounds();
   const cells=(x:number,y:number,bw:number,bh:number)=>screenCells(x,y,bw,bh,w,h);
   const label=(point:Point,text:string,size:number,color:string,bg=false,dy=0,weight=400,collide=false,alpha=1,station=false)=>{if(point[0]<bounds.getWest()||point[0]>bounds.getEast()||point[1]<bounds.getSouth()||point[1]>bounds.getNorth())return;if(s.theme==='light'&&/^#[0-9a-f]{6}$/i.test(color))color='#'+[1,3,5].map(i=>Math.round(parseInt(color.slice(i,i+2),16)*.59).toString(16).padStart(2,'0')).join('');const q=m.project(point);q.y+=dy;if(q.x<20||q.x>w-20||q.y<90||q.y>h-65)return;ctx.font=`${weight} ${size}px "Metro Sans", sans-serif`;const key=ctx.font+'|'+text;let tw=widths.get(key);if(tw===undefined){tw=ctx.measureText(text).width+14;widths.set(key,tw);}const th=size+12,keys=cells(q.x,q.y,tw,th);if(collide&&keys.some(k=>(buckets.get(k)||[]).some(b=>Math.abs(b.x-q.x)<(b.w+tw!)/2&&Math.abs(b.y-q.y)<(b.h+th)/2)))return;if(collide){const box={x:q.x,y:q.y,w:tw,h:th};for(const k of keys){const list=buckets.get(k)||[];list.push(box);buckets.set(k,list);}}ctx.globalAlpha=alpha;ctx.textAlign='center';ctx.textBaseline='middle';if(bg){ctx.fillStyle=s.theme==='dark'?'#0e2129ee':'#fffffff0';ctx.strokeStyle=color+'55';ctx.lineWidth=1;ctx.beginPath();ctx.roundRect(q.x-tw/2,q.y-th/2,tw,th,5);ctx.fill();ctx.stroke();}ctx.lineWidth=3;ctx.strokeStyle=s.theme==='dark'?'#142932bb':'#edf0ebcc';if(!bg)ctx.strokeText(text,q.x,q.y);ctx.fillStyle=color;ctx.fillText(text,q.x,q.y);if(station)shownStations.push({name:text,position:point});window.__SZ_LABELS?.push({text,x:q.x,y:q.y,station});ctx.globalAlpha=1;};
   const hr=visibleHistory(historyRef.current.records,dateForYear(s.year));
   if(s.ghost&&zoom>11.7){const seen=new Set<string>();for(const r of hr.filter(r=>r.status==='operated').reverse())for(const st of r.stations){if(seen.has(st.name))continue;seen.add(st.name);label(st.position,st.name,11,p.text,false,-13,400,true,1,true);}}
   const bp=preview||s.blueprint;const g=useCampaign.getState();if(g.planning&&g.game)for(const l of g.game.network.lines)for(const st of l.stations)label(st.position,st.name,11,l.color,true,-20,500,true,1,true);
   for(const l of bp.lines){for(const st of l.stations){label(st.position,st.name,12,l.color,true,-22,600,true,1,true);if(s.xray&&zoom>14.3){st.exits.forEach((p,i)=>label(p,'ABCD'[i]+' 出口',10,'#a9e6f4',true));if(st.trackwork!=='none')label(st.position,TRACKS[st.trackwork],10,'#edc978',true,23);}}
    if(!(useOperations.getState().enabled&&!s.xray&&s.tool==='select'))for(const sg of l.segments){const v=curve(l,sg),p=v.points[32];if(s.xray)label(p,`R ${v.radius>99999?'∞':Math.round(v.radius)+'m'}  ·  ${v.speed} km/h`,11,l.color,true,16,500,true);}}
   // Reserve the rail corridor before lower-priority basemap labels.
   for(const l of [...bp.lines,...(g.planning?g.game?.network.lines||[]:[])])for(const seg of l.segments){const pts=curve(l,seg).points;let prior:{x:number;y:number}|null=null;for(let i=0;i<pts.length;i+=4){const q=m.project(pts[i]);if(prior){const box={x:(q.x+prior.x)/2,y:(q.y+prior.y)/2,w:Math.abs(q.x-prior.x)+10,h:Math.abs(q.y-prior.y)+10};if(box.x+box.w/2>=0&&box.x-box.w/2<=w&&box.y+box.h/2>=0&&box.y-box.h/2<=h)for(const k of cells(box.x,box.y,box.w,box.h)){const list=buckets.get(k)||[];list.push(box);buckets.set(k,list);}}prior=q;}}
   if(isAtlasCampaign()&&zoom>=10.8){
    const seen=new Set<string>();
    for(const record of useReference.getState().records)for(const st of record.stations){
     const key=st.position.join(',');if(seen.has(key))continue;seen.add(key);
     const q=m.project(st.position);if(q.x<16||q.x>w-16||q.y<70||q.y>h-60)continue;
     ctx.beginPath();
     for(let i=0;i<10;i++){const a=i*Math.PI/5-Math.PI/2,r=i%2?2.6:6;const x=q.x+r*Math.cos(a),y=q.y+r*Math.sin(a);i?ctx.lineTo(x,y):ctx.moveTo(x,y);}
     ctx.closePath();ctx.fillStyle=s.theme==='dark'?'#203c43':'#fff7e2';ctx.fill();ctx.strokeStyle=s.theme==='dark'?'#f0cd86':'#876138';ctx.lineWidth=1.2;ctx.stroke();
     if(zoom>=13)label(st.position,st.name,10,p.text,false,16,500,true,.84);
    }
   }
   const stationNames=indexStationNames(shownStations);
   const clearPlace=(place:{position:Point;name:string})=>!hasNearbyStationName(stationNames,place.name,place.position);
   if(zoom>=9.5&&zoom<13.8)for(const place of [...DISTRICTS,...LANDSCAPES])if(clearPlace(place))label(place.position,place.name,place.kind==='行政区'?19:14,p.text,false,0,500,true,Math.min(1,(13.8-zoom)/.8)*.7);
   if(zoom>=11&&zoom<16.5)for(const place of AREAS)if(clearPlace(place))label(place.position,place.name,13,p.text,false,0,500,true,Math.min(1,(zoom-10.7)/.6,(16.5-zoom)/.5)*.88);
   if(zoom>12.2)for(const r of roadLabels)label(r.position,r.name,10,p.text,false,0,400,true,.68);
   if(zoom>=12.6)for(const place of microPlaces())if(clearPlace(place)&&isBuildableRoadName(place.name)&&isInsideShenzhenMainland(place.position))label(place.position,place.name,11,p.text,false,0,400,true,.58);
   if(s.tool==='depot')for(const poly of recommendedDepotSites())label(midpoint(poly[0],poly[2]),'推荐空地 · 可扩容车辆基地',12,'#f3cc7a',true,-45,600,true);
   if(s.xray&&s.tool==='select'){const selected=bp.lines.flatMap(l=>l.stations).find(st=>st.id===s.selection?.id);if(selected&&zoom>14){const rotation=offset(selected.position,Math.cos(selected.angle*Math.PI/180)*(selected.platform/2+45),Math.sin(selected.angle*Math.PI/180)*(selected.platform/2+45));label(rotation,'↻',17,'#eac77a',true,-18);}}
   if(s.xray||zoom>=15)for(const d of bp.depots){label(d.polygon[0],d.name,12,'#ddc18a',true);}
   if(s.xray||zoom>=15)for(const p of bp.passages)label(p.points.at(-1)!,p.kind==='transfer'?'付费区换乘':'无障碍出入口',10,p.kind==='transfer'?'#cfafff':'#9bdff5',true,17,400,true);
  };
  let drawnNetwork:Blueprint|undefined;
  function blueprintLayers(){
   if(!m.getSource('blueprint'))return;const s=useStore.getState(),bp=preview||s.blueprint,features:Feature[]=[],footprints:Feature[]=[],controls:Feature[]=[];
   for(const l of bp.lines){const inspect=s.tool==='select'&&(l.stations.some(st=>st.id===s.selection?.id)||l.segments.some(seg=>seg.id===s.selection?.id));for(const sg of l.segments){
    // A station drag only needs the geometry for explicitly laid rail.
    const v=s.draggingStation&&sg.method!=='auto'?{...curve(l,sg),method:sg.method,demolition:0,hits:[]}:evaluateSegment(l,sg);
    features.push(geo('LineString',v.points,{kind:'rail',id:sg.id,color:l.color,method:v.method,bottleneck:inspect&&isCurveBottleneck(l,sg),draftTunnel:s.tool==='build'&&l.id===s.activeLine&&(v.method==='tunnel'||v.method==='cut')}));
    if(s.xray&&s.selection?.id===sg.id){controls.push(geo('Point',sg.control,{kind:'control',id:sg.id,color:l.color}));features.push(geo('LineString',[l.stations.find(st=>st.id===sg.from)!.position,sg.control,l.stations.find(st=>st.id===sg.to)!.position],{kind:'guide',color:'#91abb5'}));if(v.demolition)for(const b of v.hits)footprints.push(geo('Polygon',[[[b[1],b[2]],[b[3],b[2]],[b[3],b[4]],[b[1],b[4]],[b[1],b[2]]]],{kind:'demolition',color:'#ff765f'}));}}
    for(const st of l.stations){features.push(geo('Point',st.position,{kind:'station',id:st.id,color:l.color}));footprints.push(geo('Polygon',[stationPolygon(st)],{kind:'hall',id:st.id,color:l.color}));
     if(s.xray){st.exits.forEach((p,i)=>{features.push(geo('LineString',[st.position,p],{kind:'entrance',color:'#a2cbdc'}));features.push(geo('Point',p,{kind:'exit',color:'#a2cbdc'}));});
      const a=st.angle*Math.PI/180,forward=(x:number,y:number)=>offset(st.position,x*Math.cos(a)-y*Math.sin(a),x*Math.sin(a)+y*Math.cos(a)),half=st.platform/2;
      [-5,5].forEach(y=>features.push(geo('LineString',[forward(-half-40,y),forward(half+40,y)],{kind:'detail',color:'#e9ffff'})));
      if(st.trackwork==='double'||st.trackwork==='single'){features.push(geo('LineString',[forward(half-20,-5),forward(half+35,5)],{kind:'detail',color:'#f4cc74'}));if(st.trackwork==='double')features.push(geo('LineString',[forward(half-20,5),forward(half+35,-5)],{kind:'detail',color:'#f4cc74'}));}
      if(st.trackwork==='turnback')features.push(geo('LineString',[forward(0,0),forward(half+180,0)],{kind:'detail',color:'#f4cc74'}));
      if(st.trackwork==='passing')[-20,20].forEach(y=>features.push(geo('LineString',[forward(-half-70,5*Math.sign(y)),forward(-half,y),forward(half,y),forward(half+70,5*Math.sign(y))],{kind:'detail',color:'#f4cc74'})));
      if(st.trackwork==='link')features.push(geo('LineString',[forward(-half,0),forward(0,20),forward(half,65)],{kind:'detail',color:'#cfafff'}));
      if(s.selection?.id===st.id){const p=forward(half+45,0);controls.push(geo('Point',p,{kind:'rotation',id:st.id,color:'#eac77a'}));}
     }}
   }
   for(const p of bp.passages){features.push(geo('LineString',p.points,{kind:p.kind==='transfer'?'transfer':'entrance',id:p.id,color:p.kind==='transfer'?'#ccafff':'#9bdff5'}));if(p.kind==='entrance'){const center=p.points.at(-1)!;footprints.push(geo('Polygon',[Array.from({length:49},(_,i)=>offset(center,Math.cos(i/48*Math.PI*2)*400,Math.sin(i/48*Math.PI*2)*400))],{kind:'coverage',color:'#7dcddf'}));features.push(geo('Point',center,{kind:'exit',color:'#bce9ff'}));}}
   for(const d of bp.depots){footprints.push(geo('Polygon',[[...d.polygon,d.polygon[0]]],{kind:'depot',id:d.id,color:'#d7bc83'}));if(d.connection)features.push(geo('LineString',[d.polygon[0],d.connection.point],{kind:'depot-link',color:'#d7bc83'}));}
   if(s.depotDraft.length)features.push(geo('LineString',s.depotDraft.length===1?[s.depotDraft[0],s.depotDraft[0]]:s.depotDraft,{kind:'guide',color:'#e4c585'}));
   if(dragPassage){const a=bp.lines.flatMap(l=>l.stations).find(st=>st.id===dragPassage!.from);if(a)features.push(geo('LineString',[stationPolygon(a)[1],dragPassage.end],{kind:'transfer',color:s.tool==='transfer'?'#cfafff':'#a2e0f4'}));}
   if(!s.draggingStation)window.dispatchEvent(new CustomEvent('sz-preview',{detail:preview?totals(preview):null}));
   const g=useCampaign.getState(),network=g.planning?g.game?.network:undefined;
   if(drawnNetwork!==network){
    drawnNetwork=network;
    const existing:Feature[]=[];
    for(const l of network?.lines||[]){
     for(const sg of l.segments)existing.push(geo('LineString',curve(l,sg).points,{color:l.color,id:sg.id,kind:'rail'}));
     for(const st of l.stations)existing.push(geo('Point',st.position,{color:l.color,id:st.id,kind:'station'}));
    }
    setData(m,'existing-network',existing);
   }
   if(s.tool==='depot'){const sites=recommendedDepotSites();setData(m,'depot-sites',sites.flatMap((poly,i)=>[geo('Polygon',[[...poly,poly[0]]],{name:'推荐空地 '+(i+1)}),geo('Point',midpoint(poly[0],poly[2]),{name:'推荐空地 '+(i+1)})]));}else setData(m,'depot-sites',[]);
   setData(m,'blueprint',features);setData(m,'halls',footprints);setData(m,'controls',controls);drawLabels();
  }
  const ghostLayers=()=>{const s=useStore.getState(),lines:Feature[]=[],points:Feature[]=[],seen=new Set<string>();if(isAtlasCampaign()){
    for(const r of useReference.getState().records) if(r.stations.length>=2)
     lines.push(geo('LineString',referencePath(r),{id:r.id,status:'reference',color:r.color}));
    setData(m,'ghost',lines);setData(m,'ghost-stations',[]);drawLabels();return;
   }
   if(s.ghost)for(const r of visibleHistory(historyRef.current.records,dateForYear(s.year))){const status=r.status==='operated'?'open':r.status==='under_construction'?'build':'plan';for(const sg of r.segments)lines.push(geo('LineString',[sg.a.position,sg.b.position],{id:r.id,status,color:r.color}));for(const st of r.stations){const k=st.name+'|'+st.position.join(',');if(seen.has(k))continue;seen.add(k);points.push(geo('Point',st.position,{id:r.id,stationId:st.id,name:st.name,status,color:r.color}));}}
   setData(m,'ghost',lines);setData(m,'ghost-stations',points);drawLabels();};
  const theme=()=>{const s=useStore.getState(),p=palette[s.theme];m.setPaintProperty('background','background-color',p.sea);m.setPaintProperty('land','fill-color',p.land);m.setPaintProperty('artery-case','line-color',s.theme==='light'?'#eee7d8':'#0b2029');m.setLight({anchor:'viewport',color:s.theme==='light'?'#fff3dc':'#acc6df',intensity:s.theme==='light'?.38:.25,position:[1.5,205,40]});m.setPaintProperty('park','fill-color',p.park);m.setPaintProperty('water','fill-color',p.sea);m.setPaintProperty('water-line','line-color',p.sea);m.setPaintProperty('hills','fill-extrusion-color',p.hill);m.setPaintProperty('hills','fill-extrusion-opacity',s.xray?.06:.32);m.setPaintProperty('roads','line-color',p.road);m.setPaintProperty('roads-local','line-color',p.road);m.setPaintProperty('arteries','line-color',p.artery);m.setPaintProperty('buildings','fill-extrusion-color',buildingColor(s.theme==='light',s.cityColors,s.year));m.setPaintProperty('buildings','fill-extrusion-opacity',s.xray?.035:s.theme==='dark'?.78:.93);m.setPaintProperty('building-outlines','line-opacity',s.xray?.3:.08);m.setPaintProperty('hall-fill','fill-opacity',s.xray?.3:.1);m.setPaintProperty('hall-outline','line-opacity',s.xray?1:.3);m.setLayoutProperty('exits','visibility',s.xray?'visible':'none');m.setLayoutProperty('detail','visibility',s.xray?'visible':'none');drawLabels();};
  const tileData=async(t:Tile)=>{
   const cached=cache.get(t.key);if(cached){cache.delete(t.key);cache.set(t.key,cached);return cached;}
   let pending=pendingTiles.get(t.key);if(!pending){pending=fetch(`./data/buildings/${t.key}.json`).then(r=>r.json()).then((fc:FeatureCollection)=>{for(const f of fc.features){const ring=(f.geometry as GeoJSON.Polygon).coordinates[0];f.properties={id:f.properties?.id,height:f.properties?.height,cityJobYear:buildingJobYear(ring[0] as Point,String(f.properties?.id||ring[0]))};}registerFootprints(fc.features);cache.set(t.key,fc);cachedFeatures+=fc.features.length;while(cache.size>1&&(cache.size>12||cachedFeatures>16000)){const key=cache.keys().next().value!;cachedFeatures-=cache.get(key)!.features.length;cache.delete(key);}pendingTiles.delete(t.key);return fc;});pendingTiles.set(t.key,pending);}return pending;
  };
  const loadBuildings=async()=>{
   if(canceled||!tiles.length)return;const token=++buildGeneration,b=m.getBounds(),z=m.getZoom(),center=m.getCenter();
   if(z<12.1){
    const boxes=allBuildingBoxes(),west=b.getWest(),east=b.getEast(),south=b.getSouth(),north=b.getNorth(),view=`overview:${Math.round(west*20)}_${Math.round(east*20)}_${Math.round(south*20)}_${Math.round(north*20)}_${Math.round(z*2)}`;
    if(view===lastBuildingView)return;lastBuildingView=view;
    const visible=boxes.filter(v=>v[3]>west&&v[1]<east&&v[4]>south&&v[2]<north),stride=Math.max(6,Math.ceil(visible.length/4500)),features:Feature[]=[];
    for(let i=0;i<visible.length;i+=stride){const v=visible[i];features.push(geo('Polygon',[[[v[1],v[2]],[v[3],v[2]],[v[3],v[4]],[v[1],v[4]],[v[1],v[2]]]],{id:v[0],height:v[5],cityJobYear:buildingJobYear([v[1],v[2]],v[0])}));}
    setData(m,'buildings',features);return;
   }
   const spanLng=Math.min(.16,.36*Math.pow(2,12.5-z)),spanLat=Math.min(.12,.28*Math.pow(2,12.5-z)),west=Math.max(b.getWest(),center.lng-spanLng),east=Math.min(b.getEast(),center.lng+spanLng),south=Math.max(b.getSouth(),center.lat-spanLat),north=Math.min(b.getNorth(),center.lat+spanLat);
   const selected=tiles.filter(t=>t.bounds[0]<east&&t.bounds[2]>west&&t.bounds[1]<north&&t.bounds[3]>south).sort((a,q)=>Math.hypot((a.bounds[0]+a.bounds[2])/2-center.lng,(a.bounds[1]+a.bounds[3])/2-center.lat)-Math.hypot((q.bounds[0]+q.bounds[2])/2-center.lng,(q.bounds[1]+q.bounds[3])/2-center.lat)).slice(0,12);
   const count=selected.reduce((n,t)=>n+t.count,0),stride=Math.max(z<13?2:1,Math.ceil(count/8000)),view=selected.map(t=>t.key).join('|')+':'+stride;if(view===lastBuildingView)return;
   const features:Feature[]=[];let cursor=0;
   // Bound both concurrent decode work and retained geometry during city-wide pans.
   await Promise.all(Array.from({length:4},async()=>{while(cursor<selected.length&&!canceled&&token===buildGeneration){const tile=selected[cursor++],fc=await tileData(tile);if(canceled||token!==buildGeneration)return;features.push(...fc.features.filter((_,i)=>i%stride===0));}}));
   if(canceled||token!==buildGeneration)return;lastBuildingView=view;registerFootprints(features);visibleBuildings=features.map(f=>{
    const part=f.geometry.type==='Polygon'?f.geometry.coordinates[0]:f.geometry.type==='MultiPolygon'?f.geometry.coordinates[0]?.[0]:undefined;
    const p=part?.[0];return p?{...f,properties:{...f.properties,x:p[0],y:p[1]}}:f;
   });growBuildings();
  };
  const growBuildings=()=>{
   const c=useCampaign.getState().game,byCell=new Map<string,{position:Point;tod:boolean}[]>();
   const developments=[...(c?.network.lines.flatMap(l=>l.stations).map(st=>({position:st.position,tod:false}))||[]),...(c?.tod.map(st=>({position:st.position,tod:true}))||[])];
   const cell=(p:Point)=>[Math.floor(p[0]*150),Math.floor(p[1]*150)];
   for(const v of developments){const key=cell(v.position).join(',');byCell.set(key,[...(byCell.get(key)||[]),v]);}
   const era=Math.min(1,Math.max(0,((c?.year||2026)-1998)/28));
   const features=visibleBuildings.map(f=>{
    const properties=f.properties||{},center:Point=[properties.x,properties.y];
    if(!Number.isFinite(center[0]))return f;
    const [x,y]=cell(center);let growth=0;
    for(let dx=-2;dx<=2;dx++)for(let dy=-2;dy<=2;dy++)for(const v of byCell.get([x+dx,y+dy].join(','))||[]){
     const weight=Math.max(0,1-distance(v.position,center)/650);
     growth=Math.max(growth,weight*(v.tod?1.35:1));
    }
    const central=Math.min(1,Math.max(0,1-distance(center,[114.064,22.548])/24000));
    return {...f,properties:{...properties,growth,eraHeight:(properties.height||8)*(.48+central*.18+era*.34+growth*.62)}};
   });
   setData(m,'buildings',features);
  };
  const buildingColor=(light:boolean,landUse:boolean,year:number)=>{
   const job=['<=',['coalesce',['get','cityJobYear'],2201],year];
   const base=landUse?['case',job,light?'#e6c9a0':'#63606a',light?'#e0ded0':'#476378']:light?'#eaddc9':'#476378';
   return ['interpolate',['linear'],['coalesce',['get','growth'],0],0,base,1.35,light?'#f6d6a5':'#efab65'] as import('maplibre-gl').ExpressionSpecification;
  };
  const render=()=>{blueprintLayers();ghostLayers();theme();};refresh.current=render;
  m.on('load',async()=>{
   try{
    const [geography,roads,tileIndex]=await Promise.all(['geography','roads','building-tiles'].map(n=>fetch(`./data/${n}.json`).then(r=>r.json())));if(canceled)return;tiles=tileIndex;setPlaces(historyRef.current,geography);setRoadCorridors(roads.features.filter((f:Feature)=>['road_primary','road_major','road_secondary','road_trunk'].includes(f.properties?.kind)&&f.geometry.type==='LineString').map((f:Feature)=>({name:f.properties?.name||'道路走廊',points:(f.geometry as GeoJSON.LineString).coordinates})));setStationWaters(geography.features.filter((f:Feature)=>f.properties?.kind==='water_area').flatMap((f:Feature)=>f.geometry.type==='Polygon'?[f.geometry.coordinates]:f.geometry.type==='MultiPolygon'?f.geometry.coordinates:[]));
    roadLabels=roadPlaceLabels(roads).filter(r=>isBuildableRoadName(r.name)&&isInsideShenzhenMainland(r.position));
    m.addSource('geography',{type:'geojson',data:geography,maxzoom:12,buffer:16,tolerance:.6});m.addSource('roads',{type:'geojson',data:roads,maxzoom:12,buffer:16,tolerance:.4});
    for(const id of ['buildings','ghost','ghost-stations','blueprint','halls','controls','existing-network','depot-sites','magnetic'])m.addSource(id,{type:'geojson',data:collection(markers),maxzoom:13,buffer:16,tolerance:.2});
    m.addLayer({id:'land',type:'fill',source:'geography',filter:['==','kind','land'],paint:{'fill-color':palette.dark.land}});
    m.addLayer({id:'park',type:'fill',source:'geography',filter:['==','kind','park'],paint:{'fill-color':palette.dark.park,'fill-opacity':.8}});
    m.addLayer({id:'water',type:'fill',source:'geography',filter:['==','kind','water_area'],paint:{'fill-color':palette.dark.sea}});
    m.addLayer({id:'water-line',type:'line',source:'geography',filter:['==','kind','water_line'],paint:{'line-color':palette.dark.sea,'line-width':2}});
    m.addLayer({id:'hills',type:'fill-extrusion',source:'geography',filter:['==','kind','hill'],paint:{'fill-extrusion-color':palette.dark.hill,'fill-extrusion-height':['get','height'],'fill-extrusion-opacity':.32}});
    m.addLayer({id:'contours',type:'line',source:'geography',filter:['==','kind','hill'],paint:{'line-color':'#759c84','line-opacity':.22,'line-width':.7}});
    m.addLayer({id:'roads',type:'line',source:'roads',filter:['!=','kind','road_local'],paint:{'line-color':palette.dark.road,'line-width':['interpolate',['linear'],['zoom'],10,.3,15,2.2],'line-opacity':.65}});
    m.addLayer({id:'roads-local',type:'line',source:'roads',minzoom:13,filter:['==','kind','road_local'],paint:{'line-color':palette.dark.road,'line-width':['interpolate',['linear'],['zoom'],13,.5,16,2],'line-opacity':.45}});
    m.addLayer({id:'artery-case',type:'line',source:'roads',filter:['in','kind','road_primary','road_major'],paint:{'line-color':'#0b2029','line-width':['interpolate',['linear'],['zoom'],10,1.2,15,7],'line-opacity':.5}});
    m.addLayer({id:'arteries',type:'line',source:'roads',filter:['in','kind','road_primary','road_major'],paint:{'line-color':palette.dark.artery,'line-width':['interpolate',['linear'],['zoom'],10,.6,15,3],'line-opacity':.55}});
    m.addLayer({id:'buildings',type:'fill-extrusion',source:'buildings',paint:{'fill-extrusion-color':palette.dark.building,'fill-extrusion-height':['coalesce',['get','eraHeight'],['get','height']],'fill-extrusion-height-transition':{duration:950},'fill-extrusion-opacity':.75,'fill-extrusion-vertical-gradient':true}});
    m.addLayer({id:'building-outlines',type:'line',source:'buildings',minzoom:13.5,paint:{'line-color':'#a4b9c5','line-opacity':.08,'line-width':.7}});
    m.addLayer({id:'ghost-glow',type:'line',source:'ghost',paint:{'line-color':['get','color'],'line-width':5,'line-opacity':.08}});
    m.addLayer({id:'ghost-line',type:'line',source:'ghost',paint:{'line-color':['get','color'],'line-width':['match',['get','status'],'open',2.2,'build',1.9,'reference',2.5,1.3],'line-dasharray':[3,1.8],'line-opacity':['match',['get','status'],'open',.62,'build',.44,'reference',.62,.25]}});
    m.addLayer({id:'ghost-dot',type:'circle',source:'ghost-stations',minzoom:10.8,paint:{'circle-radius':['interpolate',['linear'],['zoom'],11,2,14,4],'circle-color':['get','color'],'circle-opacity':.65,'circle-stroke-color':'#172c36','circle-stroke-width':1}});
    m.addLayer({id:'coverage',type:'fill',source:'halls',filter:['==','kind','coverage'],paint:{'fill-color':['get','color'],'fill-opacity':.055}});
    m.addLayer({id:'hall-fill',type:'fill',source:'halls',filter:['!=','kind','coverage'],paint:{'fill-color':['get','color'],'fill-opacity':.3}});
    m.addLayer({id:'hall-outline',type:'line',source:'halls',filter:['!=','kind','coverage'],paint:{'line-color':['get','color'],'line-width':['match',['get','kind'],'demolition',2,1.5]}});
    m.addLayer({id:'existing-rail',type:'line',source:'existing-network',filter:['==',['geometry-type'],'LineString'],paint:{'line-color':['get','color'],'line-width':4,'line-opacity':.75}});m.addLayer({id:'existing-station',type:'circle',source:'existing-network',filter:['==',['geometry-type'],'Point'],paint:{'circle-radius':4,'circle-color':'#142d35','circle-stroke-width':2,'circle-stroke-color':['get','color']}});
    m.addLayer({id:'rail-shadow',type:'line',source:'blueprint',filter:['==','kind','rail'],paint:{'line-color':['get','color'],'line-width':16,'line-opacity':.1,'line-blur':6}});
    m.addLayer({id:'rail',type:'line',source:'blueprint',filter:['==','kind','rail'],layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':['get','color'],'line-width':5,'line-opacity':['case',['==',['get','draftTunnel'],true],.15,['==',['get','method'],'tunnel'],.60,.95]}});
    m.addLayer({id:'curve-bottleneck',type:'line',source:'blueprint',filter:['==','bottleneck',true],paint:{'line-color':'#d78738','line-width':6,'line-dasharray':[1.5,1.5]}});
    m.addLayer({id:'draft-tunnel',type:'line',source:'blueprint',filter:['==','draftTunnel',true],paint:{'line-color':['get','color'],'line-width':4,'line-dasharray':[2.2,1.4]}});
    m.addLayer({id:'guide',type:'line',source:'blueprint',filter:['==','kind','guide'],paint:{'line-color':['get','color'],'line-dasharray':[2,2],'line-width':1.5}});
    m.addLayer({id:'passage',type:'line',source:'blueprint',filter:['in','kind','entrance','transfer','depot-link'],paint:{'line-color':['get','color'],'line-width':['match',['get','kind'],'transfer',5,2.5],'line-dasharray':[2,1]}});
    m.addLayer({id:'detail',type:'line',source:'blueprint',filter:['==','kind','detail'],minzoom:13.5,paint:{'line-color':['get','color'],'line-width':1.6}});
    m.addLayer({id:'stations',type:'circle',source:'blueprint',filter:['==','kind','station'],paint:{'circle-radius':6,'circle-color':'#142d35','circle-stroke-width':3,'circle-stroke-color':['get','color']}});
    m.addLayer({id:'exits',type:'circle',source:'blueprint',filter:['==','kind','exit'],minzoom:13,paint:{'circle-color':['get','color'],'circle-radius':3,'circle-stroke-color':'#192e39','circle-stroke-width':1}});
    m.addLayer({id:'controls',type:'circle',source:'controls',paint:{'circle-color':['get','color'],'circle-radius':7,'circle-stroke-width':3,'circle-stroke-color':'#12303c'}});
    m.addLayer({id:'depot-sites-fill',type:'fill',source:'depot-sites',paint:{'fill-color':'#f3cc7a','fill-opacity':.22}});m.addLayer({id:'depot-sites-ring',type:'line',source:'depot-sites',paint:{'line-color':'#f3cc7a','line-width':3,'line-dasharray':[3,2]}});m.addLayer({id:'depot-sites-circle',type:'circle',source:'depot-sites',filter:['==',['geometry-type'],'Point'],paint:{'circle-radius':37,'circle-color':'#f3cc7a','circle-opacity':.08,'circle-stroke-color':'#ffe1a1','circle-stroke-width':2}});m.addLayer({id:'magnetic-ring',type:'circle',source:'magnetic',paint:{'circle-radius':23,'circle-color':'#72efd0','circle-opacity':.18,'circle-stroke-color':'#98ffe1','circle-stroke-width':3}});
    render();{cleanupOperations=attachOperations(m,historyRef.current.clips);cleanupLiving=attachLivingCity(m,roads);cleanupSmart=attachSmartPreview(m,setHover,positionHint);}await loadBuildings();if(canceled)return;setReady(true);window.__SZ_READY=true;drawLabels();
   }catch(err){useStore.getState().set({notice:'本地地图加载失败：'+String(err)});}
  });
  m.on('pitch',()=>window.dispatchEvent(new CustomEvent('sz-pitch',{detail:m.getPitch()})));m.on('move',drawLabels);m.on('resize',drawLabels);m.on('moveend',()=>{clearTimeout(buildingTimer);buildingTimer=setTimeout(()=>void loadBuildings(),120);drawLabels();});
  let leftGesture:{start:Point;max:number}|null=null,leftDragged=false;
  const stationAt=(point:Point)=>{
   const s=useStore.getState();
   return draftStationAt(m,s.blueprint.lines.find(line=>line.id===s.activeLine),point);
  };
  let held:string|undefined,dragFrame=0,dragPoint:Point;
  const screenPoint=(e:MouseEvent):Point=>{
   const rect=m.getCanvas().getBoundingClientRect();
   return [e.clientX-rect.left,e.clientY-rect.top];
  };
  const pointerLocation=(e:MouseEvent):Point=>m.unproject(screenPoint(e)).toArray();
  const releaseDraft=()=>{
   if(!held)return;
   cancelAnimationFrame(dragFrame);dragFrame=0;
   held=undefined;preview=null;m.dragPan.enable();m.getCanvas().style.cursor='';
   if(!useStore.getState().draggingStation)return;
   useStore.setState({draggingStation:undefined});
   blueprintLayers();
  };
  window.addEventListener('blur',releaseDraft);
  const downPointer=(e:MouseEvent)=>{if(e.button===0){leftGesture={start:[e.clientX,e.clientY],max:0};leftDragged=false;
   if(useStore.getState().tool==='build'){
    held=stationAt(screenPoint(e))?.id;
    if(held)m.dragPan.disable();
   }
  }};
  const movePointer=(e:MouseEvent)=>{if(leftGesture)leftGesture.max=Math.max(leftGesture.max,Math.hypot(e.clientX-leftGesture.start[0],e.clientY-leftGesture.start[1]));
   if(held&&leftGesture&&leftGesture.max>=5){
    const s=useStore.getState();
    if(!s.draggingStation)s.set({draggingStation:held});
    dragPoint=pointerLocation(e);
    if(!dragFrame)dragFrame=requestAnimationFrame(()=>{
     dragFrame=0;
     if(!held)return;
     const move=previewDraftMove(useStore.getState(),held,dragPoint);
     preview=move.blueprint||null;
     m.getCanvas().style.cursor=move.reason?'not-allowed':'grabbing';
     blueprintLayers();
    });
   }
  };
  const upPointer=(e:MouseEvent)=>{if(e.button===0&&leftGesture){leftDragged=!isShortClick(leftGesture.start,[e.clientX,e.clientY],leftGesture.max);leftGesture=null;
   if(held&&leftDragged){
    const reason=useStore.getState().moveDraftStation(held,pointerLocation(e));
    if(reason)window.dispatchEvent(new CustomEvent('sz-build-notice',{detail:reason}));
   }
   releaseDraft();
  }};
  m.getCanvasContainer().addEventListener('mousedown',downPointer,true);window.addEventListener('mousemove',movePointer,true);window.addEventListener('mouseup',upPointer,true);
  const hit=(e:MapMouseEvent,layers:string[])=>m.queryRenderedFeatures([[e.point.x-8,e.point.y-8],[e.point.x+8,e.point.y+8]],{layers:layers.filter(id=>m.getLayer(id))})[0];
  const select=(kind:'station'|'segment'|'depot',id:string,point?:Point)=>{const s=useStore.getState();s.set({selection:kind==='segment'?{kind,id,point}:{kind,id},xray:true,tool:'select',notice:kind==='station'?'站厅精修 · 拖动金色旋转点 · 从站厅拉出通道':kind==='segment'?'区间精修 · 拖动青色控制点调整曲线':'车辆段 · 连接正线以启用驻车位'});if(kind==='station'){const st=s.blueprint.lines.flatMap(l=>l.stations).find(st=>st.id===id);if(st)m.easeTo({center:st.position,zoom:15.35,pitch:40,duration:700,padding:{top:0,bottom:0,left:0,right:300}});}};
  m.on('click',e=>{const s=useStore.getState(),p:Point=[e.lngLat.lng,e.lngLat.lat];if(!m.getSource('blueprint'))return;if(skipClick||leftDragged){skipClick=false;leftDragged=false;return;}
   const operations=useOperations.getState();
   if(s.tool==='select'&&!s.xray&&operations.enabled&&(operations.followMode||['iso','iso30'].includes(operations.layer)))return;
   if(s.tool==='build'){
    const draft=s.blueprint.lines.find(line=>line.id===s.activeLine);
    const nearStation=stationAt([e.point.x,e.point.y]);
    if(draft&&nearStation){
     if(!draft.extension&&nearStation===draft.stations[0]&&draft.stations.length>=3&&!isLoop(draft))s.addStation(nearStation.position);
     return;
    }
    if(draft&&!nearStation){
     const section=m.queryRenderedFeatures([[e.point.x-8,e.point.y-8],[e.point.x+8,e.point.y+8]],{layers:['rail']})
      .find(feature=>draft.segments.some(segment=>segment.id===feature.properties?.id));
     const message=section&&s.toggleDraftSegment(section.properties!.id);
     if(message){window.dispatchEvent(new CustomEvent('sz-build-notice',{detail:message}));return;}
    }
    s.addStation(p);setMagnet(null);setData(m,'magnetic',[]);return;
   }
   if(s.tool==='depot'){s.set({depotDraft:[...s.depotDraft,p],notice:`车辆段已圈 ${s.depotDraft.length+1} 点 · Enter 闭合 · 右键撤回顶点`});return;}
   const station=hit(e,['stations','hall-fill','existing-station']);
   if(isAtlasCampaign()&&s.tool==='select'&&!s.xray){
    const rail=hit(e,['rail','existing-rail']),feature=station||rail;
    const id=feature?.properties?.id;
    const kind=feature?.properties?.kind;
    if(id&&(kind==='station'||kind==='rail')){s.set({selection:kind==='station'?{id,kind:'station'}:{id,kind:'segment',point:p}});return;}
    const reference=referenceStation(p);
    if(reference){s.set({selection:null});useReference.setState({pinned:reference});return;}
    if(kind!=='depot'){s.set({selection:null});useReference.setState({pinned:null});return;}
   }if(station?.layer.id==='existing-station'&&s.tool==='select'){showNetwork();select('station',station.properties!.id);return;}
   if(s.tool==='depot-connect'&&station?.properties?.id&&s.selection?.kind==='depot'){s.connectDepot(s.selection.id,station.properties.id);return;}
   if(s.tool==='entrance'||s.tool==='transfer'){
    if(!s.passageStart&&station?.properties?.id){s.set({passageStart:station.properties.id,notice:s.tool==='entrance'?'点击道路另一侧放置出入口，也可以从站厅直接拖出':'点击另一条线路的站厅，连接付费区换乘'});return;}
    if(s.passageStart){if(s.tool==='transfer'&&!station?.properties?.id){s.set({notice:'请选择另一条线路的站厅作为换乘终点'});return;}s.passage(s.passageStart,p,s.tool==='transfer'?station?.properties?.id:undefined);return;}
   }
   if(station?.properties?.kind==='station'||station?.properties?.kind==='hall'){select('station',station.properties.id);return;}
   if(station?.properties?.kind==='depot'){select('depot',station.properties.id);return;}
   const rail=hit(e,['rail']);if(rail?.properties?.id){select('segment',rail.properties.id,p);return;}
   const gh=hit(e,['ghost-dot','ghost-line']);if(gh?.properties?.id)s.set({selection:{kind:'history',id:gh.properties.id,stationId:gh.properties.stationId},xray:false,notice:'史实深圳 · 查阅站点与分期档案'});
  });
  m.on('dblclick',e=>{const s=useStore.getState(),g=useCampaign.getState(),l=s.blueprint.lines.find(l=>l.id===s.activeLine);if(s.tool==='build'&&l&&l.stations.length>=2&&distance(l.stations.at(-1)!.position,[e.lngLat.lng,e.lngLat.lat])<220&&g.game){
   e.preventDefault();
   window.dispatchEvent(new CustomEvent('sz-build-notice',{detail:'草稿已就绪 · 请在底部选择「分期动工」或「抢工立通」'}));
   const payments=document.querySelector<HTMLElement>('.atlas-build-payments');
   (payments?.querySelector<HTMLButtonElement>('button:enabled')||payments)?.focus({preventScroll:true});
  }});
  const shortRight=()=>{const s=useStore.getState();if(s.tool==='depot')s.set({depotDraft:s.depotDraft.slice(0,-1)});else if(s.tool==='build')s.withdraw();else if(s.tool!=='select')s.finish();};window.addEventListener('sz-right-short',shortRight);
  m.on('mousedown',e=>{if(e.originalEvent.button!==0)return;const s=useStore.getState();if(s.tool==='build')return;if(s.tool==='select'&&!useOperations.getState().followMode&&!['iso','iso30'].includes(useOperations.getState().layer)){const c=useCampaign.getState().game;const line=c?.network.lines.find(l=>!isLoop(l)&&[l.stations[0],l.stations.at(-1)].some(st=>st&&distance(st.position,[e.lngLat.lng,e.lngLat.lat])<140));if(line){const st=[line.stations[0],line.stations.at(-1)!].sort((a,b)=>distance(a.position,[e.lngLat.lng,e.lngLat.lat])-distance(b.position,[e.lngLat.lng,e.lngLat.lat]))[0];terminalDrag={line,id:st.id,start:st.position};m.dragPan.disable();}}const h=hit(e,['controls']);if(h?.properties?.kind==='control'){drag={id:h.properties.id,p:[e.lngLat.lng,e.lngLat.lat]};m.dragPan.disable();e.preventDefault();}else if(h?.properties?.kind==='rotation'){const st=s.blueprint.lines.flatMap(l=>l.stations).find(st=>st.id===h.properties.id)!;dragAngle={id:st.id,angle:st.angle};m.dragPan.disable();e.preventDefault();}else if((s.tool==='entrance'||s.tool==='transfer')&&e.originalEvent.shiftKey){const st=hit(e,['stations','hall-fill']);if(st?.properties?.id){dragPassage={from:st.properties.id,end:[e.lngLat.lng,e.lngLat.lat]};m.dragPan.disable();e.preventDefault();}}});
  m.on('mousemove',e=>{const s=useStore.getState(),p:Point=[e.lngLat.lng,e.lngLat.lat];
   if(held)return;
   if(isAtlasCampaign()){const st=s.tool==='build'?undefined:referenceStation(p),old=useReference.getState().hover;
    if(st){const q=m.project(st.position);if(old?.station!==st||Math.abs(old.x-q.x)>2||Math.abs(old.y-q.y)>2)useReference.setState({hover:{station:st,x:q.x,y:q.y}});}
    else if(old)useReference.setState({hover:null});
   }if(s.tool==='select'){const c=useCampaign.getState().game,line=c?.network.lines.find(l=>!isLoop(l)&&[l.stations[0],l.stations.at(-1)].some(st=>st&&distance(st.position,p)<150));if(line){const st=[line.stations[0],line.stations.at(-1)!].sort((a,b)=>distance(a.position,p)-distance(b.position,p))[0],q=m.project(st.position);setTerminal({x:q.x,y:q.y,line,id:st.id});}else setTerminal(null);}else setTerminal(null);if(drag){drag.p=p;preview=structuredClone(s.blueprint);for(const l of preview.lines){const sg=l.segments.find(sg=>sg.id===drag!.id);if(sg)sg.control=p;}blueprintLayers();}else if(dragAngle){const st=s.blueprint.lines.flatMap(l=>l.stations).find(st=>st.id===dragAngle!.id)!;dragAngle.angle=Math.atan2((p[1]-st.position[1]),(p[0]-st.position[0])*Math.cos(p[1]*Math.PI/180))*180/Math.PI;preview=structuredClone(s.blueprint);for(const l of preview.lines){const q=l.stations.find(q=>q.id===st.id);if(q){q.angle=dragAngle.angle;q.exits=defaultExits(q.position,q.angle);}}blueprintLayers();}else if(dragPassage){dragPassage.end=p;blueprintLayers();}m.getCanvas().style.cursor=drag||dragAngle||dragPassage?'grabbing':s.tool==='build'||s.tool==='depot'?'crosshair':hit(e,['stations','rail','ghost-dot','controls','hall-fill'])?'pointer':'';});
  m.on('mouseup',e=>{const s=useStore.getState();if(terminalDrag){const d=terminalDrag;terminalDrag=null;m.dragPan.enable();if(distance(d.start,[e.lngLat.lng,e.lngLat.lat])>220){s.extendLine(d.line,d.id);useStore.getState().addStation([e.lngLat.lng,e.lngLat.lat]);skipClick=true;setTimeout(()=>{skipClick=false;},0);setTerminal(null);}}if(drag){const d=drag;drag=null;preview=null;s.segmentEdit(d.id,{control:d.p});m.dragPan.enable();}if(dragAngle){const d=dragAngle;dragAngle=null;preview=null;s.stationEdit(d.id,{angle:d.angle});m.dragPan.enable();}if(dragPassage){const d=dragPassage;dragPassage=null;m.dragPan.enable();const source=s.blueprint.lines.flatMap(l=>l.stations).find(st=>st.id===d.from)!;if(distance(source.position,d.end)>30){const target=hit(e,['stations','hall-fill']);if(s.tool==='transfer'&&!target?.properties?.id)s.set({notice:'请拖至另一条线路的站厅，或点击站厅后再点击目标站厅'});else s.passage(d.from,d.end,s.tool==='transfer'?target?.properties?.id:undefined);}blueprintLayers();}});
  const clearStory=()=>useReference.setState({hover:null});
  m.getCanvas().addEventListener('mouseleave',clearStory);
  const unsubReference=useReference.subscribe((r,p)=>{if(r.records!==p.records&&m.getSource('ghost'))ghostLayers();});
  const unsubscribe=useStore.subscribe((s,p)=>{if(m.getLayer('land')){if(s.blueprint!==p.blueprint||s.selection!==p.selection||s.xray!==p.xray||s.depotDraft!==p.depotDraft||s.tool!==p.tool)blueprintLayers();if(s.ghost!==p.ghost||s.year!==p.year)ghostLayers();if(s.theme!==p.theme||s.xray!==p.xray||s.year!==p.year||s.cityColors!==p.cityColors)theme();if(s.tool!==p.tool){releaseDraft();if(s.tool!=='build'){setMagnet(null);setData(m,'magnetic',[]);}setTerminal(null);m.dragPan.enable();}}});
  const unsubCampaign=useCampaign.subscribe((g,p)=>{if(g.planning!==p.planning||g.game?.network!==p.game?.network)blueprintLayers();if(g.game?.network!==p.game?.network||g.game?.year!==p.game?.year||g.game?.tod.length!==p.game?.tod.length){if(m.getSource('buildings'))growBuildings();}});
  return ()=>{cancelAnimationFrame(dragFrame);window.removeEventListener('blur',releaseDraft);canceled=true;cancelAnimationFrame(labelFrame);clearTimeout(buildingTimer);m.getCanvasContainer().removeEventListener('mousedown',downPointer,true);window.removeEventListener('mousemove',movePointer,true);window.removeEventListener('mouseup',upPointer,true);unsubReference();m.getCanvas().removeEventListener('mouseleave',clearStory);cleanupCamera();cleanupSmart?.();cleanupLiving?.();unsubCampaign();window.removeEventListener('sz-right-short',shortRight);window.__SZ_READY=false;unsubscribe();cleanupOperations?.();m.remove();map.current=null;};
 },[]);
 return <>{hover&&<><div className={'station-hover '+(hover.blocked?'blocked':hover.transfer?'transfer':'')} ref={hoverNode} data-atlas-chrome role="status"><b>{hover.message}</b><span>{hover.detail}</span>{hover.reference&&storyLookup&&<span className="build-hover-story" data-testid="station-story"><strong>{hover.reference.name}</strong> · {storyLookup(hover.reference).text}</span>}</div>{hover.rubber&&<div className="rubber-label" ref={rubberNode} data-atlas-chrome>{hover.rubber.text}</div>}</>}{magnet&&<div className="magnetic-hint" style={{left:magnet.x,top:magnet.y-70}}><b>{magnet.name}</b><span>共站换乘 · 自动连通站内通道</span></div>}{terminal&&<button className="terminal-extend glass" style={{left:terminal.x,top:terminal.y-47}} onClick={()=>{useStore.getState().extendLine(terminal.line,terminal.id);setTerminal(null);}}>+ 延伸此线</button>}<div ref={container} className="map" role="region" aria-label="深圳实时轨道建造地图" data-testid="map"/><canvas ref={canvas} className="map-labels"/>{!ready&&<div className="map-loading"><span className="loading-orbit"/><strong>正在铺开深圳</strong><p>加载本地城市沙盘</p></div>}</>;
}

export default memo(MapView);
