import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {_electron as electron,chromium} from 'playwright';

const root=path.resolve('.');
const {version}=JSON.parse(fs.readFileSync('package.json','utf8'));
const history=JSON.parse(fs.readFileSync('public/data/history.json','utf8'));
const output=path.join(root,'docs','screenshots','v3.4');
const profile=path.join(root,'.cache','verify-v34-'+Date.now());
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
 page.on('request',request=>{if(/^https?:/i.test(request.url()))report.externalRequests.push(request.url());});
 const cdp=await page.context().newCDPSession(page);
 await cdp.send('Network.enable');
 await cdp.send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
 await page.reload();
 await page.waitForFunction(()=>window.__SZ_READY&&window.__SZ_MAP?.isStyleLoaded(),undefined,{timeout:90000});
 await page.evaluate(()=>{
  window.__v34MapErrors=[];
  window.__SZ_MAP.on('error',e=>window.__v34MapErrors.push(e.error?.message||String(e)));
 });
}

async function errors(page){
 report.errors.push(...await page.evaluate(()=>{
  const error=window.__SZ_OPS.state().error;
  return [...(window.__v34MapErrors||[]),...(error?[error]:[])];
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

async function stationCard(page,lineId,name){
 await page.getByRole('button',{name:'我的线网与调车'}).click();
 const row=page.locator('[data-line-id="'+lineId+'"]');
 await row.getByRole('button',{name:'定位车站',exact:true}).click();
 await row.getByRole('button',{name:new RegExp('^'+name)}).click();
 return page.getByTestId('dispatch-card');
}

async function trainClick(page,atStation){
 const point=await page.evaluate(async atStation=>{
  const map=window.__SZ_MAP,snapshot=window.__SZ_OPS.state().snapshot;
  const features=(await map.getSource('blueprint').getData()).features;
  const stations=features.filter(f=>f.properties.kind==='station');
  const trains=snapshot.trains;
  for(let i=0;i<trains.length;i+=8){
   const point=[trains[i+1],trains[i+2]];
   if(atStation){
    const dwelling=snapshot.announcements[trains[i]]?.dwelling;
    if(dwelling&&stations.some(s=>Math.hypot(s.geometry.coordinates[0]-point[0],s.geometry.coordinates[1]-point[1])<.00002))return point;
   }else if(trains[i+6]>1&&stations.every(s=>Math.hypot(s.geometry.coordinates[0]-point[0],s.geometry.coordinates[1]-point[1])>.0025)){
    return point;
   }
  }
 },atStation);
 assert.ok(point,atStation?'停靠列车样本':'区间在途列车样本');
 await jump(page,point,14.6);
 const layer=atStation?'stations':'rail';
 await page.waitForFunction(({point,layer})=>{
  const map=window.__SZ_MAP,p=map.project(point);
  return map.queryRenderedFeatures([[p.x-8,p.y-8],[p.x+8,p.y+8]],{layers:[layer]}).length>0;
 },{point,layer});
 await clickMap(page,point);
 const card=page.getByTestId('dispatch-card');
 await card.waitFor();
 check(atStation?'列车停靠位置点击车站，打开调车且不锁镜头':'点击在途列车所在区间，打开区间检视和调车',
  await page.evaluate(()=>!window.__SZ_OPS.state().cameraFollow&&['station','segment'].includes(window.__SZ_STATE().selection?.kind))&&
  (atStation||await card.getByTestId('segment-card').isVisible()));
 await card.getByRole('button',{name:'关闭调车'}).click();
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
  await page.getByRole('button',{name:'4×',exact:true}).click();
  await page.waitForFunction(()=>{
   const snapshot=window.__SZ_OPS.state().snapshot;
   return snapshot?.lines.some(l=>l.waiting>=120&&l.dailyRiders>0)&&
    Object.values(snapshot.announcements).some(a=>a.dwelling);
  });
  await page.getByRole('button',{name:'暂停',exact:true}).click();
  await page.waitForFunction(()=>window.__SZ_OPS.state().snapshot?.speed===0);
  await trainClick(page,true);
  await trainClick(page,false);

  await page.getByRole('button',{name:'我的线网与调车'}).click();
  const drawer=page.getByRole('dialog',{name:'我的线网与调车'});
  const sort=drawer.getByLabel('线网体检排序');
  for(const order of ['peakLoad','dailyRiders','monthlyNet']){
   await sort.selectOption(order);
   const ids=await drawer.locator('.network-list > [data-line-id]').evaluateAll(rows=>rows.map(row=>row.dataset.lineId));
   const values=await page.evaluate(({ids,order})=>ids.map(id=>window.__SZ_OPS.state().snapshot.lines.find(l=>l.id===id)[order]),{ids,order});
   check('体检榜按 '+order+' 降序',values.length===17&&values.every((value,i)=>!i||value<=values[i-1]));
  }
  await sort.selectOption('number');
  const ranks=await drawer.locator('.network-list > [data-line-id] input:not([type=color])').evaluateAll(inputs=>inputs.map(i=>i.value));
  check('线网按线号自然排序',ranks.indexOf('2号线')<ranks.indexOf('10号线'));
  await sort.selectOption('peakLoad');
  await shot(page,'01-line-health-rankings.png');
  const bottleneck=drawer.getByRole('button',{name:/瓶颈站 ·/}).first();
  const bottleneckName=(await bottleneck.innerText()).split(' · ')[1];
  await bottleneck.click();
  const card=page.getByTestId('dispatch-card');
  await card.getByRole('heading',{name:bottleneckName,exact:true}).waitFor();
  const diagnosis=card.getByTestId('station-diagnosis');
  check('排行榜一键定位到瓶颈站，打开候车去向与处方',await diagnosis.isVisible()&&
   await diagnosis.getByRole('listitem').count()>0);
  await page.waitForFunction(()=>!window.__SZ_MAP.isMoving());
  await coverage(page,'瓶颈站调车与治堵处方');
  await shot(page,'02-station-diagnosis.png');
  const prescription=card.locator('.dispatch-diagnostics button').filter({hasText:/加密|增购/}).first();
  const before=await page.evaluate(()=>{
   const c=window.__SZ_CAMPAIGN.state().game;
   return {schedules:JSON.stringify(c.schedules),revision:window.__SZ_OPS.state().snapshot.revision};
  });
  await prescription.click();
  await page.waitForFunction(prior=>{
   const c=window.__SZ_CAMPAIGN.state().game;
   return JSON.stringify(c.schedules)!==prior.schedules&&window.__SZ_OPS.state().snapshot.revision>prior.revision;
  },before);
  check('处方按钮更新真实调度并热更新运营',true);
  await card.getByRole('button',{name:'关闭调车'}).click();

  await page.getByRole('button',{name:'1×',exact:true}).click();
  await page.getByTestId('new-line').click();
  const method=page.getByLabel('敷设偏好');
  await method.selectOption('tunnel');
  await jump(page,[114.065,22.568],13.2);
  await clickMap(page,[114.039,22.568]);await clickMap(page,[114.057,22.568]);
  await method.selectOption('elevated');
  await clickMap(page,[114.075,22.568]);
  await page.getByTestId('mixed-mileage').waitFor();
  await method.hover();
  await coverage(page,'混合敷设草稿');
  await shot(page,'03-mixed-draft.png');
  await frames(app,page,'全网运营与施工悬停',false);
  await coverage(page,'混合敷设施工悬停');
  await shot(page,'04-build-hover.png');

  await page.evaluate(h=>{
   const campaign=window.__SZ_CAMPAIGN;
   campaign.start(h,2026,true);
   const points=[[114.039,22.568],[114.057,22.568],[114.075,22.568],[114.093,22.568],[114.112,22.568]];
   const names=['梅林西','梅林中','梅林分岔','银湖西','银湖东'];
   const stations=points.map((point,i)=>({id:'main-'+i,name:names[i],position:point,angle:0,trackwork:'double',platform:140,
    exits:[point,point,point,point]}));
   const segments=stations.slice(1).map((to,i)=>{
    const from=stations[i];
    return {id:'main-e'+i,from:from.id,to:to.id,method:'tunnel',control:from.position.map((v,j)=>(v+to.position[j])/2)};
   });
   campaign.importDraft({version:1,lines:[{id:'verification-main',name:'2号线',color:'#327d68',formation:'6A',stations,segments}],passages:[],depots:[]});
   campaign.state().adopt('B');
  },history);
  await page.waitForFunction(()=>window.__SZ_OPS.state().snapshot?.lines.some(l=>l.id==='verification-main'&&l.trains>0));
  const main=await stationCard(page,'verification-main','梅林分岔');
  await main.locator('summary').filter({hasText:'中间站拆分与支线'}).click();
  await main.getByRole('button',{name:'从此站引出支线'}).click();
  await page.getByLabel('线路名称').waitFor();
  const branch=await page.evaluate(()=>{
   const draft=window.__SZ_STATE().blueprint;
   return draft.lines[0].name==='2号线支线'&&draft.lines[0].formation==='6A'&&draft.passages[0]?.to==='main-2';
  });
  check('中间站一键创建同制式支线草稿并预接付费区',branch);
  await jump(page,[114.075,22.581],13.7);
  await clickMap(page,[114.076,22.594]);
  await page.getByTestId('open-line').click();
  await page.waitForFunction(()=>window.__SZ_OPS.state().snapshot?.lines.some(l=>l.name==='2号线支线'&&l.trains>0));
  await stationCard(page,'verification-main','梅林分岔');
  await card.locator('summary').filter({hasText:'Y 字支线直通交路'}).click();
  await card.getByRole('button',{name:/启用 Y 字直通 · ¥1.60 亿/}).click();
  await card.getByText('Y 字支线直通交路 · 2:1',{exact:true}).waitFor();
  check('干线以 2:1 启用直通，两端联络配线计入 CAPEX',await page.evaluate(()=>{
   const c=window.__SZ_CAMPAIGN.state().game,service=c.schedules.find(s=>s.lineId==='verification-main')?.yService;
   return service?.ratio===2&&c.entries.some(e=>e.account==='CAPEX'&&e.amount===-1.6&&e.label.includes('Y 字支线联络线'));
  }));
  await page.getByRole('button',{name:'2×',exact:true}).click();
  await page.waitForFunction(()=>Object.keys(window.__SZ_OPS.state().snapshot?.trainLinks||{}).length>0);
  check('运营 Worker 实际派发跨越 Y 字联络区间的列车',true);
  await page.getByRole('button',{name:'1×',exact:true}).click();
  await shot(page,'05-y-service-2-to-1.png');
  await card.getByRole('button',{name:'关闭调车'}).click();
  await dispatch(page,'2号线支线');
  await card.locator('summary').filter({hasText:'Y 字支线直通交路'}).click();
  await card.getByLabel('干线直通端').selectOption('end');
  await card.getByLabel('主支线发车比例').selectOption('1');
  await card.getByRole('button',{name:'应用直通设置'}).click();
  check('在支线调车卡改为终点端、1:1 原配线复用',await page.evaluate(()=>{
   const c=window.__SZ_CAMPAIGN.state().game,y=c.schedules.find(s=>s.lineId==='verification-main')?.yService;
   return y?.mainEnd==='end'&&y.ratio===1&&c.entries.filter(e=>e.label.includes('Y 字支线联络线')).length===1;
  }));
  await shot(page,'06-y-service-1-to-1.png');
  await card.getByRole('button',{name:'取消 Y 字直通 · 恢复独立运行'}).click();
  await card.getByRole('button',{name:'关闭调车'}).click();
  await stationCard(page,'verification-main','梅林分岔');
  await card.locator('summary').filter({hasText:'中间站拆分与支线'}).click();
  await shot(page,'07-split-action.png');
  const balance=await page.evaluate(()=>window.__SZ_CAMPAIGN.state().game.cash);
  await card.getByRole('button',{name:'在此站拆分为两条线'}).click();
  await page.waitForFunction(()=>window.__SZ_OPS.state().snapshot?.lines.length===3);
  check('实机拆分保留前后各三站、新增付费换乘、现金守恒',await page.evaluate(balance=>{
   const c=window.__SZ_CAMPAIGN.state().game,front=c.network.lines.find(l=>l.id==='verification-main');
   const rear=c.network.lines.find(l=>l.name==='2号线后段');
   return front.stations.length===3&&rear.stations.length===3&&c.cash===balance&&
    c.network.passages.some(p=>p.from==='main-2'&&p.to===rear.stations[0].id);
  },balance));
  await page.getByRole('button',{name:'我的线网与调车'}).click();
  await shot(page,'08-split-network.png');
 }catch(error){
  const failure=path.join(profile,'failure.png');
  await page.screenshot({path:failure}).catch(()=>{});
  report.failureScreenshot=path.relative(root,failure);
  report.failureState=await page.evaluate(()=>{
   const ops=window.__SZ_OPS.state(),campaign=window.__SZ_CAMPAIGN.state();
   return {tool:window.__SZ_STATE().tool,selection:window.__SZ_STATE().selection,notice:window.__SZ_STATE().notice,
    campaignError:campaign.error,operatingError:ops.error,time:ops.snapshot?.time};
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
  const port=9643+i,flag='--remote-debugging-port='+port,started=Date.now();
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
   await shot(page,i===0?'09-portable-exe.png':'10-portable-cmd.png');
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
