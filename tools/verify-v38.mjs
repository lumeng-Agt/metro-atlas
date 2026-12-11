import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {_electron as electron,chromium} from 'playwright';

const root=path.resolve('.');
const {version}=JSON.parse(fs.readFileSync('package.json','utf8'));
const output=path.join(root,'docs','screenshots','v3.8');
const profile=path.join(root,'.cache','verify-v38-'+Date.now());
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
  window.__v38MapErrors=[];
  window.__SZ_MAP.on('error',e=>window.__v38MapErrors.push(e.error?.message||String(e)));
 });
}

async function errors(page){
 report.errors.push(...await page.evaluate(()=>{
  const error=window.__SZ_OPS.state().error;
  return [...(window.__v38MapErrors||[]),...(error?[error]:[])];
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

function fixtureLine(id,name,color,points,cutTrackwork='double'){
 const stations=points.map((position,i)=>{
  const [x,y]=position;
  return {id:id+'-'+i,name:name+' '+(i+1),position,angle:0,trackwork:i===1||i===2?cutTrackwork:'double',platform:140,
   exits:[[x-.0004,y],[x+.0004,y],[x,y-.0004],[x,y+.0004]]};
 });
 return {id,name,color,formation:'6A',stations,segments:stations.slice(1).map((to,i)=>{
  const from=stations[i];
  return {id:id+'-edge-'+i,from:from.id,to:to.id,
   control:[(from.position[0]+to.position[0])/2,(from.position[1]+to.position[1])/2],method:'tunnel'};
 })};
}

async function game(){
 const app=await electron.launch({args:['--no-sandbox',root],env:{
  ...process.env,SZ_PROBE:'1',SZ_CAPTURE:'0',SZ_HIGH_REFRESH:'1',SZ_USER_DATA:path.join(profile,'game'),
 }});
 const page=await app.firstWindow();
 const state=()=>page.evaluate(()=>window.__SZ_CAMPAIGN.state().game);
 const sample=()=>page.evaluate(()=>window.__SZ_OPS.state().snapshot);
 const closeCard=()=>page.getByRole('button',{name:'关闭调车'}).click();
 const pause=()=>page.getByRole('button',{name:'暂停',exact:true}).click();
 const run=()=>page.getByRole('button',{name:'4×',exact:true}).click();
 const card=page.getByTestId('dispatch-card'),segment=page.getByTestId('segment-card');
 const choose=(mode)=>page.getByTestId('engineering-'+mode).click();
 const lens=page.getByRole('combobox',{name:'客流透镜'});
 const points=[[114.023,22.566],[114.041,22.566],[114.064,22.566],[114.086,22.566]];
 const center=[114.0525,22.566],segmentId='work-edge-1';
 const line=fixtureLine('work','梅林试验线','#ca576c',points,'none');
 const peer=fixtureLine('peer','福田接驳线','#357aa8',points.map(([x,y])=>[x,y+.021]));
 const fresh=(base,lines,month=9)=>({...base,network:{version:1,lines,passages:[],depots:[]},
  year:2026,month,mandates:undefined,tod:[],schedules:[],projects:[],works:[],stationTenure:{},
  debt:0,infinite:true,pulse:undefined,incidentObs:undefined,clockProgress:0});
 async function restore(save){
  await page.evaluate(data=>{
   window.__SZ_CAMPAIGN.state().restore(data);
   window.__SZ_CAMPAIGN.showNetwork();
  },save);
  await page.waitForFunction(()=>!window.__SZ_CAMPAIGN.state().error);
 }
 async function selectMiddle(){
  await jump(page,center,14.7);
  await clickMap(page,center);
  await segment.waitFor();
  check('地图中段被选入调车卡',await page.evaluate(()=>window.__SZ_STATE().selection?.id==='work-edge-1'));
 }
 const workLabel=(str)=>page.waitForFunction(prefix=>window.__SZ_UPGRADE_LABELS?.some(label=>label.text.includes(prefix)),str);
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
  const baseline=await state(),fixture=fresh(baseline,[line]);
  await restore(fixture);
  await page.waitForFunction(()=>window.__SZ_OPS.state().snapshot?.sections.some(s=>s.segmentId==='work-edge-1'));
  const design=(await sample()).sections.find(s=>s.segmentId===segmentId).limitKmh;
  await selectMiddle();
  await segment.getByTestId('infill-segment').click();
  await page.getByTestId('engineering-mode-choice').waitFor();
  check('施工方式显示 30% 慢行、15% 折扣和工期',
   /降速 30%.*不停运.*3 月/.test(await page.getByTestId('engineering-night').textContent())&&
   /省 15%.*2 月/.test(await page.getByTestId('engineering-closure').textContent()));
  await scene(app,page,'双模式施工选择','01-engineering-modes.png',false);
  await choose('night');
  await workLabel('施工慢行');
  await run();
  await page.waitForFunction(({id,speed})=>{
   const snap=window.__SZ_OPS.state().snapshot;
   return snap?.lines[0]?.trains>0&&snap.sections.some(s=>s.segmentId===id&&Math.abs(s.limitKmh-speed*.7)<.01);
  },{id:segmentId,speed:design});
  check('营运区间降至 70% 设计速度，列车继续开行',(await state()).works[0].mode==='night');
  report.night={designKmh:design,actualKmh:(await sample()).sections.find(s=>s.segmentId===segmentId).limitKmh};
  await scene(app,page,'半幅慢行与在途列车','02-night-work.png');
  await pause();
  await page.getByTestId('active-projects-pill').click();
  const work=page.getByTestId('engineering-work');
  await work.getByRole('progressbar').waitFor();
  await page.getByRole('button',{name:'+1月',exact:true}).click();
  await work.getByText('1/3 月',{exact:true}).waitFor();
  check('月进度扣款与抢工入口可用',(await state()).works[0].paid>0&&await work.getByRole('button',{name:/结清抢工竣工/}).isEnabled());
  await workLabel('施工慢行');
  await scene(app,page,'在建改造进度与月付','03-engineering-ledger.png');
  await work.getByRole('button',{name:/结清抢工竣工/}).click();
  await page.waitForFunction(()=>window.__SZ_CAMPAIGN.state().game.network.lines[0].stations.length===5);
  check('结清尾款后实际插站并撤下在建计数',!(await page.getByTestId('active-projects-pill').count()));
  await page.getByRole('button',{name:'关闭抽屉'}).click();

  await restore(fixture);
  await page.waitForFunction(()=>window.__SZ_OPS.state().snapshot?.sections.some(s=>s.segmentId==='work-edge-1'&&!s.workClosed));
  await selectMiddle();
  await segment.getByTestId('infill-segment').click();
  await choose('closure');
  await workLabel('施工封闭');
  await card.getByTestId('work-service-status').waitFor();
  await page.waitForFunction(()=>window.__SZ_OPS.state().snapshot?.lines[0]?.workSections===0);
  check('封闭中段断流，两端缺折返时停运',await card.getByTestId('restore-turnback').count()===2&&
   (await sample()).sections.some(s=>s.segmentId===segmentId&&s.workClosed));
  await scene(app,page,'封闭施工与缺折返停运','04-closed-without-turnback.png',false);
  await card.getByTestId('restore-turnback').last().click();
  await run();
  await page.waitForFunction(()=>{
   const line=window.__SZ_OPS.state().snapshot?.lines[0];
   return line?.workSections===1&&line.trains>0;
  });
  check('补建折返后半段复驶，封闭区间仍断流',(await sample()).sections.some(s=>s.segmentId===segmentId&&s.workClosed));
  report.closure={openSections:(await sample()).lines[0].workSections,trains:(await sample()).lines[0].trains};
  await scene(app,page,'补建折返恢复分段小交路','05-split-service.png');
  await pause();
  await closeCard();

  await restore(fresh(baseline,[line,peer],1));
  await page.getByRole('button',{name:'+1年',exact:true}).click();
  const pill=page.getByTestId('incident-pill');
  await pill.waitFor();
  await page.waitForFunction(()=>window.__SZ_OPS.state().snapshot?.incident?.kind==='signal');
  const fault=(await sample()).incident;
  await pill.click();
  await card.getByTestId('incident-dispatch').getByText(/信号系统降级 · 40 km\/h/).waitFor();
  await page.waitForFunction(id=>!window.__SZ_MAP.isMoving()&&window.__SZ_STATE().selection?.id===id,fault.segmentId);
  await workLabel('信号降级');
  check('推进在 3 月信号降级停驻，告警飞到实际故障区间',
   (await state()).month===2&&(await sample()).sections.find(s=>s.segmentId===fault.segmentId)?.limitKmh===40);
  await scene(app,page,'信号降级告警与快速调度','06-incident-dispatch.png',false);
  await card.getByRole('button',{name:'设置避让小交路'}).click();
  await run();
  await page.waitForFunction(()=>window.__SZ_OPS.state().snapshot?.incidentObs?.bypassed);
  check('调车卡一键建立有效绕开故障区间的小交路',(await state()).schedules.some(s=>s.shortTurn));
  await pause();
  await closeCard();

  const mature={...baseline,stationTenure:Object.fromEntries(baseline.network.lines.flatMap(line=>line.stations.map(s=>[s.id,18])))};
  await restore(mature);
  await run();
  await page.waitForFunction(()=>window.__SZ_OPS.state().snapshot?.stats.divertedToGround>0,undefined,{timeout:90000});
  await dispatch(page,'1号线');
  await card.getByTestId('station-tenure').waitFor();
  await card.getByTestId('congestion-diversion').waitFor();
  check('站区月龄、诱导增幅及真实拥挤转公交计数在调车卡可见',
   /运营满 (18|19|2[0-4]) 月.*35%/.test(await card.getByTestId('station-tenure').textContent())&&
   (await sample()).stats.divertedToGround>0);
  report.congestion={divertedToGround:(await sample()).stats.divertedToGround,
   stationTenure:await card.getByTestId('station-tenure').textContent()};
  await page.waitForFunction(()=>!window.__SZ_MAP.isMoving());
  await scene(app,page,'运营月龄与拥挤流失','07-tenure-and-diversion.png',false);
  await lens.selectOption('od');
  await jump(page,[114.075,22.560],12.5);
  await page.waitForFunction(()=>window.__SZ_OD_LABELS?.length);
  await scene(app,page,'OD 痛点与调车同屏','08-od-and-dispatch.png',false);
 }catch(error){
  const failure=path.join(profile,'failure.png');
  await page.screenshot({path:failure}).catch(()=>{});
  report.failureScreenshot=path.relative(root,failure);
  report.failureState=await page.evaluate(()=>{
   const ops=window.__SZ_OPS.state(),campaign=window.__SZ_CAMPAIGN.state(),draft=window.__SZ_STATE();
   return {tool:draft.tool,selection:draft.selection,notice:draft.notice,campaignError:campaign.error,operatingError:ops.error,time:ops.snapshot?.time,
    date:[campaign.game?.year,campaign.game?.month],works:campaign.game?.works,incident:ops.snapshot?.incident,
    line:ops.snapshot?.lines[0],diverted:ops.snapshot?.stats.divertedToGround,labels:window.__SZ_UPGRADE_LABELS};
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
   if(i<2)await shot(page,i===0?'09-portable-exe.png':'10-portable-cmd.png');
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
