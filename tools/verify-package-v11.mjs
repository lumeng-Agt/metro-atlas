import {_electron as electron} from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
const root=path.resolve('.'),target=path.join(root,'release-pack/ShenzhenSubwayBuilder'),report={checks:[],errors:[],externalRequests:[]};
const check=(name,value)=>{assert.ok(value,name);report.checks.push(name);console.log('PASS',name);};
const digest=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const files=dir=>fs.readdirSync(dir,{withFileTypes:true}).flatMap(d=>d.isDirectory()?files(path.join(dir,d.name)):[path.join(dir,d.name)]);
let app;
try{
 check('portable package is v1.1.0',JSON.parse(fs.readFileSync(path.join(target,'resources/app/package.json'),'utf8')).version==='1.1.0');
 check('packaged HTML exactly matches final build',digest(path.join(root,'dist/index.html'))===digest(path.join(target,'resources/app/dist/index.html')));
 check('packaged renderer assets exactly match final build',fs.readdirSync('dist/assets').every(f=>digest(path.join(root,'dist/assets',f))===digest(path.join(target,'resources/app/dist/assets',f))));
 check('no ffmpeg.exe or ffprobe.exe bundled',!files(target).some(f=>/ff(mpeg|probe)\.exe$/i.test(f)));
 const cmd=fs.readFileSync('release-pack/开始游戏.cmd','utf8'),preview=fs.readFileSync('启动预览.cmd','utf8');
 check('UTF-8 launcher changes to its directory and supplies sandbox switch',cmd.includes('chcp 65001 >nul')&&cmd.includes('cd /d "%~dp0"')&&cmd.includes('--no-sandbox'));
 check('root preview prioritises latest release-pack',preview.includes('release-pack\\ShenzhenSubwayBuilder\\ShenzhenSubwayBuilder.exe')&&!preview.includes('release\\'));
 app=await electron.launch({executablePath:path.join(target,'ShenzhenSubwayBuilder.Runtime.exe'),args:['--no-sandbox'],env:{...process.env,SZ_USER_DATA:path.join(root,'docs/verification-profile/packaged-v11-'+Date.now())}});
 const page=await app.firstWindow();page.on('pageerror',e=>report.errors.push(e.message));page.on('request',r=>{if(/^https?:/.test(r.url()))report.externalRequests.push(r.url());});await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setContentSize(1600,980));await page.waitForFunction(()=>window.__SZ_READY,{timeout:90000});
 check('actual portable resources load via local metro protocol',page.url().startsWith('metro://app/')&&await app.evaluate(({app})=>app.getAppPath().includes('release-pack')&&app.commandLine.hasSwitch('no-sandbox')));
 await page.getByText('特区起步',{exact:true}).click();await page.getByText('收到，开始规划 →',{exact:true}).click();await page.waitForTimeout(1000);await page.mouse.click(820,740);await page.evaluate(()=>window.__SZ_MAP.jumpTo({pitch:59}));await page.keyboard.down('r');await page.waitForTimeout(220);await page.keyboard.up('r');
 check('packaged R tilt reaches 60 degrees and updates isolated slider',await page.getByRole('slider',{name:'地图俯仰'}).inputValue()==='60'&&await page.evaluate(()=>window.__SZ_MAP.getPitch()===60));
 const zoom=await page.evaluate(()=>window.__SZ_MAP.getZoom());await page.keyboard.down('x');await page.waitForTimeout(180);await page.keyboard.up('x');check('packaged X zoom remains available',await page.evaluate(()=>window.__SZ_MAP.getZoom())<zoom);
 await page.evaluate(()=>window.__SZ_MAP.jumpTo({center:[114.087,22.542],zoom:12.6,pitch:48,bearing:-18,padding:{left:200,right:250,top:50,bottom:0}}));await page.waitForTimeout(700);await page.screenshot({path:'docs/screenshots/v1.1/01-1998-living-city.png'});
 check('portable runtime has zero external requests and runtime errors',!report.externalRequests.length&&!report.errors.length);report.executableSHA256=digest(path.join(target,'ShenzhenSubwayBuilder.exe'));report.runtimeSHA256=digest(path.join(target,'ShenzhenSubwayBuilder.Runtime.exe'));report.completed=true;
}finally{fs.writeFileSync('docs/screenshots/v1.1/package-verification.json',JSON.stringify(report,null,2));await app?.close();}
