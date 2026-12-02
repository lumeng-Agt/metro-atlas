import {_electron as electron,chromium} from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawn} from 'node:child_process';
import assert from 'node:assert/strict';
const root=path.resolve('.'),target=path.join(root,'release-pack/ShenzhenSubwayBuilder'),out=path.join(root,'docs/screenshots/v1.2'),report={version:'1.2.0',viewport:[1600,980],checks:[],errors:[],externalRequests:[]};
const check=(name,condition)=>{assert.ok(condition,name);report.checks.push(name);console.log('PASS',name);};
const digest=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const files=dir=>fs.readdirSync(dir,{withFileTypes:true}).flatMap(d=>d.isDirectory()?files(path.join(dir,d.name)):[path.join(dir,d.name)]);
let app;
async function entry(mode,port){
 const started=Date.now(),env={...process.env,SZ_CAPTURE:'1',SZ_USER_DATA:path.join(root,'docs/verification-profile/entry12-'+mode+'-'+Date.now())};
 const child=mode==='native'?spawn(path.join(target,'ShenzhenSubwayBuilder.exe'),['--remote-debugging-port='+port],{env,windowsHide:true}):spawn('cmd.exe',['/d','/c',path.join(root,'release-pack/开始游戏.cmd'),'--remote-debugging-port='+port],{env,windowsHide:true});
 let browser;
 try{
  for(let i=0;i<80;i++){try{browser=await chromium.connectOverCDP('http://127.0.0.1:'+port,{timeout:500});break;}catch{await new Promise(r=>setTimeout(r,200));}}
  assert.ok(browser,mode+' entry started');const page=browser.contexts()[0].pages()[0];await page.waitForFunction(()=>window.__SZ_READY,{timeout:60000});check(mode+' entry reaches fully local map with no manual sandbox flag',page.url().startsWith('metro://app/'));report[mode+'ReadyMs']=Date.now()-started;await page.evaluate(()=>window.close());await browser.close();browser=null;
 }finally{await browser?.close();if(child.exitCode===null)child.kill();}
}
try{
 check('portable manifest is version 1.2.0',JSON.parse(fs.readFileSync(path.join(target,'resources/app/package.json'),'utf8')).version==='1.2.0');
 check('packaged HTML and every renderer/worker asset exactly match final build',digest('dist/index.html')===digest(path.join(target,'resources/app/dist/index.html'))&&fs.readdirSync('dist/assets').every(f=>digest(path.join(root,'dist/assets',f))===digest(path.join(target,'resources/app/dist/assets',f))));
 check('no ffmpeg.exe or ffprobe.exe are bundled',!files(target).some(f=>/ff(mpeg|probe)\.exe$/i.test(f)));
 const cmd=fs.readFileSync('release-pack/开始游戏.cmd','utf8');check('UTF-8 CMD entry launches native exe from its own directory',cmd.includes('chcp 65001 >nul')&&cmd.includes('cd /d "%~dp0"')&&cmd.includes('ShenzhenSubwayBuilder.exe'));
 app=await electron.launch({executablePath:path.join(target,'ShenzhenSubwayBuilder.Runtime.exe'),args:['--no-sandbox'],env:{...process.env,SZ_CAPTURE:'1',SZ_USER_DATA:path.join(root,'docs/verification-profile/package-v12-'+Date.now())}});
 const page=await app.firstWindow();await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setContentSize(1600,980));page.on('pageerror',e=>report.errors.push(e.message));page.on('request',r=>{if(/^https?:/.test(r.url()))report.externalRequests.push(r.url());});
 const cdp=await page.context().newCDPSession(page);await cdp.send('Network.enable');await cdp.send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});await page.reload();await page.waitForFunction(()=>window.__SZ_READY,{timeout:90000});
 check('portable app reports packaged v1.2.0 and no-sandbox',await app.evaluate(({app})=>app.isPackaged&&app.getVersion()==='1.2.0'&&app.commandLine.hasSwitch('no-sandbox')));
 await page.getByText('特区起步',{exact:true}).click();await page.waitForTimeout(1000);check('packaged unified HUD and first guide render',await page.locator('.world-clock').count()===1&&await page.locator('.guide-step-1').count()===1);
 await page.screenshot({path:path.join(out,'12-portable-build-live-world.png')});await page.keyboard.press('x');check('packaged X shortcut toggles underground X-Ray',await page.getByRole('button',{name:'地下 X-Ray',exact:true}).getAttribute('class').then(v=>v.includes('active')));
 await page.getByRole('button',{name:'存档中心',exact:true}).click();const before=await page.evaluate(()=>window.__SZ_MAP.getCenter().toArray());await page.getByRole('textbox',{name:'存档名称'}).fill('wasdqe');await page.keyboard.down('w');await page.waitForTimeout(250);await page.keyboard.up('w');check('text editing never triggers camera movement',JSON.stringify(before)===JSON.stringify(await page.evaluate(()=>window.__SZ_MAP.getCenter().toArray())));
 check('portable app has zero remote requests and renderer errors',!report.externalRequests.length&&!report.errors.length);await app.close();app=null;
 await entry('native',9237);
 await entry('cmd',9238);
 report.executableSHA256=digest(path.join(target,'ShenzhenSubwayBuilder.exe'));report.runtimeSHA256=digest(path.join(target,'ShenzhenSubwayBuilder.Runtime.exe'));report.completed=true;
}finally{fs.writeFileSync(path.join(out,'package-verification.json'),JSON.stringify(report,null,2));await app?.close();}
