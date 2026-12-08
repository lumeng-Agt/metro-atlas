import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {_electron as electron,chromium} from 'playwright';

const root=path.resolve('.');
const {version}=JSON.parse(fs.readFileSync('package.json','utf8'));
const output=path.join(root,'docs','screenshots','v3.7');
const profile=path.join(root,'.cache','verify-v37-'+Date.now());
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
  window.__v37MapErrors=[];
  window.__SZ_MAP.on('error',e=>window.__v37MapErrors.push(e.error?.message||String(e)));
 });
}

async function errors(page){
 report.errors.push(...await page.evaluate(()=>{
  const error=window.__SZ_OPS.state().error;
  return [...(window.__v37MapErrors||[]),...(error?[error]:[])];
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
  for(const {x,y,width,height} of [...(window.__SZ_PLAN_BOXES||[]),...(window.__SZ_OD_LABELS||[]),...(window.__SZ_WORK_MARKERS||[]).map(marker=>({x:marker.head.x,y:marker.head.y+22,width:marker.width,height:21}))]){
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

async function scene(app,page,label,file,pan=true){
 await coverage(page,label);
 await shot(page,file);
 await frames(app,page,label,pan);
}

function fixtureLine(id,name,color,points,control){
 const stations=points.map((position,i)=>{
  const [x,y]=position;
  return {id:id+'-'+i,name:name+' '+(i+1),position,angle:0,trackwork:'double',platform:140,
   exits:[[x-.0004,y],[x+.0004,y],[x,y-.0004],[x,y+.0004]]};
 });
 return {id,name,color,formation:'6A',stations,segments:[{id:id+'-edge',from:stations[0].id,to:stations[1].id,
  control:control||[(points[0][0]+points[1][0])/2,(points[0][1]+points[1][1])/2],method:'tunnel'}]};
}

async function game(){
 const app=await electron.launch({args:['--no-sandbox',root],env:{
  ...process.env,SZ_PROBE:'1',SZ_CAPTURE:'0',SZ_HIGH_REFRESH:'1',SZ_USER_DATA:path.join(profile,'game'),
 }});
 const page=await app.firstWindow();
 const feedback=page.locator('.atlas-toast');
 const gameState=()=>page.evaluate(()=>window.__SZ_CAMPAIGN.state().game);
 const pause=()=>page.getByRole('button',{name:'暂停',exact:true}).click();
 const lens=page.getByRole('combobox',{name:'客流透镜'});
 const card=page.getByTestId('dispatch-card');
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
  await pause();
  const baseline=await gameState();
  const route=[[114.039,22.568],[114.058,22.568],[114.084,22.568]];
  await page.getByTestId('new-line').click();
  await page.getByLabel('线路名称').fill('梅林盾构试验线');
  await page.getByLabel('敷设偏好').selectOption('tunnel');
  await jump(page,[114.061,22.568],13.2);
  for(const point of route)await clickMap(page,point);
  const phased=page.getByTestId('phased-build'),rapid=page.getByTestId('open-line');
  check('建线条并排显示可执行的分期动工与抢工立通',
   await phased.isEnabled()&&await rapid.isEnabled()&&/月付/.test(await phased.textContent())&&/抢工立通/.test(await rapid.textContent()));
  await jump(page,[114.121,22.660],11.1);
  await page.mouse.move(40,930);
  await page.waitForFunction(()=>window.__SZ_PLANS?.some(text=>/2028|2029|2030/.test(text)));
  check('2026 建线模式显示远期重点发展预告',await page.evaluate(()=>window.__SZ_PLANS.length>0));
  await scene(app,page,'远期热点预告与双施工按钮','01-planning-and-construction.png',false);

  await phased.click();
  await feedback.filter({hasText:'已分期动工'}).waitFor();
  const start=await gameState(),project=start.projects.at(-1);
  check('分期动工仅校验首期能力，实景视图保留在建工程和零已付款',project.elapsed===0&&project.paid===0&&
   start.cash===baseline.cash&&await page.evaluate(()=>!window.__SZ_CAMPAIGN.state().planning));
  await page.waitForFunction(()=>window.__SZ_PLANS?.length===0);
  const month=page.getByRole('button',{name:'+1月',exact:true});
  for(let i=0;i<4;i++)await month.click();
  await jump(page,[114.061,22.568],13.2);
  await page.waitForFunction(()=>window.__SZ_WORK_MARKERS?.some(m=>m.text.includes('4/')));
  check('多区间工程整线只有一个盾构刀盘与标牌，进度为 4 个月',await page.evaluate(id=>{
   const marks=window.__SZ_WORK_MARKERS.filter(marker=>marker.lineId===id);
   return marks.length===1&&marks[0].fraction>0&&marks[0].text.includes('梅林盾构试验线');
  },project.blueprint.lines[0].id));
  await scene(app,page,'分期盾构全线单前锋','02-single-cutter.png');

  const pill=page.getByTestId('active-projects-pill'),entry=page.getByTestId('phased-project');
  await pill.click();
  await entry.getByText('梅林盾构试验线',{exact:true}).waitFor();
  check('在建列表显示进度、已付、月付及结清金额',await entry.locator('progress').getAttribute('value')==='4'&&
   await entry.getByText('月付',{exact:false}).count()===1&&await entry.getByRole('button',{name:/结清抢工通车/}).isEnabled());
  await scene(app,page,'分期盾构在建列表','03-project-list.png');
  await entry.getByRole('button',{name:'定位工地 ↗'}).click();
  await page.waitForFunction(()=>!window.__SZ_MAP.isMoving());
  await pill.click();
  const before=await gameState(),outstanding=before.projects.at(-1).cost-before.projects.at(-1).paid;
  await entry.getByRole('button',{name:/结清抢工通车/}).click();
  const switched=await gameState();
  check('结清只扣剩余工程款并立即并网',
   switched.network.lines.some(line=>line.id===project.blueprint.lines[0].id)&&
   switched.projects.at(-1).elapsed===project.months&&Math.abs(before.cash-switched.cash-outstanding)<1e-7);
  await page.getByRole('button',{name:'关闭抽屉'}).click();

  await jump(page,[114.085,22.622],11.6);
  await lens.selectOption('od');
  const od=page.getByTestId('od-corridor-panel');
  await od.getByTestId('build-corridor-3').waitFor();
  await page.waitForFunction(()=>window.__SZ_OD_LABELS?.some(label=>label.text.includes('万/日')));
  check('真实 OD 数据生成四条异名未覆盖走廊及视野内弧中标签',
   await od.locator('.atlas-od-locate').count()===4&&await page.evaluate(()=>{
    const labels=window.__SZ_OD_LABELS;
    const corridors=window.__SZ_OPS.state().snapshot.corridors.filter(c=>!c.covered).slice(0,4);
    return labels.length>0&&labels.length<=4&&new Set(corridors.map(c=>c.fromName+'|'+c.toName)).size===4&&
     corridors.every(c=>c.fromName&&c.toName&&c.fromName!==c.toName&&c.dailyPeople>0);
   }));
  await page.getByRole('button',{name:'1×',exact:true}).click();
  await scene(app,page,'OD 具名标签与前四浮卡','04-named-od.png');
  await pause();
  await od.locator('.atlas-od-locate').first().click();
  await page.waitForFunction(()=>!window.__SZ_MAP.isMoving());
  await page.evaluate(()=>window.addEventListener('sz-guide-targets',event=>{
   if(event.detail?.points?.length===2)window.__v37Guide=event.detail;
  }));
  await od.getByTestId('build-corridor-0').click();
  await page.waitForFunction(()=>window.__SZ_STATE().tool==='build'&&!window.__SZ_MAP.isMoving()&&window.__v37Guide?.points?.length===2);
  check('OD 修轨对准两端，启用建线引导并收起浮卡',
   await od.count()===0&&await page.evaluate(()=>window.__v37Guide.names.every(Boolean)));
  await scene(app,page,'OD 走廊一键修轨','05-od-build-guide.png',false);

  const a=fixtureLine('curve','曲线试验线','#c24f69',[[114.051,22.566],[114.0656,22.566]],[114.0583,22.57465]);
  const b=fixtureLine('peer','同台接驳线','#336fa2',[[114.051,22.56662],[114.026,22.56662]]);
  const smallCity={...baseline,network:{version:1,lines:[a,b],passages:[],depots:[]},tod:[],schedules:[]};
  await page.evaluate(save=>{window.__SZ_CAMPAIGN.state().restore(save);window.__SZ_OPS.set({layer:'none'});},smallCity);
  await page.waitForFunction(()=>window.__SZ_OPS.state().snapshot?.lines.some(l=>l.id==='curve'));
  await dispatch(page,a.name);
  const upgrade=card.getByTestId('upgrade-cross-platform');
  check('调车卡识别 120 米内的异线运营站',/同台接驳线.*1.80.*10秒/.test(await upgrade.textContent()));
  await page.waitForFunction(()=>!window.__SZ_MAP.isMoving());
  await upgrade.click();
  await card.getByText('同台换乘 · 10秒直达').waitFor();
  await page.waitForFunction(()=>Math.abs(window.__SZ_OPS.state().snapshot?.queues[3]-378)<1e-6);
  const retrofitted=await gameState();
  check('同台换乘扣款 ¥1.80 亿、自动接通付费区、Worker 站台阈值提高 35%',
   retrofitted.crossPlatforms?.length===1&&retrofitted.network.passages.length===1&&retrofitted.entries.at(-1).amount===-1.8);
  await scene(app,page,'双线同台换乘调车','06-cross-platform.png');

  await card.getByText(/急弯限速瓶颈/).click();
  await card.getByRole('button',{name:/全线急弯一键提速/}).waitFor();
  await card.locator('.dispatch-curves .atlas-actions button').first().click();
  const section=page.getByTestId('segment-card');
  await section.getByText(/R .*急弯限速/).waitFor();
  await page.waitForFunction(()=>!window.__SZ_MAP.isMoving());
  check('急弯定位显示半径、限速和提速方案，地图高亮该正线区间',await page.evaluate(()=>{
   const features=window.__SZ_MAP.queryRenderedFeatures({layers:['curve-bottleneck']});
   return features.some(f=>f.properties.id==='curve-edge');
  }));
  await scene(app,page,'急弯限速区间与提速入口','07-curve-bottleneck.png');
  const action=section.getByTestId('realign-segment');
  await action.click();
  await section.getByText(/已扩径/).waitFor();
  const straight=await gameState();
  check('一键扩径更新线路并扣除公示 CAPEX',
   straight.network.lines[0].segments[0].easement&&straight.entries.at(-1).account==='CAPEX'&&
   Math.abs(straight.cash-retrofitted.cash-straight.entries.at(-1).amount)<1e-7);
  await jump(page,[114.0583,22.566],14.8);
  await scene(app,page,'扩径提速后调车','08-realigned-track.png');

  await lens.selectOption('od');
  await od.waitFor();
  await jump(page,[114.075,22.567],12.5);
  await page.waitForFunction(()=>window.__SZ_OD_LABELS?.length);
  await scene(app,page,'OD 浮卡与调车同屏','09-od-and-dispatch.png',false);
 }catch(error){
  const failure=path.join(profile,'failure.png');
  await page.screenshot({path:failure}).catch(()=>{});
  report.failureScreenshot=path.relative(root,failure);
  report.failureState=await page.evaluate(()=>{
   const ops=window.__SZ_OPS.state(),campaign=window.__SZ_CAMPAIGN.state(),draft=window.__SZ_STATE();
   return {tool:draft.tool,selection:draft.selection,notice:draft.notice,campaignError:campaign.error,operatingError:ops.error,time:ops.snapshot?.time,
    plans:window.__SZ_PLANS,work:window.__SZ_WORK_MARKERS,od:window.__SZ_OD_LABELS};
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
   if(i<2)await shot(page,i===0?'10-portable-exe.png':'11-portable-cmd.png');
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
