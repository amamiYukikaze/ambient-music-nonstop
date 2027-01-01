const {contextBridge,ipcRenderer}=require('electron')
const subscribe=key=>fn=>{ipcRenderer.on(key,(_,v)=>fn(v))}
contextBridge.exposeInMainWorld('roomHost',{
  confirmPath:()=>ipcRenderer.invoke('confirm-path'),
  service:()=>ipcRenderer.invoke('service'),
  probeService:value=>ipcRenderer.invoke('probe-service',value),
  chooseService:value=>ipcRenderer.invoke('choose-service',value),
  diagnostics:action=>ipcRenderer.invoke('diagnostics',action),
  ready:(token,ticket)=>ipcRenderer.invoke('track-ready',token,ticket),
  started:(token,ticket)=>ipcRenderer.invoke('track-started',token,ticket),
  poolSync:(token,style,have,main)=>ipcRenderer.invoke('pool-sync',token,style,have,main),
  hold:(id,hold)=>ipcRenderer.invoke('cache-hold',id,hold),
  warm:(token,id,victim)=>ipcRenderer.invoke('cache-warm',token,id,victim),
  cacheLimit:n=>ipcRenderer.invoke('cache-limit',n),
  folders:()=>ipcRenderer.invoke('folders'),pick:k=>ipcRenderer.invoke('folder',k),
  prefs:v=>ipcRenderer.invoke('prefs',v),ids:()=>ipcRenderer.invoke('ids'),
  image:name=>ipcRenderer.invoke('image',name),
  sound:id=>ipcRenderer.invoke('sound',id),
  brightness:arg=>ipcRenderer.invoke('brightness',arg),
  unsaved:value=>ipcRenderer.send('unsaved',Boolean(value)),
  closeRequest:subscribe('close-request'),
  closeSaved:()=>ipcRenderer.invoke('close-saved'),
  credit:()=>ipcRenderer.invoke('credit'),
  fullscreen:()=>ipcRenderer.invoke('fullscreen'),
  visibility:subscribe('visibility'),battery:subscribe('battery'),
  redeem:(code,user,password)=>ipcRenderer.invoke('account-redeem',code,user,password),
  signIn:(user,password)=>ipcRenderer.invoke('account-login',user,password),
  listener:value=>ipcRenderer.invoke('listener',value),
  call:(route,method,token,body)=>ipcRenderer.invoke('public',route,method,token,body)
})

contextBridge.exposeInMainWorld('playerForms',{
 open:key=>ipcRenderer.send('forms:switch',key),
 frame:data=>ipcRenderer.send('forms:state',data),
 listen:fn=>ipcRenderer.on('forms:action',(_, ...args)=>fn(...args))
})
