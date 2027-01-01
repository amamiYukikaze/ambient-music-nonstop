// The original renderer owns all audio, storage and account IPC for its lifetime.
const {app,BrowserWindow,ipcMain,screen}=require('electron')
const {trustedHandlers,secureWindow}=require('./security.cjs')
const path=require('node:path')
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v))
function dock(display,anchor){
 const {bounds:b,workArea:w}=display
 const top=w.y-b.y,bottom=b.y+b.height-w.y-w.height
 const height=clamp(Math.max(top,bottom),32,48)
 const width=Math.min(b.width,620)
 const x=clamp(anchor,b.x,b.x+b.width-144)
 const left=clamp(x,b.x,b.x+b.width-width)
 return {bounds:{x:left,y:top>bottom?b.y:b.y+b.height-height,width,height},offset:x-left}
}
function install(owner,ipc,file){
 const headless=app.commandLine.hasSwitch('headless')
 let mini,form='full',widget,anchor,drag,offset,span=144
 const notify=(...args)=>{if(!owner.isDestroyed())owner.webContents.send('forms:action',...args)}
 const display=()=>screen.getDisplayMatching(widget||owner.getBounds())
 function shape(){
  if(form!=='island'||!mini)return
  const {width,height}=mini.getBounds()
  const x=Math.max(0,Math.min(width-span,offset))
  mini.setShape([{x,y:0,width:Math.min(width,span),height}])
  mini.webContents.send('forms:left',x)
 }
 function position(){
  if(!mini||form!=='island')return
  const pos=dock(display(),anchor)
  offset=pos.offset
  mini.setBounds(pos.bounds)
  shape()
 }
 function restore(){
  if(owner.isDestroyed())return
  if(!headless){owner.show();owner.focus()}
  notify('form','full')
 }
 function change(next){
  if(!['widget','island','full'].includes(next)||next===form)return
  const prior=mini
  if(form==='widget')widget=prior.getBounds()
  mini=null;drag=null;form=next
  prior?.destroy()
  if(next==='full')return restore()
  const island=next==='island'
  const d=display(),w=d.workArea
  anchor??=w.x+Math.floor(w.width*.7)
  if(!widget||!screen.getAllDisplays().some(({bounds:b})=>widget.x>=b.x&&widget.x<b.x+b.width&&widget.y>=b.y&&widget.y<b.y+b.height))
   widget={width:460,height:304,x:w.x+w.width-484,y:w.y+w.height-328}
  const view=mini=new BrowserWindow({...(island?dock(d,anchor).bounds:widget),
   title:island?'栖声 · 灵动岛':'栖声 · 悬浮窗',show:false,frame:false,transparent:island,backgroundColor:island?'#00000000':'#19272b',
   resizable:!island,movable:!island,maximizable:false,minimizable:false,fullscreenable:false,
   minWidth:island?1:236,minHeight:island?1:145,hasShadow:!island,skipTaskbar:island,autoHideMenuBar:true,
   webPreferences:{preload:path.join(__dirname,'forms-preload.cjs'),sandbox:true,contextIsolation:true,nodeIntegration:false,partition:'roostone-mini'}})
  view.setAlwaysOnTop(true,island?'screen-saver':'floating')
  secureWindow(view,file)
  view.on('closed',()=>{if(view===mini){mini=null;form='full';restore()}})
  view.webContents.once('render-process-gone',()=>{if(view===mini)view.destroy()})
  view.loadFile(file).then(()=>{
   if(mini!==view)return
   span=144
   view.webContents.send('forms:init',next)
   position()
   notify('form',next)
   if(!headless){owner.hide();view.showInactive()}
  }).catch(()=>{if(view===mini)view.destroy()})
 }
 ipc.on('forms:switch',(_,name)=>change(name))
 ipc.on('forms:state',(_,data)=>mini?.webContents.send('forms:frame',data))
 const external=trustedHandlers(ipcMain,()=>mini,file)
 external.on('forms:control',(_,action,v,level)=>{
  if(action==='switch')return change(v)
  if(['play','next','style','layer','volume'].includes(action))return notify(action,v,level)
  if(form!=='island')return
  if(action==='width'&&Number.isFinite(v)){span=clamp(Math.ceil(v),144,620);shape()}
  if(action==='grab')drag={x:screen.getCursorScreenPoint().x,anchor:mini.getBounds().x+offset}
  if(action==='release')drag=null
  if(action==='move'&&drag){
   const b=display().bounds
   anchor=clamp(drag.anchor+screen.getCursorScreenPoint().x-drag.x,b.x,b.x+b.width-144)
   position()
  }
 })
 screen.on('display-metrics-changed',position)
 screen.on('display-removed',position)
 owner.webContents.on('render-process-gone',()=>{if(mini)change('full')})
 owner.on('show',()=>{if(mini)change('full')})
 owner.on('closed',()=>{screen.off('display-metrics-changed',position);screen.off('display-removed',position);const last=mini;mini=null;last?.destroy()})
 owner.webContents.on('did-start-loading',()=>{if(mini)change('full')})
}
module.exports={install,dock}
