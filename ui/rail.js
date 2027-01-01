// Landmarks measured in the original 580 × 326 reference frame. Each knot
// is [time, wheel X, rail Y, projected height]. Front and side UVs are
// independent: a bend changes the apparent length, not the cab width.
const tracks={
 ambient:{knots:[[0,23,177,4],[1,534,177,5]],side:[76,173,177,179,172,177],cars:1,step:.22},
 anime_daily:{knots:[[0,109,190,17],[.36,220,195,39],[1,620,213,89]],side:[141,169,190,222,157,195],face:[222,156,252,195],cars:2,step:.29},
 daily_piano:{knots:[[0,311,236,6],[.37,376,259,9],[1,512,310,14]],side:[327,235,242,466,280,294],cars:1,step:.68},
 guitar:{knots:[[0,213,188,4],[.28,245,192,14],[.46,263,196,28],[.58,264,210,49],[.68,241,240,91],[.78,188,286,160],[1,-188,555,394]],side:[245,179,192,257,171,195],face:[257,167,278,196],cars:2,step:.23},
 guzheng:{knots:[[0,366,153,5],[1,244,153,6]],side:[356,147,153,284,146,153],cars:1,step:.59},
 lofi:{knots:[[0,126,185,29],[.55,289,187,23],[1,384,187,16]],side:[158,159,185,292,164,187],cars:1,step:.48},
 orchestral:{knots:[[0,333,191,17],[.48,216,194,24],[1,51,199,32]],side:[324,173,191,209,170,194],engine:[205,167,195,140,163,198],cars:2,step:.36},
 winterlake:{knots:[[0,60,179,18],[.47,262,180,16],[1,449,181,13]],side:[77,163,179,280,164,180],cars:1,step:.51}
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
 const [x,y,h]=at(track,style==='guitar'?Math.min(.86,head):center)
 const depth=Math.min(1,h/Math.min(110,Math.max(...track.knots.map(k=>k[3]))))
 return {head,x:x/580,y,near:depth}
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
 anime_daily:[[135,168,190,254,152,195,333,452]],
 daily_piano:[[319,232,242,474,280,296,320,475,-15]],
 guitar:[[242,177,193,280,162,196,199,237]],
 guzheng:[[277,136,153,363,117,153,246,275,-10]],
 lofi:[[151,156,185,296,162,187,300,443,-3]],
 orchestral:[[144,131,171,260,113,147,29,144,-1],[133,156,197,336,164,191,47,137,-8]],
 winterlake:[[68,158,179,286,159,180,285,472,0]]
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
  const fringe=style==='winterlake'||style==='orchestral'?3:1
  for(let dx=0;dx<=x2-x+6;dx++){
   const ridge=fringe*(.45*Math.sin(dx/4)+.33*Math.sin(dx/1.6)+.22*Math.cos(dx/9))
   g.lineTo(dx,y-top+(y2-y)*dx/(x2-x+6)+ridge)
  }
  g.lineTo(x2-x+6,b2-top);g.lineTo(0,b-top);g.closePath()
  g.filter='blur('+(style==='orchestral'?2:1.1)*s+'px)';g.fill();g.filter='none'
  const fade=g.createLinearGradient(0,0,x2-x+6,0)
  for(const [k,v] of [[0,0],[.07,1],[.93,1],[1,0]])fade.addColorStop(k,'rgba(0,0,0,'+v+')')
  g.fillStyle=fade;g.fillRect(0,0,canvas.width/s,canvas.height/s)
  return {canvas,x:x-3,y:top,w:canvas.width/s,h:canvas.height/s}
 })
 backgrounds.set(art,result)
 return result
}

// Project slices of the original painted car into the moving rail frame,
// with separate cab and side planes. No clamping the tail to the tunnel.
function carriage(c,sky,track,from,to,first){
 const s=sky.width/580
 const [u,v,b,U,V,B]=first&&track.engine||track.side
 const [x,y,h]=at(track,to)
 const w=track.face?h*.72:0
 const count=Math.ceil(Math.abs(U-u)/1.4)
 for(let i=0;i<count;i++){
  const f=i/count,F=(i+1)/count
  const point=t=>{
   const [cx,cy,ch]=at(track,from+(to-from)*t)
   return [cx-(first?t*w*.45:0),cy,ch]
  }
  const [X,Y,H]=point(f),[xx,yy,hh]=point(F)
  if(Math.abs(xx-X)<.002)continue
  const sy=v+(V-v)*f,sh=b+(B-b)*f-sy
  const du=(U-u)/count
  c.save()
  c.transform(xx-X,yy-Y-hh+H,0,H,X,Y-H)
  if(du<0){c.translate(1,0);c.scale(-1,1)}
  c.drawImage(sky,(u+(U-u)*f+Math.min(0,du))*s,sy*s,Math.abs(du)*s,sh*s,0,0,1+.55/Math.max(.55,Math.abs(xx-X)),1)
  c.restore()
 }
 if(first&&track.face){
  const [l,t,r,bottom]=track.face
  c.save();c.beginPath();c.roundRect(x-w/2,y-h,w,h,[w*.25,w*.25,w*.1,w*.1]);c.clip()
  c.drawImage(sky,l*s,t*s,(r-l)*s,(bottom-t)*s,x-w/2,y-h,w,h)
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
 for(const patch of station(art,style))c.drawImage(patch.canvas,patch.x,patch.y,patch.w,patch.h)
 if(style==='orchestral'||style==='guitar'||style==='daily_piano'){
  c.beginPath()
  if(style==='orchestral'){c.moveTo(136,197);c.lineTo(334,191)}
  else if(style==='daily_piano'){c.moveTo(317,239);c.lineTo(477,296)}
  else{c.moveTo(239,191);c.bezierCurveTo(260,192,270,195,258,219)}
  c.strokeStyle='rgba(43,43,47,.73)';c.lineWidth=1.6;c.stroke()
 }
 if(phase>0&&phase<1){
  const {head}=railPoint(style,phase)
  const sky=art.plates[0],s=sky.width/580
  const [a,b]=[at(track,0),at(track,1)]
  c.save();c.beginPath()
  if(style==='guitar')c.rect(0,0,300,326)
  else c.rect(Math.min(a[0],b[0]),0,Math.abs(a[0]-b[0]),326)
  c.clip()
  if(style==='lofi'){
   c.beginPath();c.moveTo(122,0);c.lineTo(380,0);c.lineTo(380,195);c.lineTo(193,195);c.lineTo(122,167);c.clip()
  }
  if(track.engine||style==='guzheng')steam(c,track,head,scene.period==='night')
  for(let i=track.cars-1;i>=0;i--){
   const end=head-i*track.step,from=end-track.step
   if(from>=1||end<=0)continue
   c.save();c.globalAlpha*=Math.min(1,end*12,(1-from)*10)
   carriage(c,sky,track,from,end,!i)
   c.restore()
  }
  c.restore()
  if(style==='anime_daily')c.drawImage(sky,318*s,86*s,6*s,118*s,318,86,6,118)
  if(style==='lofi')c.drawImage(sky,147*s,130*s,4*s,54*s,147,130,4,54)
 }
 c.restore()
}
