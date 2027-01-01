import {switches,icon} from './forms.js'
import {paintScene,setClock} from './painting.js'
import {RoomAtmosphere} from './room-atmosphere.js'
import {SCENES,DEFAULT_SCENE} from './scenes.js'
import {initializeFraming} from './framing.js'
const $=s=>document.querySelector(s)
const {control,listen}=window.remoteRoom
const root=$('main'),fx=$('#fx'),face=$('#face'),styles=$('#styles'),sounds=$('#sounds')
let mode,data,room,sceneKey,lastPlaying,lastList
import {installGlassMotion,bubblePress} from './glass-motion.js'
installGlassMotion()
let page='rest',selectedSound,dragX,dragged
const avatar=$('#avatar')
// The taskbar uses optical sizes and a separate, lighter set of control glyphs.
const CONTROL_PATHS = {
    // Optically shifted +0.7px right to feel dead-center inside circular glass
    play: '<path d="M9.4 6.65a.68.68 0 0 1 1.03-.58l8.12 5.35a.68.68 0 0 1 0 1.16l-8.12 5.35a.68.68 0 0 1-1.03-.58Z" fill="currentColor" stroke="currentColor" stroke-width="0.9"/>',
    pause: '<path d="M9.2 6.8v10.4M14.8 6.8v10.4" stroke-width="2.05"/>',
    // Exact geometry heritage from Roostone ui/icons.js, refined for 14.5px clarity
    next: '<path d="M6.8 7.15a.55.55 0 0 1 .86-.46l7.35 4.85a.55.55 0 0 1 0 .92l-7.35 4.85a.55.55 0 0 1-.86-.46Z" fill="currentColor" stroke="currentColor" stroke-width="0.8"/><path d="M17.5 6.9v10.2" stroke-width="1.7"/>',
    // Signature Roostone three-bubble constellation (echoing .title-bubbles)
    styles:
      '<circle cx="8.4" cy="14.2" r="3.45"/>' +
      '<circle cx="15.7" cy="9.2" r="4.15"/>' +
      '<circle cx="16.4" cy="16.8" r="1.95"/>' +
      '<path d="M14.4 7.3a2.1 2.1 0 0 1 1.65-.45" stroke-width="1.15" opacity="0.72"/>',
    // Speaker cone + adaptive wave states
    speakerHigh:
      '<path d="M4.6 9.8h2.9l4.2-3.45a.55.55 0 0 1 .9.43v10.44a.55.55 0 0 1-.9.43L7.5 14.2H4.6a.9.9 0 0 1-.9-.9v-2.6a.9.9 0 0 1 .9-.9Z"/>' +
      '<path d="M15.8 9.2a4 4 0 0 1 0 5.6"/>' +
      '<path d="M18.4 6.9a7.2 7.2 0 0 1 0 10.2"/>',
    speakerLow:
      '<path d="M4.6 9.8h2.9l4.2-3.45a.55.55 0 0 1 .9.43v10.44a.55.55 0 0 1-.9.43L7.5 14.2H4.6a.9.9 0 0 1-.9-.9v-2.6a.9.9 0 0 1 .9-.9Z"/>' +
      '<path d="M15.9 9.3a3.9 3.9 0 0 1 0 5.4"/>',
    speakerMute:
      '<path d="M4.6 9.8h2.9l4.2-3.45a.55.55 0 0 1 .9.43v10.44a.55.55 0 0 1-.9.43L7.5 14.2H4.6a.9.9 0 0 1-.9-.9v-2.6a.9.9 0 0 1 .9-.9Z"/>' +
      '<path d="M16 9.8l4.2 4.4M20.2 9.8L16 14.2"/>',
}
function taskbarIcon(key){
 const path=CONTROL_PATHS[key]
 return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+path+'</svg>'
}
let lastSpeaker
function updateSpeaker(value){
 const key=value<=0?'speakerMute':value<=52?'speakerLow':'speakerHigh'
 if(mode==='island'&&key!==lastSpeaker){
  lastSpeaker=key
  glyph($('#speaker'),key);glyph(back,key)
 }
}
let bars,previousFrame=0
const levels=new Float32Array(9)
function spectrum(now){
 if(data&&!document.hidden&&page==='rest'&&now-previousFrame>=32){
  const dt=Math.min(.15,(now-previousFrame)/1000)
  previousFrame=now
  for(let i=0;i<9;i++){
   const lo=Math.floor(i*22/9),hi=Math.floor((i+1)*22/9)
   const target=Math.max(...data.bands.slice(lo,hi))**1.35
   levels[i]+=(target-levels[i])*(1-Math.exp(-dt*(target>levels[i]?9.5:4.8)))
   bars[i].style.height=(2+19*levels[i])+'px'
  }
 }
 requestAnimationFrame(spectrum)
}
const createBars=count=>Array.from({length:count},()=>$('#bands').appendChild(document.createElement('i')))
function button(parent,name,label,fn){
 const b=document.createElement('button')
 b.type='button';b.className='glass'
 if(name){b.id=name;b.innerHTML=icon(name==='back'?'speaker':name)}
 else b.textContent=label
 b.title=label;b.setAttribute('aria-label',label)
 b.onclick=()=>{bubblePress(b);fn()}
 parent.append(b)
 return b
}
const play=button($('#controls'),'play','播放',()=>control('play'))
button($('#controls'),'next','下一首',()=>control('next'))
button($('#controls'),'style','曲风选择',()=>show('styles'))
button($('#controls'),'speaker','音乐音量',()=>show('level'))
const back=button($('#level'),'back','返回播放控制',()=>show('controls'))
$('#level').prepend(back)
$('#bands').onclick=()=>show('switches')
avatar.onclick=()=>{if(!dragged)show(page==='rest'?'controls':'rest');dragged=false}
const stages={rest:['avatar','bands'],controls:['avatar','controls'],styles:['styles'],level:['level'],switches:['avatar','switches']}
const liquid =
    'linear(0,0.0337,0.0844,0.1419,0.2026,0.2641,0.3251,0.3843,0.4412,0.495,' +
    '0.5457,0.5929,0.6365,0.6767,0.7135,0.7469,0.7772,0.8046,0.8291,0.8511,' +
    '0.8707,0.8881,0.9035,0.9171,0.9291,0.9397,0.9489,0.957,0.964,0.9701,' +
    '0.9753,0.9799,0.9838,0.9872,0.99,0.9925,0.9945,0.9963,0.9977,0.999,1)'
let anchor=0,shrink,cleanup,span=144,trigger
const quiet=()=>data?.reduced||matchMedia('(prefers-reduced-motion: reduce)').matches
const center=node=>{const r=node.getBoundingClientRect();return r.left+r.width/2}
const leaves=el=>el.matches('button')?[el]:Array.from(el.querySelectorAll('button,label'))
function align(){root.style.left=Math.max(0,Math.min(innerWidth-root.offsetWidth,anchor))+'px'}
root.addEventListener('click',e=>{
 trigger=e.target.closest('button')
 setTimeout(()=>{trigger=null},0)
},true)
function morph(next,ids){
 const animate=next!==page&&!quiet()
 const origin=center(trigger||avatar)
 const old=new Map(),out=[]
 const rail=$('#rail'),railBefore=rail.getBoundingClientRect()
 for(const el of root.children){
  if(el===rail)continue
  const active=ids.includes(el.id)
  if(el.classList.contains('present')){
   const rect=el.getBoundingClientRect()
   for(const n of leaves(el))old.set(n,center(n))
   if(!active&&animate)out.push([el,rect])
  }
  for(const a of el.getAnimations({subtree:true}))if(a.id==='flow')a.cancel()
  el.classList.remove('leaving')
  el.style.removeProperty('left');el.style.removeProperty('width')
  el.inert=!active
  el.classList.toggle('present',active)
 }
 page=next;root.dataset.stage=next
 align()
 const width=root.offsetWidth
 clearTimeout(cleanup)
 cleanup=setTimeout(()=>{
  for(const el of root.children){
   el.classList.remove('leaving')
   for(const a of el.getAnimations({subtree:true}))if(a.id==='flow'&&a.playState==='finished')a.cancel()
  }
 },1100)
 clearTimeout(shrink)
 span=animate?Math.max(span,width):width
 control('width',span)
 if(span>width)shrink=setTimeout(()=>control('width',span=width),800)
 if(!animate)return
 const flow=(n,frames,duration,delay=0)=>n.animate(frames,{id:'flow',duration,delay,fill:'both',easing:liquid})
 const after=rail.getBoundingClientRect()
 rail.getAnimations().forEach(a=>a.cancel())
 flow(rail,[{translate:(railBefore.left-after.left)+'px 0',scale:(railBefore.width/after.width)+' 1'},{translate:'0 0',scale:'1'}],760)
 for(const [el,r] of out){
  el.classList.add('leaving')
  el.style.left=(r.left-root.offsetLeft)+'px';el.style.width=r.width+'px'
  for(const n of leaves(el)){
   const dx=origin-old.get(n)
   flow(n,[{opacity:1,translate:'0 0',scale:'1'},{opacity:0,translate:dx+'px 0',scale:'.16 .35'}],700,Math.max(0,40-Math.abs(dx)*.12))
  }
 }
 for(const id of ids)for(const n of leaves($('#'+id))){
  const speaker=n===back?$('#speaker'):n.id==='speaker'?back:null
  const retained=old.has(n)||old.has(speaker)
  const dx=(old.get(n)??old.get(speaker)??origin)-center(n)
  if(retained&&Math.abs(dx)<.1)continue
  flow(n,[{opacity:retained?1:0,translate:dx+'px 0',scale:retained?'1':'.16 .35'},
          {opacity:1,scale:'1.035 .975',offset:.75},{opacity:1,translate:'0 0',scale:'1'}],
       next==='styles'?960:n===avatar?880:920,retained?0:Math.min(100,Math.abs(dx)*.32))
 }
}
function glyph(button,key){
 const prev=button.querySelector('svg:last-child')
 if(prev&&!quiet()){
  for(const old of button.querySelectorAll('svg'))if(old!==prev)old.remove()
  prev.style.position='absolute'
  prev.animate([{opacity:1,scale:'1'},{opacity:0,scale:'.45'}],{duration:300,easing:liquid}).onfinish=()=>prev.remove()
  button.insertAdjacentHTML('beforeend',taskbarIcon(key))
  button.lastElementChild.animate([{opacity:0,scale:'.45'},{opacity:1,scale:'1'}],{duration:540,easing:liquid})
 }else button.innerHTML=taskbarIcon(key)
}
function show(next){
 if(mode==='widget'&&page===next&&next!=='controls')next='controls'
 const ids=mode==='island'?stages[next]:['switches','controls','info','bands',...next==='controls'?[]:[next]]
 if(mode==='island'){
  avatar.setAttribute('aria-expanded',String(next!=='rest'))
  avatar.setAttribute('aria-label',next==='rest'?'展开播放控制':'收起控制')
  return morph(next,ids)
 }
 const prior=page
 page=next;root.dataset.stage=next
 for(const el of root.children){
  if(el.id==='rail')continue
  const active=ids.includes(el.id),retained=el.classList.contains('present')
  el.inert=!active
  el.classList.toggle('present',active)
  if(active&&!retained&&prior!==next&&!data?.reduced&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
   const nodes=el.matches('button')?[el]:el.querySelectorAll('button,label')
   nodes.forEach((node,i)=>{
    node.getAnimations().filter(a=>a.id==='droplet').forEach(a=>a.cancel())
    node.animate([{opacity:0,scale:'.38 .72',translate:'-8px 0'},{opacity:1,scale:'1.07 .93',translate:'0 0',offset:.58,easing:'cubic-bezier(.3,0,.18,1)'},{scale:'.99 1.015',offset:.82},{scale:'1'}],
     {id:'droplet',fill:'backwards',duration:345,delay:52+Math.min(i,7)*17,easing:'cubic-bezier(.23,.57,.25,1)'})
   })
  }
 }
}
function resize(){
 const scale=Math.min(1,1440/innerWidth)
 fx.width=Math.round(innerWidth*scale);fx.height=Math.round(innerHeight*scale)
}
function setup(type){
 mode=type;document.body.className=type;document.body.hidden=false
 switches($('#switches'),type,v=>control('switch',v))
 for(const b of $('#switches').children)b.classList.add('glass')
 bars=createBars(type==='widget'?22:9)
 if(type==='widget'){
  button($('#controls'),'mix','环境声',()=>show('ambience'))
  $('#bands').disabled=true
  $('#bands').removeAttribute('title')
  $('#bands').setAttribute('aria-label','频谱')
  $('#room').id='wallpaper-stack'
  initializeFraming(SCENES)
  room=new RoomAtmosphere(fx,()=>({layers:new Map(data.sounds.map(s=>[s.id,s.level])),trainPosition:data.trainPosition,weather:data.weather,enabled:data.effects}))
  resize();window.addEventListener('resize',resize)
  function draw(t){
   if(data&&!data.reduced&&!document.hidden)room.draw(t)
   requestAnimationFrame(draw)
  }
  requestAnimationFrame(draw)
  setInterval(()=>{const art=$('.wallpaper');if(art)setClock(art)},60000)
 }else{
  $('#ambience').remove()
  $('#bands').classList.remove('glass')
  $('#style').innerHTML=taskbarIcon('styles')
  $('#next').innerHTML=taskbarIcon('next')
  requestAnimationFrame(spectrum)
  window.addEventListener('resize',align)
  avatar.onpointerdown=e=>{
   dragged=false;dragX=e.screenX;avatar.setPointerCapture(e.pointerId);control('grab')
  }
  avatar.onpointermove=e=>{
   if(!avatar.hasPointerCapture(e.pointerId))return
   if(Math.abs(e.screenX-dragX)>4)dragged=true
   if(dragged)control('move')
  }
  avatar.onlostpointercapture=()=>control('release')
 }
 show(type==='widget'?'controls':'rest')
}
async function changeScene(key,custom){
 const scene=SCENES[key]||SCENES[DEFAULT_SCENE]
 let art
 if(custom){
  art=new Image();art.src=custom;await art.decode()
 }else art=await paintScene(scene)
 if(key!==sceneKey)return
 if(mode==='widget'){
  art.dataset.scene=key;art.className='wallpaper'
  const old=$('.wallpaper')
  fx.before(art)
  room.setScene(custom?{custom:true}:scene,art)
  old?.remove()
 }else{
  const ctx=face.getContext('2d'),[x,y]=custom?[.5,.5]:scene.focus
  const size=Math.min(art.width,art.height)*.34
  ctx.drawImage(art,x*art.width-size/2,y*art.height-size/2,size,size,0,0,112,112)
 }
}
const shortNames={lofi:'咖啡',ambient:'云间',daily_piano:'城市',anime_daily:'放学',orchestral:'庭院',guzheng:'听泉',guitar:'木色',winterlake:'冬湖'}
function choices(s){
 const list=JSON.stringify([s.styles,mode==='widget'&&s.sounds.map(x=>[x.id,x.name])])
 if(list!==lastList){
  lastList=list;styles.replaceChildren()
  for(const item of s.styles){
   const b=button(styles,'',item.name,()=>{
    if(item.id!==data.style&&!item.disabled)control('style',item.id)
    show('controls')
   })
   if(mode==='island')b.textContent=shortNames[item.id]||item.name
   b.dataset.id=item.id
  }
  if(mode==='widget'){
   sounds.replaceChildren()
   selectedSound??=s.sounds.find(a=>a.level)?.id||s.sounds[0]?.id
   for(const item of s.sounds){
    const b=button(sounds,'',item.name,()=>{
     const current=data.sounds.find(x=>x.id===item.id)
     if(!current)return
     if(!current.level||selectedSound===item.id)control('layer',item.id,current.level?0:.3)
     selectedSound=item.id
    })
    b.dataset.id=item.id
   }
  }
 }
 for(const [i,b] of Array.from(styles.children).entries()){
  const current=b.dataset.id===s.style
  b.setAttribute('aria-pressed',String(current))
  b.disabled=!!s.styles[i].disabled&&!current
 }
 if(mode==='widget'){
  for(const [i,b] of Array.from(sounds.children).entries())b.setAttribute('aria-pressed',String(s.sounds[i].level>0))
  const selected=s.sounds.find(item=>item.id===selectedSound)
  $('#layer-name').textContent=selected?.name||'环境声'
  if(!$('#layer').matches(':active'))$('#layer').value=Math.round((selected?.level||0)*100)
 }
 if(!$('#volume').matches(':active'))$('#volume').value=s.volume
 $('output').value=$('#volume').value+'%'
}
$('#layer').oninput=e=>control('layer',selectedSound,+e.target.value/100)
$('#volume').oninput=e=>{control('volume',+e.target.value);$('output').value=e.target.value+'%'}

const stamp=n=>Math.floor(n/60)+':'+String(Math.floor(n%60)).padStart(2,'0')
function render(s){
 if(room&&s.reduced&&!data?.reduced)room.clear()
 data=s
 const key=s.scene||DEFAULT_SCENE
 if(key!==sceneKey){
  sceneKey=key
  changeScene(key,s.custom).catch(()=>{
   if(key===sceneKey&&key!==DEFAULT_SCENE){
    sceneKey=DEFAULT_SCENE
    changeScene(DEFAULT_SCENE).catch(()=>{})
   }
  })
 }
 document.body.classList.toggle('reduced',s.reduced)
 if(lastPlaying!==s.playing){
  lastPlaying=s.playing;const key=s.playing?'pause':'play'
  if(mode==='island')glyph(play,key);else play.innerHTML=icon(key)
  play.title=s.playing?'暂停':'播放';play.setAttribute('aria-label',play.title)
 }
 $('#title').textContent=s.title
 $('#status').textContent=s.status
 $('time').textContent=stamp(s.time)+'  /  '+stamp(s.duration)
 $('#rail div').style.transform='scaleX('+Math.min(1,s.time/(s.duration||1))+')'
 updateSpeaker(+$('#volume').value)
 if(mode==='widget')bars.forEach((b,i)=>b.style.height=(2+Math.round(19*s.bands[i]**1.5))+'px')
 choices(s)
}
listen((event,value)=>{
 if(event==='init')setup(value)
 if(event==='left'){anchor=value;align()}
 if(event==='frame'&&mode)render(value)
})
window.addEventListener('keydown',e=>{
 if(e.key==='Escape'){if(page==='styles'||page==='level'||page==='ambience')show('controls');else if(mode==='island'&&page!=='rest')show('rest');else control('switch','full')}
 if(e.code==='Space'&&e.target===document.body){e.preventDefault();control('play')}
})
