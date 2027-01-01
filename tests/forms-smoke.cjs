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
  await p.waitForSelector('[data-form=widget]')
  const mark=await p.evaluate(async()=>{
   const {audio}=await import('./app.js')
   window.testVoice=audio
   const buffer=audio.context.createBuffer(1,44100*80,44100)
   const samples=buffer.getChannelData(0)
   for(let i=0;i<samples.length;i++)samples[i]=(Math.random()-.5)*.013
   const api=audio.api;let id=0
   audio.api=(method,path,...rest)=>path.startsWith('/plays')?Promise.resolve({session_id:++id}):api(method,path,...rest)
   audio.prepare=async()=>({track:{id:'fixture',title:'Fixture',metadata:{model:'fixture',qc:{final:{lufs:-16}}},style:audio.style,duration:80},buffer})
   audio.busy=false;audio.notBefore=audio.waitUntil=audio.nextAttempt=0
   await audio.next(true);window.original=audio.current;return audio.elapsed()
  })
  const check=async()=>p.evaluate(()=>({t:testVoice.elapsed(),playing:testVoice.playing,same:testVoice.current===original}))
  const w=await switchTo(p,'widget')
  const snap=async(q,label)=>{await q.waitForTimeout(650);if(shots)await q.screenshot({path:require('node:path').join(shots,label+'.png'),timeout:9000})}
  await w.evaluate(async()=>{
   const {RoomAtmosphere}=await import('./room-atmosphere.js')
   window.paintFrames=0
   const base=RoomAtmosphere.prototype.paint
   RoomAtmosphere.prototype.paint=function(...args){window.paintFrames++;return base.apply(this,args)}
  })
  await snap(w,'default')
  await w.waitForSelector('.wallpaper')
  console.log('art',await w.locator('.wallpaper').evaluate(el=>[el.width,el.height,el.style.objectPosition]))
  for(const [width,height] of [[1728,515],[300,530],[236,145]]){
   await app.evaluate(({BrowserWindow},[x,y])=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('mini.html')).setSize(x,y),[width,height])
   await snap(w,''+width)
  }
  await w.locator('#mix').click();await snap(w,'mix')
  assert(await w.evaluate(()=>paintFrames>0))
  await w.locator('#layer').evaluate(e=>{e.value=22;e.dispatchEvent(new Event('input'))})
  await w.locator('#mix').click()
  const i=await switchTo(w,'island')
  await snap(i,'island')
  await i.locator('#face').hover({force:true})

  await snap(i,'hover')
  const before=await check();console.log('island',before)
  assert(before.t>mark+2&&before.same&&before.playing)
  await i.locator('#play').click();await i.waitForTimeout(500)
  const paused=await check();assert(!paused.playing)
  await i.locator('#mix').click();await snap(i,'panel')
  assert.equal(await i.locator('#layer').inputValue(),'22')
  assert(Math.abs((await check()).t-paused.t)<.05)
  await i.locator('#play').click();await i.waitForTimeout(500)
  assert((await check()).t>paused.t)
  await i.locator('#next').click();await i.waitForTimeout(500)
  assert(!(await check()).same)
  await i.mouse.move(1,0)
  await i.waitForFunction(()=>document.querySelector('main').offsetWidth===144,null,{timeout:5500})
  console.log('folded',await i.locator('main').evaluate(e=>e.offsetWidth))
  assert.equal(await i.locator('main').evaluate(e=>e.offsetWidth),144)
  await i.locator('#face').hover({force:true});await i.waitForTimeout(600)
  await i.locator('[data-form=full]').click();await p.waitForTimeout(400)
  assert.equal(app.windows().length,1)
  {
   const island=await switchTo(p,'island')
   await island.locator('#face').hover({force:true});await island.waitForTimeout(460)
   await island.locator('#mix').click();await island.waitForTimeout(450)
   if(!solo){
    await island.selectOption('#styles','winterlake')
    await p.waitForFunction(()=>testVoice.style==='winterlake')
   }
   const mini=await switchTo(island,'widget')
   await mini.locator('[data-form=full]').click();await p.waitForTimeout(300)
  }
  console.log('full',await check(),'windows',app.windows().length)
  assert.deepEqual(errors,[]);assert.equal(app.windows().length,1)
 }
}
