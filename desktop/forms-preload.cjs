const {contextBridge,ipcRenderer}=require('electron')
let dock=false
ipcRenderer.on("forms:init",(_,type)=>{dock=type==="island"})
contextBridge.exposeInMainWorld('remoteRoom',{
 control:(...args)=>ipcRenderer.send(dock?'forms:dock':'forms:control',...args),
 listen:fn=>{for(const channel of ['init','frame','layout'])ipcRenderer.on('forms:'+channel,(_,value)=>fn(channel,value))}
})
