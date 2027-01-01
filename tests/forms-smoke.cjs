// Playwright helper. Call only on an isolated, muted packaged fixture after onboarding.
// await require('./forms-smoke.cjs')({app,solo,shots})(playerPage)
// No live user data, catalog or account. The Web Audio engine uses a noise buffer
// and fake playback sessions. Closing this fixture is the caller's responsibility.
const assert=require('node:assert/strict')
module.exports=function formsSmoke({app,solo,shots}){
 const errors=[]
 function watch(p){
  p.on('pageerror',e=>{errors.push(e.message);console.log('page',e.message)})
  p.setDefaultTimeout(6000)
 }
 async function switchTo(p,mode){
  console.log('switch',mode);const next=app.waitForEvent('window',{timeout:16000});next.catch(()=>{})
  const button=p.locator('[data-form='+mode+']')
  const [x,y]=await button.evaluate(b=>{const r=b.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;if(!b.contains(document.elementFromPoint(x,y)))throw Error('obscured '+b.title);return [x,y]})
  await p.mouse.click(x,y)
  const m=await next;watch(m)
  await m.waitForSelector('body.'+mode+' #play',{state:'attached'})
  await m.waitForTimeout(1100)
  return m
 }
 return async function smoke(p){
 watch(p)
 await p.waitForSelector('[data-form=widget]')
 const mark=await p.evaluate(async()=>{
  const {audio}=await import('./app.js')
  window.testVoice=audio
  const buffer=audio.context.createBuffer(1,44100*210,44100)
  const samples=buffer.getChannelData(0)
  for(let i=0;i<samples.length;i++)samples[i]=(Math.random()-.5)*.013
  const api=audio.api;let id=0
  audio.api=(method,path,...rest)=>path.startsWith('/plays')?Promise.resolve({session_id:++id}):api(method,path,...rest)
  audio.prepare=async()=>({track:{id:'fixture',title:'Fixture',metadata:{model:'fixture',qc:{final:{lufs:-16}}},style:audio.style,duration:210},buffer})
  audio.busy=false;audio.notBefore=audio.waitUntil=audio.nextAttempt=0
  await audio.next(true);window.original=audio.current;return audio.elapsed()
 })
 const check=async()=>p.evaluate(()=>({t:testVoice.elapsed(),playing:testVoice.playing,same:testVoice.current===original}))
 async function press(page,selector){
  await page.waitForTimeout(150)
  await page.waitForFunction(()=>!document.getAnimations().some(a=>a.id==='flow'&&a.playState==='running'),null,{timeout:6000})
  const coords=await page.locator(selector).evaluate(e=>{
   const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2
   if(!e.contains(document.elementFromPoint(x,y)))throw Error('covered: '+e.id+' '+JSON.stringify(r))
   return [x,y]
  })
  await page.mouse.click(...coords)
 }
 const snap=async(q,label)=>{
  await q.waitForTimeout(250)
  await q.waitForFunction(()=>!document.getAnimations().some(a=>a.id==='flow'&&a.playState==='running'),null,{timeout:6000})
  if(shots)await q.screenshot({path:require('node:path').join(shots,'glass-'+label)+'.png',timeout:8000})
 }
 await p.waitForTimeout(1150)
 const level=await p.evaluate(async()=>{
  const a=testVoice
  await a.layer('train',.3)
  const current=a.layers.get('train')
  await a.layer('train',.54)
  return [a.trainPosition(),a.layers.get('train')===current]
 })
 const stereo=await p.evaluate(async()=>{
   const {departure}=await import('./rail.js')
   const ctx=new OfflineAudioContext(2,22*24000,24000)
   const v=departure(ctx,testVoice.buffers.get('train'),ctx.destination,()=>.5,'ambient')
   const out=await ctx.startRendering()
   const power=(l,r,ch)=>{const data=out.getChannelData(ch).subarray(l*24000,r*24000)
    return +(10*Math.log10(data.reduce((v,x)=>v+x*x,0)/data.length)).toFixed(2)}
   return [[3,6],[8,10],[12,15],[19,21]].map(([a,b])=>[power(a,b,0),power(a,b,1)])
 })
 console.log('stereo',stereo)
 assert(stereo[0][0]>stereo[0][1] && stereo[2][1]>stereo[2][0] && stereo[3][0]<stereo[1][0]-12)
 console.log('new train',level)
 assert(level[1])
 await p.waitForTimeout(1200)
 const begin=await p.evaluate(()=>testVoice.trainPosition())
 await p.evaluate(()=>testVoice.context.suspend())
 await p.waitForTimeout(650)
 const end=await p.evaluate(()=>testVoice.trainPosition())
 assert(Math.abs(end-begin)<.02)
 await p.evaluate(()=>testVoice.context.resume())
 console.log('frozen train',begin,end)

 assert.equal(await p.evaluate(()=>navigator.mediaSession.playbackState),'playing')
 const w=await switchTo(p,'widget')
 await w.waitForSelector('.wallpaper')
 await snap(w,'widget')

 for(const [width,height] of [[1728,515],[300,530],[236,145]]){
  await app.evaluate(({BrowserWindow},[x,y])=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('mini.html')).setSize(x,y),[width,height])
  await snap(w,''+width)
 }
 await press(w,'#mix')
 await w.locator('#layer').evaluate(e=>{e.value=22;e.dispatchEvent(new Event('input'))})
 await press(w,'#mix')
 console.log('widget',await check())
 const i=await switchTo(w,'island')
 const stage=async name=>{
  await i.waitForSelector('main[data-stage="'+name+'"]',{timeout:3200})
  await snap(i,name)
  const width={rest:144,controls:224,styles:414,level:242,switches:144}[name]
  await i.waitForFunction(w=>document.querySelector('main').offsetWidth===w,width,{timeout:3500})
  assert.equal(await i.evaluate(()=>document.querySelector('main').getBoundingClientRect().right),await i.evaluate(()=>innerWidth))
  console.log(name,width)
 }
 assert.equal(await i.locator('select,#ambience,#mix').count(),0)
 await stage('rest')
 assert.equal(await i.locator('#bands.glass').count(),0)
 const sample=async()=>i.locator('#bands i').evaluateAll(bars=>bars.map(b=>{
  const {bottom,height}=b.getBoundingClientRect()
  return [bottom,height]
 }))
 const before=await sample()
 assert.equal(before.length,9)
 await p.evaluate(()=>{testVoice.analyser.getByteFrequencyData=b=>{for(let n=0;n<b.length;n++)b[n]=n%3?200:250}})
 await i.waitForFunction(h=>document.querySelector("#bands i").getBoundingClientRect().height>h+2,before[0][1],{timeout:5500})
 const after=await sample()
 await p.evaluate(()=>{delete testVoice.analyser.getByteFrequencyData})
 const bottoms=[...before,...after].map(b=>b[0])
 const drift=Math.max(...bottoms)-Math.min(...bottoms)
 console.log('baseline',drift,'height',before[0][1],after[0][1])
 assert(drift<.1&&after[0][1]>before[0][1]+2)
 console.log('train on island',await p.evaluate(()=>testVoice.trainPosition()))
 assert((await check()).same)

 await press(i,'#avatar');await stage('controls')
 await press(i,'#style')
 const timing=await i.evaluate(()=>document.getAnimations().filter(a=>a.id==='flow').map(a=>[a.effect.getTiming().duration,a.effect.getTiming().easing.includes('0.9035')]))
 console.log('paired flows',timing.length)
 assert(timing.some(([d,c])=>d===960&&c)&&timing.some(([d,c])=>d===700&&c))
 await stage('styles')
 assert.deepEqual(await i.locator('#styles button').allTextContents(),['咖啡','云间','城市','放学','庭院','听泉','木色','冬湖'])
 await press(i,'#styles [aria-pressed=true]')
 await i.waitForSelector('main[data-stage=controls]');assert((await check()).same)
 await press(i,'#speaker');await stage('level')
 await i.locator('#volume').evaluate(e=>{e.value=36;e.dispatchEvent(new Event('input'))})
 await p.waitForFunction(()=>document.querySelector('#music-volume').value==='36')
 await press(i,'#back')
 if(!solo){
  await press(i,'#style');await press(i,'#styles [data-id=winterlake]')
  await p.waitForFunction(()=>testVoice.style==='winterlake')
 }
 await press(i,'#avatar')
 await press(i,'#bands');await stage('switches')
 await press(i,'[data-form=full]')
 await p.waitForTimeout(550)
 assert.equal(app.windows().length,1)
 const second=await switchTo(p,'island')
 await press(second,'#bands');await second.waitForTimeout(850)
 const mini=await switchTo(second,'widget')
 await press(mini,'[data-form=full]');await p.waitForTimeout(410)
 assert.equal(app.windows().length,1);assert.deepEqual(errors,[])
 console.log('returned',await check())
}
}
