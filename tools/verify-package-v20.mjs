import {chromium} from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
const root=path.resolve('.'),target=path.join(root,'release-pack/ShenzhenSubwayBuilder'),out=path.join(root,'docs/screenshots/v2.0');
const digest=p=>createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const report={version:'2.0.0',checks:[],launches:[],errors:[],externalRequests:[],completed:false};
const check=(name,value)=>{assert.ok(value,name);report.checks.push(name);console.log('PASS',name);};
function files(dir){return fs.readdirSync(dir,{withFileTypes:true}).flatMap(d=>d.isDirectory()?files(path.join(dir,d.name)):[path.join(dir,d.name)]);}
check('portable manifest is v2.0.0',JSON.parse(fs.readFileSync(path.join(target,'resources/app/package.json'),'utf8')).version==='2.0.0');
check('all compiled assets match the verified final build',files(path.join(root,'dist/assets')).concat(path.join(root,'dist/index.html')).every(f=>digest(f)===digest(path.join(target,'resources/app',path.relative(root,f)))));
check('portable package contains no ffmpeg.exe or ffprobe.exe',!files(target).some(f=>/ff(mpeg|probe)\.exe$/i.test(f)));
for(const [i,entry] of ['ShenzhenSubwayBuilder.exe','开始游戏.cmd'].entries()){
 let browser,child,page;const started=Date.now(),port=9361+i;
 try{
  const env={...process.env,SZ_USER_DATA:path.join(root,'docs/verification-profile/launcher-v20-'+i+'-'+Date.now())};
  if(i===0)child=spawn(path.join(target,entry),['--remote-debugging-port='+port],{cwd:path.dirname(root),windowsHide:true,stdio:'ignore',env});
  else child=spawn('cmd.exe',['/d','/s','/c','""'+path.join(root,'release-pack',entry)+'" --remote-debugging-port='+port+'"'],{windowsVerbatimArguments:true,cwd:path.dirname(root),windowsHide:true,stdio:'ignore',env});
  child.on('error',e=>report.errors.push(String(e)));
  for(let n=0;n<65;n++){try{browser=await chromium.connectOverCDP('http://127.0.0.1:'+port,{timeout:400});break;}catch{await new Promise(r=>setTimeout(r,150));}}
  assert.ok(browser,'native launcher must open an Electron browser');const context=browser.contexts()[0];page=context.pages()[0]||await context.waitForEvent('page');const windowMs=Date.now()-started;
  page.on('pageerror',e=>report.errors.push(e.stack||e.message));page.on('request',r=>{if(/^https?:/.test(r.url()))report.externalRequests.push(r.url());});
  await page.waitForSelector('[data-testid=dual-menu]',{timeout:60000});const menuMs=Date.now()-started;
  check(entry+' directly opens both v2.0 game modes',await page.getByTestId('start-history').count()===1&&await page.getByTestId('start-sandbox').count()===1);
  check(entry+' starts in seconds',menuMs<10000);
  const cdp=await context.newCDPSession(page);await cdp.send('Network.enable');await cdp.send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});await page.reload();await page.waitForFunction(()=>window.__SZ_READY,{timeout:90000});
  await page.getByTestId('start-history').click();await page.waitForTimeout(1600);
  check(entry+' runs the offline warm history scene',await page.evaluate(()=>window.__SZ_JOURNEY.state().mode==='history'&&window.__SZ_MAP.getPaintProperty('water','fill-color')==='#b8d8e6'));
  check(entry+' uses the normal GPU swap chain',await page.evaluate(()=>window.__SZ_MAP.getCanvas().getContext('webgl2').getContextAttributes().preserveDrawingBuffer===false));
  check(entry+' defaults to high refresh mode',await page.evaluate(()=>window.desktop.renderSettings().then(s=>s.highRefresh)));
  await page.getByTestId('confirm-corridor').click();await page.waitForTimeout(900);await page.getByTestId('confirm-station').click();await page.waitForFunction(()=>window.__SZ_JOURNEY.state().phase==='opened');await page.getByTestId('next-episode').click();
  check(entry+' advances a real chapter in the packaged app',await page.evaluate(()=>window.__SZ_JOURNEY.state().episodes[window.__SZ_JOURNEY.state().index].date==='1998-05'));
  await page.waitForTimeout(1700);await page.setViewportSize({width:1600,height:980});await page.screenshot({path:path.join(out,i===0?'21-portable-exe-offline.png':'22-portable-cmd-offline.png')});
  if(i===0){
   // Force Chromium to restart through the real settings control; verify independent history restoration.
   await page.getByLabel('渲染设置',{exact:true}).click();await page.getByLabel('高刷模式（90FPS+）',{exact:true}).uncheck().catch(e=>{if(!/closed|destroyed|disconnected/i.test(e.message))throw e;});
   if(!page.isClosed())await page.waitForEvent('close',{timeout:15000});
   let reopened=false;
   for(let n=0;n<80;n++){try{const next=await chromium.connectOverCDP('http://127.0.0.1:'+port,{timeout:400}),candidate=next.contexts()[0]?.pages()[0];if(candidate&&!candidate.isClosed()){browser=next;page=candidate;reopened=true;break;}}catch{}await new Promise(r=>setTimeout(r,150));}
   assert.ok(reopened,'render-settings restart reopens a native window');await page.waitForFunction(()=>window.__SZ_READY&&window.__SZ_JOURNEY.state().mode==='history',{timeout:90000});
   check('high-refresh restart restores the selected historical chapter',await page.evaluate(async()=>!((await window.desktop.renderSettings()).highRefresh)&&window.__SZ_JOURNEY.state().episodes[window.__SZ_JOURNEY.state().index].date==='1998-05'));
   await page.screenshot({path:path.join(out,'23-portable-settings-resumed-history.png')});
  }
  report.launches.push({entry,windowMilliseconds:windowMs,playableMenuMilliseconds:menuMs});
 }finally{if(page&&!page.isClosed())await page.close().catch(()=>{});await browser?.close().catch(()=>{});child?.kill();}
}
check('both launch routes stay offline without renderer errors',report.errors.length===0&&report.externalRequests.length===0);
report.executableSHA256=digest(path.join(target,'ShenzhenSubwayBuilder.exe'));report.runtimeSHA256=digest(path.join(target,'ShenzhenSubwayBuilder.Runtime.exe'));report.completed=true;fs.writeFileSync(path.join(out,'package-verification.json'),JSON.stringify(report,null,2));
