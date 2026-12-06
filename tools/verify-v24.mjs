import {_electron as electron,chromium} from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';

const root=path.resolve('.'),out=path.join(root,'docs/screenshots/v2.4'),pack=path.join(root,'release-pack');
const version='2.4.0',stamp=Date.now(),target=path.join(pack,'ShenzhenSubwayBuilder');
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
  app=await electron.launch({args:['--no-sandbox',root],env:{...process.env,SZ_CAPTURE:'0',SZ_PROBE:'1',SZ_HIGH_REFRESH:'1',SZ_USER_DATA:path.join(root,'docs/verification-profile/v24-'+stamp)}});
  const page=await app.firstWindow();watch(page);
  await app.evaluate(({BrowserWindow})=>{const win=BrowserWindow.getAllWindows()[0];win.setContentSize(1600,980);win.show();win.focus();});
  await offline(page);await page.reload();await ready(page);
  await page.evaluate(()=>window.__SZ_MAP.on('error',e=>{window.__mapErrors??=[];window.__mapErrors.push(e.error?.message||String(e));}));
  report.display=await app.evaluate(({screen,BrowserWindow})=>{const display=screen.getDisplayMatching(BrowserWindow.getAllWindows()[0].getBounds());return {refreshHz:display.displayFrequency,scaleFactor:display.scaleFactor};});
  report.gpu=await app.evaluate(async({app})=>({features:app.getGPUFeatureStatus(),info:await app.getGPUInfo('basic')}));
  const click=id=>page.getByTestId(id).click();
  const phase=value=>page.waitForFunction(v=>window.__SZ_JOURNEY.state().phase===v,value);
  const settle=()=>page.waitForFunction(()=>!window.__SZ_MAP.isMoving());
  const activeLines=n=>page.waitForFunction(n=>window.__SZ_JOURNEY.network?.lines===n,n);
  const evaluate=fn=>page.evaluate(fn);
  const finalId='shenzhen-network-reconciliation-2026-10-01';
  const jump=async id=>{await page.evaluate(id=>{const api=window.__SZ_JOURNEY;api.jump(api.state().episodes.findIndex(e=>e.id===id||e.date===id));},id);await settle();};
  const measureArea=async name=>{
   const fraction=await evaluate(()=>{
    const selectors='.decision-stage,.whitepaper-card,.chapter-controls,.future-heading,.journey-tools,.journey-coordinate,.journey-footer > *,.commuter-card,.tour-stop,.journey-announcement,.journey-sketch-hint,.journey-sketch-estimate';
    const rects=[...document.querySelectorAll(selectors)].filter(el=>el.checkVisibility()).map(el=>{const r=el.getBoundingClientRect();return {x0:Math.max(0,r.left),x1:Math.min(innerWidth,r.right),y0:Math.max(0,r.top),y1:Math.min(innerHeight,r.bottom)};}).filter(r=>r.x1>r.x0&&r.y1>r.y0);
    const edges=[...new Set(rects.flatMap(r=>[r.x0,r.x1]))].sort((a,b)=>a-b);
    let area=0;
    for(let j=1;j<edges.length;j++){
     const a=edges[j-1],b=edges[j],vertical=rects.filter(r=>r.x0<b&&r.x1>a).sort((a,b)=>a.y0-b.y0);
     let end=0;
     for(const r of vertical){area+=(b-a)*Math.max(0,r.y1-Math.max(end,r.y0));end=Math.max(end,r.y1);}
    }
    return 1-area/(innerWidth*innerHeight);
   });
   (report.clearMap??={})[name]=fraction;console.log('AREA',name,fraction);
   if(fraction<.82)console.log(await evaluate(()=>[...document.querySelectorAll('.decision-stage,.whitepaper-card,.chapter-controls,.future-heading,.journey-tools,.journey-coordinate,.journey-footer > *,.commuter-card,.tour-stop,.journey-announcement')].map(el=>{const r=el.getBoundingClientRect();return [el.className,r.width,r.height];})));
   check(name+' leaves at least 82% map area',fraction>=.82);
  };
  const measure=async name=>{
   await page.bringToFront();await settle();await page.waitForTimeout(850);
   await evaluate(()=>{window.__SZ_PERF.reset();window.__SZ_JOURNEY.paintedFrames.length=0;});
   await page.waitForTimeout(5000);
   const batch=await evaluate(()=>{
    const totals=new Map(window.__SZ_PERF.frames.map(f=>[f.at,f.cpu]));
    return {frames:window.__SZ_JOURNEY.paintedFrames.map(f=>({at:f.at,cpu:totals.get(f.at)??f.cpu})),
     focused:document.hasFocus(),visible:!document.hidden,render:window.__SZ_JOURNEY.render,network:window.__SZ_JOURNEY.network};
   });
   const {frames,...observed}=batch;
   const sample={name,...observed,frames:frames.length,fps:+(1000*(frames.length-1)/(frames.at(-1).at-frames[0].at)).toFixed(1),p95CpuMs:+p95(frames.map(f=>f.cpu)).toFixed(2),p95IntervalMs:+p95(frames.slice(1).map((f,i)=>f.at-frames[i].at)).toFixed(2)};
   report.performance.push(sample);console.log('PERF',JSON.stringify(sample));
   check(name+' sustains 90 FPS with P95 frame work below 8 ms',sample.fps>=90&&sample.p95CpuMs<8&&sample.visible);
  };
  check('native Electron content is visible at 1600 × 980',await evaluate(()=>!document.hidden&&innerWidth===1600&&innerHeight===980));
  check('production map uses native WebGL compositing',await evaluate(()=>!window.__SZ_MAP.getCanvas().getContext('webgl2').getContextAttributes().preserveDrawingBuffer));
  check('all 78 events, 109 phases and 540 station areas load offline',await evaluate(()=>{const c=window.__SZ_JOURNEY.coverage;return c.events===78&&c.records===109&&c.stations===540;}));
  const original=spawnSync('git',['show','1f45fe8:public/data/history.json'],{maxBuffer:8*1024*1024});
  check('historical data is byte-for-byte identical to the v2.3 baseline',original.status===0&&createHash('sha256').update(original.stdout).digest('hex')===digest('public/data/history.json'));
  const selectActual=async()=>{
   for(let i=0;i<3;i++){
    await click('choose-'+i);await click('confirm-corridor');await phase('reveal');
    if(await page.locator('.grade').innerText()==='S'){await click('continue-reveal');return;}
    await evaluate(()=>window.__SZ_JOURNEY.state().set({phase:'corridor'}));
   }
   throw Error('Archived alignment is missing');
  };
  const prepareTour=async()=>{
   while(await page.getByTestId('blind-options').isVisible())await selectActual();
   while(await page.getByTestId('confirm-station').isVisible())await click('confirm-station');
   await phase('tour');
  };
  const merge=async()=>{await click(await page.getByTestId('merge-rewrite').isVisible()?'merge-rewrite':'merge-actual');await phase('opened');};

  await click('start-history');
  await jump('2016-06-28');
  const areas=await page.locator('.option-areas').allTextContents();
  check('three distinct Line 11 corridor summaries and era prompt',areas.length===3&&new Set(areas).size===3&&(await page.getByTestId('chapter-mission').innerText()).includes('T3'));
  check('three distinct paths are present on the real map',await evaluate(async()=>new Set((await window.__SZ_MAP.getSource('journey-options').getData()).features.map(f=>JSON.stringify(f.geometry.coordinates))).size===3));
  report.corridorAreas=areas;
  await measureArea('11号线三案');await capture(page,'01-line11-corridors.png');
  await prepareTour();await settle();
  check('commuter card shows street, metro and per-trip time',/市民通勤纪事[\s\S]*地面[\s\S]*地铁[\s\S]*每程/.test(await page.getByTestId('commuter-story').innerText()));
  check('commuter path and two endpoints render on the map',await evaluate(async()=>{const f=(await window.__SZ_MAP.getSource('journey-story').getData()).features;return f.length===3&&f[0].geometry.type==='LineString';}));
  await capture(page,'02-commuter-story.png');await measureArea('首班车巡礼');
  await merge();

  await jump('2011-06-28');await prepareTour();await merge();
  check('express relief records the earlier 6B engineering choice',await evaluate(()=>Object.values(window.__SZ_JOURNEY.state().overrides).some(o=>o.sites?.['caopu-buji']?.option===1)));
  await jump('2022-10-28');await prepareTour();await merge();await settle();
  await page.getByLabel('焦点线路').selectOption('14号线');
  const headway=page.getByLabel('代表日发车间隔');await headway.focus();await page.keyboard.press('Home');
  await page.getByLabel('行车组织').selectOption('express');
  await page.waitForFunction(()=>window.__SZ_JOURNEY.service?.elapsed>40&&window.__SZ_JOURNEY.dispatch.express>0);
  await page.getByLabel('暂停历史动画').click();
  check('opening rush shows a live period-specific wave and the 6B warning',(await page.getByTestId('era-wave').innerText()).includes('龙岗—坪山')&&(await page.getByTestId('formation-warning').innerText()).includes('6B'));
  check('Line 14 express diverts Line 3 riders in the strategy bar and map',(await page.getByTestId('cross-line-relief').innerText()).includes('14号线快车为3号线')&&await evaluate(async()=>(await window.__SZ_MAP.getSource('journey-relief').getData()).features.some(f=>f.properties.from==='14号线'&&f.properties.to==='3号线')));
  await measureArea('跨线协同高峰');await capture(page,'03-east-peak-relief.png');

  await jump(finalId);await activeLines(17);await measure('2026.10 全网 · 17 线');await click('next-episode');
  await page.getByTestId('whitepaper').waitFor();
  check('historical whitepaper fixes the cutoff at 17 operating groups',(await page.getByTestId('whitepaper').innerText()).includes('17 条运营线路'));
  await measureArea('全域收官白皮书');await capture(page,'04-cutoff-whitepaper.png');
  const cutoffSave=await evaluate(()=>localStorage.getItem('sz-journey-v2'));
  await click('whitepaper-enter-future');await activeLines(17);
  check('future mode inherits the unspent historical reserve and line 3 site choice',await evaluate(()=>{
   const s=window.__SZ_JOURNEY.state();
   return s.future.fund===s.fund&&Object.values(s.future.inherited).some(o=>o.sites?.['caopu-buji']?.option===1);
  }));
  const blueprint=page.getByLabel('五期与远景蓝图选建');
  await blueprint.selectOption('sz-line15-build:0');await settle();
  check('Line 15 blueprint previews a closed loop',await evaluate(async()=>{const f=(await window.__SZ_MAP.getSource('journey-options').getData()).features[0];return JSON.stringify(f.geometry.coordinates[0])===JSON.stringify(f.geometry.coordinates.at(-1));}));
  await click('future-commission');await activeLines(18);
  await blueprint.selectOption('sz-line17-phase1-build:0');await click('future-commission');await activeLines(19);
  await blueprint.selectOption('sz-line19-phase1-build:0');await click('future-commission');await activeLines(20);
  await settle();
  await click('future-free');
  await page.getByLabel('新线名称').fill('跨湾快线');
  await page.getByLabel('新线颜色').fill('#7d59b9');
  // Use projected native pixels and tap just beside archived interchanges.
  const points=await evaluate(()=>{
   const map=window.__SZ_MAP;
   const records=window.__SZ_JOURNEY.state().episodes.flatMap(e=>e.records);
   map.jumpTo({center:[113.959,22.549],zoom:12.55,pitch:28,bearing:-12});
   return ['后海','白石洲','西丽','长岭陂'].map(name=>{
    const st=records.flatMap(r=>r.stations).find(st=>st.name===name);
    const p=map.project([st.position[0]+.0004,st.position[1]]);
    return {x:p.x,y:p.y,name};
   });
  });
  await settle();
  for(const [i,point] of points.slice(0,3).entries()){
   await page.mouse.move(point.x,point.y);
   try{
    await page.waitForFunction(({name})=>{const s=window.__SZ_JOURNEY.sketch;return s&&!s.reason&&s.target===name&&s.buildings>0;},point,{timeout:3500});
   }catch(error){
    console.error('Future magnet position',point,await page.evaluate(({x,y})=>({sketch:window.__SZ_JOURNEY.sketch,rect:document.elementFromPoint(x,y)?.outerHTML.slice(0,130),camera:window.__SZ_MAP.getCenter(),stationUnderTest:window.__SZ_JOURNEY.state().futureDraft}),point));
    throw error;
   }
   await page.mouse.click(point.x,point.y);
   await page.waitForFunction(n=>window.__SZ_JOURNEY.state().futureDraft.stations.length===n,i+1,{timeout:3500});
  }
  const last=points.at(-1);
  await page.mouse.move(last.x,last.y);
  await page.waitForFunction(()=>window.__SZ_JOURNEY.sketch?.target==='长岭陂'&&window.__SZ_JOURNEY.sketch.buildings>0);
  check('real map clicks light the 750 m catchment and magnet-snap three stations',await evaluate(()=>window.__SZ_JOURNEY.state().futureDraft.stations.map(s=>s.name).join()===['后海','白石洲','西丽'].join()));
  await measureArea('未来自由落站');await capture(page,'05-future-flashlight.png');
  await click('future-commission');await activeLines(21);await settle();
  const futureSave=await evaluate(()=>localStorage.getItem('sz-future-v24'));
  check('four future lines and the selected custom color persist in their own save',JSON.parse(futureSave).lines.length===4&&JSON.parse(futureSave).lines.at(-1).color==='#7d59b9');
  console.log('Future rolling stock',await evaluate(()=>({network:window.__SZ_JOURNEY.network,render:window.__SZ_JOURNEY.render})));
  check('warm atlas renders real four-car trains across the expanded network',await evaluate(()=>{const a=window.__SZ_JOURNEY;return a.network.lines===21&&a.render.drawnCars===a.render.drawnTrains*4&&a.render.drawnTrains>45;}));
  check('the wide Atlas camera includes all 21 operating groups in the same frame',await evaluate(async()=>{
   const map=window.__SZ_MAP,features=(await map.getSource('journey-network').getData()).features;
   const visible=features.filter(f=>f.geometry.coordinates.some(p=>{const q=map.project(p);return q.x>5&&q.x<innerWidth-5&&q.y>85&&q.y<innerHeight-150;}));
   return new Set(visible.map(f=>f.properties.key)).size===21;
  }));
  await measureArea('2026+ 续建地图');await capture(page,'06-future-21-lines.png');await measure('Warm City Atlas · 21 线');
  await page.getByLabel('切换日夜沙盘').click();await settle();
  await capture(page,'06b-future-night-pulse.png');await measure('Night Pulse · 21 线');
  check('future construction leaves the historical save byte-identical',await evaluate(()=>localStorage.getItem('sz-journey-v2'))===cutoffSave);
  await click('back-to-history');await activeLines(17);
  check('returning to the cutoff restores 17 lines and leaves future save intact',await evaluate(()=>window.__SZ_JOURNEY.state().episodes[window.__SZ_JOURNEY.state().index].date==='2026-10-01')&&await evaluate(()=>localStorage.getItem('sz-future-v24'))===futureSave);
  await page.reload();await ready(page);
  await click('resume-future');await activeLines(21);
  check('main menu resumes the expanded network after a real reload',await page.getByTestId('future-stage').isVisible());
  report.errors.push(...await evaluate(()=>window.__mapErrors||[]));
 }finally{await app?.close();}
}
async function portable(){
 const archive=path.join(pack,'ShenzhenSubwayBuilder-v'+version+'-win-x64.zip');
 const manifest=path.join(target,'resources/app/package.json');
 check('portable app and ZIP match the release version',JSON.parse(fs.readFileSync(manifest,'utf8')).version===version&&fs.statSync(archive).size>0);
 const extracted=fs.mkdtempSync(path.join(root,'.cache','v24-extracted-'));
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
   const env={...process.env,SZ_USER_DATA:path.join(root,'docs/verification-profile/v24-portable-'+i+'-'+stamp)};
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
   await capture(page,i===0?'07-portable-exe.png':'08-portable-cmd.png');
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
