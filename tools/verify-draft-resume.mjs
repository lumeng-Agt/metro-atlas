import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {_electron as electron} from 'playwright';

const root=path.resolve('.');
const profile=path.join(root,'.cache','draft-resume-'+Date.now());
const packaged=process.argv[2];
const app=await electron.launch({
  ...(packaged?{executablePath:path.resolve(packaged)}:{}),
  args:packaged?['--no-sandbox']:['--no-sandbox',root],
  env:{...process.env,SZ_USER_DATA:profile},
});

try{
  const page=await app.firstWindow();
  const errors=[],external=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('request',request=>{if(/^https?:/.test(request.url()))external.push(request.url());});
  const session=await page.context().newCDPSession(page);
  await session.send('Network.enable');
  await session.send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
  page.setDefaultTimeout(20000);
  await page.waitForFunction(()=>window.__SZ_READY);
  await page.getByTestId('start-history').click();
  await page.getByRole('button',{name:'暂停',exact:true}).click();
  await page.evaluate(()=>window.__SZ_MAP.jumpTo({center:[114.078,22.546],zoom:13.25,pitch:38}));
  await page.getByTestId('mandate-build').click();

  for(const point of [[114.067,22.543],[114.084,22.547],[114.098,22.547]]){
    const [x,y]=await page.evaluate(point=>{const q=window.__SZ_MAP.project(point);return [q.x,q.y];},point);
    await page.mouse.click(x,y);
  }

  const open=page.getByTestId('open-line');
  await open.waitFor();
  const original=await page.evaluate(()=>window.__SZ_STATE().blueprint);
  assert.equal(original.lines.length,1);
  assert.equal(original.lines[0].stations.length,3);
  const sameDraft=async()=>assert.deepEqual(await page.evaluate(()=>window.__SZ_STATE().blueprint),original);
  const advanced=page.getByRole('button',{name:'进阶精修',exact:true});

  await advanced.click();
  await page.getByRole('button',{name:'关闭抽屉',exact:true}).click();
  await open.waitFor();
  await sameDraft();
  console.log('PASS 关闭精修抽屉保留通车按钮');

  await advanced.click();
  await page.getByRole('button',{name:'X-Ray 站厅与配线',exact:true}).click();
  await page.getByRole('button',{name:'返回修轨',exact:true}).waitFor();
  await sameDraft();
  await page.keyboard.press('Escape');
  await open.waitFor();
  await sameDraft();
  assert.ok(await page.getByRole('button',{name:'撤销',exact:true}).isEnabled());
  console.log('PASS X-Ray 内保留草稿，Esc 恢复原线路和撤销记录');

  await page.keyboard.press('x');
  await page.getByRole('button',{name:'返回修轨',exact:true}).click();
  await open.waitFor();
  await sameDraft();
  await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'返回修轨',exact:true}).waitFor();
  await page.keyboard.press('b');
  await open.waitFor();
  await sameDraft();
  console.log('PASS 返回修轨及 B 均续接同一草稿，Esc 保留已铺轨道');

  await advanced.click();
  await page.getByRole('button',{name:'圈建车辆段',exact:true}).click();
  assert.deepEqual(await page.evaluate(()=>window.__SZ_STATE().blueprint.lines),[]);
  await page.getByRole('button',{name:'我的线网与调车',exact:true}).click();
  await page.getByRole('button',{name:'继续规划',exact:true}).click();
  await open.waitFor();
  await sameDraft();
  console.log('PASS 从切到运营线网的精修工具返回时，线网抽屉可继续规划');

  // Restore the shape of a v3.0.0 save made after clicking the build button twice.
  await page.evaluate(bp=>{
    const line={...bp.lines[0],id:'old-empty-line',name:'空草稿',stations:[],segments:[]};
    const api=window.__SZ_CAMPAIGN;
    api.importDraft({...bp,lines:[...bp.lines,line]});
    api.saveSlot('旧版精修草稿');
    api.loadSlot('旧版精修草稿');
  },original);
  await open.waitFor();
  assert.match(await open.textContent(),/3 站/);
  const before=await page.evaluate(()=>window.__SZ_CAMPAIGN.state().game.cash);
  await open.click();
  await page.getByTestId('opening-report').waitFor();
  const result=await page.evaluate(()=>{
    const game=window.__SZ_CAMPAIGN.state().game;
    return {lines:game.network.lines,charges:game.entries.filter(e=>e.account==='CAPEX'&&e.amount!==0),cash:game.cash};
  });
  assert.deepEqual(result.lines,original.lines);
  assert.equal(result.charges.length,1);
  assert.ok(Math.abs(result.cash-before-result.charges[0].amount)<1e-8);
  assert.deepEqual(errors,[]);
  assert.deepEqual(external,[]);
  console.log('PASS 恢复含空蓝图的旧版存档并正式通车，保留原站点且只扣款一次。外网请求 0');
  await page.screenshot({path:path.join(profile,'commissioned.png')});
}finally{
  await app.close();
}
