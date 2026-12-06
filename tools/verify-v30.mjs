import {_electron as electron, chromium} from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawn,spawnSync} from 'node:child_process';
import os from 'node:os';

const root=path.resolve('.'),output=path.join(root,'docs/screenshots/v3.0');
const profile=path.join(root,'.cache','verify-v30-'+Date.now());
const history=JSON.parse(fs.readFileSync('public/data/history.json','utf8'));
const report={version:'3.0.0',viewport:[1600,980],host:os.cpus()[0].model,checks:[],errors:[],externalRequests:[],shots:[],performance:[],portable:[],completed:false};
fs.mkdirSync(output,{recursive:true});
const check=(label,pass)=>{assert.ok(pass,label);report.checks.push(label);console.log('PASS',label);};
const record=id=>history.records.find(r=>r.id===id);
function watch(page){
 page.on('pageerror',e=>{report.errors.push(e.message);console.error(e.message);});
 page.on('request',r=>{if(/^https?:\/\//.test(r.url()))report.externalRequests.push(r.url());});
}
async function offline(page){
 const cdp=await page.context().newCDPSession(page);
 await cdp.send('Network.enable');
 await cdp.send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
}
async function ready(page){await page.waitForFunction(()=>window.__SZ_READY&&window.__SZ_MAP?.isStyleLoaded(),undefined,{timeout:90000});}
async function settled(page){await page.waitForFunction(()=>!window.__SZ_MAP.isMoving(),undefined,{timeout:30000});}
async function shot(page,name){
 await page.screenshot({path:path.join(output,name)});
 report.shots.push(name);
}
async function project(page,point){
 return page.evaluate(p=>{const q=window.__SZ_MAP.project(p);return [q.x,q.y];},point);
}
async function mapClick(page,point){const [x,y]=await project(page,point);await page.mouse.click(x,y);}
async function moveTo(page,point){const [x,y]=await project(page,point);await page.mouse.move(x,y);}
async function jumpCamera(page,center,zoom){
 await page.evaluate(({center,zoom})=>window.__SZ_MAP.jumpTo({center,zoom,pitch:38,bearing:-12,padding:{top:0,right:0,bottom:0,left:0}}),{center,zoom});await settled(page);
}
async function start(page,year){
 await page.getByTestId('era-'+year).click();
 await page.getByTestId('start-history').click();
 await settled(page);
 await page.waitForFunction(()=>window.__SZ_OPS.state().snapshot!==null);
}

async function game(){
 const app=await electron.launch({args:['--no-sandbox',root],env:{...process.env,SZ_CAPTURE:'0',SZ_PROBE:'1',SZ_HIGH_REFRESH:'1',SZ_USER_DATA:profile}});
 try{
  const page=await app.firstWindow();page.setDefaultTimeout(25000);watch(page);
  await app.evaluate(({BrowserWindow})=>{const win=BrowserWindow.getAllWindows()[0];win.setContentSize(1600,980);win.show();win.focus();});
  await offline(page);await page.reload();await ready(page);
  await page.evaluate(()=>{window.__mapErrors=[];window.__SZ_MAP.on('error',e=>window.__mapErrors.push(e.error?.message||String(e)));});
  report.display=await app.evaluate(({screen,BrowserWindow})=>{const d=screen.getDisplayMatching(BrowserWindow.getAllWindows()[0].getBounds());return {refreshHz:d.displayFrequency,scaleFactor:d.scaleFactor};});
  report.gpu=await app.evaluate(async({app})=>({features:app.getGPUFeatureStatus(),info:await app.getGPUInfo('basic')}));
  check('六个历史断面和无限资金沙盒',await page.getByRole('group',{name:'选择历史断面'}).getByRole('button').count()===6&&await page.getByTestId('start-sandbox').isVisible());
  await shot(page,'01-warm-atlas-menu.png');
  await start(page,1998);
  check('1998 白纸开局与 38° 俯仰',await page.evaluate(()=>window.__SZ_CAMPAIGN.state().game.network.lines.length===0&&Math.abs(window.__SZ_MAP.getPitch()-38)<.1));
  check('无方案翻页界面',await page.locator('.decision-stage,.blind-options,.corridor-options').count()===0);
  await page.getByTestId('mandate-build').click();
  await jumpCamera(page,[114.083,22.535],13);
  await moveTo(page,[114.1004,22.519]);
  await page.getByRole('status').filter({hasText:'已超出深圳市域范围'}).waitFor();
  await mapClick(page,[114.1004,22.519]);
  check('香港方向禁止落站',await page.evaluate(()=>window.__SZ_STATE().blueprint.lines[0].stations.length===0));
  await shot(page,'02a-hong-kong-boundary.png');
  const first=record('sz-initial-cross-2004:0');
  const manual=['罗湖','老街','大剧院','科学馆','华强路','岗厦','会展中心','购物公园','香蜜湖','车公庙','竹子林','侨城东','华侨城','世界之窗'];
  for(const [i,name] of manual.entries()){
   console.log('落站',i+1,name); const point=first.stations.find(s=>s.name===name).position;
   if(i%4===0||name==='老街')await jumpCamera(page,point,12.9);
   await moveTo(page,point);
   if(name==='老街'){await page.getByTestId('station-story').filter({hasText:'东门'}).waitFor();await page.waitForTimeout(160);await shot(page,'02-build-flashlight-and-station-story.png');}
   await mapClick(page,point);
   await page.waitForFunction(n=>window.__SZ_STATE().blueprint.lines[0]?.stations.length===n,i+1,{timeout:12000}).catch(async e=>{throw Error(name+': '+await page.evaluate(()=>window.__SZ_STATE().notice),{cause:e});});
  }
  check('历史星标吸附并保留站名',await page.evaluate(()=>window.__SZ_STATE().blueprint.lines[0].stations.some(s=>s.name==='老街')));
  await jumpCamera(page,[114.069,22.542],13.15);
  await page.getByRole('button',{name:'4×',exact:true}).click();
  await page.getByTestId('open-line').click();
  await page.getByTestId('opening-report').waitFor({timeout:16000});
  await page.waitForFunction(()=>window.__SZ_OPS.state().snapshot?.trains.length>=32);
  await shot(page,'03-first-trains-and-opening-report.png');
  await page.getByRole('button',{name:'4×',exact:true}).click();
  await page.waitForFunction(()=>window.__SZ_CAMPAIGN.state().game.mandates.completed.first!==undefined,undefined,{timeout:25000});
  check('真实客流完成初期使命，并触发后续拨款',await page.evaluate(()=>window.__SZ_CAMPAIGN.state().game.entries.some(e=>e.label.includes('十字')&&e.amount>0)));
  await page.getByRole('button',{name:'暂停',exact:true}).click();
  const northSouth=record('sz-initial-cross-2004:1');
 await page.getByTestId('mandate-build').click();
 await jumpCamera(page,[114.060,22.540],13.5);
 for(const st of northSouth.stations)await mapClick(page,st.position);
 check('同一世界手工接通南北干线与会展中心付费换乘',await page.evaluate(()=>{const b=window.__SZ_STATE().blueprint;return b.lines[0].stations.length>=3&&b.passages.some(p=>p.kind==='transfer');}));
 await page.getByTestId('open-line').click();
 await page.waitForFunction(()=>window.__SZ_CAMPAIGN.state().game.network.lines.length===2);
 const before=await page.evaluate(()=>({line:window.__SZ_CAMPAIGN.state().game.network.lines[0].id,time:window.__SZ_OPS.state().snapshot.time}));
  const milestones=[[2011,'04a-2011-continuous.png'],[2016,'04b-2016-continuous.png'],[2022,'04c-2022-continuous.png'],[2026,null]];
  for(const [year,name] of milestones){
   for(let i=0;i<23&&Number((await page.getByTestId('world-date').textContent()).slice(0,4))<year;i++)await page.getByTestId('fast-forward').click();
   check('原局连续推进至 '+year,await page.evaluate(({year,before})=>{const state=window.__SZ_CAMPAIGN.state().game;return state.year===year&&state.network.lines[0].id===before.line&&window.__SZ_OPS.state().snapshot?.time>=before.time;},{year,before}));
   if(year<=2022){
    await page.getByRole('button',{name:'2×',exact:true}).click();
    await page.waitForFunction(()=>{
     const stats=window.__SZ_OPS.state().snapshot?.lines;
     return stats?.length>=2&&stats.filter(l=>l.trains>0).length>=2;
    });
    await jumpCamera(page,[114.06,22.546],12.9);
    if(name)await shot(page,name);
    await page.getByRole('button',{name:'暂停',exact:true}).click();
   }
  }
  for(let i=0;i<6&&!(await page.getByTestId('world-date').textContent()).startsWith('2026.10');i++)await page.getByTestId('fast-forward').click();
  check('2026 年同局下发五期使命',await page.getByTestId('mandate-card').filter({hasText:'前海环线'}).isVisible());
  await page.getByRole('button',{name:'打开收纳'}).click();
  await page.getByRole('button',{name:'返回主菜单'}).click();
  await start(page,2022);
  check('2022 真图多线接管',await page.evaluate(()=>window.__SZ_CAMPAIGN.state().game.network.lines.length===16));
  const eastern=record('shenzhen-network-milestone-2022-10-28:0');
  const hub=eastern.stations.find(s=>s.name==='岗厦北').position;
  await jumpCamera(page,hub,14.1);
  await mapClick(page,hub);
  const dispatch=page.getByTestId('dispatch-card');
  await dispatch.waitFor();

  await dispatch.getByRole('button',{name:/增购 1 列/}).click();
  await dispatch.getByLabel('运行方式').selectOption('express');
  await page.waitForFunction(()=>window.__SZ_OPS.state().schedules.some(s=>s.express&&s.purchased===7));
  await dispatch.getByRole('button',{name:/投资本站 TOD/}).click();
  check('地图点站购车、配线升级、快车运行、TOD',await page.evaluate(()=>window.__SZ_CAMPAIGN.state().game.tod.length===1));
  await page.getByRole('button',{name:'4×',exact:true}).click();
  await page.waitForFunction(()=>{const a=window.__SZ_OPS.state().snapshot?.trains||[];return Array.from(a).some((v,i)=>i%8===7&&v===1);},undefined,{timeout:30000});
  await shot(page,'04d-map-dispatch-and-express.png');
  await dispatch.getByRole('button',{name:'关闭调车'}).click().catch(()=>{});
  await page.getByRole('button',{name:'1×',exact:true}).click();
  await jumpCamera(page,[114.065,22.553],12.8);
  await page.getByTestId('new-line').click();
  await page.getByLabel('车辆制式').selectOption('8A');
  await page.getByLabel('敷设偏好').selectOption('elevated');
  await mapClick(page,[114.053,22.551]);
  await page.waitForFunction(()=>window.__SZ_STATE().blueprint.lines.some(l=>l.stations.length===1));
  await page.waitForTimeout(650);
  await page.evaluate(()=>window.__SZ_PERF.reset());
  for(let i=0;i<70;i++){await page.mouse.move(630+i*3,455+Math.sin(i/8)*80);await page.waitForTimeout(23);}
  const perf=await page.evaluate(()=>{
   const rows=window.__SZ_PERF.frames,s=[...rows.map(v=>v.cpu)].sort((a,b)=>a-b);
   const area=[...document.querySelectorAll('[data-atlas-chrome]')].reduce((sum,e)=>{const r=e.getBoundingClientRect();return sum+r.width*r.height;},0);
   return {fps:(rows.length-1)/(rows.at(-1).at-rows[0].at)*1000,p95:s[Math.ceil(s.length*.95)-1],map:1-area/(innerWidth*innerHeight),samples:rows.length,inner:[innerWidth,innerHeight]};
  });
  report.performance.push(perf);
  console.log('性能',JSON.stringify(perf));
  check('核心界面地图占比至少 82%',perf.map>=.82);
  await shot(page,'05a-multiline-elevated-construction.png');
  await page.getByRole('button',{name:'取消建线'}).click();
  await page.getByTestId('theme').click();
  await jumpCamera(page,[114.05,22.574],12.25);
  await shot(page,'05b-night-pulse.png');
  await page.getByRole('button',{name:'打开收纳'}).click();
  await page.getByRole('button',{name:'阶段对比白皮书'}).click();
  await page.getByRole('dialog',{name:'阶段对比白皮书'}).waitFor();
  await shot(page,'06-stage-whitepaper.png');
  report.errors.push(...await page.evaluate(()=>window.__mapErrors));
  check('帧率 90+ 且 P95 帧内工作小于 8ms',perf.fps>=90&&perf.p95<8);
 }finally{await app.close();}
}

async function portable(){
 const archive=path.join(root,'release-pack','ShenzhenSubwayBuilder-v3.0.0-win-x64.zip');
 const extracted=path.join(profile,'unpacked');
 const extract=spawnSync('python',['-c','import sys,zipfile; z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; print(len(z.infolist())); z.extractall(sys.argv[2])',archive,extracted],{encoding:'utf8'});
 check('ZIP 全文件 CRC 与解压',extract.status===0);
 report.archiveEntries=Number(extract.stdout.trim());
 report.archiveSHA256=createHash('sha256').update(fs.readFileSync(archive)).digest('hex');
 const pack=path.join(extracted,'ShenzhenSubwayBuilder');
 for(const [i,entry] of ['ShenzhenSubwayBuilder.exe','开始游戏.cmd'].entries()){
  const port=9541+i,flag='--remote-debugging-port='+port,started=Date.now();
  const options={cwd:root,windowsHide:true,stdio:'ignore',env:{...process.env,SZ_USER_DATA:path.join(profile,'launcher-'+i)}};
  const child=i===0?spawn(path.join(pack,entry),[flag],options)
    :spawn('cmd.exe',['/d','/s','/c','""'+path.join(extracted,entry)+'" '+flag+'"'],{...options,windowsVerbatimArguments:true});
  let browser,page;
  try{
   for(let attempt=0;attempt<65;attempt++){
    try{browser=await chromium.connectOverCDP('http://127.0.0.1:'+port,{timeout:350});break;}catch{await new Promise(r=>setTimeout(r,130));}
   }
   assert.ok(browser,entry+' 启动窗口');
   const context=browser.contexts()[0];
   page=context.pages()[0]||await context.waitForEvent('page');watch(page);
   await page.getByTestId('start-history').waitFor({timeout:30000});
   const startMs=Date.now()-started;
   check(entry+' 10 秒内进入菜单',startMs<10000);
   await offline(page);await page.reload();await ready(page);
   await page.getByTestId('start-sandbox').click();
   await settled(page);
   await page.getByTestId('new-line').click();
   const a=[114.062,22.543],b=[114.078,22.544];
   await jumpCamera(page,[114.071,22.543],13.8);
   await mapClick(page,a);await mapClick(page,b);
   console.log('点击通车'); await page.getByTestId('open-line').click();
   await page.waitForFunction(()=>window.__SZ_CAMPAIGN.state().game.network.lines.length===1,undefined,{timeout:10000});
   check(entry+' 离线手铺通车',await page.evaluate(()=>window.__SZ_CAMPAIGN.state().game.infinite));
   await shot(page,'07-portable-'+(i===0?'exe':'cmd')+'.png');
   report.portable.push({entry,startMs});
  }finally{if(page&&!page.isClosed())await page.close().catch(()=>{});await browser?.close().catch(()=>{});child.kill();}
 }
}

try{
 if(!process.argv.includes('--portable-only'))await game();
 if(!process.argv.includes('--game-only'))await portable();
 check('没有外网请求和运行错误',!report.errors.length&&!report.externalRequests.length);
 report.completed=true;
}catch(e){report.failure=e.stack||String(e);console.error(report.failure);process.exitCode=1;}
finally{
 const name=process.argv.includes('--game-only')?'game-verification.json':process.argv.includes('--portable-only')?'package-verification.json':'verification.json';
 fs.writeFileSync(path.join(output,name),JSON.stringify(report,null,2)+'\n');
}
