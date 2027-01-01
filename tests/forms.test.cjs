const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const vm=require('node:vm')
const {EventEmitter}=require('node:events')
const display={bounds:{x:-1920,y:200,width:1920,height:515},workArea:{x:-1920,y:200,width:1920,height:475}}
function harness(displays=[display]){
 const screen=Object.assign(new EventEmitter(),{getDisplayMatching:bounds=>displays.find(d=>d.bounds.y===bounds.y)||displays[0],getAllDisplays:()=>displays,getCursorScreenPoint:()=>cursor})
 const cursor={x:-800,y:705},listeners={},frames=[],actions=[]
 const ipc={on:(k,f)=>{listeners[k]=(...a)=>f(null,...a)}}
 class Window extends EventEmitter{
  constructor(o){
   super()
   this.webContents=Object.assign(new EventEmitter(),{send:(...args)=>frames.push(args)})
   this.bounds=o;this.dead=false;this.visible=!!o.show
  }
  getBounds(){return this.bounds}
  setBounds(b){this.bounds=b}
  setShape(r){this.shape=r}
  setAlwaysOnTop(){}
  moveTop(){this.raised=(this.raised||0)+1}
  isVisible(){return this.visible}
  isDestroyed(){return this.dead}
  async loadFile(){}
  showInactive(){this.visible=true}
  show(){this.visible=true;this.emit('show')}
  focus(){}
  hide(){this.visible=false}
  close(){
   const event={defaultPrevented:false,preventDefault(){this.defaultPrevented=true}}
   this.emit('close',event)
   if(!event.defaultPrevented)this.destroy()
  }
  destroy(){this.dead=true;this.emit('closed')}
 }
 const owner=new Window({...display.workArea,show:true})
 owner.webContents.send=(...a)=>actions.push(a)
 const context={module:{},__dirname:__dirname,require:n=>n==='electron'?{BrowserWindow:Window,app:{commandLine:{hasSwitch:()=>false}},screen}:n==='./security.cjs'?{secureWindow:w=>context.last=w,trustedHandlers:()=>ipc}:require(n)}
 vm.runInNewContext(fs.readFileSync(require.resolve('../desktop/forms.cjs'),'utf8'),context)
 context.module.exports.install(owner,ipc,'mini.html')
 return {owner,actions,listeners,cursor,context,screen,dock:context.module.exports.dock}
}
test('widget quit closes the room and island together, only via the trusted widget',async()=>{
 const {owner,listeners:l,context}=harness()
 l['forms:switch']('widget');await Promise.resolve()
 const tile=context.last
 l['forms:switch']('island');await Promise.resolve()
 const island=context.last
 l['forms:dock']('quit')
 assert(!owner.dead&&!tile.dead&&!island.dead)
 l['forms:control']('quit');await Promise.resolve()
 assert(owner.dead&&tile.dead&&island.dead)
})
test('a prevented close reveals the room to resolve unsaved changes',async()=>{
 const {owner,listeners:l,context}=harness()
 owner.close=()=>owner.emit('close',{defaultPrevented:true})
 l['forms:switch']('widget');await Promise.resolve()
 l['forms:control']('quit');await Promise.resolve()
 assert(!owner.dead&&owner.visible&&context.last.dead)
})
test('Island stays inside a top or bottom taskbar at either end of a secondary monitor',()=>{
 const {dock}=harness()
 for(const x of [-3000,-1920,-700,-1,800]){
  const {bounds:b}=dock(display,x)
  assert.equal(b.y,675);assert.equal(b.height,40)
  assert(b.x>=-1920&&b.x+b.width<=0)
  assert.equal(b.x+b.width,Math.min(0,Math.max(-1920+b.width,x)))
  assert.equal(dock({...display,workArea:{...display.workArea,y:240}},x).bounds.y,200)
 }
})
test('Right edge is stable through every width after dragging and switching forms',async()=>{
 const {listeners:l,context,cursor}=harness()
 l['forms:switch']('island');await Promise.resolve()
 const edge=()=>context.last.bounds.x+context.last.shape[0].x+context.last.shape[0].width
 for(const dx of [65,-8000,8000,-500]){
  const right=Math.max(-1920+414,Math.min(0,edge()+dx))
  l['forms:dock']('grab');cursor.x+=dx;l['forms:dock']('move');l['forms:dock']('release')
  for(const w of [144,224,414,224,242,224,144]){
   l['forms:dock']('width',w)
   assert.equal(edge(),right);assert.equal(context.last.shape[0].width,w)
  }
  l['forms:switch']('island');l['forms:switch']('island');await Promise.resolve()
  assert.equal(edge(),right)
 }
})
test('One persistent audio owner, independent remotes, horizontal drag, recover from closing or losing remote',async()=>{
 const {owner,listeners:l,context,cursor,actions}=harness()
 l['forms:switch']('widget');await Promise.resolve()
 const first=context.last
 assert(!owner.visible&&first.visible)
 l['forms:control']('switch','island');await Promise.resolve()
 const island=context.last
 assert(!first.dead&&island.visible&&!owner.visible)
 const before=island.bounds,visibleLeft=before.x+island.shape[0].x
 l['forms:dock']('grab');cursor.y-=300;cursor.x+=50;l['forms:dock']('move')
 assert.equal(island.bounds.y,before.y);assert.equal(island.bounds.x+island.shape[0].x,visibleLeft+50)
 l['forms:control']('logout');assert(!actions.some(a=>a.includes('logout')))
 island.webContents.emit('render-process-gone')
 assert(!owner.visible&&island.dead&&!first.dead)
 first.destroy();assert(owner.visible)
 l['forms:switch']('island');await Promise.resolve()
 owner.destroy();assert(context.last.dead)
})

test('ScreenPad uses its whole work area once and the island returns to the primary bar',async()=>{
 const primary={scaleFactor:1.25,bounds:{x:0,y:0,width:1536,height:864},workArea:{x:0,y:40,width:1536,height:824}}
 const lower={scaleFactor:1,bounds:{x:0,y:1080,width:1920,height:515},workArea:{x:192,y:1080,width:1728,height:515}}
 const {listeners:l,context}=harness([primary,lower])
 l['forms:switch']('widget');await Promise.resolve()
 for(const key of ['x','y','width','height'])assert.equal(context.last.bounds[key],lower.workArea[key])
 l['forms:control']('switch','island');await Promise.resolve()
 assert.equal(context.last.bounds.y,0)
 assert.equal(context.last.bounds.height,40)
})

test('ScreenPad reserves the launcher across work area flips, negative origins and 125% DPI',async()=>{
 for(const k of [1,1.25]){
  const b={x:-1920/k,y:1080,width:1920/k,height:515/k}
  const panel={bounds:b,workArea:{...b},scaleFactor:k}
  const {listeners:l,context,screen}=harness([panel])
  l['forms:switch']('widget');await Promise.resolve()
  const w=context.last
  const left=b.x+Math.ceil(192/k)
  assert.equal(w.bounds.x,left)
  assert.equal(w.bounds.width,-left)
  panel.workArea={...b,x:left,width:-left}
  screen.emit('display-metrics-changed')
  assert.equal(w.bounds.width,-left)
  panel.workArea={...b}
  screen.emit('display-metrics-changed')
  assert.equal(w.bounds.x,left)
  assert.equal(w.bounds.width,-left)
  panel.workArea={...b,x:left+40,width:-left-40}
  screen.emit('display-metrics-changed')
  assert.equal(w.bounds.x,left+40)
 }
})

test('Dock survives recalls, can stand alone and restores owner on failure',async()=>{
 const {owner,listeners:l,context}=harness()
 l['forms:switch']('island');await Promise.resolve()
 const dock=context.last
 assert(owner.visible&&dock.visible)
 l['forms:dock']('switch','full');assert(!owner.visible&&dock.visible)
 l['forms:dock']('switch','widget');await Promise.resolve()
 const tile=context.last
 assert(tile.visible&&!owner.visible&&!dock.dead)
 l['forms:dock']('switch','full');assert(tile.dead&&owner.visible&&!dock.dead)
 l['forms:dock']('switch','full');assert(!owner.visible)
 dock.destroy();assert(owner.visible)
})

test('Owner reload, widget move and desktop recall preserve dock, restore Z order and recover a lost renderer',async()=>{
 const {owner,listeners:l,context,cursor,screen}=harness()
 l['forms:switch']('island');await Promise.resolve()
 const d=context.last
 const initial=d.raised
 l['forms:switch']('widget');await Promise.resolve()
 const t=context.last,b=t.bounds
 l['forms:control']('grab');cursor.x+=22;cursor.y+=11
 l['forms:control']('move');l['forms:control']('release')
 assert.equal(t.bounds.x,b.x+22);assert.equal(t.bounds.y,b.y+11)
 owner.webContents.emit('did-start-loading');owner.webContents.emit('did-finish-load')
 assert(!t.dead&&!d.dead&&d.visible)
 d.hide();screen.emit('display-metrics-changed')
 assert(d.visible&&d.raised>initial)
 l['forms:control']('switch','full')
 assert(t.dead&&owner.visible&&d.visible)
 d.webContents.emit('render-process-gone');await Promise.resolve()
 assert(d.dead&&context.last!==d&&context.last.visible)
 owner.destroy();assert(context.last.dead)
})
test('fullscreen suppresses the existing island on its display and restores the same instance',async()=>{
 const {owner,listeners:l,context}=harness()
 let full=false
 owner.isFullScreen=()=>full
 l['forms:switch']('island');await Promise.resolve()
 const island=context.last
 assert(island.visible)
 full=true;owner.emit('enter-full-screen');owner.emit('focus')
 assert(!island.visible&&!island.dead)
 full=false;owner.emit('leave-full-screen')
 assert(island.visible&&!island.dead&&island===context.last)
 l['forms:dock']('switch','widget');await Promise.resolve()
 assert(island.visible)
})

test('taskbar close does not restore the hidden room or leave the island running',async()=>{
 const {owner,listeners:l,context}=harness()
 let shown=0
 owner.on('show',()=>shown++)
 l['forms:switch']('widget');await Promise.resolve()
 const tile=context.last
 l['forms:switch']('island');await Promise.resolve()
 tile.close();await Promise.resolve()
 assert(owner.dead&&tile.dead&&context.last.dead)
 assert.equal(shown,0)
})
