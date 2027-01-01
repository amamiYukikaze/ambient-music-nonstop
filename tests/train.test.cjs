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
  assert.equal(end.x>start.x,!['guzheng','orchestral','guitar'].includes(key))
 }
 assert(railPoint('guitar',.31).x>railPoint('guitar',.06).x)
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
