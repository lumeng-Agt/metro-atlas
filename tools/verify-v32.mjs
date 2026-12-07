import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {spawn,spawnSync} from 'node:child_process';
import {_electron as electron,chromium} from 'playwright';

const root=path.resolve('.'),version='3.2.1';
const output=path.join(root,'docs','screenshots','v3.2');
const profile=path.join(root,'.cache','verify-v32-'+Date.now());
const archive=path.join(root,'release-pack','v'+version,'ShenzhenSubwayBuilder-v'+version+'-win-x64.zip');
const history=JSON.parse(fs.readFileSync('public/data/history.json','utf8'));
const report={version,checks:[],shots:[],errors:[],externalRequests:[],mapCoverage:[],performance:[],portable:[],completed:false};
fs.mkdirSync(output,{recursive:true});
const check=(label,pass)=>{assert.ok(pass,label);report.checks.push(label);console.log('PASS',label);};
const record=id=>history.records.find(r=>r.id===id);

async function offline(page){
 page.on('pageerror',error=>report.errors.push(error.message));
 page.on('console',message=>{
  if(message.type()==='error')report.errors.push(message.text());
 });
 page.on('request',request=>{
  if(/^https?:/i.test(request.url()))report.externalRequests.push(request.url());
 });
 const cdp=await page.context().newCDPSession(page);
 await cdp.send('Network.enable');
 await cdp.send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
 await page.reload();
 await page.waitForFunction(()=>window.__SZ_READY&&window.__SZ_MAP?.isStyleLoaded(),undefined,{timeout:90000});
 await page.evaluate(()=>{window.__v32MapErrors=[];window.__SZ_MAP.on('error',event=>window.__v32MapErrors.push(event.error?.message||String(event)));});
}
async function shot(page,name){
 await page.screenshot({path:path.join(output,name)});
 report.shots.push(name);
}
async function coverage(page,scene){
 const map=await page.evaluate(()=>{
  const rects=[...document.querySelectorAll('[data-atlas-chrome],.pitch-control,.atlas-attribution,.atlas-toast,.atlas-more,.terminal-extend,.atlas-story')]
   .map(element=>element.getBoundingClientRect())
   .filter(rect=>rect.width&&rect.height)
   .map(rect=>[Math.max(0,rect.left),Math.min(innerWidth,rect.right),Math.max(0,rect.top),Math.min(innerHeight,rect.bottom)])
   .filter(([left,right,top,bottom])=>right>left&&bottom>top);
  const xs=[...new Set(rects.flatMap(rect=>rect.slice(0,2)))].sort((a,b)=>a-b);
  let covered=0;
  for(let i=1;i<xs.length;i++){
   const bands=rects.filter(([left,right])=>left<xs[i]&&right>xs[i-1]).sort((a,b)=>a[2]-b[2]);
   let bottom=0,height=0;
   for(const band of bands){height+=Math.max(0,band[3]-Math.max(bottom,band[2]));bottom=Math.max(bottom,band[3]);}
   covered+=(xs[i]-xs[i-1])*height;
  }
  return 1-covered/(innerWidth*innerHeight);
 });
 report.mapCoverage.push({scene,share:map});
 check(scene+' 净地图可见 ≥85%（'+(map*100).toFixed(1)+'%）',map>=.85);
}
async function jump(page,center,zoom,pitch=38){
 await page.evaluate(({center,zoom,pitch})=>window.__SZ_MAP.jumpTo({center,zoom,pitch,bearing:0,padding:{top:0,right:0,bottom:0,left:0}}),{center,zoom,pitch});
}
async function move(page,point){
 const at=await page.evaluate(p=>{const q=window.__SZ_MAP.project(p);return [q.x,q.y];},point);
 await page.mouse.move(...at);
 return at;
}
async function clickMap(page,point){await page.mouse.click(...await move(page,point));}
async function start(page,year){
 await page.getByTestId('era-'+year).click();
 await page.getByTestId('start-history').click();
 await page.waitForFunction(()=>!window.__SZ_MAP.isMoving()&&window.__SZ_OPS.state().snapshot,undefined,{timeout:45000});
}
async function menu(page){
 await page.getByRole('button',{name:'打开收纳'}).click();
 await page.getByRole('button',{name:'返回主菜单'}).click();
}
async function frames(page,scene,action){
 await page.evaluate(()=>window.__SZ_PERF.reset());
 await action();
 const perf=await page.evaluate(()=>{
  const frames=window.__SZ_PERF.frames;
  const durations=frames.map(f=>f.cpu).sort((a,b)=>a-b);
  return {fps:(frames.length-1)/(frames.at(-1).at-frames[0].at)*1000,
   p95CpuMs:durations[Math.ceil(durations.length*.95)-1],frames:frames.length};
 });
 report.performance.push({scene,...perf});
 check(scene+' ≥90 FPS（'+perf.fps.toFixed(1)+'）',perf.fps>=90);
}
async function readAccounts(ledger){
 await ledger.getByText('预计月度经营收支',{exact:true}).waitFor();
 return ledger.locator('.atlas-ledger').evaluateAll(rows=>{
  const labels={'票款':'fare','牵引电费':'energy','车站车辆运维':'maintenance',
   '城建债月息':'interest','TOD 物业反哺':'tod','预计月净收支':'net'};
  return Object.fromEntries(rows.flatMap(row=>{
   const key=labels[row.querySelector('span')?.textContent];
   return key?[[key,parseFloat(row.querySelector('b').textContent)]]:[];
  }));
 });
}
async function pauseAt(page,seconds,timeout=90000){
 await page.waitForFunction(target=>{
  const ops=window.__SZ_OPS;
  if((ops.state().snapshot?.time??0)<25200+target)return false;
  ops.set({speed:0});
  return true;
 },seconds,{timeout});
}

function checkAccounts(accounts,period){
 const {fare,energy,maintenance,net}=accounts;
 const coverage=fare/(-energy-maintenance);
 check(period+' · 电费 ¥0.35–0.65 亿、运维 ¥1.5–2.2 亿',
  energy>=-.65&&energy<=-.35&&maintenance>=-2.2&&maintenance<=-1.5);
 check(period+' · 票款 ¥1.45–1.90 亿、覆盖日常支出 65%–85%、月净收支 ¥-1.5 至 +0.5 亿',
  fare>=1.45&&fare<=1.90&&coverage>=.65&&coverage<=.85&&net>=-1.5&&net<=.5);
 return coverage;
}

async function selectLine(page,name){
 await page.getByRole('button',{name:'我的线网与调车'}).click();
 await page.getByRole('button',{name:'调度 '+name,exact:true}).click();
 return page.getByTestId('dispatch-card');
}

async function game(){
 const app=await electron.launch({args:['--no-sandbox',root],env:{...process.env,SZ_CAPTURE:'0',SZ_PROBE:'1',SZ_HIGH_REFRESH:'1',SZ_USER_DATA:profile}});
 const page=await app.firstWindow();
 try{
  page.setDefaultTimeout(30000);
  report.display=await app.evaluate(({BrowserWindow,screen})=>{
   const win=BrowserWindow.getAllWindows()[0];win.setContentSize(1600,980);win.show();win.focus();
   const display=screen.getDisplayMatching(win.getBounds());
   return {refreshHz:display.displayFrequency,scale:display.scaleFactor};
  });
  await offline(page);
  report.viewport=await page.evaluate(()=>[innerWidth,innerHeight]);
  const oldTown=record('sz-initial-cross-2004:0').stations.find(s=>s.name==='老街').position;
  await start(page,1998);
  await page.getByTestId('mandate-build').click();
  await jump(page,oldTown,14.3);
  await move(page,oldTown);
  await page.getByTestId('station-story').waitFor();
  await coverage(page,'1998 建线悬停');
  await shot(page,'01-build.png');
  await page.getByRole('button',{name:'取消建线'}).click();

  await menu(page);
  await start(page,2026);
  await page.keyboard.press('l');
  await page.waitForFunction(()=>window.__SZ_MAP.queryRenderedFeatures({layers:['sim-flow-line']}).length>0);
  await coverage(page,'2026 运营线网与 OD 透镜');
  await shot(page,'02-network-od.png');
  await page.getByRole('combobox',{name:'客流透镜'}).selectOption('none');
  await pauseAt(page,600);
  const pulse=page.getByTestId('city-pulse');
  await pulse.locator('summary').click();
  check('十月通关潮展示实际权重',await pulse.getByText(/客流需求 ×1.8/).isVisible());
  await pulse.locator('summary').click();
  const ledgerButton=page.getByRole('button',{name:/月净收支/});
  await ledgerButton.click();
  const ledger=page.getByRole('dialog',{name:'城市资金账本'});
  report.takeover=await page.evaluate(()=>{
   const c=window.__SZ_CAMPAIGN.state().game;
   return {openingCash:c.openingCash,cash:c.cash,debt:c.debt,tod:c.tod.length,lines:c.network.lines.length};
  });
  check('真实接管账本显示 ¥520 亿启动金、城建债和存量 TOD',
   report.takeover.openingCash===520&&report.takeover.debt>0&&report.takeover.tod>0&&report.takeover.lines===17);
  const opening=await page.evaluate(()=>{
   const s=window.__SZ_OPS.state().snapshot;
   return {elapsedSeconds:s.time-25200,collectedFare:s.fareRevenue,railRidersSample:s.dailyRail,
    riderDisplay:[...document.querySelector('.atlas-live > div span').childNodes]
     .filter(node=>node.nodeType===Node.TEXT_NODE).map(node=>node.textContent).join('')};
  });
  const openingAccounts=await readAccounts(ledger);
  report.openingAccounts={...opening,...openingAccounts};
  report.openingAccounts.coverage=checkAccounts(openingAccounts,'运营约 10 分钟');
  check('首班登车已有实收票款，顶栏客流按 6 倍独立折算',
   opening.collectedFare>0&&opening.riderDisplay?.startsWith((opening.railRidersSample*6/10000).toFixed(2)+' 万人次'));
  await shot(page,'03-finance-fares.png');
  await ledger.getByLabel('票制',{exact:true}).selectOption('flat');
  await ledger.getByLabel('单次票价').selectOption('4');
  await ledger.getByRole('button',{name:'应用到全部运营线路'}).click();
  check('账本统一全网一票制 ¥4',await page.evaluate(()=>{
   const c=window.__SZ_CAMPAIGN.state().game;
   return c.schedules.length===17&&c.schedules.every(s=>s.fareMode==='flat'&&s.fare===4);
  }));
  await page.getByRole('button',{name:'关闭抽屉'}).click();

  const dispatch=await selectLine(page,'2号线');
  await dispatch.locator('summary').filter({hasText:/^跨线贯通/}).click();
  await dispatch.getByRole('button',{name:/跨线贯通直跑 · 8号线/}).click();
  check('2/8 号线莲塘两端均改造，付费贯通',await page.evaluate(()=>{
   const c=window.__SZ_CAMPAIGN.state().game;
   const a=c.network.lines.find(l=>l.name==='2号线'),b=c.network.lines.find(l=>l.name==='8号线');
   return c.schedules.find(v=>v.lineId===a.id)?.through===b.id&&
    a.stations.at(-1).trackwork==='link'&&b.stations[0].trackwork==='link'&&
    c.entries.some(e=>e.label.includes('跨线联络线改造')&&e.amount===-1.6);
  }));
  await shot(page,'04-liantang-through.png');
  await dispatch.locator('summary').filter({hasText:/^跨线贯通/}).click();
  await dispatch.locator('summary').filter({hasText:/^票制与运行方式/}).click();
  await dispatch.getByLabel('票制',{exact:true}).selectOption('distance');
  await dispatch.getByLabel('起步价').selectOption('2');
  await dispatch.getByLabel('里程单价').selectOption('0.16');
  await dispatch.locator('summary').filter({hasText:/^双端小交路/}).click();
  const bounds=await page.evaluate(()=>{
   const line=window.__SZ_CAMPAIGN.state().game.network.lines.find(l=>l.name==='2号线');
   return [line.stations[3].id,line.stations[8].id,line.stations[4].name];
  });
  await dispatch.getByLabel('折返起点').selectOption(bounds[0]);
  await dispatch.getByLabel('折返终点').selectOption(bounds[1]);
  await dispatch.getByRole('button',{name:/应用小交路/}).click();
  await dispatch.locator('summary').filter({hasText:/^双端小交路/}).click();
  await dispatch.locator('summary').filter({hasText:/^大站快车/}).click();
  await dispatch.getByRole('button',{name:/启用大站快车/}).click();
  await dispatch.getByRole('group',{name:'快车停靠站'}).getByRole('button',{name:bounds[2],exact:true}).click();
  check('单线独立票价、双端折返和自选快车停站可同时设置',await page.evaluate(([start,end])=>{
   const c=window.__SZ_CAMPAIGN.state().game,line=c.network.lines.find(l=>l.name==='2号线'),cfg=c.schedules.find(v=>v.lineId===line.id);
   return cfg.fare===2&&cfg.perKm===.16&&cfg.fareMode==='distance'&&cfg.shortTurnStart===start&&cfg.shortTurn===end&&
    cfg.express&&cfg.expressStops.includes(line.stations[4].id)&&c.schedules.some(v=>v.lineId!==line.id&&v.fare===4);
  },bounds));
  await coverage(page,'调度卡展开快车停靠');
  await shot(page,'05-dispatch-express.png');
  await dispatch.getByRole('button',{name:'关闭调车'}).click();
  const peer=await selectLine(page,'8号线');
  await peer.locator('summary').filter({hasText:/^跨线贯通/}).click();
  await peer.getByRole('button',{name:/取消贯通/}).click();
  check('在 8 号线一侧取消同一个贯通服务',await page.evaluate(()=>window.__SZ_CAMPAIGN.state().game.schedules.every(v=>!v.through)));
  await peer.getByRole('button',{name:'关闭调车'}).click();

  const target=await page.evaluate(async ()=>{
   const map=window.__SZ_MAP,network=window.__SZ_CAMPAIGN.state().game.network;
   const line=network.lines.find(l=>l.name==='1号线'),from=line.stations.find(s=>s.name==='竹子林');
   const edge=line.segments.find(e=>e.from===from.id);
   const feature=(await map.getSource('blueprint').getData()).features.find(e=>e.properties.id===edge.id&&e.properties.kind==='rail');
   return {id:edge.id,line:line.id,point:feature.geometry.coordinates[32],count:line.stations.length};
  });
  await jump(page,target.point,15.1);
  await page.waitForFunction(({id,point})=>{
   const map=window.__SZ_MAP,p=map.project(point);
   return map.queryRenderedFeatures(p,{layers:['rail']}).some(f=>f.properties.id===id);
  },target);
  await clickMap(page,target.point);
  const inspector=page.getByTestId('segment-card');
  await inspector.getByRole('button',{name:'地下 X-Ray 精修'}).click();
  await shot(page,'06-infill-xray.png');
  await inspector.getByRole('button',{name:'在此区间增设新站'}).click();
  await page.waitForFunction(({line,count,id})=>{
   const network=window.__SZ_CAMPAIGN.state().game.network,l=network.lines.find(l=>l.id===line);
   const selection=window.__SZ_STATE().selection;
   return l.stations.length===count+1&&!l.segments.some(e=>e.id===id)&&selection?.kind==='station'&&
    Object.hasOwn(window.__SZ_OPS.state().snapshot?.stationQueues||{},selection.id);
  },target);
  check('实机 X-Ray 区间增站付费，Worker 热更新',await page.evaluate(()=>window.__SZ_CAMPAIGN.state().game.entries.some(e=>e.label.includes('· 增设 ')&&e.amount<0)));
  await page.getByRole('button',{name:'关闭调车'}).click();

  await page.evaluate(h=>window.__SZ_CAMPAIGN.start(h,2026),history);
  await page.waitForFunction(()=>window.__SZ_OPS.state().snapshot?.pulse?.month===2026*12+9);
  await page.getByRole('button',{name:'4×',exact:true}).click();
  await pauseAt(page,7200);
  const peak=await page.evaluate(()=>{
   const s=window.__SZ_OPS.state().snapshot;
   return {elapsedSeconds:s.time-25200,maxQueue:Math.max(...Object.values(s.stationQueues)),
    maxLoad:Math.max(...s.sections.map(section=>section.load??0)),boardings:
     Object.values(s.stationTraffic).reduce((a,b)=>a+b,0)};
  });
  await page.getByTestId('peak-alert').waitFor();
  await page.getByRole('combobox',{name:'客流透镜'}).selectOption('load');
  await page.waitForFunction(()=>window.__SZ_MAP.queryRenderedFeatures({layers:['sim-flow-line']}).length>0);
  check('满密度客流恢复高峰告警、满载热力与站点乘车计数',peak.maxQueue>=720&&peak.maxLoad>=.85&&peak.boardings>0);
  await page.getByRole('combobox',{name:'客流透镜'}).selectOption('none');
  await ledgerButton.click();
  const stable=await readAccounts(ledger);
  report.stableAccounts={...peak,...stable};
  report.stableAccounts.coverage=checkAccounts(stable,'运营约 2 小时');
  await page.getByRole('button',{name:'关闭抽屉'}).click();

  await page.evaluate(h=>window.__SZ_CAMPAIGN.start(h,2026,false,'2026-08-01'),history);
  await page.waitForFunction(()=>!window.__SZ_MAP.isMoving()&&window.__SZ_OPS.state().snapshot?.pulse?.month===2026*12+7);
  await pulse.locator('summary').click();
  check('八月预警说明高架 45 km/h 与地面公交阻抗',await pulse.getByText(/45 km\/h.*×1.55/).isVisible());
  await shot(page,'07-typhoon.png');
  await pulse.locator('summary').click();
  await page.evaluate(()=>{
   window.__v321August=null;
   const observe=()=>{
    const s=window.__SZ_OPS.state().snapshot?.pulse;
    if(s?.month===2026*12+7)window.__v321August=s;
    if(window.__SZ_CAMPAIGN.state().game.month===7||s?.month===2026*12+7)requestAnimationFrame(observe);
   };
   observe();
  });
  await page.getByRole('button',{name:'4×',exact:true}).click();
  await page.waitForFunction(()=>window.__SZ_CAMPAIGN.state().game.month===8&&
   window.__SZ_OPS.state().snapshot?.pulse?.month===2026*12+8,undefined,{timeout:60000});
  const typhoon=await page.evaluate(()=>({
   observed:window.__v321August,reward:window.__SZ_CAMPAIGN.state().game.entries.find(e=>e.label.includes('抗台保通嘉奖'))?.amount??0
  }));
  check('八月嘉奖按重点站候车峰值 900 人阈值结算',typhoon.observed?.affectedStations>0&&
   typhoon.reward===(typhoon.observed.peakQueue<900?18:0));
  report.typhoon=typhoon;
  await page.getByRole('button',{name:'1×',exact:true}).click();

  await jump(page,[114.064,22.55],12.9);
  await frames(page,'运营地图平移',async()=>{
   await page.mouse.move(575,447);
   await page.mouse.down();
   for(let i=0;i<76;i++){await page.mouse.move(575+i*3,447+Math.sin(i/8)*30);await page.waitForTimeout(23);}
   await page.mouse.up();
  });
  await jump(page,[114.064,22.55],12.9);
  await page.getByTestId('new-line').click();
  await clickMap(page,[114.05,22.55]);
  await page.waitForFunction(()=>window.__SZ_STATE().blueprint.lines.some(l=>l.stations.length===1));
  await page.waitForTimeout(650);
  await frames(page,'运营线网与新线施工预览',async()=>{
   for(let i=0;i<76;i++){await page.mouse.move(625+i*3,453+Math.sin(i/8)*76);await page.waitForTimeout(23);}
  });
  await coverage(page,'运营线网与施工预览');
  await shot(page,'08-construction-under-service.png');
  check('地图与运营 Worker 无运行错误',await page.evaluate(()=>!window.__SZ_OPS.state().error&&!window.__v32MapErrors.length));
 }catch(error){
  report.failureState=await page.evaluate(()=>{
   const ops=window.__SZ_OPS?.state(),state=window.__SZ_STATE?.(),g=window.__SZ_CAMPAIGN?.state();
   return {tool:state?.tool,selection:state?.selection,notice:state?.notice,campaignError:g?.error,
    operationError:ops?.error,snapshotTime:ops?.snapshot?.time,pulse:ops?.snapshot?.pulse,year:g?.game?.year,month:g?.game?.month};
  }).catch(()=>null);
  await page.screenshot({path:path.join(profile,'failure.png')}).catch(()=>{});
  throw error;
 }finally{
  report.errors.push(...await page.evaluate(()=>window.__v32MapErrors||[]).catch(()=>[]));
  await app.close();
 }
}

async function portable(){
 const extracted=path.join(profile,'unpacked');
 const unzip=spawnSync('python',['-c','import sys,zipfile; z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; z.extractall(sys.argv[2]); print(len(z.namelist()))',archive,extracted],{encoding:'utf8'});
 assert.equal(unzip.status,0,unzip.stderr||String(unzip.error));
 report.archive={entries:Number(unzip.stdout.trim()),bytes:fs.statSync(archive).size,sha256:createHash('sha256').update(fs.readFileSync(archive)).digest('hex')};
 check('独立免安装 ZIP 全文件 CRC 与解压通过',report.archive.entries>0);
 const executable=path.join(extracted,'ShenzhenSubwayBuilder','ShenzhenSubwayBuilder.exe');
 for(const [i,entry] of [path.basename(executable),'开始游戏.cmd'].entries()){
  const port=9561+i,flag='--remote-debugging-port='+port,started=Date.now();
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
   await page.getByTestId('start-history').waitFor();
   report.portable.push({entry,startMs:Date.now()-started});
   await offline(page);
   await page.getByTestId('start-sandbox').click();
   await page.getByTestId('new-line').click();
   await jump(page,[114.07,22.545],13.8);
   await clickMap(page,[114.062,22.543]);await clickMap(page,[114.078,22.544]);
   await page.getByTestId('open-line').click();
   await page.waitForFunction(()=>window.__SZ_CAMPAIGN.state().game.network.lines.length===1);
   check('解压后运行 '+entry+'，离线修轨通车',await page.evaluate(()=>window.__SZ_CAMPAIGN.state().game.infinite));
   await shot(page,i===0?'09-portable-exe.png':'10-portable-cmd.png');
   report.errors.push(...await page.evaluate(()=>window.__v32MapErrors));
  }finally{await page?.close().catch(()=>{});await browser?.close().catch(()=>{});child.kill();}
 }
}

try{
 if(!process.argv.includes('--portable-only'))await game();
 if(!process.argv.includes('--game-only'))await portable();
 check('零外网请求、零运行报错',!report.externalRequests.length&&!report.errors.length);
 report.completed=true;
}catch(error){report.failure=error.stack||String(error);console.error(report.failure);process.exitCode=1;}
finally{
 const file=process.argv.includes('--game-only')?'game-verification.json':process.argv.includes('--portable-only')?'package-verification.json':'verification.json';
 fs.writeFileSync(path.join(output,file),JSON.stringify(report,null,2)+'\n');
}
