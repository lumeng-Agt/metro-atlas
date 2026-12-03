const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('desktop',{saveBlueprint:json=>ipcRenderer.invoke('blueprint:save',json),renderSettings:()=>ipcRenderer.invoke('render:settings'),setHighRefresh:value=>ipcRenderer.invoke('render:high-refresh',value)});
