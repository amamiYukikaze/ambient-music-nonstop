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
  for(let j=0;j<=100;j++)assert(railPoint(key,j/100).height<=8)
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

test('each replacement plate projects only the corresponding side texture within the crop',async()=>{
 const {drawRail}=await import('../ui/rail.js')
 for(const style of ['lofi','daily_piano','anime_daily','orchestral','guitar','winterlake']){
  const tex=style==='daily_piano'?{width:238,height:98}:{width:410,height:74}
  let count=0
  const c=new Proxy({globalAlpha:1,createRadialGradient:()=>({addColorStop(){}}),drawImage(image,x,y,w,h){
   count++;assert.equal(image,tex)
   assert(x>=0&&y>=0&&x+w<=tex.width&&y+h<=tex.height,style)
  }},{get:(target,key)=>target[key]??(()=>{})})
  const draw=t=>drawRail(c,{plates:[{}],railTexture:tex},{style,environment:'train'},t,0,0,580,326)
  draw(-1);draw(2);assert.equal(count,0)
  draw(.5);assert(count>0)
 }
})
