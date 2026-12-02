import {_electron as electron} from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
const root=path.resolve('.'),profile=path.join(root,'docs/verification-profile/package-'+Date.now());fs.mkdirSync(profile,{recursive:true});
const app=await electron.launch({executablePath:path.join(root,'release/ShenzhenSubwayBuilder/ShenzhenSubwayBuilder.exe'),args:['--no-sandbox'],env:{...process.env,SZ_CAPTURE:'1',SZ_USER_DATA:profile}});
try{
 const page=await app.firstWindow();await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setContentSize(1600,980));
 const errors=[],external=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});page.on('request',r=>{if(/^https?:/.test(r.url()))external.push(r.url());});
 const cdp=await page.context().newCDPSession(page);await cdp.send('Network.enable');await cdp.send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});await page.reload();await page.waitForFunction(()=>window.__SZ_READY,{timeout:45000});await page.waitForFunction(()=>window.__SZ_MAP.areTilesLoaded());await page.waitForTimeout(600);
 const packaged=await app.evaluate(({app})=>({packaged:app.isPackaged,version:app.getVersion(),appPath:app.getAppPath(),userData:app.getPath('userData')}));assert.ok(packaged.packaged);assert.equal(external.length,0);assert.deepEqual(errors,[]);
 await page.getByRole('button',{name:'史实档案',exact:true}).click();await page.getByLabel('史实年代',{exact:true}).fill('1992');await page.locator('.archive-card').first().click();assert.ok((await page.locator('.history-copy').first().textContent()).includes('1992'));
 const report={...packaged,offline:true,errors,externalRequests:external,history1992:true,viewport:[1600,980]};fs.writeFileSync('docs/packaged-smoke-report.json',JSON.stringify(report,null,2));console.log('PACKAGED OFFLINE PASS',report);
}finally{await app.close();}
