import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
const root=path.resolve('.');
const version=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8')).version;
const separate=process.argv.includes('--separate');
const pack=separate?path.join(root,'release-pack','v'+version):path.join(root,'release-pack');
const target=path.join(pack,'ShenzhenSubwayBuilder');
assert.ok(target.startsWith(root+path.sep));
assert.ok(fs.existsSync(path.join(root,'dist/index.html')),'Run npm run build first');
fs.mkdirSync(target,{recursive:true});
fs.cpSync(path.join(root,'node_modules/electron/dist'),target,{recursive:true,filter:src=>!['default_app.asar','ffmpeg.exe','ffprobe.exe'].includes(path.basename(src))});
const sourceExe=path.join(target,'electron.exe'),finalExe=path.join(target,'ShenzhenSubwayBuilder.exe'),runtimeExe=path.join(target,'ShenzhenSubwayBuilder.Runtime.exe');
if(fs.existsSync(finalExe)){assert.ok(finalExe.startsWith(target+path.sep));fs.unlinkSync(finalExe);}
if(fs.existsSync(runtimeExe))fs.unlinkSync(runtimeExe);fs.renameSync(sourceExe,runtimeExe);
const launcher=spawnSync('gcc',['tools/launcher.c','-municode','-mwindows','-Os','-s','-static-libgcc','-o',finalExe],{encoding:'utf8'});
assert.equal(launcher.status,0,'Native launcher build failed: '+launcher.stderr);
const app=path.join(target,'resources/app');fs.mkdirSync(app,{recursive:true});
const packagedDist=path.join(app,'dist');assert.ok(path.resolve(packagedDist).startsWith(path.resolve(target)+path.sep));fs.rmSync(packagedDist,{recursive:true,force:true});
fs.cpSync(path.join(root,'dist'),path.join(app,'dist'),{recursive:true});fs.cpSync(path.join(root,'electron'),path.join(app,'electron'),{recursive:true});
fs.writeFileSync(path.join(app,'package.json'),JSON.stringify({name:'shenzhen-subway-builder',version:JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8')).version,main:'electron/main.cjs'}));
function files(dir){return fs.readdirSync(dir,{withFileTypes:true}).flatMap(d=>d.isDirectory()?files(path.join(dir,d.name)):[path.join(dir,d.name)]);}
const launcherName='开始游戏.cmd', readmeName='开始之前.txt';
fs.writeFileSync(path.join(pack,launcherName),'@echo off\r\nchcp 65001 >nul\r\ncd /d "%~dp0"\r\nstart "" "%~dp0ShenzhenSubwayBuilder\\ShenzhenSubwayBuilder.exe" --no-sandbox %*\r\n');
fs.writeFileSync(path.join(pack,readmeName),[
 '造一座地铁：深圳 · v'+version,'',
 '完整解压后双击「开始游戏.cmd」，也可直接打开 ShenzhenSubwayBuilder 文件夹内的同名 exe。',
 '保留整个运行时目录。游戏无需安装、Node、服务器或网络。','',
 '深圳轨道史诗 · 从 1998 开始，或从真实断面接管。在持续运行的城市里手铺轨道，完成 27 项使命。五期收官可将轨道延伸至大鹏。',
 '27 项使命可获铜、银、金星。运营改善后可补领奖金。',
 '建线时逐段选用地下盾构或顺路高架，也可使用 4 节经济编组。开通后在调车卡扩编、撤站、解环或拆线。',
 '调车卡可查看候车去向、执行治堵处方、从中间站拆分线路或引出支线。「我的线网与调车」可按客流、满载率或盈亏排序。',
 '建线条可切换并比较 A/B 草稿。完成 27 项使命后查看总规划师总评，阶段对比白皮书可随时重开。',
 '按 L 切换客流透镜。在调车卡设置票价、跨线贯通、双端小交路、快车停靠和 TOD。',
 '选中既有轨道区间可增设中间站。时钟旁可查看台风、口岸或会展客流脉冲。',
 '既有线改造可选半幅慢行或封闭抢修。补建断口折返配线可恢复分段运营，在建工程可按月付款或结清。',
 '时钟告警可直接定位设施故障。调车卡可查看站区月龄、诱导客流与拥挤转公交人数。',
 '在 TOD 物业区查看换乘和 30 分钟可达溢价。调车卡可设分时票价，资金账本可查满意度与授信。',
 '调车卡可补齐目标配车、封存列车和改名。在线网抽屉缝合出闸换乘断点，载入参考走线后拖动车站微调。',
 '自由沙盒 · 无限资金，使用同一地图、建造与运营系统。','',
].join('\r\n'));
fs.copyFileSync(path.join(root,'README.md'),path.join(pack,'README.md'));
const archive=path.join(pack,'ShenzhenSubwayBuilder-v'+version+'-win-x64.zip');
const filesToShip=fs.readdirSync(target,{withFileTypes:true})
 .filter(entry=>!['.runtime','saves'].includes(entry.name))
 .flatMap(entry=>entry.isDirectory()?files(path.join(target,entry.name)):[path.join(target,entry.name)]);
const all=filesToShip.concat(path.join(pack,launcherName),path.join(pack,readmeName),path.join(pack,'README.md'));
const manifest=path.join(root,'.cache','portable-files.json');
fs.mkdirSync(path.dirname(manifest),{recursive:true});
fs.rmSync(archive+'.tmp',{force:true});
fs.writeFileSync(manifest,JSON.stringify(all.map(p=>path.relative(pack,p).replaceAll('\\','/'))));
const zip=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',`
 $ErrorActionPreference='Stop'
 Add-Type -AssemblyName System.IO.Compression
 Add-Type -AssemblyName System.IO.Compression.FileSystem
 $archive=[IO.Compression.ZipFile]::Open($env:SZ_PORTABLE_TEMP,[IO.Compression.ZipArchiveMode]::Create,[Text.Encoding]::UTF8)
 try {
  foreach ($entry in (Get-Content -LiteralPath $env:SZ_PORTABLE_MANIFEST -Raw -Encoding UTF8 | ConvertFrom-Json)) {
   $file=Join-Path $env:SZ_PORTABLE_ROOT $entry
   [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive,$file,$entry,[IO.Compression.CompressionLevel]::Optimal)
  }
 } finally {$archive.Dispose()}
`],{encoding:'utf8',env:{...process.env,SZ_PORTABLE_TEMP:archive+'.tmp',SZ_PORTABLE_ROOT:pack,SZ_PORTABLE_MANIFEST:manifest}});
assert.equal(zip.status,0,'Portable ZIP creation failed: '+(zip.stderr||zip.error));
fs.renameSync(archive+'.tmp',archive);
if(separate){
 const entry=path.join(root,'release-pack',launcherName);
 const prefix='%~dp0v'+version;
 fs.writeFileSync(entry,[
  '@echo off','chcp 65001 >nul','cd /d "'+prefix+'"',
  'if not defined SZ_USER_DATA if exist "%~dp0ShenzhenSubwayBuilder\\.runtime" set "SZ_USER_DATA=%~dp0ShenzhenSubwayBuilder\\.runtime"',
  'start "" "'+prefix+'\\ShenzhenSubwayBuilder\\ShenzhenSubwayBuilder.exe" --no-sandbox %*','',
 ].join('\r\n'));
}
assert.ok(!all.some(p=>/ff(mpeg|probe)\.exe$/i.test(p)));
const report={target,executable:finalExe,runtimeExecutable:runtimeExe,archive,archiveBytes:fs.statSync(archive).size,version,nativeLauncher:true,files:all.length,totalMB:Math.round(all.reduce((s,p)=>s+fs.statSync(p).size,0)/1024/1024),offline:true,excluded:['ffmpeg.exe','ffprobe.exe']};
fs.writeFileSync(separate?path.join(pack,'package-report.json'):path.join(root,'docs/package-report.json'),JSON.stringify(report,null,2));
console.log(JSON.stringify(report,null,2));
