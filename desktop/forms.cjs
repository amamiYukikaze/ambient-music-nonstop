// The original renderer owns all audio, storage and account IPC for its lifetime.
const {app,BrowserWindow,ipcMain,screen,shell}=require('electron')
const {trustedHandlers,secureWindow}=require('./security.cjs')
const path=require('node:path')
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v))
// Electron supplies both rectangles in display-independent coordinates.
// Reserve the physical launcher's 192 pixels even if Windows hides its inset.
function panelArea({bounds:b,workArea:w,scaleFactor:k}){
 if(!(k>0)||Math.abs(b.width*k-1920)>=3||Math.abs(b.height*k-515)>=3)return null
 const x=Math.max(b.x+Math.ceil(192/k),w.x),y=Math.max(b.y,w.y)
 const width=Math.min(w.x+w.width,b.x+b.width)-x,height=Math.min(w.y+w.height,b.y+b.height)-y
 return width>=360&&height>=280?{x,y,width,height}:null
}
function within(r,a){
 const width=Math.min(r.width,a.width),height=Math.min(r.height,a.height)
 return {width,height,x:clamp(r.x,a.x,a.x+a.width-width),y:clamp(r.y,a.y,a.y+a.height-height)}
}
function dock(display,anchor){
 const {bounds:b,workArea:w}=display
 const top=w.y-b.y,bottom=b.y+b.height-w.y-w.height
 const height=clamp(Math.max(top,bottom),32,48)
 const width=Math.min(b.width,504)
 // Reserve room to open leftwards even when dragged to the left edge.
 const left=clamp(anchor-width,b.x,b.x+b.width-width)
 return {bounds:{x:left,y:top>bottom?b.y:b.y+b.height-height,width,height}}
}
function install(owner,ipc,file){
 if(app.isPackaged){
  const {version,productName,buildNumber}=require('../package.json')
  const label=productName+' '+version+' · Build '+buildNumber
  app.setAboutPanelOptions({applicationName:productName,applicationVersion:version,version:'Build '+buildNumber,credits:'ACE Music · https://acemusic.ai',website:'https://acemusic.ai'})
  owner.on('page-title-updated',event=>{event.preventDefault();owner.setTitle(label)})
  owner.setTitle(label)
 }
 const headless=app.commandLine.hasSwitch('headless')
 let tileDrag,guard,recoveredAt=0
 let tile,dockView,alone=false,widget,anchor,drag,span=234
 const notify=(...args)=>{if(!owner.isDestroyed())owner.webContents.send('forms:action',...args)}
 // Scope native commands to our own windows. Do not seize global shortcuts
 // from another app when Windows has assigned it the active media session.
 function mediaKeys(view){
  const commands={'media-nexttrack':'next','media-next-track':'next','media-play-pause':'toggle','media-play':'play','media-pause':'pause','media-stop':'pause'}
  view.on('app-command',(event,key)=>{
   if(Object.hasOwn(commands,key)){event.preventDefault();notify('media',commands[key])}
  })
 }
 mediaKeys(owner)
 const display=()=>screen.getDisplayMatching(widget||owner.getBounds())
 const hasBar=d=>d.workArea.y>d.bounds.y||d.workArea.height<d.bounds.height
 function taskbar(){
  const d=display()
  return hasBar(d)?d:screen.getAllDisplays().find(hasBar)||screen.getPrimaryDisplay()
 }
 function shape(){
  const mini=dockView
  if(!mini)return
  const {width,height}=mini.getBounds()
  const x=Math.max(0,width-span)
  mini.setShape([{x,y:0,width:Math.min(width,span),height}])
 }
 // Explorer can raise its taskbar without changing the work area.
 // Reassert Z order without focus, without rebuilding the dock or its UI.
 function covered(){
  return !tile&&!alone&&!owner.isDestroyed()&&owner.isVisible()&&!owner.isMinimized?.()&&
   (owner.isFullScreen?.()||owner.isKiosk?.())&&dockView&&
   screen.getDisplayMatching(owner.getBounds()).id===screen.getDisplayMatching(dockView.getBounds()).id
 }
 function surface(){
  const view=dockView
  if(headless||!view||view.isDestroyed()||!view.dockReady)return
  if(covered()){if(view.isVisible())view.hide();return}
  if(!view.isAlwaysOnTop?.())view.setAlwaysOnTop(true,'screen-saver')
  if(!view.isVisible?.())view.showInactive()
  if(!view.isFocused?.())view.moveTop?.()
 }
 function stopGuard(){
  if(guard){clearInterval(guard);guard=null}
 }
 function position(){
  if(tile){
   const mini=tile
   const r=mini.getBounds(),a=panelArea(screen.getDisplayMatching(r))
   if(a){
    widget=within(r,a)
    if(Object.keys(widget).some(k=>widget[k]!==r[k]))mini.setBounds(widget)
   }
  }
  const mini=dockView
  if(!mini)return
  const pos=dock(taskbar(),anchor)
  anchor=pos.bounds.x+pos.bounds.width
  mini.setBounds(pos.bounds)
  shape();surface()
 }
 function publish(){
  surface()
  const primary=tile?'widget':alone?'hidden':'full'
  notify('form',primary,!!dockView)
  notify('render',!!tile&&!tile.occluded,!!dockView&&!dockView.occluded)
  for(const view of [tile,dockView])view?.webContents.send('forms:layout',{primary,island:!!dockView})
 }
 function removeTile(){
  if(!tile)return
  widget=tile.getBounds()
  const old=tile;tileDrag=null;tile=null;old.destroy()
 }
 function full(focus=true){
  removeTile();alone=false
  if(!headless&&!owner.isDestroyed()&&focus){
   if(owner.isMinimized?.())owner.restore()
   owner.show();owner.focus()
  }
  publish()
 }
 function change(next,fromDock=false){
  if(!['widget','island','full'].includes(next))return
  const island=next==='island'
  if(island&&dockView){dockView.destroy();return}
  if(!island){
   if(fromDock&&dockView&&((next==='widget'&&tile)||(next==='full'&&!tile&&!alone&&!owner.isMinimized?.()))){
    removeTile();alone=true
    if(!headless)owner.hide()
    publish();return
   }
   if(next==='full')return full()
   if(tile)return
  }
  const d=island?taskbar():display(),w=d.workArea
  if(!island){
   if(!widget)widget=screen.getAllDisplays().map(panelArea).find(Boolean)
   else if(panelArea(d))widget=within(widget,panelArea(d))
  }
  anchor??=w.x+Math.floor(w.width*.7)
  if(!island&&(!widget||!screen.getAllDisplays().some(({bounds:b})=>widget.x>=b.x&&widget.x<b.x+b.width&&widget.y>=b.y&&widget.y<b.y+b.height)))
   widget={width:460,height:304,x:w.x+w.width-484,y:w.y+w.height-328}
  const view=new BrowserWindow({...(island?dock(d,anchor).bounds:widget),
   title:island?'栖声 · 灵动岛':'栖声 · 悬浮窗',show:false,frame:false,transparent:island,backgroundColor:island?'#00000000':'#19272b',
   resizable:!island,movable:!island,maximizable:false,minimizable:false,fullscreenable:false,
   minWidth:island?1:360,minHeight:island?1:280,hasShadow:!island,skipTaskbar:island,autoHideMenuBar:true,
   webPreferences:{preload:path.join(__dirname,'forms-preload.cjs'),sandbox:true,contextIsolation:true,nodeIntegration:false,partition:'roostone-mini'}})
  if(island){dockView=view;span=234}else tile=view
  view.setAlwaysOnTop(true,island?'screen-saver':'floating')
  secureWindow(view,file)
  mediaKeys(view)
  const current=()=>view===(island?dockView:tile)
  // Explorer's Close window and Alt+F4 send WM_CLOSE. Keep the tile
  // alive until the owner accepts shutdown. destroy() for a switch/crash
  // skips close, so only genuine loss falls through to the recovery path.
  if(!island)view.on('close',event=>{
   if(!current()||owner.isDestroyed())return
   event.preventDefault()
   Promise.resolve().then(()=>{if(current()&&!owner.isDestroyed())owner.close()})
  })
  view.on('closed',()=>{
   if(!current())return
   if(island){stopGuard();dockView=null;drag=null}
   else tile=null
   if(!island||alone)full()
   else publish()
  })
  view.webContents.once('render-process-gone',()=>{
   if(!current())return
   if(island&&Date.now()-recoveredAt>30000&&!owner.isDestroyed()){
    recoveredAt=Date.now();stopGuard();dockView=null;drag=null
    view.destroy();change('island');return
   }
   view.destroy()
  })
  view.loadFile(file).then(()=>{
   if(!current())return
   view.webContents.send('forms:init',next)
   if(!island)alone=false
   else {
    view.dockReady=true
    if(!headless&&typeof setInterval==='function'){
     guard=setInterval(surface,2500)
     guard.unref?.()
     view.on('blur',surface)
    }
   }
   position();publish()
   if(!headless&&!island){owner.hide();view.showInactive();surface()}
  }).catch(()=>{if(current())view.destroy()})
 }
 ipc.on('forms:switch',(_,name)=>change(name))
 ipc.on('forms:state',(_,data)=>{
  for(const view of [tile,dockView])if(view&&!view.occluded)view.webContents.send('forms:frame',data)
 })
 // Distinct channels retain the exact sender, main frame and file checks for each window.
 for(const island of [false,true]){
  const external=trustedHandlers(ipcMain,()=>island?dockView:tile,file)
  external.on(island?'forms:dock':'forms:control',(_,action,v,level)=>{
   if(!(island?dockView:tile))return
   if(action==='ace-credit'){void shell.openExternal('https://acemusic.ai');return}
   if(action==='visibility'&&typeof v==='boolean'){
    const view=island?dockView:tile
    if(!!view.occluded===!v)return
    view.occluded=!v
    notify('render',!!tile&&!tile.occluded,!!dockView&&!dockView.occluded)
    return
   }
   // Closing just the tile would restore the room. Use the owner's normal
   // close guards so unsaved settings and Solo migrations are respected.
   if(action==='quit'&&!island&&!owner.isDestroyed())return tile.close()
   if(action==='switch')return change(v,island)
   if(action==='layer'&&island)return
   if(action==='order'&&!island&&Array.isArray(v)&&v.length<=32&&v.every(id=>typeof id==='string'&&id.length<=64))return notify('order',v)
   if(['play','next','like','style','layer','volume'].includes(action))return notify(action,v,level)
   if(!island){
    if(action==='grab')tileDrag={point:{...screen.getCursorScreenPoint()},r:tile.getBounds()}
    if(action==='release')tileDrag=null
    if(action==='move'&&tileDrag){
     const {point,r}=tileDrag,p=screen.getCursorScreenPoint()
     const b={...r,x:r.x+p.x-point.x,y:r.y+p.y-point.y}
     const d=screen.getDisplayMatching(b)
     widget=panelArea(d)?within(b,panelArea(d)):b
     tile.setBounds(widget)
    }
    return
   }
   if(action==='width'&&Number.isFinite(v)){span=clamp(Math.ceil(v),234,504);shape()}
   if(action==='grab')drag={x:screen.getCursorScreenPoint().x,anchor}
   if(action==='release')drag=null
   if(action==='move'&&drag){
    anchor=drag.anchor+screen.getCursorScreenPoint().x-drag.x
    position()
   }
  })
 }
 function dispose(){
  stopGuard();const old=dockView;dockView=null;drag=null;alone=false
  old?.destroy();removeTile()
 }
 screen.on('display-metrics-changed',position)
 screen.on('display-removed',position)
 owner.webContents.on('render-process-gone',()=>{dispose();full()})
 owner.on('close',event=>{if(tile&&event.defaultPrevented)full()})
 owner.on('show',()=>{if(tile||alone)full(false)})
 owner.on('closed',()=>{screen.off('display-metrics-changed',position);screen.off('display-removed',position);dispose()})
 // A main-frame navigation (including account setup) must not toggle a
 // user-selected dock. Reconnect it to the new audio owner after load.
 owner.webContents.on('did-finish-load',()=>{if(tile||dockView)publish()})
 for(const event of ['focus','enter-full-screen','leave-full-screen','resize','move','minimize','restore','hide','show'])owner.on(event,surface)
 screen.on('display-added',position)
 owner.once('closed',()=>screen.off('display-added',position))
}
module.exports={install,dock,panelArea}
