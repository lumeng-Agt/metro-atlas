import {chromium} from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
const root=path.resolve('.'),target=path.join(root,'release-pack/ShenzhenSubwayBuilder'),out=path.join(root,'docs/screenshots/v1.4');
const digest=p=>createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const report={version:'1.4.0',checks:[],launches:[],errors:[],externalRequests:[]};
const check=(n,v)=>{assert.ok(v,n);report.checks.push(n);console.log('PASS',n);};
check('portable manifest is v1.4.0',JSON.parse(fs.readFileSync(path.join(target,'resources/app/package.json'),'utf8')).version==='1.4.0');
check('packaged HTML and every compiled asset match the final build',digest('dist/index.html')===digest(path.join(target,'resources/app/dist/index.html'))&&fs.readdirSync('dist/assets').every(f=>digest(path.join(root,'dist/assets',f))===digest(path.join(target,'resources/app/dist/assets',f))));
function files(dir){return fs.readdirSync(dir,{withFileTypes:true}).flatMap(d=>d.isDirectory()?files(path.join(dir,d.name)):[path.join(dir,d.name)]);}
check('portable package contains no ffmpeg.exe or ffprobe.exe',!files(target).some(f=>/ff(mpeg|probe)\.exe$/i.test(f)));
for(const [i,entry] of ['ShenzhenSubwayBuilder.exe','开始游戏.cmd'].entries()){
 let browser,child,page;const started=Date.now(),port=9341+i;
 try{
 const env={...process.env,SZ_USER_DATA:path.join(root,'docs/verification-profile/launcher-v14-'+i+'-'+Date.now())};
 if(i===0)child=spawn(path.join(target,entry),['--remote-debugging-port='+port],{cwd:path.dirname(root),windowsHide:true,stdio:'ignore',env});
 else child=spawn('cmd.exe',['/d','/s','/c','""'+path.join(root,'release-pack',entry)+'" --remote-debugging-port='+port+'"'],{windowsVerbatimArguments:true,cwd:path.dirname(root),windowsHide:true,stdio:'ignore',env});
 child.on('error',e=>report.errors.push(String(e)));
 for(let n=0;n<60;n++){try{browser=await chromium.connectOverCDP('http://127.0.0.1:'+port,{timeout:400});break;}catch{await new Promise(r=>setTimeout(r,150));}}
 assert.ok(browser,'native launcher did not expose a running Electron browser');const context=browser.contexts()[0];page=context.pages()[0];if(!page)page=await context.waitForEvent('page');
 const windowMs=Date.now()-started;page.on('pageerror',e=>report.errors.push(e.message));page.on('request',r=>{if(/^https?:/.test(r.url()))report.externalRequests.push(r.url());});
 await page.waitForSelector('.era-menu',{timeout:60000});const menuMs=Date.now()-started;check(entry+' opens the playable era menu directly',await page.getByText('特区起步',{exact:true}).count()===1);
 const cdp=await context.newCDPSession(page);await cdp.send('Network.enable');await cdp.send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});await page.reload();await page.waitForFunction(()=>window.__SZ_READY,{timeout:90000});
 await page.getByText('特区起步',{exact:true}).click();await page.waitForTimeout(1000);await page.getByTestId('new-line').click();check(entry+' runs v1.4 build interaction offline',await page.locator('.build-bar').innerText().then(t=>t.includes('起点站')));
 check(entry+' uses the normal GPU swap chain',await page.evaluate(()=>window.__SZ_MAP.getCanvas().getContext('webgl2').getContextAttributes().preserveDrawingBuffer===false));
 await page.setViewportSize({width:1600,height:980});await page.screenshot({path:path.join(out,i===0?'22-portable-exe-launch.png':'23-portable-cmd-launch.png')});
 report.launches.push({entry,windowMilliseconds:windowMs,playableMenuMilliseconds:menuMs});
 if(i===0){
  await page.getByLabel('渲染设置',{exact:true}).click();
  await page.getByLabel('高刷模式（90FPS+）',{exact:true}).check().catch(e=>{if(!/closed|destroyed|disconnected/i.test(e.message))throw e;});
  if(!page.isClosed())await page.waitForEvent('close',{timeout:15000});
  for(let n=0;n<80;n++){try{const next=await chromium.connectOverCDP('http://127.0.0.1:'+port,{timeout:400}),candidate=next.contexts()[0]?.pages()[0];if(candidate&&!candidate.isClosed()){browser=next;page=candidate;break;}}catch{}await new Promise(r=>setTimeout(r,150));}
  assert.ok(page&&!page.isClosed(),'High refresh restart did not reopen a window');
  page.on('pageerror',e=>report.errors.push(e.message));page.on('request',r=>{if(/^https?:/.test(r.url()))report.externalRequests.push(r.url());});
  await page.waitForFunction(()=>window.__SZ_READY&&window.__SZ_CAMPAIGN.state().game&&!window.__SZ_CAMPAIGN.state().menu,{timeout:90000});
  check('high refresh toggle restarts and restores the saved city and draft',await page.evaluate(async()=>{const r=await window.desktop.renderSettings(),g=window.__SZ_CAMPAIGN.state();return r.highRefresh&&g.game.year===1998&&g.game.drafts.A.lines.length===1;}));
  await page.screenshot({path:path.join(out,'24-high-refresh-restored-city.png')});
 }

 }finally{if(page)await page.close().catch(()=>{});if(browser)await browser.close().catch(()=>{});child?.kill();}
}
check('both launch routes produce no renderer errors or external requests',report.errors.length===0&&report.externalRequests.length===0);report.executableSHA256=digest(path.join(target,'ShenzhenSubwayBuilder.exe'));report.runtimeSHA256=digest(path.join(target,'ShenzhenSubwayBuilder.Runtime.exe'));report.completed=true;fs.writeFileSync(path.join(out,'package-verification.json'),JSON.stringify(report,null,2));
