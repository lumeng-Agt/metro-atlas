import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {_electron as electron,chromium} from 'playwright';

const root=path.resolve('.');
const {version}=JSON.parse(fs.readFileSync('package.json','utf8'));
const history=JSON.parse(fs.readFileSync('public/data/history.json','utf8'));
const output=path.join(root,'docs','screenshots','v3.5');
const profile=path.join(root,'.cache','verify-v35-'+Date.now());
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
  window.__v35MapErrors=[];
  window.__SZ_MAP.on('error',e=>window.__v35MapErrors.push(e.error?.message||String(e)));
 });
}

async function errors(page){
 report.errors.push(...await page.evaluate(()=>{
  const error=window.__SZ_OPS.state().error;
  return [...(window.__v35MapErrors||[]),...(error?[error]:[])];
 }).catch(()=>[]));
}

async function shot(page,name){
 await page.screenshot({path:path.join(output,name)});
 report.shots.push(name);
}

async function coverage(page,scene){
 const share=await page.evaluate(()=>{
  const selectors='[data-atlas-chrome],.pitch-control,.atlas-attribution,.atlas-toast,.atlas-more,.terminal-extend,.atlas-story,.magnetic-hint';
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

async function game(){
 const app=await electron.launch({args:['--no-sandbox',root],env:{
  ...process.env,SZ_PROBE:'1',SZ_CAPTURE:'0',SZ_HIGH_REFRESH:'1',SZ_USER_DATA:path.join(profile,'game'),
 }});
 const page=await app.firstWindow();
 try{
  report.display=await app.evaluate(({BrowserWindow,screen,app})=>{
   const win=BrowserWindow.getAllWindows()[0];win.setContentSize(1600,980);win.show();win.focus();
   const display=screen.getDisplayMatching(win.getBounds());
   return {refreshHz:display.displayFrequency,scale:display.scaleFactor,version:app.getVersion()};
  });
  assert.equal(report.display.version,version);
  await offline(page);
  report.viewport=await page.evaluate(()=>[innerWidth,innerHeight]);
  await page.getByTestId('era-2026').click();
  await page.getByTestId('start-history').click();
  await waitForService(page);
  await coverage(page,'2026 全网运营');
  await jump(page,[114.064,22.55],12.9);
  await frames(app,page,'2026 全网运营地图平移',true);

  await page.getByTestId('new-line').click();
  const name=page.getByLabel('线路名称'),method=page.getByLabel('敷设偏好');
  const branches=page.getByRole('group',{name:'走线方案',exact:true});
  const branchA=branches.getByRole('button',{name:'方案 A',exact:true});
  const branchB=branches.getByRole('button',{name:'方案 B',exact:true});
  const copy=page.getByRole('button',{name:'复制 A 为 B',exact:true});
  await name.fill('方案甲线');await method.selectOption('tunnel');
  await jump(page,[114.065,22.568],13.2);
  await clickMap(page,[114.039,22.568]);await clickMap(page,[114.057,22.568]);
  await method.selectOption('elevated');
  await clickMap(page,[114.075,22.568]);
  await page.getByTestId('mixed-mileage').waitFor();
  await moveMap(page,[114.082,22.574]);
  await page.locator('.station-hover').waitFor();
  await coverage(page,'单方案混合敷设施工悬停');
  await shot(page,'01-plan-a.png');
  await branchB.click();
  check('切换到空的 B 保留 A 的三站草稿',await page.evaluate(()=>{
   const c=window.__SZ_CAMPAIGN.state().game;
   return c.active==='B'&&window.__SZ_STATE().blueprint.lines.length===0&&c.drafts.A.lines[0].stations.length===3;
  }));
  await branchA.click();
  await copy.click();
  await branchB.click();
  check('复制后 B 可独立编辑，复制按钮已停用',await copy.isDisabled()&&await name.inputValue()==='方案甲线');
  await name.fill('方案乙线');
  await method.selectOption('elevated');
  await page.getByRole('button',{name:'套用全线',exact:true}).click();
  await clickMap(page,[114.093,22.568]);
  const comparison=page.getByRole('region',{name:'走线方案比选',exact:true});
  await comparison.waitFor();
  check('比选卡同时展示七个指标并突出各行较优值',await comparison.getByRole('row').count()===8&&
   await comparison.getByRole('row').filter({hasText:'总造价'}).locator('td').nth(1).locator('strong').count()===1&&
   await comparison.getByRole('row').filter({hasText:'站数'}).locator('td').nth(1).locator('strong').count()===1&&
   await comparison.getByRole('row').filter({hasText:'地下里程'}).locator('td').first().locator('strong').count()===1);
  await method.hover();
  await page.locator('.atlas-toast').waitFor({state:'hidden'});
  await coverage(page,'A/B 走线比选');
  await shot(page,'02-ab-comparison.png');
  await frames(app,page,'A/B 比选与全网运营施工悬停',false);
  await coverage(page,'A/B 比选施工悬停');
  await shot(page,'03-ab-preview.png');

  await page.evaluate(()=>{
   const campaign=window.__SZ_CAMPAIGN;
   campaign.saveSlot('A-B 验收');campaign.loadSlot('A-B 验收');
  });
  await comparison.waitFor();
  check('存档读取恢复选中的 B 和两条不同方案',await page.evaluate(()=>{
   const c=window.__SZ_CAMPAIGN.state().game;
   return c.active==='B'&&c.drafts.A.lines[0].name==='方案甲线'&&c.drafts.A.lines[0].segments[0].method==='tunnel'&&
    c.drafts.B.lines[0].name==='方案乙线'&&c.drafts.B.lines[0].stations.length===4;
  }));
  const open=page.getByTestId('open-line');
  check('开通按钮就地提示另一方案将放弃',(await open.innerText()).includes('（另一方案将放弃）'));
  await open.click();
  await page.waitForFunction(()=>window.__SZ_OPS.state().snapshot?.lines.some(l=>l.name==='方案乙线'&&l.trains>0));
  check('仅激活的 B 投入运营，A/B 草稿均清空',await page.evaluate(()=>{
   const c=window.__SZ_CAMPAIGN.state().game;
   return c.projects.at(-1).blueprint.lines[0].name==='方案乙线'&&
    c.network.lines.some(l=>l.name==='方案乙线')&&!c.network.lines.some(l=>l.name==='方案甲线')&&
    !c.drafts.A.lines.length&&!c.drafts.B.lines.length;
  }));
  const openingReport=page.getByRole('button',{name:'收起通车简报'});
  if(await openingReport.isVisible())await openingReport.click();
  await page.getByRole('button',{name:'我的线网与调车'}).click();
  const network=page.getByRole('dialog',{name:'我的线网与调车',exact:true});
  const boardings=network.getByText(/^今日登车/).first();
  check('线路卡解释今日登车与顶栏轨道出行人数的区别',
   (await boardings.getAttribute('title'))?.includes('换乘在多条线上各计一次')&&
   (await boardings.getAttribute('title'))?.includes('顶栏为选择轨道出行的人数'));
  await shot(page,'04-line-boardings.png');
  await network.getByRole('button',{name:'关闭抽屉'}).click();
  const dispatchCard=await dispatch(page,'方案乙线');
  await page.waitForFunction(()=>!window.__SZ_MAP.isMoving());
  await coverage(page,'新线调车');
  await shot(page,'05-plan-b-in-service.png');
  await dispatchCard.getByRole('button',{name:'关闭调车'}).click();

  for(let i=0;i<5;i++)await page.getByTestId('fast-forward').click();
  // Seed the completed mandate history of a v3 save. Settlement and display use the normal Worker path.
  await page.evaluate(()=>{
   const campaign=window.__SZ_CAMPAIGN,c=structuredClone(campaign.state().game);
   const ids=Object.keys(c.mandates.granted),month=c.year*12+c.month;
   if(ids.length!==27)throw Error('需要 27 项已发放使命');
   c.mandates.completed=Object.fromEntries(ids.map(id=>[id,month]));
   c.mandates.awarded=Object.fromEntries(ids.slice(0,25).map((id,i)=>[id,i<23?3:2]));
   delete c.mandates.finaleShown;
   campaign.state().restore(c);
  });
  const finale=page.getByRole('dialog',{name:'总规划师总评',exact:true});
  await finale.waitFor();
  const labels=await finale.locator('dt').allTextContents();
  check('旧版已完成存档在首次 Worker 结算时打开总评并保存标记',
   labels.length===6&&await finale.getByText(/^金星 /).isVisible()&&await page.evaluate(()=>{
    const c=window.__SZ_CAMPAIGN.state().game,saved=JSON.parse(localStorage.getItem('sz-save3-自动保存'));
    return c.mandates.finaleShown===true&&saved.mandates.finaleShown===true&&Object.keys(saved.mandates.completed).length===27;
   }));
  await coverage(page,'终局总评卡');
  await shot(page,'06-finale.png');
  await finale.getByRole('button',{name:'继续自由扩建'}).click();
  const resumedAt=await page.evaluate(()=>window.__SZ_OPS.state().snapshot.time);
  await page.waitForFunction(time=>window.__SZ_OPS.state().snapshot.time>time+60,resumedAt);
  check('继续自由扩建保持原城且后续结算不重复弹出',await finale.count()===0&&
   await page.evaluate(()=>!window.__SZ_CAMPAIGN.state().game.infinite));
  await page.getByRole('button',{name:'打开收纳'}).click();
  await page.getByRole('button',{name:'阶段对比白皮书'}).click();
  const paper=page.getByRole('dialog',{name:'阶段对比白皮书'});
  await shot(page,'07-whitepaper-finale-entry.png');
  await paper.getByRole('button',{name:'查看总规划师总评'}).click();
  await finale.waitFor();
  await finale.getByRole('button',{name:'返回主菜单'}).click();
  await page.getByRole('button',{name:'继续上次建设'}).click();
  await waitForService(page);
  check('白皮书可重开总评，返回菜单并重读后保持已展示标记',await finale.count()===0&&
   await page.evaluate(()=>window.__SZ_CAMPAIGN.state().game.mandates.finaleShown===true));
 }catch(error){
  const failure=path.join(profile,'failure.png');
  await page.screenshot({path:failure}).catch(()=>{});
  report.failureScreenshot=path.relative(root,failure);
  report.failureState=await page.evaluate(()=>{
   const ops=window.__SZ_OPS.state(),campaign=window.__SZ_CAMPAIGN.state(),draft=window.__SZ_STATE();
   return {tool:draft.tool,active:campaign.game?.active,notice:draft.notice,campaignError:campaign.error,operatingError:ops.error,time:ops.snapshot?.time};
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
