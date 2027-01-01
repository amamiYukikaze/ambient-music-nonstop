import {railFrame} from './rail.js'
import {sampleBands} from './spectrum.js'
import {installStyleOrder,orderStyles,applyOrder} from './style-order.js'
import {SCENES} from './scenes.js'

// Only use bundled artwork. A personal wallpaper must never appear in system metadata.
async function portrait(style,key){
 const scene=SCENES[key]?.style===style?SCENES[key]:SCENES['view-'+style+'-city-day-clear']
 if(!scene||scene.custom||!scene.focus)return []
 const active=document.querySelector('.wallpaper.selected')
 let art=active
 if(active?.dataset.scene!==scene.id){
  art=new Image()
  art.src='assets/'+scene.overlay+'.webp'
  await art.decode()
 }
 const c=document.createElement('canvas')
 c.width=c.height=320
 const side=Math.min(art.width,art.height)*.34
 const [x,y]=scene.focus
 const crop=(v,n)=>Math.max(0,Math.min(v*n-side/2,n-side))
 const g=c.getContext('2d');g.fillStyle='#546271';g.fillRect(0,0,320,320)
 g.drawImage(art,crop(x,art.width),crop(y,art.height),side,side,0,0,320,320)
 return [{src:c.toDataURL('image/png'),sizes:'320x320',type:'image/png'}]
}
const glyphs={
 quit:'M12 3v9M7.3 5.8a8.2 8.2 0 1 0 9.4 0',
 like:'M12 20.2 4 12.3C-1 6.8 6 0 12 6.6 18 0 25 6.8 20 12.3Z',
 full:'M3 4h18v16H3z M3 9h18',
 widget:'M3 5h18v14H3z M12 11h6v5h-6z',
 island:'M7 9h10a3 3 0 0 1 0 6H7a3 3 0 0 1 0-6Z',
 play:'M7 4l12 8-12 8Z',pause:'M8 5v14M16 5v14',
 next:'M5 5l10 7-10 7ZM19 5v14',
 speaker:'M3 9h4l5-4v14l-5-4H3zM16 8q4 4 0 8M19 5q7 7 0 14',
 style:'M9 17V6l11-3v11M9 17a3 3 0 1 1-3-3h3M20 14a3 3 0 1 1-3-3h3M9 10l11-3',
 mix:'M4 8h4m4 0h8M4 16h8m4 0h4M8 5v6h4V5zM12 13v6h4v-6z'
}
export function icon(id){
 return '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+glyphs[id]+'"/></svg>'
}
export function switches(parent,mode,go){
 for(const [key,label] of Object.entries({full:'完整播放器',widget:'悬浮小播放器',island:'任务栏灵动岛'})){
  if(mode===key)continue
  const b=document.createElement('button')
  b.dataset.form=key;b.title=label;b.setAttribute('aria-label',label)
  if(mode==='full')b.className='glass icon floating'
  b.innerHTML=icon(key);b.onclick=()=>go(key)
  parent.append(b)
 }
}
export function linkForms(audio,read,action,suspend=()=>{}){
 let cover,lastCover,widget=false
 installStyleOrder()
 // Only dismiss transient controls, never an unsaved settings dialog.
 const timers=new WeakMap()
 function idle(e){
  const panel=e.target.closest?.('[popover]')
  if(!panel)return
  clearTimeout(timers.get(panel))
  if(panel.matches(':popover-open'))timers.set(panel,setTimeout(()=>{
   if(panel.isConnected&&panel.matches(':popover-open'))panel.hidePopover()
  },30000))
 }
 for(const type of ['toggle','input','pointerdown','keydown','wheel','pointermove'])document.addEventListener(type,idle,true)
 const media=navigator.mediaSession
 let lastNext=-Infinity
 function transport(command){
  if(command==='next'){
   if(performance.now()-lastNext<240)return
   lastNext=performance.now()
   document.getElementById('next').click()
  }else if(command==='toggle'||(command==='pause'&&audio.playing)||(command==='play'&&!audio.playing)){
   document.getElementById('play').click()
  }
 }
 if(media){
  for(const [key,command] of Object.entries({play:'play',pause:'pause',stop:'pause',nexttrack:'next'})){
   try{media.setActionHandler(key,()=>transport(command))}catch{}
  }
  let title,voice,artKey,artwork=[]
  const metadata=()=>{media.metadata=new MediaMetadata({title:title||'栖声',artist:'Roostone',artwork})}
  const sync=()=>{
   const current=audio.current
   const name=current?.track?.title||document.getElementById('track-title').textContent
   const scene=document.querySelector('.wallpaper.selected')?.dataset.scene||read().scene
   const style=audio.style||SCENES[scene]?.style,key=style+'@'+scene
   if(artKey!==key){
    artKey=key;artwork=[];title=name;metadata()
    portrait(style,scene).then(images=>{
     if(artKey===key){artwork=images;cover=images[0]?.src;metadata()}
    }).catch(()=>{})
   }else if(name!==title){title=name;metadata()}
   const state=audio.playing&&current?'playing':current?'paused':'none'
   if(media.playbackState!==state)media.playbackState=state
   const duration=current?.buffer.duration
   if(duration>0&&Number.isFinite(duration)){
    media.setPositionState?.({duration,playbackRate:1,position:Math.min(duration,Math.max(0,audio.elapsed()))})
   }else if(voice)media.setPositionState?.()
   voice=current
  }
  setInterval(sync,1000)
  const stack=document.querySelector('#wallpaper-stack')
  if(stack)new MutationObserver(sync).observe(stack,{childList:true,subtree:true,attributes:true,attributeFilter:['class']})
  audio.context.addEventListener('statechange',sync)
  sync()
 }
 const bridge=window.playerForms
 if(!bridge)return
 const row=document.createDocumentFragment()
 switches(row,'full',bridge.open)
 document.getElementById('motion').before(row)
 let timer,lastScene,visualSleep=false,visibleTile=false
 function sleep(value){if(visualSleep!==value){visualSleep=value;suspend(value)}}
 const bins=new Uint8Array(audio.analyser.frequencyBinCount)
 function update(){
  const s=read()
  // Keep custom imports in the owning renderer until the bitmap is sent.
  if(widget)sleep(!s.scene?.startsWith('custom_'))
  s.styles=orderStyles(s.styles)
  if(cover!==lastCover){s.portrait=cover;lastCover=cover}
  if(visibleTile&&s.scene!==lastScene){
   const art=document.querySelector('.wallpaper.selected')
   if(!s.scene?.startsWith('custom_'))lastScene=s.scene
   else if(art&&art.dataset.scene===s.scene){
    lastScene=s.scene
    const el=document.createElement('canvas')
    el.width=art.naturalWidth||art.width;el.height=art.naturalHeight||art.height
    el.getContext('2d').drawImage(art,0,0)
    s.custom=el.toDataURL('image/webp',.9)
   }
  }

  const like=document.getElementById('like')
  bridge.frame({...s,liked:like?.getAttribute('aria-pressed')==='true',canLike:!!like&&!like.disabled,trainPosition:visibleTile?railFrame(audio):null,style:audio.style,playing:audio.playing,live:!!audio.current,
   duration:audio.current?.buffer.duration||0,time:audio.elapsed(),
   title:document.getElementById('track-title').textContent,
   status:document.getElementById('play-status').textContent,
   volume:+document.getElementById('music-volume').value,
   trackInfo:document.getElementById('track-info')?.textContent||'',
   quote:document.getElementById('room-quote')?.textContent||'',bands:sampleBands(audio,bins,visibleTile?64:9)})
 }
 bridge.listen((key,v,n)=>{
  if(key==='media')return transport(v)
  if(key==='form'){
   clearTimeout(timer);lastScene=lastCover=null
   widget=v==='widget'
   // Stop even compositor-only CSS effects while the audio owner is hidden.
   document.body.style.display=v!=='full'?'none':''
   sleep(v==='hidden'||(widget&&!read().scene?.startsWith('custom_')))
   document.querySelector('[data-form=island]')?.setAttribute('aria-pressed',String(!!n))
  }else if(key==='render'){
   clearTimeout(timer)
   visibleTile=v
   lastScene=lastCover=null
   if(v||n){
    const loop=()=>{
     update()
     timer=setTimeout(loop,audio.playing||audio.context.state==='running'?(visibleTile?60:80):240)
    }
    loop()
   }
  }else if(key==='order')applyOrder(v,read().styles)
  else if(key==='play'||key==='next'||key==='like')document.getElementById(key).click()
  else if(key==='volume'&&Number.isFinite(v)){
   const el=document.getElementById('music-volume');el.value=v;el.dispatchEvent(new Event('input'))
  }else action(key,v,n)
 })
}
