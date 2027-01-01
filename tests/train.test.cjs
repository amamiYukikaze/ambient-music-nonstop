const {test}=require('node:test')
const assert=require('node:assert/strict')
test('eight car projections use real travel direction, depth and curved platforms',async()=>{
 const {railPoint}=await import('../ui/rail.js')
 for(const key of ['ambient','anime_daily','daily_piano','lofi','winterlake','guzheng','orchestral','guitar']){
  const start=railPoint(key,.12),end=railPoint(key,.88)
  for(let step=0;step<=100;step++){
   const p=railPoint(key,step/100)
   assert(Number.isFinite(p.x)&&p.near>=0&&p.near<=1)
  }
  for(let j=0;j<=100;j++)assert(railPoint(key,j/100).height<=14.1)
  assert.equal(end.x>start.x,!['guzheng','orchestral','guitar'].includes(key))
 }
 assert(railPoint('guitar',.31).x<railPoint('guitar',.06).x)
 assert(railPoint('guitar',.51).near>railPoint('guitar',.3).near)
})
test('one bell-free pass, independent wind bed, cancel on removal and shared pause clock',async()=>{
 const {departure,railPosition}=await import('../ui/rail.js')
 const starts=[],sources=[],positions=[]
 const node=()=>({connect(){},disconnect(){},start(...args){starts.push(args)},stop(){this.stopped=true}})
 const param=()=>({cancelAndHoldAtTime(){},linearRampToValueAtTime(){}})
 const context={currentTime:0,createGain:()=>({...node(),gain:param()}),
  createStereoPanner:()=>({...node(),pan:{...param(),linearRampToValueAtTime(v){positions.push(v)}}}),
  createBufferSource(){const n=node();sources.push(n);return n}}
 const source=departure(context,{duration:59},node(),()=>.5,'ambient')
 const audio={context,style:'ambient',layers:new Map([['train',{source}]])}
 assert.deepEqual(starts,[[0,19],[.35,0,18]])
 assert(sources[0].loop&&!sources[1].loop)
 context.currentTime=9.35
 assert.equal(railPosition(audio),.5)
 assert.equal(railPosition(audio),.5)
 assert(positions[0]<0&&positions.at(-1)>0)
 source.style('orchestral');assert(positions.at(-1)<0)
 context.currentTime=18.35;sources[1].onended()
 assert.deepEqual(starts.at(-1),[240.35,0,18])
 assert(source.position()<0)
 source.stop();source.disconnect()
 assert(sources[0].stopped&&sources[2].stopped&&!sources[2].onended)
 assert.throws(()=>departure(context,{duration:60},node()))
})

test('32 time-specific grades, bounded source crops and cached distant projections',async t=>{
 const {drawRail}=await import('../ui/rail.js')
 const noop=()=>{}
 const gradient={addColorStop:noop}
 const context=o=>new Proxy({globalAlpha:1,createLinearGradient:()=>gradient,createRadialGradient:()=>gradient,...o},{get:(target,key)=>target[key]??noop})
 const old=global.document
 t.after(()=>{if(old)global.document=old;else delete global.document})
 for(const style of ['ambient','guzheng','lofi','daily_piano','anime_daily','orchestral','guitar','winterlake']){
  const tones=new Set()
  for(const period of ['morning','day','twilight','night']){
   const sky={width:1672,height:941}
   const art={plates:[sky]}
   if(!['ambient','guzheng'].includes(style))art.railTexture=style==='daily_piano'?{width:238,height:98}:{width:410,height:74}
   let slices=0,projections=0
   global.document={createElement(){
    const g=context({
     drawImage(image,x,y,w,h){
      if(image!==sky&&image!==art.railTexture)return
      assert(x>=0&&y>=0&&x+w<=image.width&&y+h<=image.height,style)
      slices++
     },
     fillRect(){if(this.globalCompositeOperation==='source-atop')tones.add(this.fillStyle)}
    })
    return {getContext:()=>g}
   }}
   const c=context({transform(dx,dy,k,height,x,y){
    assert(height>2&&height<16&&Number.isFinite(x+y+dx+dy),style)
    projections++
   }})
   const draw=t=>drawRail(c,art,{style,period,environment:'train'},t,0,0,580,326)
   draw(-1);draw(2);assert.equal(projections,0)
   draw(.5);assert(projections>0&&slices>1,style)
   const before=slices
   draw(.6);assert.equal(slices,before)
   for(let j=1;j<100;j++)draw(j/100)
  }
  assert.equal(tones.size,4,style)
 }
})

test('cafe wheel line, car scale, travel speed and centre of stereo crossing',async()=>{
 const {railPoint,departure}=await import('../ui/rail.js')
 const at=t=>railPoint('lofi',t)
 const mid=at(.5)
 assert.equal(mid.y,156.35)
 assert(Math.abs(mid.height-6.5*.91*2.2)<1e-6)
 assert(Math.abs(mid.head-.5-.175*2.2)<1e-6)
 assert(Math.abs((at(.55).head-at(.45).head)/.1-3*1.35)<1e-6)
 assert(!at(.27).visible&&at(.29).visible&&at(.71).visible&&!at(.73).visible)
 const pan=[]
 const node=()=>({connect(){},disconnect(){},start(){},stop(){}})
 const param=()=>({cancelAndHoldAtTime(){},linearRampToValueAtTime(){}})
 const ctx={currentTime:0,createBufferSource:node,createGain:()=>({...node(),gain:param()}),
  createStereoPanner:()=>({...node(),pan:{...param(),linearRampToValueAtTime(v){pan.push(v)}}})}
 const src=departure(ctx,{duration:59},node(),()=>.5,'lofi')
 for(let j=0;j<=120;j++)assert(Math.abs(pan[j]-1.15*(at(j/120).x-.5))<1e-6)
 src.stop();src.disconnect()
})
