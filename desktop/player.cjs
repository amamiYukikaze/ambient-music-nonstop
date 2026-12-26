const {app,BrowserWindow,ipcMain,net,shell,powerMonitor,powerSaveBlocker}=require('electron')
const path=require('node:path')
const {secureWindow,trustedHandlers}=require('./security.cjs')
const {brightness}=require('./brightness.cjs')
// Keep Chromium's normal certificate and hostname checks for every media request.
app.on('certificate-error',(event,_contents,_url,_error,_cert,callback)=>{event.preventDefault();callback(false)})
let win
if(!app.requestSingleInstanceLock())app.quit()
else app.whenReady().then(async()=>{
 const {service,OFFICIAL}=require('./service.cjs')
 const target=service(app.getPath('userData'))
 const file=path.join(__dirname,'../web/index.html')
 win=new BrowserWindow({show:!app.commandLine.hasSwitch("headless"),width:1440,height:900,minWidth:980,minHeight:650,title:'栖声 · Ambient Music Nonstop',icon:path.join(__dirname,'icon.ico'),backgroundColor:'#20292e',autoHideMenuBar:true,
  webPreferences:{partition:target.partition,preload:path.join(__dirname,'player-preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true,backgroundThrottling:false}})
 secureWindow(win,file,{allowAudioOutput:true})
 const ipc=trustedHandlers(ipcMain,()=>win,file)
 let dirty=false
 ipc.on('unsaved',(_,value)=>dirty=Boolean(value))
 ipc.handle('close-saved',()=>{dirty=false;win.close()})
 win.on('close',e=>{if(dirty){e.preventDefault();win.webContents.send('close-request')}})
 ipc.handle('credit',()=>shell.openExternal('https://acemusic.ai'))
 ipc.handle('fullscreen',()=>win.setFullScreen(!win.isFullScreen()))
 ipc.handle('brightness',(_e,arg)=>brightness(arg))
 const cache=require('./local-folders.cjs').localFolders(target.home,path.dirname(file),win,ipc)
 // Self-hosted sessions and media use the same Node TLS trust policy.
 const transport=target.origin===OFFICIAL?net:{fetch:(url,options)=>globalThis.fetch(url,options)}
 const device=require('./listener.cjs').listener(target.home,require('electron').safeStorage,transport,undefined,target.origin)
 let choosing=false
 const marker=path.join(app.getPath('userData'),'amn-path-confirmed-v2')
 ipc.handle('confirm-path',()=>{
  if(!require('node:fs').existsSync(marker))require('node:fs').writeFileSync(marker,'1',{flag:'wx',mode:0o600})
 })
 ipc.handle('service',()=>({current:target.origin,official:OFFICIAL,pathConfirmed:require('node:fs').existsSync(marker)}))
 ipc.handle('choose-service',async(_,value)=>{
  if(choosing||dirty)return {error:'请先保存或放弃其他调整。'}
  choosing=true
  try{
   const ok=await target.select(value,async next=>{
    const result=await require('electron').dialog.showMessageBox(win,{type:'question',title:'切换服务',
     message:next,detail:'请确认你信任这个服务。切换将停止播放并重启客户端。账号、登录状态和缓存各自独立。只输入该服务的账号和密码。',
     buttons:['取消','切换并重启'],defaultId:0,cancelId:0,noLink:true})
    return result.response===1&&!dirty
   })
   if(ok){app.relaunch();app.quit()}
   return {ok}
  }catch{return {error:'请检查 HTTPS 服务地址。地址不能包含路径、账号或密码。'}}
  finally{choosing=false}
 })
 ipc.handle('account-redeem',(_,code,user,password)=>choosing?{status:409}:device.redeem(code,user,password))
 ipc.handle('account-login',(_,user,password)=>device.signIn(user,password))
 ipc.handle('listener',(_,value)=>value===undefined?device.restore():value===''?device.logout():'')
 // A cache entry never authorizes playback. Consume a fresh server dispatch once.
 const grants=new Map()
 let warming=false,lastWarm=0
 ipc.handle('cache-warm',async(_,token,style)=>{
  if(warming||Date.now()-lastWarm<30000||!device.active(token)||typeof style!=='string'||!/^[a-z_]{1,32}$/.test(style))return
  warming=true;lastWarm=Date.now()
  try{
   const ids=await cache.ids()
   if(ids.length>=cache.limit)return
   const pick=await device.request(token,'next','POST',JSON.stringify({style,report_mode:'played60',history:ids.slice(0,150)}))
   if(!pick.ok)return
   const selection=await pick.json()
   if(pick.headers.get('X-AMN-Report')!=='played60'&&selection.report_mode!=='played60')return
   const track=selection.track
   if(!track||track.style!==style||!device.active(token)||ids.includes(track.id)||grants.has(track.id))return
   const r=await device.request(token,'audio/'+track.id,'GET')
   if(r.status!==200||Number(r.headers.get('Content-Length'))>200000000)return
   const data=new Uint8Array(await r.arrayBuffer())
   if(device.active(token)&&await cache.offer(track.id,data)){
    const {session,...info}=track
    return info
   }
  }finally{warming=false}
 })
 ipc.handle('public',async(_,route,method,token,body)=>{
  const audio=/^audio\/[a-f0-9]{32}$/.test(route)
  const discard=/^tracks\/[a-f0-9]{32}\/discard$/.test(route)
  if(typeof route!=='string'||typeof token!=='string'||token.length>128||
    !(method==='GET'&&audio||method==='POST'&&(route==='next'||route==='report'||discard)))throw Error('Unknown action')
  if(!device.active(token))return {status:401}
  const fetchApi=(verb=method)=>device.request(token,route,verb,body)
  if(audio){
   const id=route.slice(6),grant=grants.get(id)
   if(!grant||grant.token!==token||grant.expires<Date.now())return {status:403}
   grants.delete(id)
   let denied=0
   const data=await cache.get(route.slice(6),async()=>{
    const r=await fetchApi()
    if(r.status===401||r.status===429)denied=r.status
    if(!r.ok||Number(r.headers.get('Content-Length'))>200000000)throw Error('音频暂时不可用')
    return new Uint8Array(await r.arrayBuffer())
   },async()=>{
    const check=await fetchApi('HEAD')
    if(!check.ok){denied=check.status;throw Error('Audio unavailable')}
   }).catch(e=>{if(!denied)throw e})
   if(denied||!device.active(token))return {status:denied||401}
   return {status:200,data}
  }
  const r=await fetchApi()
  if(discard&&r.ok){const id=route.split('/')[1];grants.delete(id);await cache.drop(id)}
  if(!r.ok||r.status===204)return {status:r.status,retryAfter:r.headers?.get('retry-after')}
  const data=await r.json()
  if(route==='next'&&r.headers.get('X-AMN-Report')==='played60')data.report_mode='played60'
  if(route==='next'&&data.track&&device.active(token)){
   grants.set(data.track.id,{token,expires:Date.now()+60000})
   if(grants.size>20)grants.delete(grants.keys().next().value)
  }
  return {status:r.status,data}
 })
 await win.loadFile(file)
 const send=(k,v)=>{if(!win.isDestroyed())win.webContents.send(k,v)}
 for(const e of ['minimize','hide','restore','show'])win.on(e,()=>send('visibility',win.isVisible()&&!win.isMinimized()))
 const battery=()=>send('battery',powerMonitor.isOnBatteryPower())
 powerMonitor.on('on-battery',battery);powerMonitor.on('on-ac',battery);battery()
 powerSaveBlocker.start('prevent-app-suspension')
})
app.on('window-all-closed',()=>app.quit())
