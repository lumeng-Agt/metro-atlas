const {app,BrowserWindow,protocol,net,ipcMain}=require('electron');
app.commandLine.appendSwitch('no-sandbox');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const fs=require('node:fs');
protocol.registerSchemesAsPrivileged([{scheme:'metro',privileges:{standard:true,secure:true,supportFetchAPI:true,corsEnabled:true,stream:true}}]);
const workspace=app.isPackaged?path.dirname(process.execPath):path.resolve(__dirname,'..');
const userData=process.env.SZ_USER_DATA||path.join(workspace,'.runtime');fs.mkdirSync(userData,{recursive:true});app.setPath('userData',userData);
app.commandLine.appendSwitch('disable-features','HardwareMediaKeyHandling');
const renderFile=path.join(userData,'render-settings.json');
let highRefresh=process.env.SZ_HIGH_REFRESH!=='0';
try{if(process.env.SZ_HIGH_REFRESH===undefined)highRefresh=JSON.parse(fs.readFileSync(renderFile,'utf8')).highRefresh??highRefresh;}catch{}
if(process.argv.includes('--high-refresh'))highRefresh=true;
// Chromium's on-screen compositor uses the native display refresh by default.
// setFrameRate only affects off-screen windows in this Electron version.
if(highRefresh){app.commandLine.appendSwitch('disable-frame-rate-limit');app.commandLine.appendSwitch('disable-gpu-vsync');}
app.whenReady().then(()=>{
  const saves=path.join(workspace,'saves');fs.mkdirSync(saves,{recursive:true});
  ipcMain.handle('blueprint:save',(event,json)=>{
    if(!event.senderFrame.url.startsWith('metro://app/')||typeof json!=='string'||json.length>20_000_000)throw Error('Invalid blueprint request');
    const value=JSON.parse(json);if(value.version!==1||!Array.isArray(value.lines)||!Array.isArray(value.passages)||!Array.isArray(value.depots))throw Error('Invalid blueprint format');
    const target=path.join(saves,'深圳地铁蓝图-'+Date.now()+'.json');fs.writeFileSync(target,JSON.stringify(value,null,2));return {path:target};
  });
  const root=path.resolve(__dirname,'../dist');
  protocol.handle('metro',request=>{
    const url=new URL(request.url);
    const target=path.resolve(root,'.'+decodeURIComponent(url.pathname==='/'?'/index.html':url.pathname));
    if(url.host!=='app'||!target.startsWith(root+path.sep))return new Response('Forbidden',{status:403});
    return net.fetch(pathToFileURL(target).toString());
  });
  const win=new BrowserWindow({width:1600,height:980,useContentSize:true,minWidth:1100,minHeight:760,show:process.env.SZ_CAPTURE!=='1',backgroundColor:'#f3efe6',title:'跟着深圳一起决定 · v2.1.0',autoHideMenuBar:true,webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true,backgroundThrottling:true}});
  win.webContents.setFrameRate(highRefresh?120:60);
  ipcMain.handle('render:settings',()=>({highRefresh}));
  ipcMain.handle('render:high-refresh',(event,value)=>{if(!event.senderFrame.url.startsWith('metro://app/')||typeof value!=='boolean')throw Error('Invalid render setting');fs.writeFileSync(renderFile,JSON.stringify({highRefresh:value}));win.webContents.setFrameRate(value?120:60);if(value!==highRefresh){const args=process.argv.slice(1).filter(v=>!['--high-refresh','--resume-city'].includes(v));if(!args.includes('--no-sandbox'))args.unshift('--no-sandbox');app.relaunch({args:args.concat('--resume-city')});app.exit(0);}return {highRefresh:value};});
  win.webContents.session.webRequest.onBeforeRequest((details,callback)=>callback({cancel:!['metro:','file:','devtools:','blob:','data:'].includes(new URL(details.url).protocol)}));
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  win.webContents.session.on('will-download',(_event,item)=>item.setSavePath(path.join(saves,path.basename(item.getFilename()))));
  const params=new URLSearchParams();if(process.env.SZ_CAPTURE==='1')params.set('capture','1');if(process.env.SZ_PROBE==='1')params.set('probe','1');if(process.argv.includes('--resume-city'))params.set('resume','1');
  win.loadURL('metro://app/index.html'+(params.size?'?'+params:''));
});
app.on('window-all-closed',()=>app.quit());
