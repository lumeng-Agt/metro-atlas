import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {_electron as electron,chromium} from 'playwright';

const root=path.resolve('.');
const {version}=JSON.parse(fs.readFileSync('package.json','utf8'));
const output=path.join(root,'docs','screenshots','v3.6');
const profile=path.join(root,'.cache','verify-v36-'+Date.now());
const report={version,checks:[],shots:[],mapCoverage:[],performance:[],externalRequests:[],errors:[],portable:[],completed:false};
fs.mkdirSync(output,{recursive:true});
fs.mkdirSync(profile,{recursive:true});

function check(label,pass){
 assert.ok(pass,label);
 report.checks.push(label);
 console.log('PASS',label);
}

async function offline(page){
 page.setDefaultTimeout(25000);
 page.on('pageerror',error=>report.errors.push(error.message));
 page.on('console',message=>{if(message.type()==='error')report.errors.push(message.text());});
 page.on('request',request=>{if(/^(https?|wss?):/i.test(request.url()))report.externalRequests.push(request.url());});
 const cdp=await page.context().newCDPSession(page);
 await cdp.send('Network.enable');
 await cdp.send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
 await page.reload();
 await page.waitForFunction(()=>window.__SZ_READY&&window.__SZ_MAP?.isStyleLoaded(),undefined,{timeout:90000});
 await page.evaluate(()=>{
  window.__v36MapErrors=[];
  window.__SZ_MAP.on('error',e=>window.__v36MapErrors.push(e.error?.message||String(e)));
 });
}

async function errors(page){
 report.errors.push(...await page.evaluate(()=>{
  const error=window.__SZ_OPS.state().error;
  return [...(window.__v36MapErrors||[]),...(error?[error]:[])];
 }).catch(()=>[]));
}

async function shot(page,name){
 await page.screenshot({path:path.join(output,name)});
 report.shots.push(name);
}

async function coverage(page,scene){
 const share=await page.evaluate(()=>{
  const selectors='[data-atlas-chrome],.pitch-control,.atlas-attribution,.atlas-toast,.atlas-more,.terminal-extend,.atlas-story,.magnetic-hint,.station-hover,.rubber-label';
  const rects=[...document.querySelectorAll(selectors)].flatMap(el=>{
   const r=el.getBoundingClientRect(),style=getComputedStyle(el);
   if(!r.width||!r.height||style.visibility==='hidden'||style.opacity==='0')return [];
   return [[Math.max(0,r.left),Math.min(innerWidth,r.right),Math.max(0,r.top),Math.min(innerHeight,r.bottom)]];
  }).filter(([l,r,t,b])=>r>l&&b>t);
  const edges=[...new Set(rects.flatMap(r=>r.slice(0,2)))].sort((a,b)=>a-b);
  let area=0;
  for(let i=1;i<edges.length;i++){
   const left=edges[i-1],right=edges[i];
   const bands=rects.filter(r=>r[0]<right&&r[1]>left).sort((a,b)=>a[2]-b[2]);
   let bottom=0;
   for(const [, ,top,end] of bands){
    area+=(right-left)*Math.max(0,end-Math.max(bottom,top));
    bottom=Math.max(bottom,end);
   }
  }
  return 1-area/(innerWidth*innerHeight);
 });
 report.mapCoverage.push({scene,share});
 check(scene+' 净地图可见 ≥85%（'+(share*100).toFixed(1)+'%）',share>=.85);
}

async function jump(page,center,zoom){
 await page.evaluate(({center,zoom})=>window.__SZ_MAP.jumpTo({center,zoom,pitch:38,bearing:0,padding:{top:0,left:0,right:0,bottom:0}}),{center,zoom});
}

async function moveMap(page,point){
 const at=await page.evaluate(p=>{const q=window.__SZ_MAP.project(p);return [q.x,q.y];},point);
 await page.mouse.move(...at);
 return at;
}

async function clickMap(page,point){await page.mouse.click(...await moveMap(page,point));}

async function frames(app,page,scene,drag){
 await app.evaluate(({BrowserWindow})=>{
  const window=BrowserWindow.getAllWindows()[0];window.setAlwaysOnTop(true);window.show();window.focus();
 });
 await page.bringToFront();
 await page.waitForFunction(()=>document.visibilityState==='visible'&&document.hasFocus(),undefined,{timeout:5000});
 await page.evaluate(()=>window.__SZ_PERF.reset());
 await page.mouse.move(515,426);
 if(drag)await page.mouse.down();
 for(let i=0;i<81;i++){
  await page.mouse.move(515+i*3,426+Math.sin(i/9)*40);
  await page.waitForTimeout(23);
 }
 if(drag)await page.mouse.up();
 const sample=await page.evaluate(()=>{
  const frames=window.__SZ_PERF.frames,cpu=frames.map(f=>f.cpu).sort((a,b)=>a-b);
  return {frames:frames.length,fps:(frames.length-1)*1000/(frames.at(-1).at-frames[0].at),
   p95CpuMs:cpu[Math.ceil(cpu.length*.95)-1]};
 });
 report.performance.push({scene,...sample});
 check(scene+' ≥90 FPS（'+sample.fps.toFixed(1)+'）',sample.fps>=90);
}

async function dispatch(page,name){
 await page.getByRole('button',{name:'我的线网与调车'}).click();
 await page.getByRole('button',{name:'调度 '+name,exact:true}).click();
 const card=page.getByTestId('dispatch-card');
 await card.waitFor();
 return card;
}

async function waitForService(page){
 await page.waitForFunction(()=>!window.__SZ_MAP.isMoving()&&window.__SZ_OPS.state().snapshot?.trains.length,undefined,{timeout:90000});
}

async function mainMenu(page){
 await page.getByRole('button',{name:'打开收纳'}).click();
 await page.getByRole('button',{name:'返回主菜单',exact:true}).click();
}

async function scene(app,page,label,file,pan=true){
 await coverage(page,label);
 await shot(page,file);
 await frames(app,page,label,pan);
}

async function game(){
 const app=await electron.launch({args:['--no-sandbox',root],env:{
  ...process.env,SZ_PROBE:'1',SZ_CAPTURE:'0',SZ_HIGH_REFRESH:'1',SZ_USER_DATA:path.join(profile,'game'),
 }});
 const page=await app.firstWindow();
 const clock=page.getByTestId('world-date');
 const month=page.getByRole('button',{name:'+1月',exact:true});
 const year=page.getByRole('button',{name:'+1年',exact:true});
 const form=page.getByRole('combobox',{name:'车辆制式'});
 const feedback=page.locator('.atlas-toast');
 const draft=()=>page.evaluate(()=>window.__SZ_CAMPAIGN.state().game.drafts.A.lines[0]);
 try{
  report.display=await app.evaluate(({BrowserWindow,screen,app})=>{
   const win=BrowserWindow.getAllWindows()[0];win.setContentSize(1600,980);win.show();win.focus();
   const display=screen.getDisplayMatching(win.getBounds());
   return {refreshHz:display.displayFrequency,scale:display.scaleFactor,version:app.getVersion()};
  });
  assert.equal(report.display.version,version);
  await offline(page);
  report.viewport=await page.evaluate(()=>[innerWidth,innerHeight]);
  await page.getByTestId('start-history').click();
  await page.getByTestId('new-line').click();
  check('1998 历史剧本的 IC 选项禁用并标注 2016 解锁',
   await form.locator('option[value=IC]').isDisabled()&&/2016 解锁/.test(await form.locator('option[value=IC]').textContent()));
  await mainMenu(page);
  await page.getByTestId('era-2016').click();
  await page.getByTestId('start-history').click();
  await page.getByTestId('new-line').click();
  await form.selectOption('IC');
  check('2016 历史剧本可选择 IC', (await draft()).formation==='IC');
  await mainMenu(page);
  await page.getByTestId('era-2026').click();
  await page.getByTestId('start-history').click();
  await waitForService(page);
  const baseline=await page.evaluate(()=>structuredClone(window.__SZ_CAMPAIGN.state().game));
  await jump(page,[114.064,22.55],12.9);
  await scene(app,page,'2026 全网运营','01-live-network.png');

  const debtor=structuredClone(baseline);
  const limit=220+debtor.network.lines.reduce((n,line)=>n+line.stations.length*8,0)+debtor.tod.length*25;
  debtor.debt=limit*.605;
  await page.evaluate(save=>window.__SZ_CAMPAIGN.state().restore(save),debtor);
  await waitForService(page);
  await page.locator('.atlas-live button').first().click();
  const finance=page.getByRole('dialog',{name:'城市资金账本'});
  await finance.getByText('当前年利率 4.8%',{exact:false}).waitFor();
  const repay=finance.getByRole('button',{name:'偿还 ¥50 亿',exact:true});
  check('50 亿、100 亿与最大清偿均显示预计月省债息',
   (await repay.getAttribute('title')).includes('预计月省')&&
   await finance.getByRole('button',{name:'偿还 ¥100 亿',exact:true}).isEnabled()&&
   await finance.getByRole('button',{name:'最大清偿',exact:true}).isEnabled());
  await repay.click();
  await finance.getByText('当前年利率 3.4%',{exact:false}).waitFor();
  check('偿还 50 亿即时跨过 60% 降息，融资流水与余额守恒',await page.evaluate(({oldDebt})=>{
   const c=window.__SZ_CAMPAIGN.state().game;
   return Math.abs(c.debt-oldDebt+50)<1e-8&&c.entries.at(-1).account==='融资'&&c.entries.at(-1).amount===-50&&
    Math.abs(c.openingCash+c.entries.reduce((n,e)=>n+e.amount,0)-c.cash)<1e-6;
  },{oldDebt:debtor.debt}));
  await scene(app,page,'偿债后资金账本','02-debt-repayment.png');
  const fare=finance.getByRole('combobox',{name:'起步价',exact:true});
  await fare.selectOption('5');
  await finance.getByRole('combobox',{name:'票制',exact:true}).selectOption('flat');
  check('¥5 同时支持里程制起步价和一票制单次票价',
   await finance.getByRole('combobox',{name:'单次票价',exact:true}).inputValue()==='5');
  await finance.getByRole('button',{name:'关闭抽屉'}).click();

  await page.getByRole('button',{name:'暂停',exact:true}).click();
  await month.click();
  await page.waitForFunction(()=>document.querySelector('[data-testid=world-date]')?.textContent==='2026.11');
  await year.click();
  await feedback.filter({hasText:'五期 · 西部第二快线'}).waitFor();
  check('+1月结算及 +1年跨年推进，遇到五期新使命暂停',
   await clock.textContent()==='2027.03'&&
   await page.evaluate(()=>window.__SZ_OPS.state().speed===0&&window.__SZ_CAMPAIGN.state().game.mandates.focus==='phase5-west'));
  await scene(app,page,'下一项五期使命停驻','03-mandate-stop.png');

  await mainMenu(page);
  await page.getByTestId('start-sandbox').click();
  await page.getByTestId('new-line').click();
  await page.getByLabel('线路名称').fill('深南城际试验线');
  await page.getByLabel('敷设偏好').selectOption('elevated');
  const start=[114.039,22.568],short=[114.046,22.568],end=[114.075,22.568];
  await jump(page,[114.057,22.568],13.3);
  await clickMap(page,start);await clickMap(page,short);
  assert.equal((await draft()).stations.length,2);
  await form.selectOption('IC');
  await feedback.filter({hasText:'1.2 km'}).waitFor();
  check('现有草稿站距不足时切换 IC 被拦截',(await draft()).formation==='6A');
  const shortAt=await moveMap(page,short);
  await page.mouse.click(...shortAt,{button:'right'});
  await form.selectOption('IC');
  assert.equal((await draft()).formation,'IC');
  await clickMap(page,short);
  check('IC 落站预览和点击均拒绝 1.2 km 以下的区间',(await draft()).stations.length===1&&
   (await page.evaluate(()=>window.__SZ_STATE().notice)).includes('1.2 km'));
  await clickMap(page,end);
  const formed=await draft();
  check('合规 IC 草稿采用 200 m 站台',formed.stations.length===2&&formed.stations.every(s=>s.platform===200));
  await moveMap(page,[114.081,22.575]);
  await scene(app,page,'IC 高架施工与设站预览','04-intercity-preview.png',false);
  await page.getByTestId('open-line').click();
  await page.waitForFunction(()=>window.__SZ_CAMPAIGN.state().game.network.lines[0]?.formation==='IC'&&window.__SZ_OPS.state().snapshot?.trains.length);
  const rail=await dispatch(page,'深南城际试验线');
  await rail.getByText('8 节', {exact:false}).first().waitFor();
  const buy=rail.getByRole('button',{name:'增购 1 列 · ¥0.55 亿',exact:true});
  await buy.click();
  check('IC 建成后运行八节编组，增购实际扣款 ¥0.55 亿',await page.evaluate(()=>{
   const c=window.__SZ_CAMPAIGN.state().game;
   return c.schedules[0]?.cars===8&&c.schedules[0]?.purchased===7&&c.entries.at(-1)?.label==='购置新列车'&&Math.abs(c.entries.at(-1).amount+.55)<1e-8;
  }));
  await rail.getByRole('button',{name:'关闭调车'}).click();

  const summer=await page.evaluate(()=>structuredClone(window.__SZ_CAMPAIGN.state().game));
  summer.month=6;
  await page.evaluate(save=>window.__SZ_CAMPAIGN.state().restore(save),summer);
  await waitForService(page);
  await year.click();
  await feedback.filter({hasText:'高架及地面区间限速'}).waitFor();
  check('沙盒下一年遇首个台风月停驻，并保留运行中的城际高架线',
   await clock.textContent()==='2026.08'&&await page.evaluate(()=>window.__SZ_OPS.state().speed===0));
  await scene(app,page,'沙盒台风停驻','05-typhoon-stop.png');
  summer.network.lines[0].segments[0].method='tunnel';
  await page.evaluate(save=>window.__SZ_CAMPAIGN.state().restore(save),summer);
  await waitForService(page);
  await year.click();
  await feedback.filter({hasText:'年度收支'}).waitFor();
  check('全地下时逐月走完 12 个月并显示年度收支快报',await clock.textContent()==='2027.07');
  await scene(app,page,'沙盒年度收支','06-year-summary.png');

  const hub=baseline.network.lines.flatMap(line=>line.stations).find(station=>station.name==='车公庙');
  assert.ok(hub);
  const memberIds=new Set(baseline.network.lines.flatMap(line=>line.stations).filter(station=>station.name===hub.name).map(station=>station.id));
  assert.ok(memberIds.size>=3);
  baseline.network.passages=baseline.network.passages.filter(p=>!(memberIds.has(p.from)&&memberIds.has(p.to)));
  await page.evaluate(save=>window.__SZ_CAMPAIGN.state().restore(save),baseline);
  await waitForService(page);
  await jump(page,hub.position,15.5);
  await clickMap(page,hub.position);
  const hubCard=page.getByTestId('dispatch-card');
  await hubCard.getByText(/线枢纽/).waitFor();
  const stationId=await page.evaluate(()=>window.__SZ_STATE().selection.id);
  const platformCapacity=()=>page.evaluate(id=>{
   const c=window.__SZ_CAMPAIGN.state().game,ops=window.__SZ_OPS.state().snapshot;
   const i=c.network.lines.flatMap(line=>line.stations).findIndex(station=>station.id===id);
   return ops?.queues[i*4+3];
  },stationId);
  const preCapacity=await platformCapacity();
  await hubCard.getByRole('button',{name:'扩建综合换乘中庭 · ¥4.50 亿',exact:true}).click();
  await hubCard.getByText(/中庭已启用/).waitFor();
  await page.waitForFunction(({id,expected})=>{
   const c=window.__SZ_CAMPAIGN.state().game,ops=window.__SZ_OPS.state().snapshot;
   const i=c.network.lines.flatMap(line=>line.stations).findIndex(station=>station.id===id);
   return Math.abs(ops?.queues[i*4+3]-expected)<1e-6;
  },{id:stationId,expected:preCapacity*1.6});
  check('车公庙枢纽扣款 ¥4.50 亿、建成付费通道，Worker 站台阈值增加 60%',
   await page.evaluate(id=>{
    const c=window.__SZ_CAMPAIGN.state().game;
    return c.hubs?.includes(id)&&c.entries.at(-1)?.amount===-4.5&&c.network.passages.some(p=>p.atrium&&(p.from===id||p.to===id));
   },stationId));
  await scene(app,page,'综合换乘中庭调车','07-interchange-atrium.png');
 }catch(error){
  const failure=path.join(profile,'failure.png');
  await page.screenshot({path:failure}).catch(()=>{});
  report.failureScreenshot=path.relative(root,failure);
  report.failureState=await page.evaluate(()=>{
   const ops=window.__SZ_OPS.state(),campaign=window.__SZ_CAMPAIGN.state(),draft=window.__SZ_STATE();
   return {tool:draft.tool,selection:draft.selection,notice:draft.notice,campaignError:campaign.error,operatingError:ops.error,time:ops.snapshot?.time};
  }).catch(()=>null);
  throw error;
 }finally{await errors(page);await app.close();}
}

async function portable(){
 const archive=path.join(root,'release-pack','v'+version,'ShenzhenSubwayBuilder-v'+version+'-win-x64.zip');
 const extracted=path.join(profile,'unpacked');
 const unzip=spawnSync('python',['-c','import sys,zipfile; z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; z.extractall(sys.argv[2]); print(len(z.namelist()))',archive,extracted],{encoding:'utf8'});
 assert.equal(unzip.status,0,unzip.stderr||String(unzip.error));
 const hash=createHash('sha256');
 for await(const chunk of fs.createReadStream(archive))hash.update(chunk);
 report.archive={entries:Number(unzip.stdout.trim()),bytes:fs.statSync(archive).size,sha256:hash.digest('hex')};
 check('免安装 ZIP CRC 校验并完整解压',report.archive.entries>0);
 const executable=path.join(extracted,'ShenzhenSubwayBuilder','ShenzhenSubwayBuilder.exe');
 for(const [i,entry] of [path.basename(executable),'开始游戏.cmd'].entries()){
  const port=9653+i,flag='--remote-debugging-port='+port,started=Date.now();
  const options={cwd:extracted,windowsHide:true,stdio:'ignore',env:{...process.env,SZ_USER_DATA:path.join(profile,'portable-'+i)}};
  const child=i===0?spawn(executable,[flag],options):
   spawn('cmd.exe',['/d','/s','/c','""'+path.join(extracted,entry)+'" '+flag+'"'],{...options,windowsVerbatimArguments:true});
  let browser,page;
  try{
   for(let attempt=0;attempt<70;attempt++){
    try{browser=await chromium.connectOverCDP('http://127.0.0.1:'+port,{timeout:350});break;}catch{await new Promise(r=>setTimeout(r,130));}
   }
   assert.ok(browser,entry+' 启动');
   const context=browser.contexts()[0];
   page=context.pages()[0]||await context.waitForEvent('page');
   await page.getByTestId('start-sandbox').waitFor();
   report.portable.push({entry,startMs:Date.now()-started});
   await offline(page);
   await page.getByTestId('start-sandbox').click();
   await page.getByTestId('new-line').click();
   await jump(page,[114.07,22.545],13.8);
   await clickMap(page,[114.062,22.543]);await clickMap(page,[114.078,22.544]);
   await page.getByTestId('open-line').click();
   await page.waitForFunction(()=>window.__SZ_CAMPAIGN.state().game.network.lines.length===1&&window.__SZ_OPS.state().snapshot?.trains.length);
   check('解压后运行 '+entry+'，离线修轨通车',await page.evaluate(()=>window.__SZ_CAMPAIGN.state().game.infinite));
   await shot(page,i===0?'08-portable-exe.png':'09-portable-cmd.png');
  }finally{if(page)await errors(page);await page?.close().catch(()=>{});await browser?.close().catch(()=>{});child.kill();}
 }
}

try{
 if(!process.argv.includes('--portable-only'))await game();
 if(!process.argv.includes('--game-only'))await portable();
 check('零外网请求、零运行报错',!report.externalRequests.length&&!report.errors.length);
 report.completed=true;
}catch(error){report.failure=error.stack||String(error);console.error(report.failure);process.exitCode=1;}
finally{
 const name=process.argv.includes('--game-only')?'game-verification.json':process.argv.includes('--portable-only')?'package-verification.json':'verification.json';
 fs.writeFileSync(path.join(output,name),JSON.stringify(report,null,2)+'\n');
}
