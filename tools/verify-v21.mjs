import {_electron as electron,chromium} from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';

const root=path.resolve('.'),out=path.join(root,'docs/screenshots/v2.1'),pack=path.join(root,'release-pack');
const version='2.1.0',stamp=Date.now(),target=path.join(pack,'ShenzhenSubwayBuilder');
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
  app=await electron.launch({args:['--no-sandbox',root],env:{...process.env,SZ_CAPTURE:'0',SZ_PROBE:'1',SZ_HIGH_REFRESH:'1',SZ_USER_DATA:path.join(root,'docs/verification-profile/v21-'+stamp)}});
  const page=await app.firstWindow();watch(page);
  await app.evaluate(({BrowserWindow})=>{const win=BrowserWindow.getAllWindows()[0];win.setContentSize(1600,980);win.show();win.focus();});
  await offline(page);await page.reload();await ready(page);
  await page.evaluate(()=>window.__SZ_MAP.on('error',e=>{window.__mapErrors??=[];window.__mapErrors.push(e.error?.message||String(e));}));
  report.gpu=await app.evaluate(async({app})=>({features:app.getGPUFeatureStatus(),info:await app.getGPUInfo('basic')}));
  const state=()=>page.evaluate(()=>{const {index,phase,episodes,anchor,tourIndex,overrides,historicalOnly}=window.__SZ_JOURNEY.state();return {date:episodes[index].date,phase,anchor,tourIndex,overrides,historicalOnly,...window.__SZ_JOURNEY.network};});
  const jump=async(id)=>{
   await page.evaluate(id=>{const api=window.__SZ_JOURNEY;api.jump(api.state().episodes.findIndex(e=>e.id===id||e.date===id));},id);
   await page.waitForFunction(()=>!window.__SZ_MAP.isMoving());
  };
  const phase=async value=>page.waitForFunction(v=>window.__SZ_JOURNEY.state().phase===v,value);
  const click=id=>page.getByTestId(id).click();
  const drag=async (name,file)=>{
   await click('confirm-corridor');await phase('station');
   await page.waitForFunction(()=>window.__SZ_JOURNEY.stationMarker&&!window.__SZ_MAP.isMoving());
   check(name+' station stage is focused',await page.getByRole('heading',{name:new RegExp(name)}).isVisible());
   const start=await state(), before=await page.getByTestId('station-metrics').innerText();
   const pos=await page.evaluate(()=>window.__SZ_JOURNEY.stationMarker);
   await page.mouse.move(pos.x,pos.y);await page.mouse.down();
   await page.mouse.move(pos.x+123,pos.y+80,{steps:16});
   await page.waitForFunction(()=>window.__SZ_JOURNEY.state().dragging);
   check(name+' drag updates the station and computed feedback before release',JSON.stringify((await state()).anchor)!==JSON.stringify(start.anchor)&&await page.getByTestId('station-metrics').innerText()!==before);
   await capture(page,file);await page.mouse.up();
   await click('confirm-station');await phase('tour');
  };
  const dismiss=async()=>{const button=page.getByLabel('关闭白皮书');if(await button.isVisible())await button.click();};
  const measure=async(name)=>{
   await page.waitForFunction(()=>!window.__SZ_MAP.isMoving());
   await page.waitForTimeout(1100);await page.evaluate(()=>window.__SZ_PERF.reset());await page.waitForTimeout(5000);
   const frames=await page.evaluate(()=>window.__SZ_PERF.frames);
   const intervals=frames.slice(1).map((f,i)=>f.at-frames[i].at);
   const sample={name,frames:frames.length,fps:1000*(frames.length-1)/(frames.at(-1).at-frames[0].at),p95CpuMs:p95(frames.map(f=>f.cpu)),p95IntervalMs:p95(intervals)};
   report.performance.push(sample);console.log('PERF',JSON.stringify(sample));
   check(name+' achieves 90 FPS and P95 frame work below 8 ms',sample.fps>=90&&sample.p95CpuMs<8);
  };

  check('native visible content is exactly 1600 × 980',await page.evaluate(()=>!document.hidden&&innerWidth===1600&&innerHeight===980));
  check('both entry points and all historical records remain available',await page.evaluate(()=>{const c=window.__SZ_JOURNEY.coverage;return c.events===78&&c.records===109&&c.stations===540;})&&await page.getByTestId('start-sandbox').isVisible());
  await click('start-history');
  check('1992 starts with zero lines and uses an independent evolution beat',(await state()).lines===0&&(await state()).date==='1992-07');
  await click('confirm-corridor');await phase('opened');
  await click('next-episode');await phase('corridor');
  check('evolution decision reaches the next chapter in one step',(await state()).date==='1998-05');
  const blind=page.getByTestId('blind-options');
  check('blind round displays three anonymous options without the answer',await blind.getByRole('button').count()===3&&!/当年定案/.test(await page.getByTestId('decision-stage').innerText()));
  const area=await page.evaluate(()=>{
   const rects=['.decision-stage','.chapter-controls','.journey-tools','.journey-coordinate','.journey-footer'].map(selector=>document.querySelector(selector).getBoundingClientRect());
   return 1-rects.reduce((sum,r)=>sum+r.width*r.height,0)/(innerWidth*innerHeight);
  });
  report.clearMapFraction=area;check('at least 82% of the playfield is clear',area>=.82);
  const route=()=>page.evaluate(()=>JSON.stringify((window.__SZ_MAP.getSource('journey-options')._data.geojson||window.__SZ_MAP.getSource('journey-options')._data).features[0]?.geometry));
  const firstRoute=await route();
  await click('choose-1');check('switching the anonymous option redraws its route',(await route())!==firstRoute);
  await capture(page,'01-blind-corridors.png');
  await click('confirm-corridor');await phase('reveal');
  check('answer reveal contains a comparison grade',await page.getByTestId('corridor-reveal').getByLabel(/规划评级 [SAB]/).isVisible());
  await capture(page,'02-corridor-reveal.png');
  await click('continue-reveal');await phase('opened');
  await jump('2004-12-28');
  await drag('会展中心','03-convention-centre-drag.png');
  await page.getByRole('button',{name:'暂停细看'}).click();
  const first=(await state()).tourIndex;
  await page.waitForTimeout(1250);
  check('paused first service retains its station',(await state()).tourIndex===first);
  await page.getByRole('button',{name:'下一站',exact:true}).click();
  check('manual station selection keeps four visible carriages and a stop card',await page.evaluate(()=>window.__SZ_JOURNEY.tour.cars===4)&&await page.getByTestId('tour-stop').isVisible());
  await page.getByRole('button',{name:'上一站',exact:true}).click();
  check('previous station steps back',(await state()).tourIndex===first);
  await page.getByRole('button',{name:'下一站',exact:true}).click();
  await page.getByRole('button',{name:'下一站',exact:true}).click();
  await page.waitForFunction(()=>!window.__SZ_MAP.isMoving());
  await page.evaluate(()=>{const st=window.__SZ_MAP.getCenter();window.__SZ_MAP.jumpTo({center:st,zoom:14.4,pitch:33});});
  await page.waitForFunction(()=>window.__SZ_LABELS.length);
  check('nearby same-name Old Street basemap text is absent',await page.evaluate(()=>!window.__SZ_LABELS.some(l=>l.text==='老街'&&!l.station)));
  await capture(page,'04-first-service-stops.png');
  await click('merge-rewrite');await phase('opened');
  check('confirming the rewrite immediately runs the first historical network',(await state()).rewritten===1&&(await state()).lines===2&&(await state()).carriages>0);
  await capture(page,'05-phase-whitepaper.png');await dismiss();
  await capture(page,'06-peak-platform-pressure.png');
  const slider=page.getByLabel('代表日发车间隔');
  await slider.fill('60');
  await page.getByLabel('行车组织',{exact:true}).selectOption('express');
  await page.getByTestId('peak-passed').waitFor({timeout:35000});
  check('the completed morning peak preserves a green result at every bottleneck',await page.evaluate(()=>window.__SZ_JOURNEY.service.queues.every(q=>q<600)));
  await capture(page,'07-peak-express-passed.png');
  await click('next-episode');
  check('rewrite remains in operation across chapters',(await state()).rewritten===1&&(await state()).carriages>0);
  await capture(page,'08-rewrite-next-chapter.png');
  await click('rewrite-toggle');check('one click returns to the historical operating plan',(await state()).historicalOnly&&(await state()).rewritten===0);
  await click('rewrite-toggle');
  await page.reload();await ready(page);
  await page.getByRole('button',{name:/继续上次/}).click();
  check('a fresh renderer restores the saved rewrite',(await state()).rewritten===1&&(await state()).date==='2007-06');
  await jump('2011-06-22');
  await page.getByRole('button',{name:'亲手试画走向'}).click();
  for(const [x,y] of [[364,435],[658,398],[1070,451]])await page.mouse.click(x,y);
  await click('confirm-corridor');await phase('reveal');
  check('mouse-drawn corridor reaches the rated reveal',await page.getByTestId('corridor-reveal').getByText(/你的方案 · 试画/).isVisible());
  await click('merge-rewrite');await phase('opened');
  check('a built hand-drawn corridor saves the authored stations',Object.values((await state()).overrides).some(edit=>edit.stations?.some(st=>st.id.startsWith('draw-'))));
  await click('next-episode');
  check('the drawn alignment also operates in a later chapter',(await state()).rewritten===2);
  await capture(page,'18-drawn-alignment-continuity.png');
  await jump('2016-10-28');
  await drag('车公庙','09-chegongmiao-drag.png');
  await click('merge-actual');await dismiss();
  await jump('2025-12-28');
  await drag('湖贝','10-hubei-drag.png');
  await capture(page,'11-hubei-built-site.png');
  await click('merge-actual');
  await jump('2025-12-28');
  await page.getByLabel('选择本幕分期').selectOption({label:'11号线二期华强南至红岭南段'});
  await drag('红岭南','12-hongling-south-drag.png');
  await jump('shenzhen-network-reconciliation-2026-10-01');
  check('cutoff has precisely seventeen operating route groups',(await state()).lines===17);
  await capture(page,'13-full-network-warm.png');
  await measure('2026 whole network');
  await page.getByLabel('切换日夜沙盘').click();
  check('Night Pulse changes the offline basemap',await page.evaluate(()=>window.__SZ_MAP.getPaintProperty('water','fill-color')==='#0b1d2b'));
  await capture(page,'14-full-network-night.png');
  await page.evaluate(()=>window.__SZ_MAP.jumpTo({center:[114.06,22.54],zoom:14,pitch:35,bearing:-15}));
  await page.waitForFunction(()=>window.__SZ_JOURNEY.render.drawnCars>0);
  await measure('2026 detailed four-car trains');
  await click('next-episode');await page.getByTestId('whitepaper').waitFor();await dismiss();
  await jump('sz-line15-build');await click('confirm-corridor');await click('continue-reveal');
  check('construction-phase plan never changes operating line count',(await state()).lines===16);
  await page.getByLabel('历史主线菜单').click();
  await page.getByRole('button',{name:/平行深圳 · 自由规划沙盒/}).click();
  await page.waitForFunction(()=>window.__SZ_JOURNEY.state().mode==='sandbox');
  await page.getByText('特区起步',{exact:true}).click();
  await page.waitForFunction(()=>window.__SZ_CAMPAIGN.state().game&&!window.__SZ_CAMPAIGN.state().menu);
  await click('new-line');
  check('parallel sandbox still opens and exposes the original build controls',(await page.locator('.build-bar').innerText()).includes('起点站'));
  await capture(page,'17-parallel-sandbox.png');
  report.errors.push(...await page.evaluate(()=>window.__mapErrors||[]));
 }finally{await app?.close();}
}

async function portable(){
 const archive=path.join(pack,'ShenzhenSubwayBuilder-v'+version+'-win-x64.zip');
 const manifest=path.join(target,'resources/app/package.json');
 check('portable app and ZIP match the release version',JSON.parse(fs.readFileSync(manifest,'utf8')).version===version&&fs.statSync(archive).size>0);
 const extracted=fs.mkdtempSync(path.join(root,'.cache','v21-extracted-'));
 const unzip=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',`
  $ErrorActionPreference='Stop'
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  [IO.Compression.ZipFile]::ExtractToDirectory($env:SZ_VERIFY_ARCHIVE,$env:SZ_VERIFY_EXTRACT)
 `],{env:{...process.env,SZ_VERIFY_ARCHIVE:archive,SZ_VERIFY_EXTRACT:extracted},encoding:'utf8'});
 check('ZIP extracts with both Chinese launcher names and bundled city data',unzip.status===0&&['开始游戏.cmd','开始之前.txt','ShenzhenSubwayBuilder/ShenzhenSubwayBuilder.exe','ShenzhenSubwayBuilder/resources/app/dist/data/history.json'].every(n=>fs.existsSync(path.join(extracted,n))));
 const portableApp=path.join(extracted,'ShenzhenSubwayBuilder');
 check('ZIP omits local save data and caches',['.runtime','saves'].every(n=>!fs.existsSync(path.join(portableApp,n))));
 check('packaged production assets match the verified build',['index.html',...fs.readdirSync(path.join(root,'dist/assets')).map(n=>'assets/'+n),'data/history.json'].every(n=>digest(path.join(root,'dist',n))===digest(path.join(target,'resources/app/dist',n))));
 for(const [i,entry] of ['ShenzhenSubwayBuilder.exe','开始游戏.cmd'].entries()){
  let browser,page,child;
  const port=9431+i,flag='--remote-debugging-port='+port,start=Date.now();
  try{
   const env={...process.env,SZ_USER_DATA:path.join(root,'docs/verification-profile/v21-portable-'+i+'-'+stamp)};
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
   await capture(page,i===0?'15-portable-exe.png':'16-portable-cmd.png');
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
