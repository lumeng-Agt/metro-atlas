import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {spawn,spawnSync} from 'node:child_process';
import {_electron as electron,chromium} from 'playwright';

const root=path.resolve('.'),version='3.1.0';
const output=path.join(root,'docs','screenshots','v3.1');
const profile=path.join(root,'.cache','verify-v31-'+Date.now());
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
 await page.evaluate(()=>{window.__v31MapErrors=[];window.__SZ_MAP.on('error',event=>window.__v31MapErrors.push(event.error?.message||String(event)));});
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
const geoCount=async(page,source)=>page.evaluate(async id=>(await window.__SZ_MAP.getSource(id).getData()).features.length,source);

async function game(){
 const app=await electron.launch({args:['--no-sandbox',root],env:{...process.env,SZ_CAPTURE:'0',SZ_PROBE:'1',SZ_HIGH_REFRESH:'1',SZ_USER_DATA:profile}});
 try{
  const page=await app.firstWindow();
  page.setDefaultTimeout(30000);
  report.display=await app.evaluate(({BrowserWindow,screen})=>{
   const win=BrowserWindow.getAllWindows()[0];win.setContentSize(1600,980);win.show();win.focus();
   const display=screen.getDisplayMatching(win.getBounds());
   return {refreshHz:display.displayFrequency,scale:display.scaleFactor};
  });
  report.viewport=await page.evaluate(()=>[innerWidth,innerHeight]);
  await offline(page);
  await start(page,1998);
  await page.getByTestId('mandate-build').click();
  const name=page.getByLabel('线路名称',{exact:true});
  check('使用当前使命线名并提供 32 个候选',await name.inputValue()==='1号线'&&await page.locator('#atlas-line-names option').count()===32);
  await name.fill('深南试验线');
  const oldTown=record('sz-initial-cross-2004:0').stations.find(s=>s.name==='老街').position;
  await jump(page,oldTown,14.3);
  await move(page,oldTown);
  const story=page.getByTestId('station-story');
  await story.waitFor();
  check('建造客流与老街史实位于同一张悬停卡',await story.evaluate(el=>!!el.closest('.station-hover'))&&await page.locator('.atlas-story').count()===0);
  await coverage(page,'建线悬停');
  await shot(page,'01-build-story-and-line-name.png');
  await clickMap(page,oldTown);
  check('改名后继续落站',await page.evaluate(()=>window.__SZ_STATE().blueprint.lines[0].name==='深南试验线'&&window.__SZ_STATE().blueprint.lines[0].stations.length===1));
  await page.getByRole('button',{name:'取消建线'}).click();

  await menu(page);
  await start(page,2026);
  const lens=page.getByRole('combobox',{name:'客流透镜'});
  await page.keyboard.press('l');
  assert.equal(await lens.inputValue(),'od');
  await page.waitForFunction(()=>window.__SZ_MAP.queryRenderedFeatures({layers:['sim-flow-line']}).length>0);
  await coverage(page,'历史剧本与 OD 透镜');
  await shot(page,'02-od-lens.png');
  await page.keyboard.press('l');
  assert.equal(await lens.inputValue(),'load');
  await page.waitForFunction(()=>window.__SZ_MAP.queryRenderedFeatures({layers:['sim-flow-line']}).length>0&&window.__SZ_OPS.state().snapshot.sections.some(s=>s.load>0),undefined,{timeout:60000});
  await shot(page,'03-load-lens.png');
  await page.keyboard.press('l');
  assert.equal(await lens.inputValue(),'iso30');
  await jump(page,[114.029,22.609],12.4);
  await clickMap(page,[114.029,22.609]);
  await page.waitForFunction(()=>{const f=window.__SZ_MAP.queryRenderedFeatures({layers:['sim-iso-fill']});return f.length>0&&f.every(v=>v.properties.minutes===30);});
  check('L 循环可绘制 OD、载客率、30 分钟等时圈及图例',await page.getByTestId('lens-legend').isVisible()&&await geoCount(page,'sim-iso')>0);
  await shot(page,'04-iso30-lens.png');
  await page.keyboard.press('l');
  check('关闭透镜后图例与图层清空',await lens.inputValue()==='none'&&await page.getByTestId('lens-legend').count()===0);
  const alert=page.getByTestId('peak-alert');
  await page.getByRole('button',{name:'4×',exact:true}).click();
  await alert.waitFor({timeout:90000});
  await page.getByRole('button',{name:'暂停',exact:true}).click();
  const alertText=await alert.innerText();
  await shot(page,'05-peak-congestion.png');
  await alert.click();
  const dispatch=page.getByTestId('dispatch-card');
  await dispatch.waitFor();
  const station=await dispatch.getByRole('heading').textContent();
  check('实客流候车达到 720 人，告警跳转至瓶颈站调车',alertText.includes(station)&&await page.evaluate(()=>{
   const id=window.__SZ_STATE().selection.id;
   return window.__SZ_OPS.state().snapshot.stationQueues[id]>=720;
  }));
  await dispatch.getByRole('button',{name:/站厅便民商业/}).click();
  await dispatch.getByRole('button',{name:/深铁枢纽综合体.*补差.*6\.0/}).waitFor();
  await shot(page,'06-community-tod.png');
  await dispatch.getByRole('button',{name:/深铁枢纽综合体.*补差/}).click();
  await dispatch.getByRole('button',{name:/深铁枢纽综合体.*已运营/}).waitFor();
  await coverage(page,'调车及站点 TOD');
  await shot(page,'07-hub-tod.png');
  await dispatch.getByRole('button',{name:'关闭调车'}).click();

  await page.getByRole('button',{name:'我的线网与调车'}).click();
  await page.getByRole('button',{name:'调度 6号线',exact:true}).click();
  await dispatch.getByText('车辆段与存车位').click();
  const old=await dispatch.locator('.dispatch-storage').innerText();
  await dispatch.getByRole('button',{name:/增购 1 列/}).click();
  check('增购列车按 ¥0.35 亿入账',await page.evaluate(()=>{
   const entries=window.__SZ_CAMPAIGN.state().game.entries;
   return entries.some(e=>e.label==='购置新列车'&&e.amount===-.35);
  }));
  await dispatch.getByRole('button',{name:/一键配建标准车辆段/}).click();
  const standard=dispatch.getByRole('button',{name:/标准车辆段.*12 列位 \/ 上盖 TOD/});
  await standard.waitFor();
  const next=await dispatch.locator('.dispatch-storage').innerText();
  check('实机一键车辆段扩容 12 个列位，并提供手绘入口',+next.match(/上限 (\d+)/)[1]-+old.match(/上限 (\d+)/)[1]===12&&await dispatch.getByRole('button',{name:'手绘选址建车辆段'}).isVisible());
  await shot(page,'07b-connected-depot.png');
  await standard.click();
  const tower=page.getByRole('button',{name:/车辆段上盖超级城/});
  await tower.click();
  await page.getByRole('button',{name:/车辆段上盖超级城.*已运营/}).waitFor();
  check('便民商业补差升级枢纽，已接轨车辆段可投资上盖',await page.evaluate(()=>{
   const c=window.__SZ_CAMPAIGN.state().game;
   return c.tod.length===2&&c.tod.some(t=>t.tier==='hub'&&t.cost===8)&&c.tod.some(t=>t.tier==='depot'&&t.cost===16);
  }));
  await shot(page,'08-depot-supercity.png');
  await page.getByRole('button',{name:/月净收支/}).click();
  const ledger=page.getByRole('dialog',{name:'城市资金账本'});
  check('资金账本显示授信、利率和分项收支',await ledger.getByText('当前年利率',{exact:false}).isVisible()&&await ledger.getByText('TOD 物业反哺',{exact:true}).isVisible());
  await shot(page,'09-credit-and-cash-flow.png');
  await page.getByRole('button',{name:'关闭抽屉'}).click();
  await page.getByRole('button',{name:'打开收纳'}).click();
  await page.getByRole('button',{name:'阶段对比白皮书'}).click();
  check('阶段白皮书显示评级徽章、运行实测与基准',await page.locator('.atlas-mandate-record .atlas-grade').count()===22&&await page.getByText(/单圈 待通车 \/ ≤ 46 分/).isVisible());
  await shot(page,'10-mandate-whitepaper.png');
  await page.getByRole('button',{name:'关闭抽屉'}).click();

  const plan=record('sz-line15-build:0');
  const stations=plan.stations.map((s,i)=>({id:'ring-'+i,name:s.name,position:s.position,angle:0,trackwork:'double',platform:140,exits:Array.from({length:4},()=>s.position)}));
  const segments=stations.slice(1).map((to,i)=>({id:'ring-e'+i,from:stations[i].id,to:to.id,method:'auto',control:to.position.map((n,axis)=>(n+stations[i].position[axis])/2)}));
  const ring={version:1,lines:[{id:'v31-ring',name:'15号线',formation:'6A',color:plan.color,stations,segments}],passages:[],depots:[]};
  await page.evaluate(blueprint=>{const c=window.__SZ_CAMPAIGN;c.importDraft(blueprint);c.saveSlot('实机环线草稿');c.loadSlot('实机环线草稿');},ring);
  await jump(page,[113.8725,22.528],14.3,0);
  await move(page,stations[0].position);
  await page.getByRole('status').filter({hasText:'跨湾海底盾构'}).waitFor();
  await shot(page,'11-cross-bay-shield.png');
  await page.getByRole('button',{name:'盾构合龙',exact:true}).click();
  check('15 号线 24 站原位盾构合龙',await page.evaluate(()=>{
   const line=window.__SZ_STATE().blueprint.lines[0];
   return line.stations.length===24&&line.segments.length===24&&line.segments.at(-1).method==='tunnel';
  }));
  await page.getByTestId('open-line').click();
  await page.waitForFunction(()=>window.__SZ_OPS.state().snapshot?.lines.some(l=>l.id==='v31-ring'&&l.trains===6),undefined,{timeout:35000});
  await shot(page,'12-ring-in-service.png');

  await jump(page,[114.064,22.55],12.9);
  await page.getByRole('button',{name:'1×',exact:true}).click();
  await page.getByTestId('new-line').click();
  await clickMap(page,[114.05,22.55]);
  await page.waitForFunction(()=>window.__SZ_STATE().blueprint.lines.some(l=>l.stations.length===1));
  await page.waitForTimeout(650);
  await page.evaluate(()=>window.__SZ_PERF.reset());
  for(let i=0;i<76;i++){await page.mouse.move(625+i*3,453+Math.sin(i/8)*76);await page.waitForTimeout(23);}
  const performance=await page.evaluate(()=>{
   const frames=window.__SZ_PERF.frames,durations=frames.map(frame=>frame.cpu).sort((a,b)=>a-b);
   return {fps:(frames.length-1)/(frames.at(-1).at-frames[0].at)*1000,p95CpuMs:durations[Math.ceil(durations.length*.95)-1],frames:frames.length};
  });
  report.performance.push(performance);
  await coverage(page,'全网运营与新线施工预览');
  check('施工拖动达到 90 FPS，P95 帧内工作低于 8ms',performance.fps>=90&&performance.p95CpuMs<8);
  check('地图与运营 Worker 无运行错误',await page.evaluate(()=>!window.__SZ_OPS.state().error&&!window.__v31MapErrors.length));
  report.errors.push(...await page.evaluate(()=>window.__v31MapErrors));
 }catch(error){
  const page=await app.firstWindow();
  report.failureState=await page.evaluate(()=>{
   const ops=window.__SZ_OPS?.state(),state=window.__SZ_STATE?.(),g=window.__SZ_CAMPAIGN?.state();
   return {tool:state?.tool,selection:state?.selection,notice:state?.notice,campaignError:g?.error,
    operationError:ops?.error,snapshotTime:ops?.snapshot?.time,layer:ops?.layer,
    largestQueues:ops?.snapshot?.lines.map(l=>[l.name,l.bottleneck,l.waiting]).sort((a,b)=>b[2]-a[2]).slice(0,5)};
  }).catch(()=>null);
  await page.screenshot({path:path.join(profile,'failure.png')}).catch(()=>{});
  throw error;
 }finally{await app.close();}
}

async function portable(){
 const extracted=path.join(profile,'unpacked');
 const unzip=spawnSync('python',['-c','import sys,zipfile; z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; z.extractall(sys.argv[2]); print(len(z.namelist()))',archive,extracted],{encoding:'utf8'});
 assert.equal(unzip.status,0,unzip.stderr||String(unzip.error));
 report.archive={entries:Number(unzip.stdout.trim()),bytes:fs.statSync(archive).size,sha256:createHash('sha256').update(fs.readFileSync(archive)).digest('hex')};
 check('独立免安装 ZIP 全文件 CRC 与解压通过',report.archive.entries>0);
 const executable=path.join(extracted,'ShenzhenSubwayBuilder','ShenzhenSubwayBuilder.exe');
 for(const [i,entry] of [path.basename(executable),'开始游戏.cmd'].entries()){
  const port=9541+i,flag='--remote-debugging-port='+port,started=Date.now();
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
   await shot(page,i===0?'13-portable-exe.png':'14-portable-cmd.png');
   report.errors.push(...await page.evaluate(()=>window.__v31MapErrors));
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
