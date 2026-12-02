import {_electron as electron} from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const root=path.resolve('.'),shot=path.join(root,'docs/screenshots/stage1');fs.mkdirSync(shot,{recursive:true});
const profile=path.join(root,'docs/verification-profile','run-'+Date.now());fs.mkdirSync(profile,{recursive:true});
const started=Date.now(),report={viewport:[1600,980],checks:[],screenshots:[],errors:[],externalRequests:[],failedRequests:[]};
let app;
const check=(name,test)=>{assert.ok(test,name);report.checks.push(name);console.log('PASS',name);};
try{
 app=await electron.launch({args:['--no-sandbox','.'],env:{...process.env,SZ_CAPTURE:'1',SZ_USER_DATA:profile}});
 const page=await app.firstWindow();await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setContentSize(1600,980));
 page.on('pageerror',e=>report.errors.push(e.message));page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text());});page.on('request',r=>{if(/^https?:/.test(r.url()))report.externalRequests.push(r.url());});page.on('requestfailed',r=>{if(r.failure()?.errorText!=='net::ERR_ABORTED')report.failedRequests.push({url:r.url(),failure:r.failure()});});
 // Chromium's network emulation is set BEFORE loading the local city package.
 const cdp=await page.context().newCDPSession(page);await cdp.send('Network.enable');await cdp.send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
 await page.reload();await page.waitForFunction(()=>window.__SZ_READY,{timeout:60000});
 const readyTime=Date.now()-started;const settle=async()=>{await page.waitForFunction(()=>window.__SZ_MAP?.areTilesLoaded());await page.waitForTimeout(500);};await settle();
 const state=()=>page.evaluate(()=>window.__SZ_STATE());
 const jump=async(center,zoom=14,pitch=42)=>{await page.evaluate(({center,zoom,pitch})=>window.__SZ_MAP.jumpTo({center,zoom,pitch,bearing:-12,padding:{left:0,right:0,top:0,bottom:0}}),{center,zoom,pitch});await settle();};
 const project=p=>page.evaluate(p=>{const q=window.__SZ_MAP.project(p);return {x:q.x,y:q.y};},p);
 const clickGeo=async p=>{const q=await project(p);check('地图点击落在可操作区域 '+p.join(','),q.x>285&&q.x<1250&&q.y>190&&q.y<818);await page.mouse.click(q.x,q.y);await page.waitForTimeout(120);};
 const capture=async name=>{await settle();await page.screenshot({path:path.join(shot,name)});report.screenshots.push(name);};
 check('断网成功加载本地WebGL地图',await page.evaluate(()=>window.__SZ_MAP.isStyleLoaded()));
 check('离线中文字形字体已加载',await page.evaluate(()=>document.fonts.check('12px "Metro Sans"')));
 check('史实线路已实际渲染',await page.evaluate(()=>window.__SZ_MAP.queryRenderedFeatures({layers:['ghost-line']}).length>100));
 await capture('01-dark-shenzhen-ghost.png');
 // Timeline and data inspector, including real OGG decoding/playback.
 await page.getByLabel('史实年代',{exact:true}).fill('1992');await settle();check('1992年不显示未来线网',await page.evaluate(()=>window.__SZ_MAP.querySourceFeatures('ghost').length===0));
 await page.getByLabel('史实年代',{exact:true}).fill('2026');await page.getByRole('button',{name:'史实档案',exact:true}).click();await page.getByLabel('搜索史实档案').fill('日出剧场');
 await page.locator('.archive-card').first().click();await page.locator('.record-stations button').filter({hasText:'日出剧场'}).click();await page.getByRole('button',{name:'播放普通话报站'}).click();
 await page.waitForTimeout(600);check('日出剧场本地报站可播放',await page.evaluate(()=>[...document.querySelectorAll('button')].some(b=>b.textContent.includes('正在播放'))));
 await page.waitForTimeout(2000);await capture('04-history-richu-audio.png');
 await page.getByLabel('关闭检视').click();await page.getByRole('button',{name:'线路工坊',exact:true}).click();
 // Build a real line entirely via map clicks.
 await page.getByLabel('史实深圳透视镜',{exact:true}).click();await jump([114.035,22.548],13.35,42);
 await page.getByTestId('new-line').click();
 for(const p of [[114.008,22.542],[114.026,22.543],[114.044,22.54],[114.059,22.548]])await clickGeo(p);
 await page.keyboard.press('Enter');let bp=(await state()).blueprint;check('连续点击创建4站3区间',bp.lines[0].stations.length===4&&bp.lines[0].segments.length===3);check('首末站自动双渡线',bp.lines[0].stations[0].trackwork==='double'&&bp.lines[0].stations.at(-1).trackwork==='double');check('中间站无默认冗余配线',bp.lines[0].stations[1].trackwork==='none');check('6A站台140m且四出入口',bp.lines[0].stations.every(s=>s.platform===140&&s.exits.length===4));
 await capture('02-smart-blueprint-cost.png');
 // Curve control drag, actual radius and cost must change.
 const seg=bp.lines[0].segments[1],control=seg.control;
 const midpoint=bp.lines[0].stations.slice(1,3).reduce((s,st)=>[s[0]+st.position[0]/2,s[1]+st.position[1]/2],[0,0]);
 await clickGeo(midpoint);await page.waitForSelector('.engineering-grid');
 const before=await page.locator('.engineering-grid').textContent(),q=await project(control);
 await page.mouse.move(q.x,q.y);await page.mouse.down();await page.mouse.move(q.x+5,q.y-100,{steps:12});await page.mouse.up();await page.waitForTimeout(300);
 check('拖拽控制点改变区间曲率与造价',before!==await page.locator('.engineering-grid').textContent());
 await page.getByRole('button',{name:'明挖浅埋 7 亿/km'}).click();await page.waitForTimeout(200);check('手动浅埋覆盖自动敷设',(await state()).blueprint.lines[0].segments[1].method==='cut');await capture('05-curve-demolition.png');
 await page.keyboard.press('Control+z');check('撤销敷设方式有效',(await state()).blueprint.lines[0].segments[1].method==='auto');await page.keyboard.press('Control+y');check('重做敷设方式有效',(await state()).blueprint.lines[0].segments[1].method==='cut');
 if(await page.getByLabel('关闭检视').count())await page.getByLabel('关闭检视').click();
 // Second line nearby, then paid interchange via the visible station UI.
 await page.getByLabel('线路颜色 #ffb96b').click();await page.getByTestId('formation-8A').click();await page.getByTestId('new-line').click();
 for(const p of [[114.027,22.5453],[114.04,22.553],[114.055,22.555]])await clickGeo(p);await page.keyboard.press('Enter');
 bp=(await state()).blueprint;check('第二线路8A186m站台',bp.lines[1].stations[0].platform===186);
 await page.locator('.line-card').first().locator('.station-row').nth(1).click();await page.waitForTimeout(900);
 await page.getByRole('button',{name:'拉出入口',exact:true}).click();
 const a=bp.lines[0].stations[1],entrance=[a.position[0]-.0015,a.position[1]-.001];await clickGeo(entrance);
 check('新增地下出入口通道',(await state()).blueprint.passages.some(p=>p.kind==='entrance'));
 await page.getByRole('button',{name:'付费区换乘',exact:true}).click();await clickGeo(bp.lines[1].stations[0].position);
 check('创建站内付费区换乘通道',(await state()).blueprint.passages.some(p=>p.kind==='transfer'));
 await page.getByRole('button',{name:'四线越行站台',exact:true}).click();await page.getByLabel('站厅朝向').fill('18');
 check('配线升级及站厅旋转保存',(await state()).blueprint.lines[0].stations[1].trackwork==='passing'&&(await state()).blueprint.lines[0].stations[1].angle===18);
 check('付费区连接状态显示',await page.locator('.transfer-status.paid').count()>0);
 await capture('03-xray-hall-exits-transfer-trackwork.png');
 // Offline light engineering theme.
 await page.getByLabel('切换主题').click();await capture('06-light-engineering.png');await page.getByLabel('切换主题').click();
 // JSON export, import and invalid import must not destroy the current city.
 await page.getByRole('button',{name:'导出蓝图',exact:true}).click();await page.waitForTimeout(400);
 const saves=fs.readdirSync('saves').filter(n=>n.endsWith('.json'));check('JSON导出文件实际存在',saves.length>0);const exported=JSON.parse(fs.readFileSync(path.join('saves',saves.at(-1)),'utf8'));
 const fixturePath=path.join(root,'docs/screenshots/stage1/acceptance-blueprint.json');fs.writeFileSync(fixturePath,JSON.stringify(exported,null,2));
 await page.locator('input[type=file]').setInputFiles(fixturePath);check('JSON读取还原线路通道',(await state()).blueprint.lines.length===2&&(await state()).blueprint.passages.length===2);
 const beforeInvalid=JSON.stringify((await state()).blueprint);await page.locator('input[type=file]').setInputFiles({name:'bad.json',mimeType:'application/json',buffer:Buffer.from('{"version":999}')});check('损坏存档不覆盖当前蓝图',JSON.stringify((await state()).blueprint)===beforeInvalid);
 // Depot tool on empty reclaimed land; a polygon large enough for useful capacity.
 await page.getByLabel('关闭检视').click().catch(()=>{});await jump([113.83,22.652],14.2,35);await page.getByLabel('新建车辆段',{exact:true}).click();
 for(const p of [[113.828,22.65],[113.831,22.65],[113.831,22.652],[113.828,22.652]])await clickGeo(p);await page.keyboard.press('Enter');await page.waitForTimeout(200);
 if((await state()).blueprint.depots.length===0){
  // Find actual empty ground from local footprints, then use the same map drawing tool.
  const engineering=JSON.parse(fs.readFileSync('public/data/engineering.json','utf8'));let empty;
  const inRing=(p,ring)=>{let inside=false;for(let i=0,j=ring.length-1;i<ring.length;j=i++){const a=ring[i],b=ring[j];if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])inside=!inside;}return inside;};
  const land=engineering.land.map(poly=>({poly,box:[Math.min(...poly[0].map(p=>p[0])),Math.min(...poly[0].map(p=>p[1])),Math.max(...poly[0].map(p=>p[0])),Math.max(...poly[0].map(p=>p[1]))]}));
  const onLand=p=>land.some(({poly,box:b})=>p[0]>=b[0]&&p[0]<=b[2]&&p[1]>=b[1]&&p[1]<=b[3]&&inRing(p,poly[0])&&!poly.slice(1).some(h=>inRing(p,h)));
  outer:for(let x=113.8;x<114.04;x+=.004)for(let y=22.64;y<22.80;y+=.003){if([[x,y],[x+.003,y],[x+.003,y+.002],[x,y+.002]].every(onLand)&&!engineering.buildings.some(b=>b[1]<x+.003&&b[3]>x&&b[2]<y+.002&&b[4]>y)){empty=[x,y];break outer;}}
  assert.ok(empty);await page.keyboard.press('Escape');await jump([empty[0]+.0015,empty[1]+.001],14.5,35);await page.getByLabel('新建车辆段',{exact:true}).click();for(const p of [empty,[empty[0]+.003,empty[1]],[empty[0]+.003,empty[1]+.002],[empty[0],empty[1]+.002]])await clickGeo(p);await page.keyboard.press('Enter');
 }
 check('地面圈地生成车辆段',(await state()).blueprint.depots.length===1);await capture('07-depot-polygon.png');
 await page.getByRole('button',{name:'连接正线',exact:true}).click();bp=(await state()).blueprint;await jump(bp.lines[0].stations[0].position,14,40);await clickGeo(bp.lines[0].stations[0].position);check('车辆段入段线接入正线',!!(await state()).blueprint.depots[0].connection);
 // Check all original required source hashes remain unchanged.
 const manifest=JSON.parse(fs.readFileSync('public/data/manifest.json','utf8'));
 for(const [name,hash] of Object.entries(manifest.hashes)){const sourcePath=name.startsWith('basemap/')?path.join(manifest.sourceReadOnly,'data/basemap/shenzhen',name.slice(8)):path.join(manifest.sourceReadOnly,'data',name+'.json');assert.equal(createHash('sha256').update(fs.readFileSync(sourcePath)).digest('hex'),hash,name+' source hash');}
 check('只读源JSON与178个gzip哈希完全一致',true);
 check('零外部网络请求',report.externalRequests.length===0);check('零页面与控制台错误',report.errors.length===0);check('零本地资源加载失败',report.failedRequests.length===0);
 report.readyMs=readyTime;report.durationMs=Date.now()-started;report.blueprintStats={lines:(await state()).blueprint.lines.length,passages:(await state()).blueprint.passages.length,depots:(await state()).blueprint.depots.length};
 fs.writeFileSync('docs/verification-report.json',JSON.stringify(report,null,2));console.log('VERIFIED',JSON.stringify({checks:report.checks.length,readyMs:readyTime,durationMs:report.durationMs,screenshots:report.screenshots.length}));
}catch(e){report.failure=String(e);fs.writeFileSync('docs/verification-report.json',JSON.stringify(report,null,2));if(app){const pages=app.windows();if(pages[0])await pages[0].screenshot({path:path.join(shot,'failure.png')}).catch(()=>{});}throw e;}finally{await app?.close();}
