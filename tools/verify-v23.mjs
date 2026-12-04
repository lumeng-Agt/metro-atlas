import {_electron as electron,chromium} from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';

const root=path.resolve('.'),out=path.join(root,'docs/screenshots/v2.3'),pack=path.join(root,'release-pack');
const version='2.3.0',stamp=Date.now(),target=path.join(pack,'ShenzhenSubwayBuilder');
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
  app=await electron.launch({args:['--no-sandbox',root],env:{...process.env,SZ_CAPTURE:'0',SZ_PROBE:'1',SZ_HIGH_REFRESH:'1',SZ_USER_DATA:path.join(root,'docs/verification-profile/v23-'+stamp)}});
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
  const jump=async id=>{await page.evaluate(id=>{const api=window.__SZ_JOURNEY;api.jump(api.state().episodes.findIndex(e=>e.id===id||e.date===id));},id);await settle();};
  const dismiss=async()=>{const b=page.getByLabel('关闭白皮书');if(await b.isVisible())await b.click();};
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
    const rects=['.decision-stage','.whitepaper-card','.chapter-controls','.journey-tools','.journey-coordinate','.journey-footer > *'].flatMap(selector=>[...document.querySelectorAll(selector)].map(el=>el.getBoundingClientRect()));
    return 1-rects.reduce((sum,r)=>sum+r.width*r.height,0)/(innerWidth*innerHeight);
   });
   (report.clearMap??={})[name]=fraction;check(name+' leaves at least 82% map area',fraction>=.82);
  };
  check('native Electron content is visible at 1600 × 980',await page.evaluate(()=>!document.hidden&&innerWidth===1600&&innerHeight===980));
  check('production map uses its native WebGL compositor',await page.evaluate(()=>!window.__SZ_MAP.getCanvas().getContext('webgl2').getContextAttributes().preserveDrawingBuffer));
  check('all 78 events, 109 phases and 540 station areas load offline',await page.evaluate(()=>{const c=window.__SZ_JOURNEY.coverage;return c.events===78&&c.records===109&&c.stations===540;}));
  const original=spawnSync('git',['show','b6c6ff9:public/data/history.json'],{maxBuffer:8*1024*1024});
  check('historical data is byte-for-byte identical to the v2.2 baseline',original.status===0&&createHash('sha256').update(original.stdout).digest('hex')===digest('public/data/history.json'));
  const inspect=expression=>page.evaluate(expression);
  const actual=async()=>{
   const opts=await page.getByTestId('blind-options').getByRole('button').all();
   for(let i=0;i<opts.length;i++){
    await click('choose-'+i);await click('confirm-corridor');await phase('reveal');
    if((await page.locator('.grade').innerText())==='S'){await click('continue-reveal');return;}
    // Undo only the uncommitted candidate, preserving earlier decisions in this chapter.
    await inspect(()=>window.__SZ_JOURNEY.state().set({phase:'corridor'}));
   }
   throw new Error('Archived alignment missing among blind alternatives');
  };
  const clearCorridors=async()=>{while(await page.getByTestId('blind-options').isVisible())await actual();};
  const merge=async()=>{await phase('tour');await click(await page.getByTestId('merge-rewrite').isVisible()?'merge-rewrite':'merge-actual');await phase('opened');};
  const dragStation=async(dx,dy)=>{
   const marker=await inspect(()=>window.__SZ_JOURNEY.stationMarker);
   await page.mouse.move(marker.x,marker.y);await page.mouse.down();await page.mouse.move(marker.x+dx,marker.y+dy,{steps:12});await page.mouse.up();
  };
  const goldLine=page.getByLabel('焦点线路'),pattern=page.getByLabel('行车组织'),headway=page.getByLabel('代表日发车间隔');
  const setHeadway=async()=>{await headway.focus();await page.keyboard.press('Home');};
  await click('start-history');

  await jump('2016-06-28');
  check('11号线 starts with three anonymous corridors',await page.getByTestId('blind-options').getByRole('button').count()===3);
  check('all three routes appear in the map source',await inspect(async()=>(await window.__SZ_MAP.getSource('journey-options').getData()).features.length===3));
  await measureArea('快线盲测');await capture(page,'01-line11-corridors.png');
  await actual();await phase('station');
  check('前海湾 replaces the duplicate 2016-06 车公庙 scene',(await page.locator('.decision-intro h2').innerText()).includes('前海湾'));
  await click('confirm-station');await merge();

  await jump('2020-08-18');
  const capsules=page.getByTestId('phase-capsules');
  check('6 / 10 progress strip starts with Line 6 and ends with peak dispatch',(await capsules.locator('[aria-current=step]').innerText()).includes('6号线')&&(await capsules.innerText()).includes('早高峰会战'));
  await actual();await settle();
  check('first decision advances to Line 10 and marks Line 6 complete',(await capsules.locator('[aria-current=step]').innerText()).includes('10号线')&&(await capsules.locator('.done').first().innerText()).includes('6号线'));
  await measureArea('同日多线胶囊');await capture(page,'02-lines6-10-progress.png');
  await actual();await phase('station');await click('confirm-station');
  await click('next-tour');check('the joint opening offers a first train on both lines',(await page.locator('.decision-intro p').innerText()).startsWith('10号线'));await merge();

  await jump('2011-06-22');await actual();await phase('station');await settle();
  check('深圳北站 presents the station concourse and plaza alternatives',(await page.getByTestId('engineering-options').innerText()).includes('高铁站房立体共构'));
  await capture(page,'05-shenzhen-north-concourse.png');await click('confirm-station');await merge();

  await jump('2011-06-28');
  await click('skip-same-day');await phase('station');await settle();
  check('老街 offers 215 m passage versus 18 m cross-platform',(await page.getByTestId('engineering-options').innerText()).match(/215.*18/s));
  await capture(page,'03-laojie-cross-platform.png');
  await page.getByRole('button',{name:/保留常规通道/}).click();await click('confirm-station');await settle();
  check('草埔—布吉 follows 老街 in the same chapter',(await page.locator('.decision-intro h2').innerText()).includes('草埔—布吉'));
  await capture(page,'04-caopu-buji-viaduct.png');await click('confirm-station');
  await merge();
  const comparison=page.getByTestId('whitepaper');await comparison.waitFor();
  const whitepaperText=await comparison.innerText();
  check('2011 comparison shows parallel and history scores with an actual Laojie decision',whitepaperText.includes('你的平行深圳')&&whitepaperText.includes('老街'));
  await measureArea('阶段白皮书');
  await capture(page,'10-whitepaper-parallel-vs-history.png');await dismiss();
  await settle();
  const laojie=await inspect(()=>window.__SZ_JOURNEY.dispatch.stations.find(st=>st.name==='老街'));
  await page.mouse.click(laojie.x,laojie.y);
  check('orange map circle selects 老街 and its long transfer',await page.getByRole('button',{name:'改造老街快换通道'}).isVisible());
  const funds=await inspect(()=>window.__SZ_JOURNEY.state().fund);
  await page.getByRole('button',{name:'改造老街快换通道'}).click();
  check('map-selected retrofit spends ¥1.8 亿 and removes the risk',!(await page.getByRole('button',{name:'改造老街快换通道'}).count())&&await inspect(()=>window.__SZ_JOURNEY.state().fund)===Math.round((funds-1.8)*10)/10);

  await jump('2023-12-27');await actual();await phase('station');await settle();
  check('大梅沙 has a draggable station and beach-flow diagram',await page.getByTestId('station-metrics').isVisible());
  const originalAnchor=await inspect(()=>window.__SZ_JOURNEY.state().anchor);
  await dragStation(-38,-36);
  check('direct map drag writes the 大梅沙 station coordinate',JSON.stringify(await inspect(()=>window.__SZ_JOURNEY.state().anchor))!==JSON.stringify(originalAnchor));
  await capture(page,'06-dameisha-beach-exits.png');await click('confirm-station');await merge();

  await jump('2022-10-28');await clearCorridors();await phase('station');await click('confirm-station');await merge();
  await settle();
  const linePoint=await page.evaluate(async key=>{
   const map=window.__SZ_MAP, features=(await map.getSource('journey-network').getData()).features;
   const route=features.find(f=>f.properties.key===key);
   const stops=window.__SZ_JOURNEY.dispatch.stations;
   for(const pos of route.geometry.coordinates){
    const p=map.project(pos);
    if(p.x<80||p.x>innerWidth-80||p.y<150||p.y>innerHeight-235||stops.some(st=>Math.hypot(p.x-st.x,p.y-st.y)<45))continue;
    const refs=map.queryRenderedFeatures([[p.x-8,p.y-8],[p.x+8,p.y+8]],{layers:['journey-network-line']});
    if(refs[0]?.properties.key===key)return {x:p.x,y:p.y};
   }
  },'14号线');
  check('14号线 has a selectable running segment away from the bottlenecks',Boolean(linePoint));
  await page.mouse.click(linePoint.x,linePoint.y);
  check('clicking the actual line activates its tactical controls',await goldLine.inputValue()==='14号线'&&await inspect(()=>window.__SZ_JOURNEY.state().dispatchLine)==='14号线');
  await pattern.selectOption('express');await setHeadway();
  await measureArea('地图分线调度');
  const lines=await goldLine.locator('option').evaluateAll(rows=>rows.map(o=>o.value));
  for(const line of lines.filter(l=>l!=='14号线')){
   await goldLine.selectOption(line);await pattern.selectOption(['11号线','14号线'].includes(line)?'express':'short');await setHeadway();
  }
  check('independent 11/14 express and 3 short-turn strategies coexist',await inspect(()=>{const t=window.__SZ_JOURNEY.state().tactics;return t['11号线'].mode==='express'&&t['14号线'].mode==='express'&&t['3号线'].mode==='short';}));
  await goldLine.selectOption('14号线');
  let elapsedWall=Date.now();
  await page.evaluate(()=>{const s=window.__SZ_JOURNEY.state();s.set({peakRun:s.peakRun+1});});
  await page.waitForFunction(()=>window.__SZ_JOURNEY.dispatch?.express>0&&window.__SZ_JOURNEY.dispatch?.arrivals>0);
  await capture(page,'07-map-dispatch-gold-express.png');
  await page.getByTestId('peak-passed').waitFor({timeout:8500});
  elapsedWall=Date.now()-elapsedWall;
  const completed=await inspect(()=>({elapsed:window.__SZ_JOURNEY.service.elapsed,queues:window.__SZ_JOURNEY.service.queues,arrivals:window.__SZ_JOURNEY.dispatch.arrivals,overtakes:window.__SZ_JOURNEY.dispatch.overtakes}));
  report.peak={...completed,wallMs:elapsedWall};
  check('real arrivals clear all orange rings and award the green stamp in 3.5 to 5 seconds',completed.queues.every(q=>q===0)&&completed.arrivals>0&&elapsedWall>=3450&&elapsedWall<=5100);
  await capture(page,'08-peak-cleared.png');
  await page.waitForFunction(()=>window.__SZ_JOURNEY.dispatch?.overtakes>0,undefined,{timeout:7000});
  report.peak.overtakes=await inspect(()=>window.__SZ_JOURNEY.dispatch.overtakes);
  check('gold express physically overtakes a local train in the same direction',report.peak.overtakes>0);
  await page.evaluate(()=>{
   const s=window.__SZ_JOURNEY.state(),station=s.episodes[s.index].records.find(r=>r.name.startsWith('14号线')).stations[1];
   window.__SZ_MAP.jumpTo({center:station.position,zoom:14.7,pitch:34,bearing:-12});
  });
  await page.waitForFunction(()=>window.__SZ_JOURNEY.dispatch?.express>0);
  await capture(page,'07b-express-cab.png');
  const beforeOrder=await inspect(()=>window.__SZ_JOURNEY.state().fund);
  await goldLine.selectOption('14号线');await click('buy-trains');
  check('fleet purchase only adds four trains to the map-selected line',await inspect(()=>{const s=window.__SZ_JOURNEY.state(),key=s.episodes[s.index].id+'|14号线';return s.fleetOrders[key]===4&&Object.keys(s.fleetOrders).length===1;})&&await inspect(()=>window.__SZ_JOURNEY.state().fund)===Math.round((beforeOrder-1.6)*10)/10);

  await jump('shenzhen-network-reconciliation-2026-10-01');
  check('2026 opens the whole 17-line operating network',await inspect(()=>window.__SZ_JOURNEY.network.lines===17));
  check('incomplete lines stay out of the active map',await inspect(async()=>!(await window.__SZ_MAP.getSource('journey-network').getData()).features.some(f=>/^(15|17|19|22|25|27|29|32)号线$/.test(f.properties.key))));
  await capture(page,'09-warm-city-atlas.png');await measure('2026 全网总览');
  await click('open-whitepaper');await comparison.waitFor();check('final whitepaper shows the inherited parallel network',(await comparison.innerText()).includes('2026.10'));
  check('population coverage is a bounded citywide percentage',await comparison.locator('tbody tr').first().locator('td').evaluateAll(cells=>cells.every(td=>parseFloat(td.textContent)>0&&parseFloat(td.textContent)<=100)));
  await capture(page,'14-final-whitepaper.png');await dismiss();
  await page.getByLabel('切换日夜沙盘').click();
  await page.evaluate(()=>window.__SZ_MAP.jumpTo({center:[114.063,22.546],zoom:14,pitch:35,bearing:-15}));
  await page.waitForFunction(()=>window.__SZ_JOURNEY.render.drawnCars>0);
  await capture(page,'11-night-pulse.png');await measure('Night Pulse 街区列车');

  await page.getByLabel('历史主线菜单').click();
  await page.getByRole('button',{name:/平行深圳 · 自由规划沙盒/}).click();
  await page.getByText('特区起步',{exact:true}).click();
  await page.waitForFunction(()=>window.__SZ_CAMPAIGN.state().game&&!window.__SZ_CAMPAIGN.state().menu);
  await click('new-line');
  check('平行深圳 retains the original offline route builder',(await page.locator('.build-bar').innerText()).includes('起点站'));
  report.errors.push(...await inspect(()=>window.__mapErrors||[]));
 }finally{await app?.close();}
}
async function portable(){
 const archive=path.join(pack,'ShenzhenSubwayBuilder-v'+version+'-win-x64.zip');
 const manifest=path.join(target,'resources/app/package.json');
 check('portable app and ZIP match the release version',JSON.parse(fs.readFileSync(manifest,'utf8')).version===version&&fs.statSync(archive).size>0);
 const extracted=fs.mkdtempSync(path.join(root,'.cache','v23-extracted-'));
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
   const env={...process.env,SZ_USER_DATA:path.join(root,'docs/verification-profile/v23-portable-'+i+'-'+stamp)};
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
 const crc=spawnSync('python',['-c','import sys,zipfile; z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; print(len(z.infolist()))',archive],{encoding:'utf8'});
 check('every ZIP file passes CRC validation',crc.status===0);
 report.archiveEntries=Number(crc.stdout.trim());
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
