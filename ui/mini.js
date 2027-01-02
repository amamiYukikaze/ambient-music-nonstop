import {soundVolume} from './sound-volume.js'
import {bind} from './style-order.js'
import {drawSpectrum} from './spectrum.js'
import {soundSymbol,setupWidget,decorateWidget,widgetTransition} from './widget.js'
import {switches,icon} from './forms.js'
import {paintScene,setClock} from './painting.js'
import {RoomAtmosphere} from './room-atmosphere.js'
import {SCENES,DEFAULT_SCENE} from './scenes.js'
import {initializeFraming} from './framing.js'
const $=s=>document.querySelector(s)
const {control,listen}=window.remoteRoom
document.getElementById('mini-ace').onclick=()=>control('ace-credit')
const root=$('main'),fx=$('#fx'),face=$('#face'),styles=$('#styles'),sounds=$('#sounds')
let mode,data,room,sceneKey,lastPlaying,lastList
import {installGlassMotion,bubblePress} from './glass-motion.js'
installGlassMotion()
const mixers=new Map()
let page='rest',dragX,dragged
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
  glyph($('#speaker'),key)
 }
}
const fft=$('#bands canvas'),graph=fft.getContext('2d')
const daylight=matchMedia('(prefers-color-scheme: light)')
let levels,previousFrame=0
function spectrum(now){
 if(data&&!document.hidden&&(mode==='widget'||page==='rest')&&now-previousFrame>=1000/24){
  const dt=Math.min(.07,(now-previousFrame)/1000)
  previousFrame=now
  drawSpectrum(graph,levels,data.bands,dt,mode==='island'&&daylight.matches,mode==='widget'?'widget':'island')
 }
}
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
const heart=button($('#controls'),'like','喜欢这首音乐',()=>control('like'))
button($('#controls'),'next','下一首',()=>control('next'))
button($('#controls'),'style','曲风选择',()=>show('styles'))
button($('#controls'),'speaker','音乐音量',()=>show('level'))
const back=button($('#level'),'back','返回播放控制',()=>show('controls'))
$('#level').prepend(back)
let leaveTimer
function recall(){
 if(mode==='island'&&page==='rest'){trigger=$('#bands');show('switches');trigger=null}
}
$('#bands').onpointerenter=recall
$('#bands').onclick=recall
root.onpointerenter=()=>clearTimeout(leaveTimer)
root.onpointerleave=()=>{
 clearTimeout(leaveTimer)
 leaveTimer=setTimeout(()=>{if(page==='switches')show('rest')},160)
}
avatar.onclick=()=>{if(!dragged)show(page==='rest'||page==='level'?'controls':'rest');dragged=false}
const stages={rest:['avatar','bands'],controls:['avatar','controls','level'],styles:['styles'],level:['avatar','level'],switches:['avatar','switches']}
const liquid =
    'linear(0,0.0337,0.0844,0.1419,0.2026,0.2641,0.3251,0.3843,0.4412,0.495,' +
    '0.5457,0.5929,0.6365,0.6767,0.7135,0.7469,0.7772,0.8046,0.8291,0.8511,' +
    '0.8707,0.8881,0.9035,0.9171,0.9291,0.9397,0.9489,0.957,0.964,0.9701,' +
    '0.9753,0.9799,0.9838,0.9872,0.99,0.9925,0.9945,0.9963,0.9977,0.999,1)'
let shrink,cleanup,span=234,trigger
const quiet=()=>data?.reduced||matchMedia('(prefers-reduced-motion: reduce)').matches
const center=node=>{const r=node.getBoundingClientRect();return r.left+r.width/2}
const leaves=el=>el.matches('button,#level')?[el]:Array.from(el.querySelectorAll('button,label'))
root.addEventListener('click',e=>{
 trigger=e.target.closest('button')
 setTimeout(()=>{trigger=null},0)
},true)
function morph(next,ids){
 const animate=next!==page&&!quiet()
 const recallLayer=next==='switches'||page==='switches'
 const origin=center(trigger||avatar)
 const volume=$('#level'),slider=volume.querySelector('label'),speaker=$('#speaker')
 const sliding=page==='level'&&next==='controls'||page==='controls'&&next==='level'
 const previousWidth=volume.getBoundingClientRect().width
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
 slider.inert=next!=='level';speaker.inert=next!=='controls'
 const width=root.offsetWidth+90
 document.getElementById('mini-ace').style.right=(width-90)+'px'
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
   if(recallLayer){
    flow(n,[{opacity:1,scale:'1',filter:'blur(0px)'},{opacity:0,scale:n.id==='bands'?'.72':'1.32',filter:'blur(7px)'}],700)
    continue
   }
   const dx=origin-old.get(n)
   flow(n,[{opacity:1,translate:'0 0',scale:'1'},{opacity:0,translate:dx+'px 0',scale:'.16 .35'}],700,Math.max(0,40-Math.abs(dx)*.12))
  }
 }
 for(const id of ids)for(const n of leaves($('#'+id))){
  if(n===volume&&sliding){
   const opening=next==='level'
   flow(volume,[{width:previousWidth+'px'},{width:volume.offsetWidth+'px'}],opening?920:700)
   const fade=[{opacity:1,filter:'blur(0px)'},{opacity:0,filter:'blur(4px)'}]
   flow(opening?speaker:slider,fade,350)
   flow(opening?slider:speaker,fade.slice().reverse(),550,opening?130:180)
   continue
  }
  const retained=old.has(n)
  if(recallLayer&&!retained){
   flow(n,[{opacity:0,scale:n.id==='bands'?'.72':'1.36',filter:'blur(8px)'},{opacity:1,scale:'1',filter:'blur(0px)'}],900)
   continue
  }
  const dx=(old.get(n)??origin)-center(n)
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
let dismiss
function renew(next=page){
 clearTimeout(dismiss)
 const base=mode==='island'?'rest':'controls'
 if(mode&&next!==base)dismiss=setTimeout(()=>show(base),30000)
}
for(const type of ['pointerdown','pointermove','keydown','input','wheel'])root.addEventListener(type,()=>renew(),true)
function show(next){
 if(mode==='widget'&&page===next&&next!=='controls')next='controls'
 renew(next)
 const ids=mode==='island'?stages[next]:['switches','controls','info','moment','bands',...next==='controls'?[]:[next]]
 if(mode==='island'){
  avatar.setAttribute('aria-expanded',String(next!=='rest'))
  avatar.setAttribute('aria-label',next==='level'?'返回播放控制':next==='rest'?'展开播放控制':'收起控制')
  avatar.title=avatar.getAttribute('aria-label')+' · 左右拖动'
  return morph(next,ids)
 }
 if(next!=='ambience')for(const {pop} of mixers.values())if(pop.panel.matches(':popover-open'))pop.close()
 const prior=page
 page=next;root.dataset.stage=next
 for(const el of root.children){
  if(el.id==='rail')continue
  const active=ids.includes(el.id)
  el.inert=!active
  el.classList.toggle('present',active)
 }
 widgetTransition(next,prior)
}
function resize(){
 const stack=$('#wallpaper-stack'),w=stack.clientWidth,h=stack.clientHeight
 const scale=Math.min(1,1440/w)
 const width=Math.round(w*scale),height=Math.round(h*scale)
 if(fx.width!==width)fx.width=width
 if(fx.height!==height)fx.height=height
 const bar=$('#bands'),n=Math.max(2,Math.round(bar.clientWidth/26))
 if(fft.width!==bar.clientWidth)fft.width=bar.clientWidth
 if(fft.height!==bar.clientHeight)fft.height=bar.clientHeight
 previousFrame=0
 if(levels.length!==n)levels=Float32Array.from({length:n},(_,i)=>levels[Math.round(i*(levels.length-1)/(n-1))]||0)
}
function setup(type){
 mode=type;document.body.className=type;document.body.hidden=false
 switches($('#switches'),type,v=>control('switch',v))
 for(const b of $('#switches').children)b.classList.add('glass')
 levels=new Float32Array(type==='widget'?22:9)
 fft.width=type==='widget'?166:82;fft.height=22

 if(type==='widget'){
  button($('#controls'),'mix','环境声',()=>show('ambience'))
  button($('#switches'),'quit','退出栖声',()=>control('quit'))
  setupWidget()
  bind(styles,ids=>control('order',ids))
  $('#bands').disabled=true
  $('#bands').removeAttribute('title')
  $('#bands').setAttribute('aria-label','频谱')
  $('#room').id='wallpaper-stack'
  initializeFraming(SCENES)
  room=new RoomAtmosphere(fx,()=>({layers:layerLevels,trainPosition:data.trainPosition,weather:data.weather,enabled:data.effects}))
  // A native drag region consumes double clicks. Send drag intent only,
  // and let the main process use its own cursor position in display units.
  root.addEventListener('dblclick',e=>{if(e.button===0&&!e.target.closest('#quit'))control('switch','full')})
  let held
  root.onpointerdown=e=>{
   if(e.button!==0||e.target.closest('button,input,label,.scrollable'))return
   root.setPointerCapture(e.pointerId)
   held=[e.screenX,e.screenY];control('grab')
  }
  root.onpointermove=e=>{
   if(held&&root.hasPointerCapture(e.pointerId)&&Math.hypot(e.screenX-held[0],e.screenY-held[1])>3)control('move')
  }
  root.onlostpointercapture=()=>{held=null;control('release')}
  new ResizeObserver(resize).observe($('#bands'))
  resize();window.addEventListener('resize',resize)
  // A single visual clock. No painting when Windows occludes the view.
  let frame=0,timeout=0
  function wake(){
   if(!document.hidden&&!frame&&!timeout)frame=requestAnimationFrame(draw)
  }
  function draw(t){
   frame=0
   if(!data||document.hidden)return
   const phase=data.trainPosition?.phase
   const passing=room.scene?.environment==='train'&&phase>0&&phase<1&&data.playing
   if(!data.reduced)room.draw(t)
   if(data.playing||levels.some(x=>x>.005)||!previousFrame)spectrum(t)
   if(!data.reduced||data.playing||levels.some(x=>x>.005)){
    if(passing||data.playing)wake()
    else timeout=setTimeout(()=>{timeout=0;wake()},39)
   }
  }
  document.addEventListener('visibilitychange',()=>{
   cancelAnimationFrame(frame);clearTimeout(timeout);frame=timeout=0
   document.body.classList.toggle('occluded',document.hidden)
   wake()
  })
  wakeWidget=wake
  wake()
  setInterval(()=>{const art=$('.wallpaper');if(art)setClock(art)},60000)
 }else{
  $('#ambience').remove()
  back.remove()
  $('#level').prepend($('#speaker'))
  $('#speaker').classList.remove('glass')
  $('#level label').classList.remove('glass')
  $('#level').classList.add('glass')
  $('#bands').classList.remove('glass')
  $('#style').innerHTML=taskbarIcon('styles')
  $('#next').innerHTML=taskbarIcon('next')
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
 }
}
let currentPortrait
function avatarImage(src){
 const photo=new Image()
 currentPortrait=photo
 photo.onload=()=>{
  if(photo===currentPortrait)face.getContext('2d').drawImage(photo,0,0,112,112)
 }
 photo.src=src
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
   for(const {pop} of mixers.values())pop.destroy()
   mixers.clear()
   sounds.replaceChildren()
   for(const item of s.sounds){
    const b=button(sounds,'',item.name,()=>{})
    b.dataset.id=item.id
    const mixer=soundVolume(b,item.id,item.name,soundSymbol(item.id),
     (id,value)=>control('layer',id,value),b)
    const open=b.onclick
    b.onclick=()=>{bubblePress(b);open()}
    for(const type of ['pointerdown','pointermove','keydown','input','wheel'])mixer.pop.panel.addEventListener(type,()=>renew(),true)
    mixers.set(item.id,mixer)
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
  for(const item of s.sounds){
   const {slider,output}=mixers.get(item.id)
   if(!slider.matches(':active'))slider.value=Math.round(item.level*100)
   output.textContent=slider.value+'%'
  }
 }
 if(!$('#volume').matches(':active'))$('#volume').value=s.volume
 $('output').value=$('#volume').value+'%'
}
$('#volume').oninput=e=>{control('volume',+e.target.value);$('output').value=e.target.value+'%'}

const stamp=n=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(Math.floor(n%60)).padStart(2,'0')
let wakeWidget,menuKey,layerLevels=new Map(),lastProgress=-1
const progressFill=$('#rail div')
document.addEventListener('visibilitychange',()=>{
 if(mode)control('visibility',!document.hidden)
})
function textIfChanged(el,value){if(el.textContent!==value)el.textContent=value}
function render(s){
 const prior=data
 if(document.hidden)return
 if(!prior||prior.reduced!==s.reduced||prior.playing!==s.playing||prior.scene!==s.scene)wakeWidget?.()
 if(room&&s.reduced&&!data?.reduced)room.clear()
 data=s
 const key=s.scene||DEFAULT_SCENE
 if(mode==='island'&&s.portrait)avatarImage(s.portrait)
 if(mode==='widget'&&(key!==sceneKey||s.custom)){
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
 if(!prior||prior.canLike!==s.canLike||prior.liked!==s.liked){
  heart.disabled=!s.canLike
  heart.setAttribute('aria-pressed',String(!!s.liked))
  heart.title=s.liked?'取消喜欢':'喜欢这首音乐'
  heart.setAttribute('aria-label',heart.title)
 }
 if(mode==='island'&&(s.playing||!previousFrame||levels.some(x=>x>.005)))spectrum(performance.now())
 if(mode==='widget'){
 textIfChanged($('#title'),s.live?'':s.title)
 textIfChanged($('#status'),s.status)
 textIfChanged($('time'),stamp(s.time)+'  /  '+stamp(s.duration))
 }
 // Do not restart a compositor transition on every audio packet. Only
 // change the fill when its endpoint has moved by a physical pixel.
 const units=Math.max(1,Math.round(innerWidth*devicePixelRatio))
 const progress=Math.round(units*Math.min(1,s.time/(s.duration||1)))/units
 if(progress!==lastProgress){
  progressFill.style.transform='scaleX('+progress+')'
  lastProgress=progress
 }
 updateSpeaker(+$('#volume').value)
 const menu=JSON.stringify([s.style,s.styles,s.sounds,s.volume,s.quote,s.trackInfo,s.scene])
 if(menu!==menuKey){
  menuKey=menu
  if(mode==='widget')layerLevels=new Map(s.sounds.map(s=>[s.id,s.level]))
  choices(s)
  if(mode==='widget')decorateWidget(s)
 }
}
listen((event,value)=>{
 if(event==='init'){setup(value);if(document.hidden)control('visibility',false)}
 if(event==='layout'){
  for(const b of $('#switches').querySelectorAll('[data-form]')){
   const id=b.dataset.form,active=id==='island'?value.island:value.primary===id
   b.setAttribute('aria-pressed',String(active))
   if(mode==='island'){b.title=(active?'隐藏':'显示')+(id==='full'?'完整播放器':'悬浮小播放器');b.setAttribute('aria-label',b.title)}
  }
 }
 if(event==='frame'&&mode)render(value)
})
window.addEventListener('keydown',e=>{
 if(e.key==='Escape'){if(page==='styles'||page==='level'||page==='ambience')show('controls');else if(mode==='island'&&page!=='rest')show('rest');else control('switch','full')}
 if(e.code==='Space'&&e.target===document.body){e.preventDefault();control('play')}
})
