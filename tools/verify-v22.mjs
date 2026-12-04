import {_electron as electron,chromium} from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';

const root=path.resolve('.'),out=path.join(root,'docs/screenshots/v2.2'),pack=path.join(root,'release-pack');
const version='2.2.0',stamp=Date.now(),target=path.join(pack,'ShenzhenSubwayBuilder');
fs.mkdirSync(out,{recursive:true});
const report={version,viewport:[1600,980],host:{cpu:os.cpus()[0].model,logicalCpus:os.cpus().length},checks:[],screenshots:[],errors:[],externalRequests:[],performance:[],portable:[],completed:false};
const check=(name,value)=>{assert.ok(value,name);report.checks.push(name);console.log('PASS',name);};
const digest=p=>createHash('sha256').update(fs.readFileSync(p)).digest('hex');
function watch(page){
 page.on('pageerror',e=>{report.errors.push(e.stack||e.message);console.error(e.message);});
 page.on('request',r=>{if(/^https?:/.test(r.url()))report.externalRequests.push(r.url());});
}
async function offline(page){
 const cdp=await page.context().newCDPSession(page);
 await cdp.send('Network.enable');
 await cdp.send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
 return cdp;
}
async function ready(page){await page.waitForFunction(()=>window.__SZ_READY&&window.__SZ_JOURNEY?.coverage,undefined,{timeout:90000});}
async function capture(page,name){
 await page.waitForTimeout(220);
 await page.screenshot({path:path.join(out,name)});
 report.screenshots.push(name);
}
const p95=values=>[...values].sort((a,b)=>a-b)[Math.ceil(values.length*.95)-1];


async function game(){
 let app;
 try{
  app=await electron.launch({args:['--no-sandbox',root],env:{...process.env,SZ_CAPTURE:'0',SZ_PROBE:'1',SZ_HIGH_REFRESH:'1',SZ_USER_DATA:path.join(root,'docs/verification-profile/v22-'+stamp)}});
  const page=await app.firstWindow();watch(page);
  await app.evaluate(({BrowserWindow})=>{const win=BrowserWindow.getAllWindows()[0];win.setContentSize(1600,980);win.show();win.focus();});
  await offline(page);await page.reload();await ready(page);
  await page.evaluate(()=>window.__SZ_MAP.on('error',e=>{window.__mapErrors??=[];window.__mapErrors.push(e.error?.message||String(e));}));
  report.display=await app.evaluate(({screen,BrowserWindow})=>{
   const display=screen.getDisplayMatching(BrowserWindow.getAllWindows()[0].getBounds());
   return {refreshHz:display.displayFrequency,scaleFactor:display.scaleFactor};
  });
  report.gpu=await app.evaluate(async({app})=>({features:app.getGPUFeatureStatus(),info:await app.getGPUInfo('basic')}));
  const click=id=>page.getByTestId(id).click();
  const phase=async value=>page.waitForFunction(v=>window.__SZ_JOURNEY.state().phase===v,value);
  const settle=()=>page.waitForFunction(()=>!window.__SZ_MAP.isMoving());
  const state=()=>page.evaluate(()=>{const api=window.__SZ_JOURNEY,{episodes,index,view,fund,draw,overrides,fleetOrders,retrofits}=api.state();return {date:episodes[index].date,view,fund,draw,overrides,fleetOrders,retrofits,...api.network};});
  const jump=async id=>{await page.evaluate(id=>{const api=window.__SZ_JOURNEY;api.jump(api.state().episodes.findIndex(e=>e.id===id||e.date===id));},id);await settle();};
  const dismiss=async()=>{const b=page.getByLabel('关闭白皮书');if(await b.isVisible())await b.click();};
  const fromMap=async (point)=>page.evaluate(p=>{const {x,y}=window.__SZ_MAP.project(p);return {x,y};},point);
  const hoverPoint=async (point)=>{const {x,y}=await fromMap(point);await page.mouse.move(x,y);await page.waitForFunction(()=>window.__SZ_JOURNEY.sketch);return {x,y};};
  const measure=async(name,action)=>{
   await page.bringToFront();await settle();await page.waitForTimeout(1100);await page.evaluate(()=>{window.__SZ_PERF.reset();window.__SZ_JOURNEY.paintedFrames.length=0;});
   if(action)await action();else await page.waitForTimeout(4700);
   const frames=await page.evaluate(()=>{
    const totals=new Map(window.__SZ_PERF.frames.map(f=>[f.at,f.cpu]));
    return window.__SZ_JOURNEY.paintedFrames.map(f=>({at:f.at,cpu:totals.get(f.at)??f.cpu}));
   });
   const native=await page.evaluate(()=>({animationTicks:window.__SZ_PERF.frames.length,focused:document.hasFocus(),visible:!document.hidden}));
   const sample={name,...native,frames:frames.length,fps:+(1000*(frames.length-1)/(frames.at(-1).at-frames[0].at)).toFixed(1),p95CpuMs:+p95(frames.map(f=>f.cpu)).toFixed(2),p95IntervalMs:+p95(frames.slice(1).map((f,i)=>f.at-frames[i].at)).toFixed(2)};
   report.performance.push(sample);console.log('PERF',JSON.stringify(sample));
   check(name+' sustains 90 FPS with P95 frame work below 8 ms',sample.fps>=90&&sample.p95CpuMs<8);
  };
  const measureArea=async name=>{
   const fraction=await page.evaluate(()=>{
    const rects=['.decision-stage','.chapter-controls','.journey-tools','.journey-coordinate','.journey-footer > *'].flatMap(selector=>[...document.querySelectorAll(selector)].map(el=>el.getBoundingClientRect()));
    return 1-rects.reduce((sum,r)=>sum+r.width*r.height,0)/(innerWidth*innerHeight);
   });
   (report.clearMap??={})[name]=fraction;check(name+' leaves at least 82% map area',fraction>=.82);
  };
  check('visible native window has 1600 × 980 content',await page.evaluate(()=>!document.hidden&&innerWidth===1600&&innerHeight===980));
  check('history uses its production compositor',await page.evaluate(()=>!window.__SZ_MAP.getCanvas().getContext('webgl2').getContextAttributes().preserveDrawingBuffer));
  check('offline history data contains 78 events, 109 records and 540 station areas',await page.evaluate(()=>{const c=window.__SZ_JOURNEY.coverage;return c.events===78&&c.records===109&&c.stations===540;}));
  await click('start-history');
  check('campaign opens in 1992 with ¥12.0 亿',await page.getByTestId('city-fund').innerText().then(t=>t.includes('12.0'))&&(await state()).date==='1992-07');
  await click('confirm-corridor');await click('next-episode');await settle();
  const options=page.getByTestId('blind-options');
  check('three anonymous multi-stop routes show representative districts, population, time and cost',await options.getByRole('button').count()===3&&await options.locator('.option-areas').count()===3&&!(await options.innerText()).includes('当年定案'));
  check('all three alignments are plotted together',await page.evaluate(async()=>(await window.__SZ_MAP.getSource('journey-options').getData()).features.length===3));
  await measureArea('blind corridor');await capture(page,'01-blind-corridors.png');

  await page.getByRole('button',{name:'亲手试画走向'}).click();
  check('empty sketch keeps its endpoints without exposing the archived alignment',await page.evaluate(async()=>(await window.__SZ_MAP.getSource('journey-options').getData()).features.length===0));
  await page.evaluate(()=>window.__SZ_MAP.jumpTo({center:[114.091,22.541],zoom:14.25,pitch:44,bearing:-11}));
  await settle();
  const a=await hoverPoint([114.101,22.5401]);await page.getByTestId('sketch-hint').waitFor();
  const first=await page.evaluate(()=>window.__SZ_JOURNEY.sketch);
  check('drawing has live 750 m catchment, named street snap and curved cost estimate',!first.reason&&first.buildings>0&&first.road&&first.rubber>0&&await page.getByTestId('sketch-estimate').isVisible());
  await page.mouse.click(a.x,a.y);
  const b=await hoverPoint([114.085,22.5386]);
  await page.waitForFunction(name=>window.__SZ_JOURNEY.sketch?.name!==name,first.name);
  await capture(page,'02-sketch-flashlight.png');
  await page.mouse.click(b.x,b.y);check('short left clicks place snapped stations',(await state()).draw.length===2);
  const mapState=()=>page.evaluate(()=>{const m=window.__SZ_MAP;return [m.getCenter().lng,m.getCenter().lat,m.getBearing(),m.getPitch()];});
  const beforePan=await mapState();
  await page.mouse.move(b.x,b.y);await page.mouse.down();await page.mouse.move(b.x+65,b.y+28,{steps:8});await page.mouse.up();await settle();
  check('left drag pans without placing a station',(await state()).draw.length===2&&Math.abs((await mapState())[0]-beforePan[0])>0.0001);
  const beforeRotate=await mapState();
  await page.mouse.move(b.x,b.y);await page.mouse.down({button:'right'});await page.mouse.move(b.x+82,b.y+42,{steps:9});await page.mouse.up({button:'right'});await settle();
  check('right drag rotates without undoing a station',(await state()).draw.length===2&&Math.abs((await mapState())[2]-beforeRotate[2])>1);
  await page.mouse.click(b.x,b.y,{button:'right'});check('short right click undoes one station',(await state()).draw.length===1);
  await page.evaluate(()=>window.__SZ_MAP.jumpTo({center:[114.091,22.541],zoom:14.25,pitch:44,bearing:-11}));
  const second=await hoverPoint([114.085,22.5386]);await page.mouse.click(second.x,second.y);
  await measure('historical flashlight under pointer motion',async()=>{
   for(let i=0;i<33;i++){await page.mouse.move(second.x+Math.sin(i*.22)*68,second.y+Math.cos(i*.25)*55);await page.waitForTimeout(125);}
  });
  await click('confirm-corridor');await phase('reveal');
  check('manual alignment reaches the same scored reveal as blind options',await page.getByTestId('corridor-reveal').getByText(/你的方案 · 试画/).isVisible());
  await click('retain-blueprint');await phase('opened');
  check('retaining pre-opening blueprint leaves the operating network empty',(await state()).lines===0);
  await click('next-episode');await phase('corridor');await settle();
  check('campaign skips revision beats and shows their prelude in 2004',(await state()).date==='2004-12-28'&&(await page.getByTestId('chapter-prelude').innerText()).includes('2002'));
  await page.getByRole('button',{name:'历史进度与章节'}).click();
  const drawer=page.getByRole('dialog',{name:'全时间轴章节'});
  check('curated drawer shows 23 battles',await drawer.locator('.chapter-row').count()===23);
  await capture(page,'03-campaign-drawer.png');
  await drawer.getByRole('button',{name:/完整编年/}).click();
  check('full chronology exposes all 78 chapters without changing current state',await drawer.locator('.chapter-row').count()===78&&(await state()).date==='2004-12-28');
  await capture(page,'04-chronicle-drawer.png');
  await drawer.getByRole('button',{name:'关闭抽屉'}).click();
  await page.getByRole('group',{name:'顶栏章节视图'}).getByRole('button',{name:'精选战役'}).click();
  check('header can independently restore curated view',(await state()).view==='campaign');
  await click('confirm-corridor');await phase('station');
  await page.waitForFunction(()=>window.__SZ_JOURNEY.stationMarker&&!window.__SZ_MAP.isMoving());
  const marker=await page.evaluate(()=>window.__SZ_JOURNEY.stationMarker);
  await page.mouse.move(marker.x,marker.y);await page.mouse.down();await page.mouse.move(marker.x+145,marker.y+93,{steps:14});await page.mouse.up();
  await click('confirm-station');await phase('tour');await click('merge-rewrite');await phase('opened');await dismiss();await settle();

  const slider=page.getByLabel('代表日发车间隔');
  await slider.fill('60');await measureArea('peak challenge');
  check('2004 request for 60 s is constrained to the 22-train fleet',/列车不足.*可用 22 列.*141 s/.test(await page.getByTestId('fleet-status').innerText()));
  await capture(page,'05-peak-fleet-limited.png');
  await page.waitForFunction(()=>window.__SZ_JOURNEY.service?.failed,undefined,{timeout:40000});
  check('full-route all-stops fails when the original fleet cannot supply the requested headway',!await page.getByTestId('peak-passed').isVisible());
  const beforeFleet=await state();
  await click('buy-trains');
  check('buying four vehicles spends ¥1.6 亿 and raises the actual fleet cap by four',/可用 26 列/.test(await page.getByTestId('fleet-status').innerText())&&Math.round((beforeFleet.fund-(await state()).fund)*10)===16);
  await page.getByLabel('行车组织',{exact:true}).selectOption('short');
  await page.getByTestId('peak-passed').waitFor({timeout:35000});
  check('short-turn scheduling and added fleet clear every bottleneck and pay operating surplus',await page.evaluate(()=>window.__SZ_JOURNEY.service.queues.every(q=>q<600))&&(await state()).fund>beforeFleet.fund);
  await capture(page,'06-peak-short-turn-passed.png');
  await click('next-episode');await phase('corridor');await settle();
  await click('confirm-corridor');await phase('station');await click('confirm-station');await click('merge-actual');await phase('opened');
  check('prior drag has propagated to a later chapter and increases pressure',await page.getByTestId('risk-会展中心').isVisible());
  const reserve=await state();
  report.errors.push(...await page.evaluate(()=>window.__mapErrors||[]));
  await click('next-episode');await page.reload();await ready(page);
  await page.evaluate(()=>window.__SZ_MAP.on('error',e=>{window.__mapErrors??=[];window.__mapErrors.push(e.error?.message||String(e));}));
  await page.getByRole('button',{name:/继续上次/}).click();
  const resumed=await state();
  check('offline reload retains budget, node fleet purchase and dragged position',resumed.fund===reserve.fund&&Object.values(resumed.fleetOrders).includes(4)&&Object.keys(resumed.overrides).length>0);
  await jump('2025-12-28');await click('confirm-corridor');await click('confirm-station');await click('merge-actual');await phase('opened');await settle();
  const risk=page.getByTestId('transfer-risks');
  check('Hubei and Hongling South display distinct historical risks',await risk.getByTestId('risk-湖贝').isVisible()&&await risk.getByTestId('risk-红岭南').isVisible());
  await measureArea('transfer risks');await capture(page,'07-transfer-risk.png');
  const beforeRetrofit=(await state()).fund;
  await page.getByRole('button',{name:'改造湖贝快换通道'}).click();
  check('passage retrofit spends ¥1.8 亿 and immediately removes the Hubei bottleneck penalty',!await risk.getByTestId('risk-湖贝').isVisible()&&Math.round((beforeRetrofit-(await state()).fund)*10)===18);
  await capture(page,'08-transfer-retrofitted.png');
  await jump('2026-06-28');await click('confirm-corridor');await click('merge-actual');await phase('opened');
  check('passage retrofit persists at the next peak chapter',(await state()).retrofits.includes('湖贝')&&!await page.getByTestId('risk-湖贝').isVisible());

  await jump('2011-06-22');
  check('blind prompt omits the archive list of completed intermediate stations',!(await page.locator('.decision-intro p').first().innerText()).includes('深圳北站'));
  await page.getByRole('button',{name:'亲手试画走向'}).click();
  const transfer=await page.evaluate(()=>window.__SZ_JOURNEY.state().episodes.find(e=>e.date==='2011-06-16').records.flatMap(r=>r.stations).find(st=>/深圳北/.test(st.name)).position);
  await page.evaluate(center=>window.__SZ_MAP.jumpTo({center,zoom:14.5,pitch:39,bearing:-12}),transfer);
  await hoverPoint(transfer);
  check('existing station within 220 m activates the green interchange magnet',await page.evaluate(()=>/深圳北/.test(window.__SZ_JOURNEY.sketch?.target||'')));
  await capture(page,'14-sketch-interchange.png');

  await jump('shenzhen-network-reconciliation-2026-10-01');
  check('cutoff contains exactly seventeen operating route groups',(await state()).lines===17);
  await capture(page,'09-warm-city-atlas.png');
  await measure('whole operating network');
  await page.getByLabel('切换日夜沙盘').click();
  await page.evaluate(()=>window.__SZ_MAP.jumpTo({center:[114.063,22.546],zoom:14,pitch:35,bearing:-15}));
  await page.waitForFunction(()=>window.__SZ_JOURNEY.render.drawnCars>0);
  await capture(page,'10-night-pulse.png');
  await measure('night district with animated trains');
  await jump('sz-line15-build');await click('confirm-corridor');await click('continue-reveal');await phase('opened');
  check('line 15 remains a planning project with no operating service',await page.evaluate(async()=>!(await window.__SZ_MAP.getSource('journey-network').getData()).features.some(f=>f.properties.key==='15号线'))&&(await state()).lines===16);
  await page.getByLabel('历史主线菜单').click();
  await page.getByRole('button',{name:/平行深圳 · 自由规划沙盒/}).click();
  await page.getByText('特区起步',{exact:true}).click();
  await page.waitForFunction(()=>window.__SZ_CAMPAIGN.state().game&&!window.__SZ_CAMPAIGN.state().menu);
  await click('new-line');
  check('parallel sandbox retains the original route builder',(await page.locator('.build-bar').innerText()).includes('起点站'));
  await capture(page,'11-parallel-sandbox.png');
  report.errors.push(...await page.evaluate(()=>window.__mapErrors||[]));
 }finally{await app?.close();}
}
async function portable(){
 const archive=path.join(pack,'ShenzhenSubwayBuilder-v'+version+'-win-x64.zip');
 const manifest=path.join(target,'resources/app/package.json');
 check('portable app and ZIP match the release version',JSON.parse(fs.readFileSync(manifest,'utf8')).version===version&&fs.statSync(archive).size>0);
 const extracted=fs.mkdtempSync(path.join(root,'.cache','v22-extracted-'));
 const unzip=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',`
  $ErrorActionPreference='Stop'
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  [IO.Compression.ZipFile]::ExtractToDirectory($env:SZ_VERIFY_ARCHIVE,$env:SZ_VERIFY_EXTRACT)
 `],{env:{...process.env,SZ_VERIFY_ARCHIVE:archive,SZ_VERIFY_EXTRACT:extracted},encoding:'utf8'});
 check('ZIP extracts with both Chinese launcher names and bundled city data',unzip.status===0&&['开始游戏.cmd','开始之前.txt','ShenzhenSubwayBuilder/ShenzhenSubwayBuilder.exe','ShenzhenSubwayBuilder/resources/app/dist/data/history.json'].every(n=>fs.existsSync(path.join(extracted,n))));
 const portableApp=path.join(extracted,'ShenzhenSubwayBuilder');
 check('ZIP omits local save data and caches',['.runtime','saves'].every(n=>!fs.existsSync(path.join(portableApp,n))));
 check('packaged production assets match the verified build',['index.html',...fs.readdirSync(path.join(root,'dist/assets')).map(n=>'assets/'+n),'data/history.json'].every(n=>digest(path.join(root,'dist',n))===digest(path.join(portableApp,'resources/app/dist',n))));
 for(const [i,entry] of ['ShenzhenSubwayBuilder.exe','开始游戏.cmd'].entries()){
  let browser,page,child;
  const port=9431+i,flag='--remote-debugging-port='+port,start=Date.now();
  try{
   const env={...process.env,SZ_USER_DATA:path.join(root,'docs/verification-profile/v22-portable-'+i+'-'+stamp)};
   if(i===0)child=spawn(path.join(portableApp,entry),[flag],{cwd:path.dirname(root),windowsHide:true,stdio:'ignore',env});
   else child=spawn('cmd.exe',['/d','/s','/c','""'+path.join(extracted,entry)+'" '+flag+'"'],{windowsVerbatimArguments:true,cwd:path.dirname(root),windowsHide:true,stdio:'ignore',env});
   child.on('error',e=>report.errors.push(String(e)));
   for(let n=0;n<70;n++){try{browser=await chromium.connectOverCDP('http://127.0.0.1:'+port,{timeout:350});break;}catch{await new Promise(r=>setTimeout(r,140));}}
   assert.ok(browser,entry+' starts the native runtime');
   const context=browser.contexts()[0];page=context.pages()[0]||await context.waitForEvent('page');watch(page);
   await page.getByTestId('dual-menu').waitFor({timeout:45000});
   const playableMenuMilliseconds=Date.now()-start;
   check(entry+' reaches the dual menu within 10 seconds',playableMenuMilliseconds<10000);
   await offline(page);await page.reload();await ready(page);
   await page.getByTestId('start-history').click();await page.getByTestId('confirm-corridor').click();await page.getByTestId('next-episode').click();
   check(entry+' plays and advances a real chapter offline',await page.getByTestId('blind-options').isVisible());
   check(entry+' uses the high-refresh production swap chain',await page.evaluate(async()=>!window.__SZ_MAP.getCanvas().getContext('webgl2').getContextAttributes().preserveDrawingBuffer&&(await window.desktop.renderSettings()).highRefresh));
   await capture(page,i===0?'12-portable-exe.png':'13-portable-cmd.png');
   report.portable.push({entry,playableMenuMilliseconds});
  }finally{if(page&&!page.isClosed())await page.close().catch(()=>{});await browser?.close().catch(()=>{});child?.kill();}
 }
 report.archiveSHA256=digest(archive);
 console.log('Extracted release verified at',extracted);
}

try{
 if(!process.argv.includes('--portable-only'))await game();
 if(!process.argv.includes('--game-only'))await portable();
 check('Electron remained offline with no renderer or map errors',report.externalRequests.length===0&&report.errors.length===0);
 report.completed=true;
}catch(error){report.failure=error.stack||String(error);console.error(report.failure);process.exitCode=1;}
finally{fs.writeFileSync(path.join(out,process.argv.includes('--game-only')?'game-verification.json':process.argv.includes('--portable-only')?'package-verification.json':'verification.json'),JSON.stringify(report,null,2)+'\n');}
