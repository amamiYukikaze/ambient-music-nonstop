const {contextBridge,ipcRenderer}=require('electron')
contextBridge.exposeInMainWorld('remoteRoom',{
 control:(...args)=>ipcRenderer.send('forms:control',...args),
 listen:fn=>{for(const channel of ['init','left','frame'])ipcRenderer.on('forms:'+channel,(_,value)=>fn(channel,value))}
})
