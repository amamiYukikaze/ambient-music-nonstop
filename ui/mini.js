import {switches,icon} from './forms.js'
import {paintScene,setClock} from './painting.js'
import {RoomAtmosphere} from './room-atmosphere.js'
import {SCENES,DEFAULT_SCENE} from './scenes.js'
import {initializeFraming} from './framing.js'
const $=s=>document.querySelector(s)
const {control,listen}=window.remoteRoom
const root=$('main'),fx=$('#fx'),face=$('#face'),styles=$('#styles'),sounds=$('#sounds')
let mode,data,room,sceneKey,lastPlaying,lastList,fold
const bars=Array.from({length:22},()=>$('#bands').appendChild(document.createElement('i')))
function button(name,label,click){
 const b=document.createElement('button')
 b.id=name;b.title=label;b.setAttribute('aria-label',label)
 b.innerHTML=icon(name);b.onclick=click;$('#controls').append(b)
 return b
}
const play=button('play','播放',()=>control('play'))
button('next','下一首',()=>control('next'))
const mix=button('mix','曲风与环境声',()=>expand(!root.classList.contains('open')))
function expand(open){
 root.classList.toggle('open',open)
 mix.setAttribute('aria-expanded',String(open))
 $('#mixer').inert=!open
}
expand(false)
function resize(){
 const scale=Math.min(1,1440/innerWidth)
 fx.width=Math.round(innerWidth*scale);fx.height=Math.round(innerHeight*scale)
}
function setup(type){
 mode=type;document.body.className=type;document.body.hidden=false
 switches($('#switches'),type,v=>control('switch',v))
 if(type==='widget'){
  $('#room').id='wallpaper-stack'
  initializeFraming(SCENES)
  room=new RoomAtmosphere(fx,()=>({layers:new Map(data.sounds.map(s=>[s.id,s.level])),weather:data.weather,enabled:data.effects}))
  resize();window.addEventListener('resize',resize)
  function draw(t){
   if(data&&!data.reduced&&!document.hidden)room.draw(t)
   requestAnimationFrame(draw)
  }
  requestAnimationFrame(draw)
  setInterval(()=>{const art=$('.wallpaper');if(art)setClock(art)},60000)
 }else{
  new ResizeObserver(()=>control('width',root.getBoundingClientRect().width)).observe(root)
  face.onpointerdown=e=>{face.setPointerCapture(e.pointerId);control('grab')}
  face.onpointermove=e=>{if(face.hasPointerCapture(e.pointerId))control('move')}
  face.onlostpointercapture=()=>control('release')
  root.onpointerenter=()=>{clearTimeout(fold);root.classList.add('hover')}
  function collapse(){
   clearTimeout(fold)
   fold=setTimeout(()=>{
    if(root.matches(':hover')||face.matches(':active')||$('input:active,select:open'))return
    if(root.contains(document.activeElement))document.activeElement.blur()
    expand(false);root.classList.remove('hover')
   },450)
  }
  root.onpointerleave=collapse
  window.addEventListener('blur',collapse)
  root.addEventListener('change',collapse)
  root.addEventListener('pointerup',collapse)
 }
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
function levels(){
 const item=data.sounds.find(s=>s.id===sounds.value)
 $('#layer').disabled=!item
 if(!$('#layer').matches(':active'))$('#layer').value=Math.round((item?.level||0)*100)
}
styles.onchange=()=>control('style',styles.value)
sounds.onchange=()=>{levels();if(+$('#layer').value===0)control('layer',sounds.value,.3)}
$('#layer').oninput=e=>control('layer',sounds.value,+e.target.value/100)
$('#volume').oninput=e=>control('volume',+e.target.value)
function fill(select,list){
 const last=select.value
 select.replaceChildren(...list.map(s=>{const o=new Option(s.name,s.id);o.disabled=!!s.disabled;return o}))
 if(list.some(s=>s.id===last))select.value=last
}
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
 const list=JSON.stringify([s.styles,s.sounds.map(x=>[x.id,x.name])])
 if(list!==lastList){lastList=list;fill(styles,s.styles);fill(sounds,s.sounds)}
 for(const [i,item] of s.sounds.entries()){
  const text=(item.level?'• ':'')+item.name
  if(sounds.options[i].text!==text)sounds.options[i].text=text
 }
 if(styles.value!==s.style)styles.value=s.style
 if(!$('#volume').matches(':active'))$('#volume').value=s.volume
 levels()
}
listen((event,value)=>{
 if(event==='init')setup(value)
 if(event==='left')root.style.left=value+'px'
 if(event==='frame'&&mode)render(value)
})
window.addEventListener('keydown',e=>{
 if(e.key==='Escape'){if(root.classList.contains('open'))expand(false);else control('switch','full')}
 if(e.code==='Space'&&e.target===document.body){e.preventDefault();control('play')}
})
