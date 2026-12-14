import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {_electron as electron,chromium} from 'playwright';

const root=path.resolve('.');
const {version}=JSON.parse(fs.readFileSync('package.json','utf8'));
const output=path.join(root,'docs','screenshots','v3.10');
const profile=path.join(root,'.cache','verify-v310-'+Date.now());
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
  window.__v310MapErrors=[];
  window.__SZ_MAP.on('error',e=>window.__v310MapErrors.push(e.error?.message||String(e)));
 });
}

async function errors(page){
 report.errors.push(...await page.evaluate(()=>{
  const error=window.__SZ_OPS.state().error;
  return [...(window.__v310MapErrors||[]),...(error?[error]:[])];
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
  for(const {x,y,width,height} of [...(window.__SZ_PLAN_BOXES||[]),...(window.__SZ_OD_LABELS||[]),...(window.__SZ_UPGRADE_LABELS||[]),...(window.__SZ_WORK_MARKERS||[]).map(marker=>({x:marker.head.x,y:marker.head.y+22,width:marker.width,height:21}))]){
   const box=[Math.max(0,x-width/2),Math.min(innerWidth,x+width/2),Math.max(0,y-height/2),Math.min(innerHeight,y+height/2)];
   if(box[1]>box[0]&&box[3]>box[2])rects.push(box);
  }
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

async function frames(app,page,scene,drag,station){
 await app.evaluate(({BrowserWindow})=>{
  const window=BrowserWindow.getAllWindows()[0];window.setAlwaysOnTop(true);window.show();window.focus();
 });
 await page.bringToFront();
 await page.waitForFunction(()=>document.visibilityState==='visible'&&document.hasFocus(),undefined,{timeout:5000});
 await page.evaluate(()=>window.__SZ_OPS.set({speed:1}));
 const start=await page.evaluate(()=>window.__SZ_OPS.state().snapshot.time);
 await page.waitForFunction(t=>window.__SZ_OPS.state().snapshot?.time>t,start);
 await page.evaluate(()=>window.__SZ_PERF.reset());
 if(station){
  await page.mouse.move(...station);
  await page.mouse.down();
 }else await page.mouse.move(515,426);
 if(drag)await page.mouse.down();
 for(let i=0;i<81;i++){
  if(station)await page.mouse.move(station[0]+i*1.15,station[1]-i*.7+Math.sin(i*Math.PI/20)*24);
  else await page.mouse.move(515+i*3,426+Math.sin(i/9)*40);
  await page.waitForTimeout(23);
 }
 if(drag)await page.mouse.up();
 const sample=await page.evaluate(()=>{
  const frames=window.__SZ_PERF.frames,cpu=frames.map(f=>f.cpu).sort((a,b)=>a-b);
  return {frames:frames.length,fps:(frames.length-1)*1000/(frames.at(-1).at-frames[0].at),
   p95CpuMs:cpu[Math.ceil(cpu.length*.95)-1]};
 });
 const simulatedSeconds=await page.evaluate(start=>{
  window.__SZ_OPS.set({speed:0});
  return window.__SZ_OPS.state().snapshot.time-start;
 },start);
 report.performance.push({scene,...sample,simulatedSeconds});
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
 const state=()=>page.evaluate(()=>window.__SZ_CAMPAIGN.state().game);
 const pause=()=>page.getByRole('button',{name:'暂停',exact:true}).click();
 const card=page.getByTestId('dispatch-card'),lens=page.getByRole('combobox',{name:'客流透镜'});
 const network=page.getByRole('button',{name:'我的线网与调车'});
 const closeCard=()=>page.getByRole('button',{name:'关闭调车'}).click();
 const settled=()=>page.waitForFunction(()=>!window.__SZ_MAP.isMoving());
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
  await page.waitForFunction(()=>window.__SZ_CAMPAIGN.state().game.civicScore!==undefined);
  await pause();
  let baseline=await state();
  await dispatch(page,'1号线');
  await settled();
  const plan=card.getByTestId('fleet-plan'),fill=card.getByTestId('fill-target-fleet');
  await plan.waitFor();
  const center=locator=>locator.evaluate(el=>el.scrollIntoView({block:'center'}));
  await center(fill);
  report.fleet={before:await plan.textContent(),target:Number((await fill.textContent()).match(/\d+/)[0])};
  await scene(app,page,'长干线周转与批量配车','01-fleet-plan.png',false);
  baseline=await state();
  await card.getByTestId('buy-5-trains').click();
  const schedule=async()=>(await state()).schedules.find(cfg=>cfg.lineId==='real-1号线');
  check('批量增购 5 列',(await schedule()).purchased===11);
  await fill.click();
  const cfg=await schedule();
  report.fleet.after=await plan.textContent();
  check('补齐目标配车，按新增列数扣款',cfg.purchased===report.fleet.target&&Math.abs(baseline.cash-(await state()).cash-(cfg.purchased-6)*.35)<1e-6);
  const limit=card.locator('.fleet-limit select');
  await limit.selectOption('4');
  await page.waitForFunction(()=>window.__SZ_OPS.state().snapshot.lines.find(l=>l.name==='1号线').slots===4);
  await center(limit);
  await scene(app,page,'补齐配车与封存节电','02-fleet-limit.png',false);
  await limit.selectOption('');
  check('免费解封上线',(await schedule()).activeLimit===undefined);
  await closeCard();
  const hubei=baseline.network.lines.flatMap(l=>l.stations).find(st=>st.name==='湖贝');
  await jump(page,hubei.position,14.2);
  await network.click();
  const radar=page.getByTestId('interchange-gaps');
  const gapText=await radar.textContent();
  check('换乘雷达列出三个同名断点',['湖贝','红岭南','福田口岸'].every(name=>gapText.includes(name)));
  await radar.locator('div').filter({hasText:'湖贝'}).getByRole('button',{name:'定位 ↗'}).first().click();
  await card.waitFor();await settled();await closeCard();
  await jump(page,hubei.position,14.2);
  await network.click();
  await page.waitForTimeout(550);
  await scene(app,page,'出闸换乘雷达与湖贝断点','03-gaps-before.png',false);
  const pre=await state();
  await radar.getByTestId('stitch-all-gaps').click();
  await radar.waitFor({state:'detached'});
  const post=await state();
  report.stitch={detected:gapText.match(/\d+/)[0],built:post.network.passages.length-pre.network.passages.length,cost:pre.cash-post.cash};
  check('接通后断点清零且资金流水守恒',report.stitch.built>0&&report.stitch.cost>0&&
   Math.abs(post.cash-post.openingCash-post.entries.reduce((n,e)=>n+e.amount,0))<1e-6);
  await page.waitForTimeout(500);
  await scene(app,page,'一键缝合后','04-gaps-after.png',false);
  await page.getByRole('button',{name:'关闭抽屉'}).click();
  await dispatch(page,'1号线');await settled();
  const rename=card.getByTestId('rename-station-button'),input=card.getByTestId('rename-station-input');
  await rename.click();await input.fill('  ');await input.press('Enter');
  check('空站名不提交',await input.isVisible());
  await input.press('Escape');await rename.click();await input.fill('罗湖口岸');
  await scene(app,page,'运营站内联改名','05-station-name.png',false);
  const beforeRename=await state();
  await input.press('Enter');
  check('改名零扣费',(await state()).network.lines.find(l=>l.name==='1号线').stations[0].name==='罗湖口岸'&&(await state()).cash===beforeRename.cash);
  await lens.selectOption('od');await jump(page,[114.075,22.560],12.5);
  await page.waitForFunction(()=>window.__SZ_OD_LABELS?.length);
  await scene(app,page,'OD 痛点与调车同屏','06-od-dispatch.png',false);
  await closeCard();await lens.selectOption('none');
  const beforeLoad=await state();
  await page.getByRole('button',{name:'打开收纳'}).click();
  await page.getByRole('button',{name:/历史档案/}).click();
  await page.getByRole('button',{name:/22号线一期/}).first().click();
  await page.getByTestId('load-reference-draft').click();
  await page.getByTestId('phased-build').waitFor({timeout:5000});
  await settled();
  const draft=(await state()).drafts.A;
  check('零扣款载入 22 号线并连接既有站',draft.lines[0].stations.length===21&&draft.anchors.length>0&&(await state()).cash===beforeLoad.cash);
  await page.mouse.move(425,36);
  await page.waitForTimeout(200);
  await scene(app,page,'史实走线载入','00-reference.png',false);
  await page.getByRole('button',{name:'复制 A 为 B'}).click();
  await page.getByRole('button',{name:'方案 B',exact:true}).click();
  const st=draft.lines[0].stations[4];
  await jump(page,st.position,13.8);
  await page.waitForTimeout(500);
  const [x,y]=await moveMap(page,st.position);
  await frames(app,page,'拖拽草稿站实时预览',false,[x,y]);
  await page.waitForTimeout(200);
  await coverage(page,'拖拽草稿站实时预览');
  await shot(page,'07-drag-preview.png');
  await page.mouse.up();await page.mouse.move(350,40);
  const edited=await state();
  check('拖拽微调仅改变 B，未新增站点',JSON.stringify(edited.drafts.A)===JSON.stringify(draft)&&edited.drafts.B.lines[0].stations.length===21&&
   JSON.stringify(edited.drafts.B.lines[0].stations[4].position)!==JSON.stringify(st.position));
  await page.keyboard.press('Control+z');
  check('一步撤销恢复原方案',JSON.stringify((await state()).drafts.B)===JSON.stringify(draft));
  await page.keyboard.press('Control+y');
  await page.waitForTimeout(300);
  await scene(app,page,'参考走线与 A/B 挪站比选','08-ab-draft.png',false);
  const end=draft.lines[0].stations.at(-1).position;
  await jump(page,[end[0],end[1]+.005],13.6);
  await page.waitForTimeout(400);
  await page.mouse.move(670,960);
  await page.locator('.rubber-label').waitFor({timeout:5000});await page.waitForTimeout(150);
  report.hints=await page.evaluate(()=>{
   const box=selector=>document.querySelector(selector).getBoundingClientRect().toJSON();
   return {rubber:box('.rubber-label'),station:box('.station-hover'),toolbar:box('.atlas-ribbon')};
  });
  const {rubber,station,toolbar}=report.hints;
  check('底部造价浮签不遮挡站卡及建线条',rubber.top>=84&&rubber.bottom<=report.viewport[1]-182&&rubber.bottom<toolbar.top&&
   (rubber.bottom<=station.top||rubber.top>=station.bottom||rubber.left>=station.right||rubber.right<=station.left));
  await scene(app,page,'底部造价浮签避让','09-build-hints.png',false);
  const beforeDouble=await state();
  await page.mouse.dblclick(...await moveMap(page,end));
  await page.getByText(/草稿已就绪/).waitFor({timeout:3500});
  check('双击末站不扣款、不通车，聚焦付款方式',(await state()).cash===beforeDouble.cash&&!(await state()).projects.length&&
   await page.evaluate(()=>document.activeElement.closest('.atlas-build-payments')!==null));
  check('末站悬停显示拖动操作，未误报新增区间费用',await page.locator('.rubber-label').count()===0&&
   (await page.locator('.station-hover').textContent()).includes('拖动微调站位'));
  await coverage(page,'双击末站付款提示');
  await shot(page,'10-payment-focus.png');
  await frames(app,page,'双击末站付款提示',false);
 }catch(error){
  const failure=path.join(profile,'failure.png');
  await page.screenshot({path:failure}).catch(()=>{});
  report.failureScreenshot=path.relative(root,failure);
  report.failureState=await page.evaluate(()=>{
   const ops=window.__SZ_OPS.state(),campaign=window.__SZ_CAMPAIGN.state(),draft=window.__SZ_STATE();
   return {tool:draft.tool,selection:draft.selection,campaignError:campaign.error,operatingError:ops.error,time:ops.snapshot?.time,
    active:campaign.game?.active,lines:ops.snapshot?.lines.length};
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
 const rootEntry=path.join(root,'release-pack','开始游戏.cmd');
 const hasRootEntry=fs.existsSync(rootEntry)&&fs.readFileSync(rootEntry,'utf8').includes('v'+version+'\\ShenzhenSubwayBuilder\\');
 assert.ok(hasRootEntry,'根目录开始游戏.cmd 指向当前版本');
 const builtScript=fs.readFileSync(path.join(root,'dist','index.html'),'utf8').match(/src="([^"]*assets\/index-[^"]+\.js)"/)?.[1];
 for(const [i,entryPath] of [executable,path.join(extracted,'开始游戏.cmd'),...(hasRootEntry?[rootEntry]:[])].entries()){
  const entry=i===2?'release-pack/开始游戏.cmd':path.basename(entryPath);
  const port=9653+i,flag='--remote-debugging-port='+port,started=Date.now();
  const options={cwd:path.dirname(entryPath),windowsHide:true,stdio:'ignore',env:{...process.env,SZ_USER_DATA:path.join(profile,'portable-'+i)}};
  const child=i===0?spawn(executable,[flag],options):
   spawn('cmd.exe',['/d','/s','/c','""'+entryPath+'" '+flag+'"'],{...options,windowsVerbatimArguments:true});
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
   assert.equal(await page.locator('script[type=module]').first().getAttribute('src'),builtScript,entry+' 指向当前构建');
   await page.getByTestId('start-sandbox').click();
   await page.getByTestId('new-line').click();
   await jump(page,[114.07,22.545],13.8);
   await clickMap(page,[114.062,22.543]);await clickMap(page,[114.078,22.544]);
   await page.getByTestId('open-line').click();
   await page.waitForFunction(()=>window.__SZ_CAMPAIGN.state().game.network.lines.length===1&&window.__SZ_OPS.state().snapshot?.trains.length);
   check((i===2?'根目录入口运行 ':'解压后运行 ')+entry+'，离线修轨通车',await page.evaluate(()=>window.__SZ_CAMPAIGN.state().game.infinite));
   if(i<2)await shot(page,i===0?'11-portable-exe.png':'12-portable-cmd.png');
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
