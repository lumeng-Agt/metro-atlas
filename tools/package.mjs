import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
const root=path.resolve('.'),target=path.join(root,'release-pack/ShenzhenSubwayBuilder');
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
const all=files(target);assert.ok(!all.some(p=>/ff(mpeg|probe)\.exe$/i.test(p)));
const report={target,executable:finalExe,runtimeExecutable:runtimeExe,version:JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8')).version,nativeLauncher:true,files:all.length,totalMB:Math.round(all.reduce((s,p)=>s+fs.statSync(p).size,0)/1024/1024),offline:true,excluded:['ffmpeg.exe','ffprobe.exe']};fs.writeFileSync(path.join(root,'docs/package-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));

fs.writeFileSync(path.join(root,'release-pack','开始游戏.cmd'),'@echo off\r\nchcp 65001 >nul\r\ncd /d "%~dp0"\r\nstart "" "%~dp0ShenzhenSubwayBuilder\\ShenzhenSubwayBuilder.exe" --no-sandbox %*\r\n');
