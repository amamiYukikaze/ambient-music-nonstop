const glyphs={
 full:'M3 4h18v16H3z M3 9h18',
 widget:'M3 5h18v14H3z M12 11h6v5h-6z',
 island:'M7 9h10a3 3 0 0 1 0 6H7a3 3 0 0 1 0-6Z',
 play:'M7 4l12 8-12 8Z',pause:'M8 5v14M16 5v14',
 next:'M5 5l10 7-10 7ZM19 5v14',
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
export function linkForms(audio,read,action){
 const bridge=window.playerForms
 if(!bridge)return
 const row=document.createDocumentFragment()
 switches(row,'full',bridge.open)
 document.getElementById('motion').before(row)
 let timer,lastScene
 const bins=new Uint8Array(audio.analyser.frequencyBinCount)
 function update(){
  const s=read()
  if(s.scene!==lastScene){
   lastScene=s.scene
   const art=document.querySelector('.wallpaper.selected')
   if(art&&s.scene?.startsWith('custom_')){
    const el=document.createElement('canvas')
    el.width=art.naturalWidth||art.width;el.height=art.naturalHeight||art.height
    el.getContext('2d').drawImage(art,0,0)
    s.custom=el.toDataURL('image/webp',.9)
   }
  }
  audio.analyser.getByteFrequencyData(bins)
  bridge.frame({...s,style:audio.style,playing:audio.playing,live:!!audio.current,
   duration:audio.current?.buffer.duration||0,time:audio.elapsed(),
   title:document.getElementById('track-title').textContent,
   status:document.getElementById('play-status').textContent,
   volume:+document.getElementById('music-volume').value,
   bands:Array.from({length:22},(_,i)=>audio.playing?bins[Math.round(2*180**(i/21))]/255:0)})
 }
 bridge.listen((key,v,n)=>{
  if(key==='form'){
   clearInterval(timer);lastScene=null
   if(v!=='full'){update();timer=setInterval(update,100)}
  }else if(key==='play'||key==='next')document.getElementById(key).click()
  else if(key==='volume'&&Number.isFinite(v)){
   const el=document.getElementById('music-volume');el.value=v;el.dispatchEvent(new Event('input'))
  }else action(key,v,n)
 })
}
