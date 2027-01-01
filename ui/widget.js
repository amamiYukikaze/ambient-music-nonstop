import {roomClock} from './clock.js'
import {SCENES,DEFAULT_SCENE} from './scenes.js'

// Match the room's style-bubbles.js and sceneNames, keyed by ID so reordering is safe.
const symbols={
 styles:{lofi:'☕',ambient:'◌',daily_piano:'♧',anime_daily:'✿',orchestral:'♬',guzheng:'🏞️',guitar:'♫',winterlake:'❄'},
 sounds:{beach:'≈',ocean:'≋',birds:'♧',campfire:'♨',fireplace:'♨',forest:'♧',rain:'☂',stream:'⌁',fireflies:'✧',snow:'❄',train:'▣',wind:'〰',thunder:'ϟ'}
}
export const soundSymbol=id=>symbols.sounds[id]||'♪'
const byId=id=>document.getElementById(id)
const anchors={styles:'style',ambience:'mix',level:'speaker'}
const spring='linear('+Array.from({length:61},(_,i)=>{
 const t=i/60*1.3
 return i===60?1:(1-Math.exp(-5*t)*(Math.cos(Math.sqrt(75)*t)+5/Math.sqrt(75)*Math.sin(Math.sqrt(75)*t))).toFixed(5)
}).join(',')+')'

export function setupWidget(){
 const clock=document.createElement('div'),quote=document.createElement('p')
 clock.id='clock';quote.id='room-quote'
 const moment=document.createElement('section')
 moment.id='moment';moment.append(clock,quote);byId('info').before(moment)
 const subtitle=document.createElement('span')
 subtitle.id='track-info'
 byId('title').after(subtitle)
 const update=roomClock(clock)
 setInterval(update,1000)
 for(const [id,key] of Object.entries(anchors)){
  byId(key).setAttribute('aria-controls',id)
  byId(key).setAttribute('aria-expanded','false')
 }
 window.addEventListener('resize',layout)
}

export function decorateWidget(s){
 const quote=s.quote||SCENES[s.scene]?.quotes?.[0]||SCENES[DEFAULT_SCENE].quotes[0]
 if(byId('room-quote').textContent!==quote)byId('room-quote').textContent=quote
 const subtitle=s.trackInfo||s.styles.find(style=>style.id===s.style)?.subtitle||''
 if(byId('track-info').textContent!==subtitle)byId('track-info').textContent=subtitle
 let changed=false
 for(const id of ['styles','sounds']){
  for(const b of byId(id).children){
   if(b.classList.contains('style-bubble'))break
   const mark=document.createElement('span'),name=document.createElement('strong')
   mark.className=id==='styles'?'bubble-symbol':'bubble-symbol sound-symbol'
   mark.setAttribute('aria-hidden','true')
   mark.textContent=symbols[id][b.dataset.id]||'♪'
   name.textContent=b.title
   b.replaceChildren(mark,name)
   b.classList.replace('glass','style-bubble')
   b.style.setProperty('--phase',(-.7*Array.prototype.indexOf.call(b.parentNode.children,b))+'s')
   changed=true
  }
 }
 if(changed)layout()
}

// Search the actual space above the transport. Keep full-sized circles
// where they fit, then short labelled pills, then scroll only the grid.
export function fitGrid(count,width,height){
 let columns=1,diameter=0,score=-Infinity
 for(let c=1;c<=count;c++){
  const rows=Math.ceil(count/c)
  const size=Math.floor(Math.min(82,(width+7)/c-7,(height-1)/rows-7))
  const rank=size-(rows*c-count)*1.5-Math.abs(Math.log((c/rows)/(width/height)))*4
  if(size>=59&&rank>score){diameter=size;columns=c;score=rank}
 }
 if(diameter)return {columns,width:diameter,height:diameter,gap:7,scroll:false}
 const gap=4
 const rows=Math.max(1,Math.floor(height/30))
 const capacity=Math.max(1,Math.floor((width+gap)/70))
 columns=Math.min(count,capacity,Math.max(Math.ceil(count/rows),Math.floor(width/98)))
 const scroll=Math.ceil(count/columns)>rows
 if(scroll)columns=Math.max(1,Math.floor((width-12+gap)/70))
 return {columns,width:Math.min(97,Math.floor((width-(scroll?12:0)+gap)/columns)-gap),height:26,gap,scroll}
}
function layout(){
 // Read all geometry before touching any animated node.
 const controls=byId('controls').getBoundingClientRect()
 const top=controls.top-7
 const width=Math.floor(innerWidth-controls.left*2)
 const room=Math.max(30,Math.floor(top-6))
 const targets=Object.entries(anchors).map(([id,key])=>[id,byId(key).getBoundingClientRect()])
 for(const [id,trigger] of targets){
  const panel=byId(id)
  let extent=Math.min(width,310)
  if(id!=='level'){
   const grid=id==='styles'?panel:byId('sounds')
   const n=grid.children.length
   if(!n)continue
   const height=room
   const slot=fitGrid(n,width,height)
   grid.classList.toggle('compact',slot.height===26)
   grid.classList.toggle('scrollable',slot.scroll)
   grid.style.setProperty('--cols',slot.columns)
   grid.style.gridTemplateColumns='repeat('+slot.columns+', '+slot.width+'px)'
   grid.style.setProperty('--cell',slot.height+'px')
   grid.style.gap=slot.gap+'px'
   grid.style.maxHeight=height+'px'
   extent=slot.scroll?width:slot.columns*(slot.width+slot.gap)-slot.gap
  }
  const cx=trigger.left+trigger.width/2
  const left=Math.max(controls.left,Math.min(innerWidth-controls.left-extent,cx-extent/2))
  panel.style.width=extent+'px'
  panel.style.left=left+'px'
  panel.style.bottom=(innerHeight-top)+'px'
  panel.style.transformOrigin=(cx-left)+'px calc(100% + '+(trigger.top+trigger.height/2-top)+'px)'
 }
}

// One composited surface instead of measuring and animating 13 moving blur
// filters. Interrupted transitions reverse in place, never flashing a grid.
const flights=new WeakMap()
export function widgetTransition(next,prior){
 for(const [id,key] of Object.entries(anchors)){
  const trigger=byId(key),panel=byId(id),open=id===next
  trigger.setAttribute('aria-expanded',String(open))
  if(id!==prior&&!open||next===prior)continue
  const active=flights.get(panel)
  const bubbles=[...panel.querySelectorAll('.style-bubble')]
  for(const b of bubbles)for(const a of b.getAnimations())if(a.id==='bloom')a.cancel()
  if(document.body.classList.contains('reduced')||matchMedia('(prefers-reduced-motion: reduce)').matches){
   active?.cancel()
   continue
  }
  if(bubbles.length){
   const cols=Number(bubbles[0].parentNode.style.getPropertyValue('--cols'))||1
   bubbles.forEach((b,i)=>{
    const step=i%cols+Math.floor(i/cols)
    const k=step/Math.max(1,cols+Math.ceil(bubbles.length/cols)-2)
    const frames=[{opacity:0,transform:'translateY(12px) scale(.63)'},{opacity:1,transform:'translateY(0) scale(1)'}]
    b.animate(open?frames:frames.reverse(),{id:'bloom',fill:open?'backwards':'both',duration:open?560:285,delay:open?k*195:(1-k)*125,easing:open?spring:'cubic-bezier(.3,0,.65,1)'})
    b.style.opacity=''
   })
  }
  if(active?.playState==='running'){
   active.updatePlaybackRate((open?1:-1.6)*(active.effect.getTiming().duration===720?1:-.625))
   continue
  }
  active?.cancel()
  const collapsed={opacity:0,transform:'scale(.35)'}
  const expanded={opacity:1,transform:'scale(1)'}
  const a=panel.animate(open?[collapsed,expanded]:[expanded,collapsed],{
   id:'widget-orbit',duration:open?720:450,
   easing:open?spring:'cubic-bezier(.22,.76,.28,1)',fill:'both'
  })
  flights.set(panel,a)
  a.onfinish=()=>{
   if(flights.get(panel)!==a)return
   if(panel.classList.contains('present')){
    flights.delete(panel)
    a.cancel()
   }
  }
 }
}
