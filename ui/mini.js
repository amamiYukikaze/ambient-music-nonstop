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
const bars=Array.from({length:22},()=>$('#bands').appendChild(document.createElement('i')))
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
function show(next){
 if(mode==='widget'&&page===next&&next!=='controls')next='controls'
 const ids=mode==='island'?stages[next]:['switches','controls','info','bands',...next==='controls'?[]:[next]]
 const prior=page
 page=next;root.dataset.stage=next
 avatar.setAttribute('aria-expanded',String(next!=='rest'))
 avatar.setAttribute('aria-label',next==='rest'?'展开播放控制':'收起控制')
 for(const el of root.children){
  if(el.id==='rail')continue
  const active=ids.includes(el.id)
  el.inert=!active
  el.classList.toggle('present',active)
  if(active&&prior!==next&&!data?.reduced&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
   const nodes=el.matches('button')?[el]:el.querySelectorAll('button,label')
   nodes.forEach((node,i)=>{
    node.getAnimations().filter(a=>a.id==='droplet').forEach(a=>a.cancel())
    node.animate([{opacity:0,scale:'.38 .72',translate:'-8px 0'},{opacity:1,scale:'1.07 .93',translate:'0 0',offset:.64},{scale:'.98 1.03',offset:.84},{scale:'1'}],
     {id:'droplet',fill:'backwards',duration:380,delay:54+22*i,easing:'cubic-bezier(.2,.78,.22,1)'})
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
  new ResizeObserver(()=>control('width',root.getBoundingClientRect().width)).observe(root)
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
  lastPlaying=s.playing;play.innerHTML=icon(s.playing?'pause':'play')
  play.title=s.playing?'暂停':'播放';play.setAttribute('aria-label',play.title)
 }
 $('#title').textContent=s.title
 $('#status').textContent=s.status
 $('time').textContent=stamp(s.time)+'  /  '+stamp(s.duration)
 $('#rail div').style.transform='scaleX('+Math.min(1,s.time/(s.duration||1))+')'
 bars.forEach((b,i)=>b.style.height=(2+Math.round(19*s.bands[i]**1.5))+'px')
 choices(s)
}
listen((event,value)=>{
 if(event==='init')setup(value)
 if(event==='left')root.style.left=value+'px'
 if(event==='frame'&&mode)render(value)
})
window.addEventListener('keydown',e=>{
 if(e.key==='Escape'){if(page==='styles'||page==='level'||page==='ambience')show('controls');else if(mode==='island'&&page!=='rest')show('rest');else control('switch','full')}
 if(e.code==='Space'&&e.target===document.body){e.preventDefault();control('play')}
})
