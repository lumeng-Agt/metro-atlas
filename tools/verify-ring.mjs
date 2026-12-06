import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {_electron as electron} from 'playwright';

const root=path.resolve('.');
const profile=path.join(root,'.cache','ring-commission-'+Date.now());
const runtime=process.argv[2];
const history=JSON.parse(fs.readFileSync(path.join(root,'public/data/history.json'),'utf8'));
const record=history.records.find(r=>r.id==='sz-line15-build:0');
const stations=record.stations.map((s,i)=>({
  id:'draft-'+i,name:s.name,position:s.position,angle:0,trackwork:'double',platform:140,
  exits:Array.from({length:4},()=>s.position),
}));
const segments=stations.slice(1).map((to,i)=>{
  const from=stations[i];
  const control=from.position.map((coordinate,axis)=>(coordinate+to.position[axis])*.5);
  return {id:'segment-'+i,from:from.id,to:to.id,method:'auto',control};
});
const blueprint={version:1,lines:[{id:'user-line15',name:'15号线',color:record.color,formation:'6A',stations,segments}],passages:[],depots:[]};
const app=await electron.launch({
  ...(runtime&&{executablePath:path.resolve(runtime)}),
  args:runtime?['--no-sandbox']:['--no-sandbox',root],
  env:{...process.env,SZ_USER_DATA:profile},
});

try{
 const page=await app.firstWindow();
 const external=[],errors=[];
 page.on('request',r=>{if(/^https?:/.test(r.url()))external.push(r.url());});
 page.on('pageerror',e=>errors.push(e.message));
 const cdp=await page.context().newCDPSession(page);
 await cdp.send('Network.enable');
 await cdp.send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
 await page.waitForFunction(()=>window.__SZ_READY);
 await page.getByTestId('era-2026').click();
 await page.getByTestId('start-history').click();
 await page.getByRole('button',{name:'暂停',exact:true}).click();
 await page.evaluate(b=>{
  const api=window.__SZ_CAMPAIGN;
  api.importDraft(b);api.saveSlot('初版24站草稿');api.loadSlot('初版24站草稿');
  window.__SZ_MAP.jumpTo({center:[113.8725,22.528],zoom:14.4,bearing:0,pitch:0});
 },blueprint);
 const build=page.getByTestId('open-line');
 await build.waitFor();
 assert.match(await build.textContent(),/24 站/);
 const first=stations[0].position;
 const [x,y]=await page.evaluate(p=>{const q=window.__SZ_MAP.project(p);return [q.x,q.y];},first);
 await page.mouse.move(x,y);
 await page.getByRole('status').filter({hasText:'点击首站合龙'}).waitFor();
 await page.mouse.click(x,y);
 await page.waitForFunction(()=>window.__SZ_STATE().blueprint.lines[0].segments.length===24);
 assert.match(await build.textContent(),/内外环 · 24 站/);
 const closed=await page.evaluate(()=>window.__SZ_STATE().blueprint.lines[0]);
 assert.deepEqual(closed.stations,stations);
 assert.equal(closed.segments.at(-1).method,'tunnel');
 assert.equal(closed.segments.at(-1).to,stations[0].id);
 await page.screenshot({path:path.join(profile,'01-24-station-ring.png')});
 await page.getByRole('button',{name:'撤销',exact:true}).click();
 await page.waitForFunction(()=>window.__SZ_STATE().blueprint.lines[0].segments.length===23);
 await page.getByRole('button',{name:'盾构合龙',exact:true}).click();
 assert.match(await build.textContent(),/内外环 · 24 站/);
 await build.click();
 await page.getByTestId('opening-report').waitFor();
 await page.waitForFunction(()=>window.__SZ_OPS.state().snapshot?.lines.some(l=>l.id==='user-line15'&&l.trains===6));
 const live=await page.evaluate(()=>window.__SZ_CAMPAIGN.state().game.network.lines.find(l=>l.id==='user-line15'));
 assert.deepEqual(live.stations,closed.stations);
 assert.deepEqual(live.segments.slice(0,-1),closed.segments.slice(0,-1));
 assert.deepEqual({...live.segments.at(-1),id:null},{...closed.segments.at(-1),id:null});
 assert.deepEqual(external,[]);
 assert.deepEqual(errors,[]);
 await page.screenshot({path:path.join(profile,'02-ring-in-service.png')});
 console.log('PASS 原 24 站草稿在地图上通过盾构合龙、撤销和再次合龙，17 线断面新增 15 号线与 6 列列车。零外网请求。');
 console.log('截图',profile);
}finally{
 await app.close();
}
