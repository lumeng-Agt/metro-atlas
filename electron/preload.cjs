const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('desktop',{saveBlueprint:json=>ipcRenderer.invoke('blueprint:save',json)});
