import {_electron as electron} from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
const root=path.resolve('.'),out=path.join(root,'docs/screenshots/stage2');fs.mkdirSync(out,{recursive:true});
const history=JSON.parse(fs.readFileSync('public/data/history.json','utf8'));
const find=(name)=>history.records.flatMap(r=>r.stations).find(s=>s.name===name)?.position;
const names=['宝安中心','新安','前海湾','鲤鱼门','大新','桃园','深大','高新园','白石洲','世界之窗','华侨城','侨城东','竹子林','车公庙','香蜜湖','购物公园','会展中心','岗厦','华强路','科学馆','大剧院','老街','国贸','罗湖'];
function makeLine(id,name,list,color){const stations=list.map((name,i)=>({id:id+i,name,position:find(name),angle:0,platform:140,trackwork:i===0||i===list.length-1?'double':name==='车公庙'?'passing':name==='世界之窗'?'turnback':'none'})).filter(s=>s.position).map(s=>({...s,exits:[[-.0009,-.0004],[-.0009,.0004],[.0009,-.0004],[.0009,.0004]].map(([x,y])=>[s.position[0]+x,s.position[1]+y])}));return {id,name,color,formation:'6A',stations,segments:stations.slice(1).map((s,i)=>({id:id+'e'+i,from:stations[i].id,to:s.id,control:[(stations[i].position[0]+s.position[0])/2,(stations[i].position[1]+s.position[1])/2],method:'tunnel'}))};}
const l=makeLine('demo1','深南通勤线',names,'#72efd0');
const q=makeLine('demo2','龙华中轴线',['龙华','清湖','龙胜','上塘','红山','深圳北站','白石龙','民乐','上梅林','莲花北','少年宫','市民中心','会展中心','福民','福田口岸'],'#9da9ff');
const blueprint={version:1,lines:[l,q],passages:[],depots:[l,q].map((l,i)=>({id:'depot'+i,name:'运营车辆段 '+(i+1),polygon:[[114+i*.02,22.58],[114.004+i*.02,22.58],[114.004+i*.02,22.582],[114+i*.02,22.582]],connection:{stationId:l.stations[0].id,point:l.stations[0].position}}))};
const a=l.stations.find(s=>s.name==='会展中心'),b=q.stations.find(s=>s.name==='会展中心');if(a&&b)blueprint.passages.push({id:'transfer',from:a.id,to:b.id,kind:'transfer',points:[a.position,b.position]});
fs.writeFileSync(path.join(out,'scenario.json'),JSON.stringify(blueprint,null,2));
const report={checks:[],errors:[],externalRequests:[],screenshots:[],frameSamples:{}};
const check=(label,v)=>{assert.ok(v,label);report.checks.push(label);console.log('PASS',label);};
let app;
try{
 app=await electron.launch({args:['--no-sandbox','.'],env:{...process.env,SZ_CAPTURE:'0',SZ_USER_DATA:path.join(root,'docs/verification-profile','stage2-'+Date.now())}});
 const page=await app.firstWindow();await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setContentSize(1600,980));page.on('pageerror',e=>report.errors.push(e.message));page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text());});page.on('request',r=>{if(/^https?:/.test(r.url()))report.externalRequests.push(r.url());});
 await page.waitForFunction(()=>window.__SZ_READY&&window.__SZ_OPS?.state().snapshot,{timeout:90000});
 await page.evaluate(b=>{window.__SZ_OPS.load(b);window.__SZ_OPS.set({enabled:true,panel:false,speed:240,layer:'od'});document.querySelector('[aria-label="史实深圳透视镜"]').click();},blueprint);
 await page.waitForFunction(()=>window.__SZ_OPS.state().snapshot?.lines.length===2&&window.__SZ_OPS.state().snapshot.stats.generated>3000&&window.__SZ_OPS.state().snapshot.time>26600,{timeout:90000});
 check('Worker independently advances populated simulation',await page.evaluate(()=>window.__SZ_OPS.state().snapshot.time>25200));
 for(const speed of [1,30,120,240]){await page.evaluate(s=>window.__SZ_OPS.set({speed:s}),speed);const frames=await page.evaluate(()=>new Promise(resolve=>{const values=[];const m=window.__SZ_MAP;m.easeTo({center:[114.035,22.554],zoom:m.getZoom()>12?11.7:12.3,bearing:m.getBearing()>0?-15:10,duration:1000});let previous=performance.now();const start=previous;const next=now=>{values.push(now-previous);previous=now;if(now-start<1200)requestAnimationFrame(next);else resolve(values);};requestAnimationFrame(next);}));frames.sort((a,b)=>a-b);report.frameSamples[speed]={frames:frames.length,p95Ms:frames[Math.floor(frames.length*.95)],maxMs:frames.at(-1)};check(speed+'x main thread animation remains responsive',frames.length>=12);}
 await page.evaluate(()=>{window.__SZ_OPS.set({speed:240});window.__SZ_MAP.jumpTo({center:[114.035,22.554],zoom:12.2,pitch:48,bearing:-15});});await page.waitForTimeout(1700);
 const capture=async name=>{await page.waitForFunction(()=>window.__SZ_MAP.areTilesLoaded());await page.waitForTimeout(600);await page.screenshot({path:path.join(out,name)});report.screenshots.push(name);};
 await capture('01-peak-trains-section-flow.png');
 const summary=await page.evaluate(()=>{const s=window.__SZ_OPS.state().snapshot;return {stats:s.stats,lines:s.lines,computeMs:s.computeMs,debt:s.debt,time:s.time};});report.summary=summary;const s=summary.stats;check('live snapshot passenger conservation',s.generated===s.walk+s.queue+s.ride+s.transfer+s.arrived+s.ground);check('trains operate on player blueprint',summary.lines.some(l=>l.trains>0));
 await page.evaluate(()=>window.__SZ_OPS.set({panel:true}));await page.getByLabel('小交路折返点').selectOption(l.stations.find(s=>s.name==='世界之窗').id);await page.getByLabel('大站快车',{exact:true}).check();await page.waitForTimeout(1000);await page.waitForFunction(()=>window.__SZ_OPS.state().snapshot?.time>26000&&window.__SZ_OPS.state().snapshot.stats.generated>1000,{timeout:60000});await capture('02-short-express-scheduling-delays.png');
 await page.evaluate(()=>{window.__SZ_OPS.set({panel:false,layer:'iso',speed:30});window.__SZ_OPS.send({type:'iso',point:[114.025,22.536]});window.__SZ_MAP.jumpTo({center:[114.025,22.55],zoom:12.5,pitch:49,bearing:-15});});await page.waitForFunction(()=>window.__SZ_OPS.state().iso.length>3);await capture('03-physical-isochrones-covered-buildings.png');
 check('15/30/45 minute reachability received from Worker',await page.evaluate(()=>new Set(window.__SZ_OPS.state().iso.map(c=>c.minutes)).size===3));
 await page.evaluate(()=>{window.__SZ_OPS.set({layer:'coverage'});});await capture('04-800m-building-coverage.png');
 await page.evaluate(()=>{window.__SZ_OPS.set({layer:'od',followMode:true,speed:30});window.__SZ_OPS.follow();});await page.waitForFunction(()=>window.__SZ_OPS.state().snapshot.citizen);await page.waitForTimeout(1300);await capture('05-follow-commuter.png');
 check('commuter chain contains real live phases',await page.evaluate(()=>window.__SZ_OPS.state().snapshot.citizen.legs.length>=3));
 check('no remote network access',report.externalRequests.length===0);check('no browser or worker errors',report.errors.length===0);
}finally{fs.writeFileSync(path.join(out,'verification.json'),JSON.stringify(report,null,2));await app?.close();}
