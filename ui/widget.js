import {roomClock} from './clock.js'
import {SCENES,DEFAULT_SCENE} from './scenes.js'

// Match the room's style-bubbles.js and sceneNames, keyed by ID so reordering is safe.
const symbols={
 styles:{lofi:'☕',ambient:'◌',daily_piano:'♧',anime_daily:'✿',orchestral:'♬',guzheng:'🏞️',guitar:'♫',winterlake:'❄'},
 sounds:{beach:'≈',ocean:'≋',birds:'♧',campfire:'♨',fireplace:'♨',forest:'♧',rain:'☂',stream:'⌁',fireflies:'✧',snow:'❄',train:'▣',wind:'〰',thunder:'ϟ'}
}
const byId=id=>document.getElementById(id)
const anchors={styles:'style',ambience:'mix',level:'speaker'}
const spring='linear('+Array.from({length:61},(_,i)=>{
 const t=i/60*1.3
 return i===60?1:(1-Math.exp(-5*t)*(Math.cos(Math.sqrt(75)*t)+5/Math.sqrt(75)*Math.sin(Math.sqrt(75)*t))).toFixed(5)
}).join(',')+')'

export function setupWidget(){
 const clock=document.createElement('div'),quote=document.createElement('p')
 clock.id='clock';quote.id='room-quote'
 byId('info').prepend(clock,quote)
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

// Anchor above the actual transport, even when it is vertically centred on a second screen.
function layout(){
 const controls=byId('controls').getBoundingClientRect()
 const top=controls.top-8
 const width=Math.min(innerWidth-controls.left*2,600)
 const room=Math.max(32,top-7)
 for(const id of Object.keys(anchors)){
  const panel=byId(id)
  panel.style.bottom=(innerHeight-top)+'px'
  if(id==='level')continue
  const grid=id==='styles'?panel:byId('sounds')
  const n=grid.children.length
  if(!n)continue
  const height=room-(id==='styles'?0:40)
  let columns=1,diameter=0
  for(let c=1;c<=Math.min(n,id==='styles'?5:8);c++){
   const rows=Math.ceil(n/c)
   const size=Math.floor(Math.min(92,(width-8)/c-8,(height-8)/rows-8))
   if(size>diameter){diameter=size;columns=c}
  }
  const compact=diameter<59
  if(compact)columns=Math.max(1,Math.min(n,Math.floor((width-6)/68)))
  const gap=compact?4:8
  const item=compact?Math.min(100,Math.floor((width-6)/columns)-gap):diameter
  grid.classList.toggle('compact',compact)
  grid.style.gridTemplateColumns='repeat('+columns+', '+item+'px)'
  grid.style.setProperty('--cell',compact?'27px':item+'px')
  grid.style.gap=gap+'px'
  grid.style.maxHeight=height+'px'
  panel.style.width=Math.min(width,columns*(item+gap)+(compact?6:8))+'px'
  grid.classList.toggle('scrollable',grid.scrollHeight>grid.clientHeight)
 }
}

export function widgetTransition(next,prior){
 for(const [id,key] of Object.entries(anchors)){
  const trigger=byId(key),panel=byId(id),open=id===next
  trigger.setAttribute('aria-expanded',String(open))
  if(id!==prior&&!open||next===prior)continue
  const buttons=[...panel.querySelectorAll('button:not(#back),label')]
  for(const b of buttons)for(const a of b.getAnimations())if(a.id==='widget-orbit')a.cancel()
  if(document.body.classList.contains('reduced')||matchMedia('(prefers-reduced-motion: reduce)').matches)continue
  const a=trigger.getBoundingClientRect()
  buttons.forEach((b,i)=>{
   const r=b.getBoundingClientRect()
   const dx=a.left+a.width/2-r.left-r.width/2,dy=a.top+a.height/2-r.top-r.height/2
   const collapsed={opacity:0,transform:'translate('+dx+'px,'+dy+'px) scale(.45)'}
   const expanded={opacity:1,transform:'translate(0,0) scale(1)'}
   b.animate(open?[collapsed,expanded]:[expanded,collapsed],{
    id:'widget-orbit',duration:open?1050:550,delay:open?Math.min(i,8)*38:Math.max(0,9-i)*18,
    easing:open?spring:'cubic-bezier(.2,.75,.25,1)',fill:open?'backwards':'both',composite:'replace'
   })
  })
 }
}


