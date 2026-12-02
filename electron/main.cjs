const {app,BrowserWindow,protocol,net,shell,ipcMain}=require('electron');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const fs=require('node:fs');
protocol.registerSchemesAsPrivileged([{scheme:'metro',privileges:{standard:true,secure:true,supportFetchAPI:true,corsEnabled:true,stream:true}}]);
const workspace=app.isPackaged?path.resolve(path.dirname(process.execPath),'../..'):path.resolve(__dirname,'..');
const userData=process.env.SZ_USER_DATA||path.join(workspace,'.runtime');fs.mkdirSync(userData,{recursive:true});app.setPath('userData',userData);
app.commandLine.appendSwitch('disable-features','HardwareMediaKeyHandling');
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
  const win=new BrowserWindow({width:1600,height:980,minWidth:1100,minHeight:760,show:process.env.SZ_CAPTURE!=='1',backgroundColor:'#0b1721',title:'造一座地铁：深圳',autoHideMenuBar:true,webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true,backgroundThrottling:false}});
  win.webContents.session.webRequest.onBeforeRequest((details,callback)=>callback({cancel:!['metro:','file:','devtools:','blob:','data:'].includes(new URL(details.url).protocol)}));
  win.webContents.setWindowOpenHandler(({url})=>{if(/^https:\/\//.test(url))shell.openExternal(url);return {action:'deny'};});
  win.webContents.session.on('will-download',(_event,item)=>item.setSavePath(path.join(saves,path.basename(item.getFilename()))));
  win.loadURL('metro://app/index.html');
});
app.on('window-all-closed',()=>app.quit());
