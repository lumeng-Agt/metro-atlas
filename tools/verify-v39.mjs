import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {_electron as electron,chromium} from 'playwright';

const root=path.resolve('.');
const {version}=JSON.parse(fs.readFileSync('package.json','utf8'));
const output=path.join(root,'docs','screenshots','v3.9');
const profile=path.join(root,'.cache','verify-v39-'+Date.now());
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
  window.__v39MapErrors=[];
  window.__SZ_MAP.on('error',e=>window.__v39MapErrors.push(e.error?.message||String(e)));
 });
}

async function errors(page){
 report.errors.push(...await page.evaluate(()=>{
  const error=window.__SZ_OPS.state().error;
  return [...(window.__v39MapErrors||[]),...(error?[error]:[])];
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

function fixtureLine(id,name,color,points,formation='6A'){
 const stations=points.map((position,i)=>{
  const [x,y]=position;
  return {id:id+'-'+i,name:name+' '+(i+1),position,angle:0,trackwork:'double',platform:formation==='IC'?200:140,
   exits:[[x-.0004,y],[x+.0004,y],[x,y-.0004],[x,y+.0004]]};
 });
 return {id,name,color,formation,stations,segments:stations.slice(1).map((to,i)=>{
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
 const pause=()=>page.getByRole('button',{name:'暂停',exact:true}).click();
 const run=()=>page.getByRole('button',{name:'4×',exact:true}).click();
 const openFinance=()=>page.locator('.atlas-live').getByRole('button').first().click();
 const closeFinance=()=>page.getByRole('button',{name:'关闭抽屉'}).click();
 const closeCard=()=>page.getByRole('button',{name:'关闭调车'}).click();
 const card=page.getByTestId('dispatch-card'),tod=card.getByTestId('tod-investment');
 const ledger=page.locator('.atlas-finance-drawer');
 const civic=ledger.getByTestId('civic-satisfaction');
 const multiplier=ledger.getByTestId('civic-credit-multiplier');
 const lens=page.getByRole('combobox',{name:'客流透镜'});
 const centered=locator=>locator.evaluate(el=>el.scrollIntoView({block:'center'}));
 const a=fixtureLine('west','梅林试验线','#be526c',[[114.051,22.566],[114.065,22.566],[114.082,22.566],[114.097,22.566]]);
 const b=fixtureLine('north','龙华接驳线','#327ca5',[[114.051,22.56655],[114.051,22.582],[114.051,22.600]]);
 const d=fixtureLine('south','福田接驳线','#397f68',[[114.0504,22.566],[114.0504,22.552],[114.0504,22.538]]);
 const ic=fixtureLine('ic','深城际试验线','#a36926',[[114.018,22.556],[114.034,22.556],[114.061,22.556],[114.083,22.556]],'IC');
 const stations=[a.stations[0],b.stations[0],d.stations[0]];
 const passages=stations.flatMap((from,i)=>stations.slice(i+1).map(to=>({id:from.id+'-'+to.id,from:from.id,to:to.id,
  kind:'transfer',points:[from.position,to.position]})));
 const restore=save=>page.evaluate(data=>window.__SZ_CAMPAIGN.state().restore(data),save);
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
  const baseline=await state();
  await pause();
  const fixture={...baseline,network:{version:1,lines:[a,b,d,ic],passages,depots:[]},mandates:undefined,
   tod:[],schedules:[],projects:[],works:[],hubs:[stations[0].id],stationTenure:{[stations[0].id]:4},
   civicScore:undefined,incidentObs:undefined,pulse:undefined,month:9,clockProgress:0};
  await restore(fixture);
  await page.waitForFunction(()=>window.__SZ_OPS.state().snapshot?.lines.some(line=>line.id==='west'));
  await dispatch(page,a.name);
  await centered(tod);
  await page.waitForFunction(()=>!window.__SZ_MAP.isMoving());
  const valuation=await tod.getByTestId('tod-valuation').textContent();
  const purchase=tod.getByRole('button',{name:/站厅便民商业/});
  check('三线中庭加成 45%，展示实算可达站数与早鸟 8 折',/中庭 \+45%/.test(valuation)&&
   /30 分可达 [1-9]\d* 站/.test(valuation)&&/¥1\.6 亿.*早鸟 8 折/.test(await purchase.textContent()));
  check('早鸟角标完整显示，TOD 调车卡无需横向滚动',await purchase.locator('.atlas-tod-discount').evaluate(badge=>{
   const card=badge.closest('.atlas-dispatch'),badgeRect=badge.getBoundingClientRect(),panel=card.getBoundingClientRect();
   return getComputedStyle(card).overflowX==='hidden'&&badgeRect.left>=panel.left&&badgeRect.right<=panel.left+card.clientWidth;
  }));
  report.tod={valuation,quotedPrice:await purchase.textContent()};
  await scene(app,page,'TOD 中庭与 30 分钟可达溢价','01-tod-valuation.png',false);
  const cash=(await state()).cash;
  await purchase.click();
  const purchased=await state();
  check('早鸟站厅物业实际扣款 ¥1.60 亿并即时计入月收益',Math.abs(cash-purchased.cash-1.6)<1e-8&&
   purchased.tod[0]?.cost===1.6&&/月收益/.test(await tod.textContent()));
  await closeCard();

  await dispatch(page,ic.name);
  const fare=card.getByRole('combobox',{name:'起步价'}),rate=card.getByRole('combobox',{name:'里程单价'});
  const peak=card.getByRole('combobox',{name:'高峰票价'}),offPeak=card.getByRole('combobox',{name:'低谷折扣'});
  await card.getByText('票制与运行方式',{exact:true}).click();
  check('IC 默认 ¥5 与 ¥0.32/km',await fare.inputValue()==='5'&&await rate.inputValue()==='0.32');
  await fare.selectOption('6');await fare.selectOption('8');
  await peak.selectOption('1.4');await offPeak.selectOption('0.7');
  await centered(card.locator('.dispatch-fares'));
  await page.waitForFunction(()=>!window.__SZ_MAP.isMoving());
  const savedIc=(await state()).schedules.find(s=>s.lineId==='ic');
  check('IC ¥6 / ¥8、高峰 +40% 与低谷 7 折可用，自动保存',savedIc.fare===8&&savedIc.peakFareFactor===1.4&&savedIc.offPeakDiscount===.7);
  await scene(app,page,'IC 票价与分时设置','02-intercity-time-fares.png',false);
  await closeCard();

  await page.getByRole('button',{name:'+1月',exact:true}).click();
  await page.waitForFunction(()=>window.__SZ_CAMPAIGN.state().game.civicScore!==undefined);
  await openFinance();
  await civic.waitFor();
  const sparse=await state(),sparseMultiplier=await multiplier.textContent();
  check('月度结算后显示覆盖、准点、防流失以及体验预警授信 ×0.90',
   sparse.civicScore<50&&/0\.90/.test(sparseMultiplier)&&/增长极.*准点.*留住客流/.test(await civic.textContent()));
  report.civic={sparse:{score:sparse.civicScore,multiplier:sparseMultiplier}};
  await scene(app,page,'低覆盖线网满意度与授信','03-civic-ledger.png',false);
  const keep=ledger.getByRole('checkbox',{name:'保留 IC 城际专线独立票价'});
  check('全网统一票价默认保护 IC',await keep.isChecked());
  await ledger.getByRole('combobox',{name:'起步价'}).selectOption('4');
  await ledger.getByRole('combobox',{name:'高峰票价'}).selectOption('1.4');
  await ledger.getByRole('button',{name:'应用到全部运营线路'}).click();
  let configured=await state();
  check('应用全网票价只改普通线，IC 独立票价及分时倍率完整保留',
   configured.schedules.filter(s=>s.lineId!=='ic').every(s=>s.fare===4&&s.peakFareFactor===1.4)&&
   JSON.stringify(configured.schedules.find(s=>s.lineId==='ic'))===JSON.stringify(savedIc));
  await closeFinance();

  await restore({...baseline,civicScore:undefined});
  await run();
  await page.waitForFunction(()=>window.__SZ_OPS.state().snapshot?.lines.length>=17&&window.__SZ_CAMPAIGN.state().game.civicScore>=50);
  await pause();
  await openFinance();
  const dense=await state(),denseMultiplier=await multiplier.textContent();
  check('恢复高覆盖线网后现场评分与授信上调',dense.civicScore>sparse.civicScore&&denseMultiplier!==sparseMultiplier);
  report.civic.dense={score:dense.civicScore,multiplier:denseMultiplier};
  await scene(app,page,'高覆盖线网满意度与授信','04-civic-credit-recovery.png',false);
  await ledger.getByRole('combobox',{name:'高峰票价'}).selectOption('1.4');
  await ledger.getByRole('button',{name:'应用到全部运营线路'}).click();
  await closeFinance();

  await jump(page,[114.057,22.541],13.4);
  await run();
  const ripple=await page.waitForFunction(()=>{
   const snapshot=window.__SZ_OPS.state().snapshot,time=snapshot?.time??0;
   return time>=7*3600&&time<9*3600&&window.__SZ_FARE_RIPPLES?.find(ripple=>
    (String(ripple.raw).split('.')[1]?.length??0)>3&&/¥\d+(\.\d)?$/.test(ripple.label));
  },undefined,{timeout:90000});
  report.ripple=await ripple.jsonValue();
  check('高峰在途列车真实到站，带浮点尾数的实收票款在画布上只显示一位小数',
   report.ripple&&/¥\d+(\.\d)?$/.test(report.ripple.label));
  await scene(app,page,'早高峰进站涟漪及票款精度','05-peak-fare-ripple.png',false);

  await dispatch(page,'1号线');
  await lens.selectOption('od');
  await jump(page,[114.075,22.560],12.5);
  await page.waitForFunction(()=>window.__SZ_OD_LABELS?.length);
  check('OD 与调车同屏时没有新建市民满意度浮窗',await page.getByTestId('civic-satisfaction').count()===0);
  await scene(app,page,'OD 痛点与调车同屏','06-od-and-dispatch.png',false);

  await closeCard();
  await lens.selectOption('none');
  await page.evaluate(()=>window.__SZ_CAMPAIGN.state().set({finaleOpen:true}));
  const finale=page.getByRole('dialog',{name:'总规划师总评'});
  await finale.getByTestId('civic-satisfaction').waitFor();
  check('总评复用满意度分项与实际授信倍率',/授信 ×/.test(await finale.getByTestId('civic-credit-multiplier').textContent()));
  await coverage(page,'终局总评与满意度');
  await shot(page,'07-finale-civic.png');
  await frames(app,page,'终局总评与满意度',false);
  await finale.getByRole('button',{name:'继续自由扩建'}).click();
 }catch(error){
  const failure=path.join(profile,'failure.png');
  await page.screenshot({path:failure}).catch(()=>{});
  report.failureScreenshot=path.relative(root,failure);
  report.failureState=await page.evaluate(()=>{
   const ops=window.__SZ_OPS.state(),campaign=window.__SZ_CAMPAIGN.state(),draft=window.__SZ_STATE();
   return {tool:draft.tool,selection:draft.selection,campaignError:campaign.error,operatingError:ops.error,time:ops.snapshot?.time,
    civic:campaign.game?.civicScore,lines:ops.snapshot?.lines.length,fares:window.__SZ_FARE_RIPPLES};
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
   if(i<2)await shot(page,i===0?'08-portable-exe.png':'09-portable-cmd.png');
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
