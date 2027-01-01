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
export function railPoint(style,phase){
 const track=tracks[style]||tracks.winterlake
 const span=track.step*track.cars
 const head=phase*(1+span)
 const center=(Math.max(0,head-span)+Math.min(1,head))*.5
 const [x,y,h]=at(track,center)
 const depth=Math.min(1,h/Math.min(110,Math.max(...track.knots.map(k=>k[3]))))
 return {head,x:x/580,y,height:h,near:depth}
}

// The same audio clock drives train and painting. Only the wind bed loops.
const PASS=18
const clampRail=x=>Math.max(0,Math.min(1,x))
export function railPosition(audio){
 const train=audio.layers.get('train')?.source
 const t=audio.context.currentTime
 train?.style?.(audio.railStyle||audio.style)
 return train?.position?.()??((t%235)/PASS)
}
export function departure(context,buffer,level,random=Math.random,initial){
 if(Math.abs(buffer.duration-59)>.02)throw Error('列车素材与播放器版本不匹配，请更新内置素材。')
 const bed=context.createBufferSource(),pan=context.createStereoPanner(),depth=context.createGain()
 bed.buffer=buffer;bed.loop=true;bed.loopStart=19;bed.loopEnd=59;bed.connect(level);bed.start(0,19)
 pan.connect(depth);depth.connect(level)
 let node,stopped=false,start,style=initial,custom
 function place(){
  const now=context.currentTime,t0=Math.max(0,now-start)
  if(stopped||t0>=PASS)return
  for(const p of [pan.pan,depth.gain])p.cancelAndHoldAtTime(now)
  for(let i=0;i<=120;i++){
   const t=t0+(PASS-t0)*i/120,phase=t/PASS
   let pos
   try{pos=custom?.(phase,style)}catch{pos=null}
   if(!pos)pos=railPoint(style,phase)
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
   if(!stopped)run(Math.max(context.currentTime+.15,at+180+random()*120))
  }
  node.start(at,0,PASS)
 }
 run(context.currentTime+.35)
 return {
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

// Project slices of the original painted car into the moving rail frame,
// with no magnification of a front cab or clamping to a tunnel.
function carriage(c,art,track,from,to,first){
 const sky=art.railTexture||art.plates[0]
 const s=art.railTexture?828/580:sky.width/580
 const [ox,oy]=!art.railTexture?[0,0]:track===tracks.daily_piano?[450,325]:[75,215]
 const [u,v,b,U,V,B]=first&&track.engine||track.side
 const count=Math.ceil(Math.abs(U-u)/1.4)
 for(let i=0;i<count;i++){
  const f=i/count,F=(i+1)/count
  const point=t=>{
   const [cx,cy,ch]=at(track,from+(to-from)*t)
   return [cx,cy,ch]
  }
  const [X,Y,H]=point(f),[xx,yy,hh]=point(F)
  if(Math.abs(xx-X)<.002)continue
  const sy=v+(V-v)*f,sh=b+(B-b)*f-sy
  const du=(U-u)/count
  c.save()
  c.transform(xx-X,yy-Y-hh+H,0,H,X,Y-H)
  if(du<0){c.translate(1,0);c.scale(-1,1)}
  c.drawImage(sky,(u+(U-u)*f+Math.min(0,du))*s-ox,sy*s-oy,Math.abs(du)*s,sh*s,0,0,1+.55/Math.max(.55,Math.abs(xx-X)),1)
  c.restore()
 }
}
function steam(c,track,head,night){
 // Drift along the previous positions of the chimney. Leave a dissipating
 // wake when the locomotive passes behind the trees.
 c.save()
 for(let j=0;j<24;j++){
  const age=((head*7+j/24)%1),t=head-age*.32
  if(t<0||t>1)continue
  const [x,y,h]=at(track,t)
  const r=h*(.11+age*.57)
  c.save();c.translate(x+h*(.47+.3*age),y-h*(1+age*1.28+.09*Math.sin(37*t)))
  c.scale(1.45,1)
  const g=c.createRadialGradient(0,0,0,0,0,r)
  const tint=night?'163,175,220':'255,247,238'
  g.addColorStop(0,'rgba('+tint+','+(.58*(1-age))+')');g.addColorStop(1,'rgba('+tint+',0)')
  c.fillStyle=g;c.fillRect(-r,-r,r*2,r*2);c.restore()
 }
 c.restore()
}
export function drawRail(c,art,scene,phase,left,top,width,height){
 const style=scene.style,track=tracks[style]
 if(!track||!art.plates||scene.environment!=='train'||!Number.isFinite(phase))return
 c.save();c.translate(left,top);c.scale(width/580,height/326)
 if(masks[style]){
  for(const patch of station(art,style))c.drawImage(patch.canvas,patch.x,patch.y,patch.w,patch.h)
 }else if(!art.railTexture){c.restore();return}
 if(phase>0&&phase<1){
  const {head}=railPoint(style,phase)
  const [a,b]=[at(track,0),at(track,1)]
  c.save();c.beginPath()
  c.rect(Math.min(a[0],b[0]),0,Math.abs(a[0]-b[0]),326)
  c.clip()
  // Leave foreground poles and the edge of the cafe railing in front.
  if(style==='lofi'||style==='anime_daily'){
   c.beginPath();c.rect(0,0,580,326)
   if(style==='lofi')c.rect(365,141,5,18)
   else for(const x of [197,321,468])c.rect(x-1,172,3,16)
   c.clip('evenodd')
  }
  if(track.engine||style==='guzheng')steam(c,track,head,scene.period==='night')
  for(let i=track.cars-1;i>=0;i--){
   const end=head-i*track.step,from=end-track.step
   if(from>=1||end<=0)continue
   c.save();c.globalAlpha*=Math.min(1,end*12,(1-from)*10)
   carriage(c,art,track,from,end,!i)
   c.restore()
  }
  c.restore()
 }
 c.restore()
}
