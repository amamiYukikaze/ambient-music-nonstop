import {timePeriod} from './scenes.js'

// Normalized 580 x 326 plate coordinates. Cars travel along distant bridge
// decks only. Small changes in depth determine scale and the spatial mix.
const tracks={
 ambient:{knots:[[0,23,177,4],[1,534,177,5]],side:[76,173,177,179,172,177],cars:1,step:.22},
 anime_daily:{knots:[[0,137,186,6],[.5,348,186,7],[1,581,186,7.5]],side:[141,169,190,222,157,195],cars:3,step:.078},
 daily_piano:{knots:[[0,98,170,6],[.5,268,170,7],[1,462,170,8]],side:[327,235,242,466,280,294],cars:1,step:.29},
 guitar:{knots:[[0,290,170,6],[.5,221,170,7],[1,143,170,6]],side:[257,171,195,245,179,192],cars:2,step:.176},
 guzheng:{knots:[[0,366,153,5],[1,244,153,6]],side:[356,147,153,284,146,153],cars:1,step:.59},
 lofi:{knots:[[0,199,156,7],[.5,310,156,6.5],[1,408,156,6]],side:[158,159,185,292,164,187],cars:2,step:.175},
 orchestral:{knots:[[0,349,208,6],[.5,190,209,7],[1,0,210,8]],side:[324,173,191,209,170,194],engine:[205,167,195,140,163,198],cars:3,step:.103},
 winterlake:{knots:[[0,162,167,7],[.5,284,167,6.5],[1,395,167,6]],side:[77,163,179,280,164,180],cars:1,step:.39}
}
// Multipliers from each plate's deck, fencing and overhead clearance.
// Preserve the native side-strip aspect ratio: grow the car along the track
// as well as upward from its wheels. Speed is measured in rail coordinates,
// independent of the extra time it takes the longer consist to clear the frame.
const calibration={
 //               size, speed
 ambient:        [1,1],        // distant causeway, matches original painted cars
 anime_daily:    [1.88,1.96],  // roof below suspended line, poles in front
 daily_piano:    [1.44,1.65],  // stone parapet
 guitar:         [1.31,1.85],  // short girder crossing
 guzheng:        [1.07,1.36],  // arched ravine, painted locomotive
 lofi:           [2.2,3],      // cafe railing and catenary
 orchestral:     [1.23,1.48],  // garden ballast and low hedge
 winterlake:     [1.48,1.75]   // snowy bridge coping
}
for(const [style,track] of Object.entries(tracks)){
 const [size,speed]=calibration[style]
 track.travel=(1+track.step*track.cars)*speed
 track.step*=size
 track.size=size
}
function at(track,t){
 const points=track.knots
 let i=1
 while(i<points.length-1&&points[i][0]<t)i++
 const a=points[i-1],b=points[i]
 const [start]=a,[end]=b
 const u=(t-start)/(end-start)
 const before=points[i-2]||a,after=points[i+1]||b
 const interpolate=k=>{
  if(u<0||u>1)return a[k]+(b[k]-a[k])*u
  const m=(b[k]-before[k])*(end-start)/(end-before[0])
  const n=(after[k]-a[k])*(end-start)/(after[0]-start)
  return a[k]+(b[k]-a[k])*u*u*(3-2*u)+u*(1-u)*((1-u)*m-u*n)
 }
 return [interpolate(1),interpolate(2),Math.max(1,interpolate(3))]
}
export function railPoint(style,phase,reverse=false){
 const track=tracks[style]||tracks.winterlake
 const span=track.step*track.cars
 // Place the crossing around the centre of the original recording. Its
 // approach and receding sound stay pinned to the corresponding rail ends.
 const head=Math.max(0,Math.min(1+span,(1+span)/2+(phase-.5)*track.travel))
 const center=(Math.max(0,head-span)+Math.min(1,head))*.5
 const [x,y,h]=at(track,reverse?1-center:center)
 const depth=Math.min(1,h/Math.min(110,Math.max(...track.knots.map(k=>k[3]))))
 const [scale,contact]=grades[style]||grades.winterlake
 return {head,x:x/580,y:y+contact,height:h*track.size*scale,near:depth,visible:head>0&&head<1+span}
}

// The same audio clock drives train and painting. Only the wind bed loops.
const PASS=18
const clampRail=x=>Math.max(0,Math.min(1,x))
// Seconds between starts. Sample local time once per departure, independent
// of manually chosen lighting. Never reschedule a pass that's already moving.
const gaps={morning:[180,300],day:[120,240],twilight:[180,300],night:[270,450]}
const hourNow=()=>new Date().getHours()
function timetable(random,hour,reverse=random()<.5){
 let streak=1
 return {
  get reverse(){return reverse},
  next(){
   const [min,max]=gaps[timePeriod(hour())]
   const gap=min+(max-min)*random()
   const turn=streak===2||random()<.5
   if(turn){reverse=!reverse;streak=1}else streak++
   return gap
  }
 }
}

// With just a railway wallpaper, share one silent timetable per audio owner.
// No wall-clock timers or catch-up bursts when waking from sleep.
const silent=new WeakMap()
export function railFrame(audio){
 const train=audio.layers.get('train')?.source
 const t=audio.context.currentTime
 let clock=silent.get(audio)
 if(train?.position){
  train.style?.(audio.railStyle||audio.style)
  const phase=train.position(),reverse=!!train.reverse
  // If the user mutes this layer, let the pass finish visually rather than
  // immediately spawning another silent train. Keep no reference to Web Audio.
  if(!clock?.audible||clock.reverse!==reverse||Math.abs(t-phase*PASS-clock.start)>.05){
   silent.set(audio,{audible:true,start:t-phase*PASS,reverse})
  }
  return {phase,reverse}
 }
 if(clock?.audible){
  clock.audible=false
  clock.schedule=timetable(Math.random,hourNow,clock.reverse)
  clock.next=clock.start+clock.schedule.next()
 }
 if(!clock){
  clock={schedule:timetable(Math.random,hourNow)}
  silent.set(audio,clock)
 }
 if(clock.next==null||t>=clock.next){
  clock.start=t
  clock.reverse=clock.schedule.reverse
  clock.next=t+clock.schedule.next()
 }
 return {phase:(t-clock.start)/PASS,reverse:clock.reverse}
}
export function railPosition(audio){return railFrame(audio).phase}
export function departure(context,buffer,level,random=Math.random,initial,hour=hourNow){
 if(Math.abs(buffer.duration-59)>.02)throw Error('列车素材与播放器版本不匹配，请更新内置素材。')
 const bed=context.createBufferSource(),pan=context.createStereoPanner(),depth=context.createGain()
 bed.buffer=buffer;bed.loop=true;bed.loopStart=19;bed.loopEnd=59;bed.connect(level);bed.start(0,19)
 pan.connect(depth);depth.connect(level)
 const schedule=timetable(random,hour)
 let node,stopped=false,start,style=initial,custom
 function place(){
  const now=context.currentTime,t0=Math.max(0,now-start)
  if(stopped||t0>=PASS)return
  for(const p of [pan.pan,depth.gain])p.cancelAndHoldAtTime(now)
  for(let i=0;i<=120;i++){
   const t=t0+(PASS-t0)*i/120,phase=t/PASS
   let pos
   try{pos=custom?.(schedule.reverse?1-phase:phase,style)}catch{pos=null}
   if(!pos)pos=railPoint(style,phase,schedule.reverse)
   const x=Number.isFinite(pos.x)?clampRail(pos.x):.5
   const near=Number.isFinite(pos.near)?clampRail(pos.near):1
   const at=Math.max(now+.05,start+t)
   pan.pan.linearRampToValueAtTime(1.15*(x-.5),at)
   depth.gain.linearRampToValueAtTime(.60+.40*near,at)
  }
 }
 function run(at){
  start=at
  node=context.createBufferSource()
  node.buffer=buffer;node.connect(pan);place()
  node.onended=()=>{
   node.disconnect()
   if(!stopped)run(Math.max(context.currentTime+.15,at+schedule.next()))
  }
  node.start(at,0,PASS)
 }
 run(context.currentTime+.35)
 return {
  get reverse(){return schedule.reverse},
  position:()=>(context.currentTime-start)/PASS,
  style(value){if(value!==style){style=value;place()}},
  setPath(project){custom=typeof project==='function'?project:null;place()},
  stop(){if(stopped)return;stopped=true;node.onended=null;node.stop();bed.stop()},
  disconnect(){node.disconnect();bed.disconnect();pan.disconnect();depth.disconnect()}
 }
}


// Cover the baked train only. The sampled hillside and roofline are taken
// from the same period of the same painting. Each edge follows the rail.
const masks={
 ambient:[[69,171,177,182,171,177,191,308]],
 guzheng:[[277,136,153,363,117,153,246,275,-10]]
}
const backgrounds=new WeakMap()
function station(art,style){
 if(backgrounds.has(art))return backgrounds.get(art)
 const sky=art.plates[0],s=sky.width/580
 const result=masks[style].map(([x,y,b,x2,y2,b2,a,d,offset=0])=>{
  const canvas=document.createElement('canvas')
  const top=Math.min(y,y2)-3
  canvas.width=Math.ceil((x2-x+6)*s);canvas.height=Math.ceil((Math.max(b,b2)-top)*s)
  const g=canvas.getContext('2d')
  g.drawImage(sky,(a-3)*s,(top+offset)*s,(d-a+6)*s,canvas.height,0,0,canvas.width,canvas.height)
  g.scale(s,s);g.globalCompositeOperation='destination-in'
  g.beginPath();g.moveTo(0,y-top)
  const fringe=1
  for(let dx=0;dx<=x2-x+6;dx++){
   const ridge=fringe*(.45*Math.sin(dx/4)+.33*Math.sin(dx/1.6)+.22*Math.cos(dx/9))
   g.lineTo(dx,y-top+(y2-y)*dx/(x2-x+6)+ridge)
  }
  g.lineTo(x2-x+6,b2-top);g.lineTo(0,b-top);g.closePath()
  g.filter='blur('+1.1*s+'px)';g.fill();g.filter='none'
  const fade=g.createLinearGradient(0,0,x2-x+6,0)
  for(const [k,v] of [[0,0],[.07,1],[.93,1],[1,0]])fade.addColorStop(k,'rgba(0,0,0,'+v+')')
  g.fillStyle=fade;g.fillRect(0,0,canvas.width/s,canvas.height/s)
  return {canvas,x:x-3,y:top,w:canvas.width/s,h:canvas.height/s}
 })
 backgrounds.set(art,result)
 return result
}

// Measurements in the 580-wide plate. Scale and wheel contact are independent
// of the acoustic path. Haze RGBs sample the track horizon (not the sky)
// in morning/day/twilight/night order. Keep some warm window light at night.
const grades={
 // height, contact, softness, saturation, haze mix, brightness by hour, haze samples
 ambient:[.90,-.35,.30,.94,.11,[1,1,1,.98],['dac1ec','a8d2fa','c88ba4','3060ad']],
 anime_daily:[.87,.15,.29,.80,.24,[.89,.92,.91,.81],['637998','628380','776265','20415f']],
 daily_piano:[.89,-.42,.26,.88,.23,[1.08,1.07,1.06,1.02],['c8a8bc','9bb1c9','ba8374','63738f']],
 guitar:[.93,.13,.31,.67,.27,[.92,.96,.91,.81],['6688aa','548f95','716b70','124b77']],
 guzheng:[.96,.12,.23,.95,.11,[1,1,1,.98],['79849a','6796b6','7d666f','315677']],
 lofi:[.91,.35,.28,.83,.21,[.99,1,.96,.86],['848fb7','8299a6','7e6978','2b4a79']],
 orchestral:[1.05,-.48,.24,.94,.17,[1.06,1.1,1.07,.96],['72849b','75906f','70715d','24566e']],
 winterlake:[.82,.12,.32,.82,.28,[1.04,1.05,1,.87],['cbb8df','8fb8eb','a37e93','2d589c']]
}
const stock=new WeakMap()
// Unwrap the painted side once per plate. Apply atmospheric diffusion once to
// the entire strip so a translucent edge cannot accumulate at every slice.
function sideImage(art,track,scene,engine){
 let cache=stock.get(art)
 if(!cache)stock.set(art,cache=new Map())
 if(cache.has(engine))return cache.get(engine)
 const sky=art.railTexture||art.plates[0]
 const s=art.railTexture?828/580:sky.width/580
 const [ox,oy]=!art.railTexture?[0,0]:track===tracks.daily_piano?[450,325]:[75,215]
 const [u,v,b,U,V,B]=engine?track.engine:track.side
 const [,,blur,saturation,haze,light,colors]=grades[scene.style]
 const hour={morning:0,day:1,twilight:2,night:3}[scene.period]??1
 const canvas=document.createElement('canvas'),raw=document.createElement('canvas')
 const w=canvas.width=raw.width=Math.ceil(Math.abs(at(track,.5)[0]-at(track,.5-track.step)[0])*4)
 const h=canvas.height=raw.height=Math.round(26*track.size)
 const g=raw.getContext('2d')
 // The red mountain railcar is almost head-on. Repeat its side window bay
 // instead of stretching a single pair of windows across the entire car.
 const repeats=track===tracks.guitar?5:1
 for(let i=0;i<w;i++){
  const f=((i+.5)*repeats/w)%1
  const x=u+(U-u)*f,y=v+(V-v)*f
  g.drawImage(sky,x*s-ox-.5,y*s-oy,1,(b+(B-b)*f-y)*s, i,0,1,h)
 }
 const d=canvas.getContext('2d')
 const wet=art.railTexture&&scene.sky==='rain',snow=art.railTexture&&scene.sky==='snow'
 const sun=light[hour]*(wet ? .72:snow?1.1:1)
 d.filter='saturate('+saturation*(wet||snow ? .60:1)+') brightness('+sun+') blur('+blur*4+'px)'
 d.drawImage(raw,0,0);d.filter='none'
 d.globalCompositeOperation='source-atop'
 d.fillStyle='#'+colors[hour];d.globalAlpha=haze;d.fillRect(0,0,w,h)
 if(wet||snow){
  d.fillStyle=wet?'#4a6181':hour===3?'#678bb5':'#d4e7fa'
  d.globalAlpha=hour===3 ? .14:.26;d.fillRect(0,0,w,h)
 }
 cache.set(engine,canvas)
 return canvas
}
function carriage(c,art,track,from,to,first,scene){
 const image=sideImage(art,track,scene,!!(first&&track.engine))
 const [baseScale,contact]=grades[scene.style]
 const scale=baseScale*track.size
 const count=Math.ceil(image.width/16)
 for(let i=0;i<count;i++){
  const f=i/count,F=(i+1)/count
  const [X,Y,h]=at(track,from+(to-from)*f)
  const [xx,yy,hh]=at(track,from+(to-from)*F)
  if(Math.abs(xx-X)<.002)continue
  c.save()
  c.transform(xx-X,yy-Y+(h-hh)*scale,0,h*scale,X,Y+contact-h*scale)
  c.drawImage(image,image.width*f,0,image.width/count,image.height,0,0,1+.22/Math.abs(xx-X),1)
  c.restore()
 }
}
function steam(c,track,head,night,reverse){
 // Drift along the previous positions of the chimney. Leave a dissipating
 // wake when the locomotive passes behind the trees.
 c.save()
 for(let j=0;j<24;j++){
  const age=((head*7+j/24)%1),t=head-age*.32
  if(t<0||t>1)continue
  const [x,y,base]=at(track,reverse?1-t:t)
  const h=base*track.size
  const r=h*(.11+age*.57)
  c.save();c.translate(x+(reverse?-1:1)*h*(.47+.3*age),y-h*(1+age*1.28+.09*Math.sin(37*t)))
  c.scale(1.45,1)
  const g=c.createRadialGradient(0,0,0,0,0,r)
  const tint=night?'163,175,220':'255,247,238'
  g.addColorStop(0,'rgba('+tint+','+(.58*(1-age))+')');g.addColorStop(1,'rgba('+tint+',0)')
  c.fillStyle=g;c.fillRect(-r,-r,r*2,r*2);c.restore()
 }
 c.restore()
}
export function drawRail(c,art,scene,phase,left,top,width,height,reverse=false){
 const style=scene.style,track=tracks[style]
 if(!track||!art.plates||scene.environment!=='train'||!Number.isFinite(phase))return
 c.save();c.translate(left,top);c.scale(width/580,height/326)
 if(masks[style]){
  for(const patch of station(art,style))c.drawImage(patch.canvas,patch.x,patch.y,patch.w,patch.h)
 }else if(!art.railTexture){c.restore();return}
 if(phase>0&&phase<1){
  const {head,visible}=railPoint(style,phase)
  if(!visible){c.restore();return}
  const [a,b]=[at(track,0),at(track,1)]
  c.save();c.beginPath()
  c.rect(Math.min(a[0],b[0]),0,Math.abs(a[0]-b[0]),326)
  c.clip()
  // Leave foreground poles and the edge of the cafe railing in front.
  if(style==='lofi'||style==='anime_daily'){
   c.beginPath();c.rect(0,0,580,326)
   if(style==='lofi')c.rect(365,136,5,23)
   else for(const x of [197,321,468])c.rect(x-1,159,3,29)
   c.clip('evenodd')
  }
  if(track.engine||style==='guzheng')steam(c,track,head,scene.period==='night',reverse)
  for(let i=track.cars-1;i>=0;i--){
   const end=head-i*track.step,from=end-track.step
   if(from>=1||end<=0)continue
   c.save();c.globalAlpha*=Math.min(1,end*12,(1-from)*10)
   carriage(c,art,track,reverse?1-from:from,reverse?1-end:end,!i,scene)
   c.restore()
  }
  c.restore()
 }
 c.restore()
}

// Only the track strip needs display-rate updates. Its backing store excludes
// the rest of the room; weather, lights and the WebGL stage stay at 18 Hz.
export class RailPass{
 constructor(fx){
  this.fx=fx
  this.frames=0;this.cost=0;this.maxMs=0
 }
 clear(){
  if(this.el){
   this.el.remove()
   this.el.width=this.el.height=0
   this.el=null
  }
  this.sample=this.lastPhase=this.lastTick=undefined
 }
 phase(t,value){
  if(this.fx.id!=='fx')return value
  // Widget receives audio snapshots every ~60 ms. Interpolate only between
  // observed phases, never extrapolate through pause, stalls or a new pass.
  const old=this.sample
  const gap=old?t-old.t:Infinity
  let phase=value
  if(old&&gap<180&&value>=old.value&&value-old.value<.012){
   // Follow the audio clock one packet behind. Correct IPC jitter gradually
   // and stop on the last received position when the clock stops.
   const ahead=(value-old.phase)*PASS*1000
   const speed=Math.min(1.2,Math.max(.8,1+(ahead-48)*.005))
   phase=Math.min(value,old.phase+speed*gap/(PASS*1000))
  }
  this.sample={t,value,phase}
  return phase
 }
 draw(t,scene,art,frame,project){
  const value=frame?.phase??frame,reverse=!!frame?.reverse
  if(reverse!==this.reverse){
   this.reverse=reverse
   this.sample=this.lastPhase=undefined
  }
  const {width:w,height:h}=this.fx,track=tracks[scene.style]
  if(!track||!w||!h||!art.plates||!Number.isFinite(value)){this.clear();return}
  const moving=value>0&&value<1
  const sample=moving?this.phase(t,value):0
  const phase=moving&&railPoint(scene.style,sample).visible?sample:0
  if(!moving)this.sample=undefined
  const resized=w!==this.w||h!==this.h
  if(this.el){
   const opacity=document.body.dataset.view==='settings'?'0.26':'1'
   if(this.el.style.opacity!==opacity)this.el.style.opacity=opacity
   if(!resized&&phase===this.lastPhase)return
   if(!resized&&moving&&t-this.lastTick<1000/60-.5)return
  }
  const start=performance.now()
  const [left,top]=project(0,0),[right,bottom]=project(1,1)
  const ys=track.knots.map(p=>p[2])
  const roof=Math.min(...ys)-((track.engine||scene.style==='guzheng')?40:14)*track.size
  const y0=Math.max(0,Math.floor(top+roof*(bottom-top)/326))
  const y1=Math.min(h,Math.ceil(top+(Math.max(...ys)+3)*(bottom-top)/326))
  if(y1<=y0){this.clear();return}
  if(!this.el){
   const el=this.el=document.createElement('canvas')
   el.className='rail-pass'
   el.style.cssText='position:absolute;left:0;width:100%;pointer-events:none;transition:opacity 1.25s var(--flow,ease)'
   el.style.opacity=document.body.dataset.view==='settings'?'0.26':'1'
   this.fx.before(el)
  }
  const el=this.el
  if(resized||el.width!==w||el.height!==y1-y0||this.lastPhase===undefined){
   this.w=w;this.h=h;el.width=w;el.height=y1-y0
   el.style.top=(100*y0/h)+'%';el.style.height=(100*(y1-y0)/h)+'%'
  }
  const c=el.getContext('2d')
  c.clearRect(0,0,w,el.height)
  c.save();c.translate(0,-y0);c.beginPath()
  scene.opening.forEach(([x,y],i)=>i?c.lineTo(...project(x,y)):c.moveTo(...project(x,y)))
  c.closePath();c.clip()
  drawRail(c,art,scene,phase,left,top,right-left,bottom-top,reverse)
  c.globalCompositeOperation='destination-out'
  c.drawImage(art.occlusion,left,top,right-left,bottom-top);c.restore()
  this.lastPhase=phase
  const interval=1000/60
  this.lastTick=this.lastTick===undefined||t-this.lastTick>2*interval?t:this.lastTick+interval
  el.dataset.frames=String(++this.frames)
  const ms=performance.now()-start;this.cost+=ms;this.maxMs=Math.max(this.maxMs,ms)
 }
}
