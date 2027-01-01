const {app,BrowserWindow,ipcMain,net,shell,powerMonitor,powerSaveBlocker}=require('electron')
const path=require('node:path')
const {secureWindow,trustedHandlers}=require('./security.cjs')
const {brightness}=require('./brightness.cjs')
// Keep the original Chromium profile and encryption namespace on upgrade.
if(!app.commandLine.hasSwitch('user-data-dir')){
 const legacy=path.join(app.getPath('appData'),'Ambient Music Nonstop')
 require('node:fs').mkdirSync(legacy,{recursive:true})
 app.setPath('userData',legacy)
}
// Keep Chromium's normal certificate and hostname checks for every media request.
app.on('certificate-error',(event,_contents,_url,_error,_cert,callback)=>{event.preventDefault();callback(false)})
let win
if(!app.requestSingleInstanceLock())app.quit()
else app.whenReady().then(async()=>{
 const {service,probe}=require('./service.cjs')
 const target=service(app.getPath('userData'))
 const file=path.join(__dirname,'../web/index.html')
 win=new BrowserWindow({show:!app.commandLine.hasSwitch("headless"),width:1440,height:900,minWidth:980,minHeight:650,title:'栖声 · Roostone Wing / 窗景 Window',icon:path.join(__dirname,'icon.ico'),backgroundColor:'#20292e',autoHideMenuBar:true,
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
 const protocol=require('./protocol.cjs')
 const sendRequest=protocol.transport((url,o)=>globalThis.fetch(url,o),()=>protocol.warning(win))
 const diagnostics=require('./diagnostics.cjs').install({app,win,ipc,sendRequest,origin:target.origin})
 let cache
 try{
  cache=require('./local-folders.cjs').localFolders(target.home,path.dirname(file),win,ipc)
 }catch{
  require('electron').dialog.showErrorBox('栖声','AMN-D02 无法打开本地设置或缓存。请确认原目录可用且可写，保留原文件后再重试。')
  app.quit();return
 }
 const outbox=require('./outbox.cjs').outbox(target.home,require('electron').safeStorage)
 const device=require('./listener.cjs').listener(target.home,require('electron').safeStorage,{fetch:diagnostics.transport,probe:sendRequest,isOnline:()=>net.isOnline()},diagnostics.transport,target.origin,outbox)
 let choosing=false
 const marker=path.join(app.getPath('userData'),'amn-path-confirmed-v2')
 ipc.handle('confirm-path',()=>{
  if(!require('node:fs').existsSync(marker))require('node:fs').writeFileSync(marker,'1',{flag:'wx',mode:0o600})
 })
 ipc.handle('service',()=>({current:target.origin,pathConfirmed:require('node:fs').existsSync(marker)}))
 let verified=null,probing=false
 ipc.handle('probe-service',async(_,value)=>{
  if(probing||choosing)return {ok:false,message:'正在检查，请稍后重试。'}
  probing=true;verified=null
  try{
   const result=await probe(value,globalThis.fetch)
   if(result.ok)verified={origin:result.origin,until:Date.now()+60000}
   return result
  }finally{probing=false}
 })
 ipc.handle('choose-service',async(_,value)=>{
  if(choosing||dirty)return {error:'请先保存或放弃其他调整。'}
  if(!verified||verified.until<Date.now()||verified.origin!==value)return {error:'请先检查服务器连接。'}
  verified=null;choosing=true
  try{
   const ok=await target.select(value,async next=>{
    const result=await require('electron').dialog.showMessageBox(win,{type:'question',title:'切换服务',
     message:next,detail:(next.startsWith('http:')?'局域网 HTTP 无传输加密，账号和密码可能被截获。':'')+'请确认你信任这个服务。切换将停止播放并重启客户端。账号、登录状态和缓存各自独立。只输入该服务的账号和密码。',
     buttons:['取消','切换并重启'],defaultId:0,cancelId:0,noLink:true})
    return result.response===1&&!dirty
   })
   if(ok){app.relaunch();app.quit()}
   return {ok}
  }catch{return {error:'无法保存服务器地址，请检查本地目录权限。'}}
  finally{choosing=false}
 })
 ipc.handle('account-redeem',(_,code,user,password)=>choosing?{status:409}:device.redeem(code,user,password))
 ipc.handle('account-login',(_,user,password)=>device.signIn(user,password))
 ipc.handle('listener',(_,value)=>value===undefined?device.restore():value===''?device.logout():'')
 // A cache entry never authorizes playback. Local extras require a fresh authenticated HEAD.
 const grants=new Map()
 const stock=require('./pilot.cjs').create({home:target.home,device,cache,outbox,safe:require('electron').safeStorage})
 ipc.handle('track-ready',(_,token,ticket)=>stock.playable(token,ticket))
 ipc.handle('track-started',(_,token,ticket)=>stock.started(token,ticket))
 const pool=require('./pools.cjs').pools(cache,device,target.home,stock.receive,require("./resume.cjs").store(target.home,outbox.transferScope))
 ipc.handle('pool-sync',(_,token,style,have,main)=>pool.sync(token,style,have,main))
 ipc.handle('cache-warm',(_,token,id,victim)=>pool.warm(token,id,victim))
 ipc.handle('cache-hold',(_,id,hold)=>{
  if(typeof id!=='string'||!/^[a-f0-9]{32}$/.test(id))return
  return hold?cache.pin(id):cache.release(id)
 })
 ipc.handle('public',async(_,route,method,token,body)=>{
  const audio=/^audio\/[a-f0-9]{32}$/.test(route)
  const discard=/^tracks\/[a-f0-9]{32}\/discard$/.test(route)
  if(typeof route!=='string'||typeof token!=='string'||token.length>128||
    !(method==='GET'&&audio||method==='POST'&&(route==='next'||route==='report'||route==='like'||discard)))throw Error('Unknown action')
  if(!device.active(token))return {status:401}
  if(route==='like'){
   if(typeof body!=='string'||body.length>128)return {status:400}
   const q=JSON.parse(body)
   if(typeof q?.id!=='string'||!/^[a-f0-9]{32}$/.test(q.id)||typeof q.liked!=='boolean'||Object.keys(q).length!==2)return {status:400}
   return stock.like(token,q.id,q.liked)
  }
  let choiceBody
  if(route==='next'&&typeof body==='string'){
   const q=choiceBody=JSON.parse(body)
   if(q.candidates){
    const {candidates,...wire}=q
    body=JSON.stringify(wire)
   }
   if(q.cached===true&&(!q.audio_sha256||await cache.digest(q.track_id)!==q.audio_sha256))return {status:409}
  }
  const fetchApi=(verb=method)=>device.request(token,route,verb,body)
  if(audio){
   const id=route.slice(6),grant=grants.get(id)
   if(!grant||grant.token!==token||grant.expires<Date.now())return {status:403}
   grants.delete(id)
   if(stock.offline.denied(id))return {status:403}
   if(grant.permit){
    const data=await cache.readVerified(id,grant.permit.sha256)
    return data&&stock.playable(token,grant.permit.session)?{status:200,data}:{status:403}
   }
   if(grant.replay){
    const data=await cache.readVerified(id,grant.replay)
    return data&&stock.playable(token,grant.session)?{status:200,data}:{status:403}
   }
   let denied=0
   const options={playback:true,noEviction:grant.pooled,stream:grant.stream}
   const data=await cache.get(route.slice(6),async()=>{
    const r=await fetchApi()
    if(r.status===401||r.status===429)denied=r.status
    if(!r.ok||Number(r.headers.get('Content-Length'))>200000000)throw Error('音频暂时不可用')
    return new Uint8Array(await r.arrayBuffer())
   },async()=>{
    const check=await fetchApi('HEAD')
    if(!check.ok){denied=check.status;throw Error('Audio unavailable')}
   },options).catch(e=>{if(!denied)throw e})
   if(denied||!device.active(token))return {status:denied||401}
   stock.delivered(token,grant.session,data)
   return {status:200,data,lowDisk:options.lowDisk===true}
  }
  if(route==='report')return stock.report(token,JSON.parse(body))
  let r
  try{r=route==='next'?await stock.next(token,choiceBody,fetchApi,t=>pool.replayable(token,choiceBody,t)):await fetchApi()}
  catch(e){
   if(route!=='next'||!require('./offline.cjs').unreachable(e))throw e
   r={unreachable:true}
  }
  if(route==='next'&&r.localReplay){
   const {track,sha}=r
   stock.register(token,track,null,true,()=>pool.replayable(token,choiceBody,track))
   grants.set(track.id,{token,session:track.session,replay:sha,expires:Date.now()+60000})
   return {status:200,data:{track,report_mode:'played60'}}
  }
  if(route==='next'&&r.unreachable){
   const permit=await stock.offline.take(token,choiceBody)
   if(!permit)return {status:200,data:{track:null,disconnected:true}}
   const {id,style,pool,batch,play_limit,title,duration,session}=permit
   const track={id,style,pool,batch,play_limit,title,duration,session,localPermit:true}
   stock.register(token,track,permit)
   grants.set(id,{token,permit,expires:Math.min(permit.until,Date.now()+60000)})
   return {status:200,data:{track,report_mode:'played60'}}
  }
  if(discard&&r.ok&&device.active(token)){const id=route.split('/')[1];grants.delete(id);stock.like(token,id,false,true);stock.offline.receive({retired:[id]});await cache.retire([id])}
  if(!r.ok||r.status===204)return {status:r.status,retryAfter:r.headers?.get('retry-after')}
  const data=await r.json()
  if(route==='next'&&r.headers.get('X-AMN-Report')==='played60')data.report_mode='played60'
  if(route==='next'&&data.track&&device.active(token)){
   delete data.track.localPermit
   if(stock.offline.denied(data.track.id))return {status:403}
   if(!protocol.dispatch(data))return {status:503}
   const choice=JSON.parse(body),pooled=Boolean(choice.pool)
   // Rolling selection is neutral. A locally cached winner still gets an
   // authenticated HEAD before playback, even with no client-suggested ID.
   if(!pool.accepts(token,choice,data.track))return {status:409}
   stock.register(token,data.track)
   const neutral=pool.rolling(token,choice.style,choice.pool)
   const stream=pooled&&!neutral&&choice.track_id!==data.track.id&&(await cache.ids()).includes(data.track.id)
   grants.set(data.track.id,{token,session:data.track.session,pooled,stream,expires:Date.now()+60000})
   if(grants.size>20)grants.delete(grants.keys().next().value)
  }
  return {status:r.status,data}
 })
 require('./forms.cjs').install(win,ipc,path.join(path.dirname(file),'mini.html'))
 await win.loadFile(file)
 const send=(k,v)=>{if(!win.isDestroyed())win.webContents.send(k,v)}
 for(const e of ['minimize','hide','restore','show'])win.on(e,()=>send('visibility',win.isVisible()&&!win.isMinimized()))
 const battery=()=>send('battery',powerMonitor.isOnBatteryPower())
 powerMonitor.on('on-battery',battery);powerMonitor.on('on-ac',battery);battery()
 powerSaveBlocker.start('prevent-app-suspension')
})
app.on('window-all-closed',()=>app.quit())

