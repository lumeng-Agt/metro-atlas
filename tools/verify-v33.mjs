import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {_electron as electron,chromium} from 'playwright';

const root=path.resolve('.');
const {version}=JSON.parse(fs.readFileSync('package.json','utf8'));
const history=JSON.parse(fs.readFileSync('public/data/history.json','utf8'));
const output=path.join(root,'docs','screenshots','v3.3');
const profile=path.join(root,'.cache','verify-v33-'+Date.now());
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
  window.__v33MapErrors=[];
  window.__SZ_MAP.on('error',e=>window.__v33MapErrors.push(e.error?.message||String(e)));
 });
}

async function errors(page){
 report.errors.push(...await page.evaluate(()=>{
  const error=window.__SZ_OPS.state().error;
  return [...(window.__v33MapErrors||[]),...(error?[error]:[])];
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

async function frames(page,scene,drag){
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
  await page.evaluate(h=>window.__SZ_CAMPAIGN.start(h,2026,false,'2026-08-01'),history);
  await waitForService(page);
  await page.getByTestId('city-pulse').locator('summary').click();
  check('2026-08 台风仅限制高架与地面，地下区间照常',await page.getByText(/45 km\/h.*地下区间照常/).isVisible());
  await page.getByTestId('city-pulse').locator('summary').click();
  await coverage(page,'2026 运营');
  await jump(page,[114.064,22.55],12.9);
  await frames(page,'2026 全网运营地图平移',true);

  await page.getByTestId('new-line').click();
  await page.getByLabel('线路名称').fill('混合敷设试验线');
  await page.getByLabel('车辆制式').selectOption('4A');
  const method=page.getByLabel('敷设偏好');
  await method.selectOption('tunnel');
  await jump(page,[114.065,22.568],13.2);
  await clickMap(page,[114.039,22.568]);
  await clickMap(page,[114.057,22.568]);
  await method.selectOption('elevated');
  await clickMap(page,[114.075,22.568]);
  const mixed=page.getByTestId('mixed-mileage');
  await mixed.waitFor();
  check('切换偏好后旧段保持盾构，新段落为高架且新站台为 100 m',await page.evaluate(()=>{
   const [line]=window.__SZ_STATE().blueprint.lines;
   return line.segments.map(s=>s.method).join()==='tunnel,elevated'&&line.stations.every(s=>s.platform===100);
  }));
  const middle=await page.evaluate(async()=>{
   const map=window.__SZ_MAP,[line]=window.__SZ_STATE().blueprint.lines;
   const data=await map.getSource('blueprint').getData();
   return data.features.find(f=>f.properties.id===line.segments[0].id&&f.properties.kind==='rail').geometry.coordinates[32];
  });
  await clickMap(page,middle);
  await page.getByText(/已切为顺路高架 · 节省 ¥/).waitFor();
  check('单段点击切换提供节省造价',await page.evaluate(()=>window.__SZ_STATE().blueprint.lines[0].segments.every(s=>s.method==='elevated')));
  await page.getByRole('button',{name:'套用全线'}).click();
  await method.selectOption('tunnel');
  await page.getByRole('button',{name:'套用全线'}).click();
  check('套用全线才批量改写陆上区间',await page.evaluate(()=>window.__SZ_STATE().blueprint.lines[0].segments.every(s=>s.method==='tunnel')));
  const second=await page.evaluate(async()=>{
   const [line]=window.__SZ_STATE().blueprint.lines;
   const data=await window.__SZ_MAP.getSource('blueprint').getData();
   return data.features.find(f=>f.properties.id===line.segments[1].id&&f.properties.kind==='rail').geometry.coordinates[32];
  });
  await clickMap(page,second);
  await mixed.waitFor();
  await method.selectOption('elevated');
  await page.getByLabel('敷设偏好').hover();
  await page.locator('.atlas-toast').waitFor({state:'hidden'});
  check('地下草稿为虚线，高架为实线',await page.evaluate(async()=>{
   const map=window.__SZ_MAP,data=await map.getSource('blueprint').getData();
   const rails=data.features.filter(f=>f.properties.kind==='rail');
   return map.getPaintProperty('draft-tunnel','line-dasharray').length===2&&
    rails.some(f=>f.properties.method==='tunnel'&&f.properties.draftTunnel)&&
    rails.some(f=>f.properties.method==='elevated'&&!f.properties.draftTunnel);
  }));
  await coverage(page,'混合敷设草稿');
  await shot(page,'01-mixed-alignment.png');
  await frames(page,'全网运营与混合线施工悬停',false);
  await coverage(page,'混合敷设施工悬停');
  await shot(page,'02-build-preview.png');
  await page.getByTestId('open-line').click();
  await page.waitForFunction(()=>window.__SZ_OPS.state().snapshot?.lines.some(l=>l.name==='混合敷设试验线'&&l.trains>0));
  const openingReport=page.getByRole('button',{name:'收起通车简报'});
  if(await openingReport.isVisible())await openingReport.click();
  let card=await dispatch(page,'混合敷设试验线');
  await card.locator('summary').filter({hasText:'编组与站台扩编'}).click();
  check('4 节上线，单列 1,240 人',await card.getByText(/单列 1,240 人 · 最短站台 100 m/).isVisible());
  await coverage(page,'4 节运营调车卡');
  await shot(page,'03-formation-4.png');
  await card.getByRole('button',{name:/四改六扩编改造/}).click();
  await card.getByText(/单列 1,860 人 · 最短站台 140 m/).waitFor();
  await card.getByRole('button',{name:/六改八快线扩编/}).click();
  await card.getByText(/单列 2,480 人 · 最短站台 186 m/).waitFor();
  check('实机 4→6→8 扩编扣两次 CAPEX，线路使用 8A',await page.evaluate(()=>{
   const c=window.__SZ_CAMPAIGN.state().game,l=c.network.lines.find(l=>l.name==='混合敷设试验线');
   return l.formation==='8A'&&c.schedules.find(s=>s.lineId===l.id)?.cars===8&&
    c.entries.filter(e=>e.account==='CAPEX'&&e.amount<0&&e.label.includes(l.name)&&e.label.includes('扩编')).length===2;
  }));
  await shot(page,'04-formation-8.png');
  await card.locator('summary').filter({hasText:'末端退缩与拆线'}).click();
  await card.getByRole('button',{name:/撤除本末端站/}).click();
  await page.waitForFunction(()=>window.__SZ_CAMPAIGN.state().game.network.lines.find(l=>l.name==='混合敷设试验线')?.stations.length===2);
  card=await dispatch(page,'混合敷设试验线');
  await card.locator('summary').filter({hasText:'末端退缩与拆线'}).click();
  await card.getByRole('button',{name:'拆除本线',exact:true}).click();
  const confirmation=card.getByRole('button',{name:/确认拆除 · 回收 ¥/});
  check('整线拆除第一次点击仅显示报价及确认',await confirmation.isVisible()&&await page.evaluate(()=>window.__SZ_CAMPAIGN.state().game.network.lines.length===18));
  await shot(page,'05-demolition-confirmation.png');
  await confirmation.click();
  await page.waitForFunction(()=>window.__SZ_OPS.state().snapshot?.lines.length===17);
  const finance=await page.evaluate(()=>{
   const c=window.__SZ_CAMPAIGN.state().game;
   return {delta:c.cash-(c.openingCash+c.entries.reduce((n,e)=>n+e.amount,0)),
    refunds:c.entries.filter(e=>e.account==='CAPEX'&&e.amount>0)};
  });
  check('撤除末端和拆线各返还一次残值，现金守恒',Math.abs(finance.delta)<1e-7&&finance.refunds.length===2);
  report.demolition=finance;

  await page.evaluate(h=>window.__SZ_CAMPAIGN.start(h,2026),history);
  await waitForService(page);
  const titles=['西部第二快线','梅林关中轴快线','老城与龙华织密','西丽枢纽与科创走廊','坪山成网与大鹏破冰'];
  for(const title of titles){
   await page.getByTestId('fast-forward').click();
   await page.getByTestId('mandate-card').getByRole('heading',{name:new RegExp(title)}).waitFor();
  }
  await page.getByText('查看目标站区').click();
  check('顶栏逐个快进到五期拨款，大鹏目标含溪涌、土洋与葵涌东',
   await page.getByText('溪涌 → 土洋 → 葵涌 → 葵涌东',{exact:true}).isVisible());
  await page.getByRole('button',{name:'定位走廊'}).click();
  await page.waitForFunction(()=>!window.__SZ_MAP.isMoving());
  await page.locator('.atlas-toast').waitFor({state:'hidden'});
  await shot(page,'06-dapeng-mandate.png');
  await page.getByRole('button',{name:'打开收纳'}).click();
  await page.getByRole('button',{name:'阶段对比白皮书'}).click();
  const paper=page.getByRole('dialog',{name:'阶段对比白皮书'});
  check('阶段对比白皮书覆盖 27 项使命',await paper.locator('.atlas-mandate-record').count()===27);
  await paper.getByText(/坪山成网与大鹏破冰/).scrollIntoViewIfNeeded();
  await shot(page,'07-whitepaper.png');
  await page.getByRole('button',{name:'关闭抽屉'}).click();

  const ringRecord=history.records.find(r=>r.id==='sz-line15-build:0');
  await page.evaluate(({history,ringRecord})=>{
   window.__SZ_CAMPAIGN.start(history,2026,true);
   const stations=ringRecord.stations.map((s,i)=>({id:'ring-'+i,name:s.name,position:s.position,angle:0,trackwork:'double',platform:140,
    exits:[s.position,s.position,s.position,s.position]}));
   const segments=stations.map((from,i)=>{
    const to=stations[(i+1)%stations.length];
    return {id:'edge-'+i,from:from.id,to:to.id,method:'tunnel',control:from.position.map((v,j)=>(v+to.position[j])/2)};
   });
   window.__SZ_CAMPAIGN.importDraft({version:1,lines:[{id:'ring',name:'15号线',color:'#65843c',formation:'6A',stations,segments}],passages:[],depots:[]});
   window.__SZ_CAMPAIGN.state().adopt('B');
  },{history,ringRecord});
  await page.waitForFunction(()=>window.__SZ_OPS.state().snapshot?.lines.some(l=>l.id==='ring'&&l.trains>0));
  card=await dispatch(page,'15号线');
  await card.locator('summary').filter({hasText:'末端退缩与拆线'}).click();
  await card.getByRole('button',{name:'解除环线合龙段'}).click();
  await page.waitForFunction(()=>window.__SZ_CAMPAIGN.state().game.network.lines[0]?.segments.length===23);
  check('解环保留 24 站并开放端点延伸',await page.evaluate(()=>window.__SZ_CAMPAIGN.state().game.network.lines[0].stations.length===24));
  await shot(page,'08-ring-reopened.png');
 }catch(error){
  const failure=path.join(profile,'failure.png');
  await page.screenshot({path:failure}).catch(()=>{});
  report.failureScreenshot=path.relative(root,failure);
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
  const port=9633+i,flag='--remote-debugging-port='+port,started=Date.now();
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
