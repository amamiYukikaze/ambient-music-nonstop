'use strict'
const {test}=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {create}=require('../desktop/pilot.cjs')
const {outbox}=require('../desktop/outbox.cjs')
const id='a'.repeat(32),token='listener'
const codec={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()}
function setup(t){
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'hearts-'))
 const workers=[],sent=[]
 t.after(()=>{for(const w of workers)w.close();fs.rmSync(home,{recursive:true,force:true})})
 function open(name='first',origin='host'){
  const box=outbox(home,codec)
  box.bind(name,false,Date.now()+3600000,[origin,name])
  const api={status:200,head:0,valid:true}
  const device={active:x=>x===token,request:async(_,route,method,data)=>{
   if(method==='HEAD'){
    assert.equal(route,'audio/'+id);api.head++
    return {status:api.status,ok:api.status===200}
   }
   assert.equal(route,'report')
   sent.push(JSON.parse(data).session)
   return {status:204}
  }}
  const cache={readVerified:async(_,sha)=>api.valid&&sha===require('node:crypto').createHash('sha256').update('fixture').digest('hex')}
  const w=create({home,outbox:box,device,cache});w.api=api
  workers.push(w)
  return w
 }
 return {open,sent}
}
function start(w,session,hit=true,cap=5){
 const t={id,session,style:'winterlake',pool:'main',batch:1,duration:.1,play_limit:cap}
 w.register(token,t)
 if(hit)w.delivered(token,session,Buffer.from('fixture'))
 assert(w.started(token,session))
 return t
}
const send=(w,session,ms=60)=>w.report(token,{session,played:true,listened_ms:ms})
async function replay(w,accept=true){
 const r=await w.next(token,{style:'winterlake',pool:'main',track_id:id},async()=>null,()=>accept)
 if(!r?.localReplay)return r
 w.register(token,r.track,null,true)
 assert.equal(w.started(token,r.track.session),true)
 return r.track.session
}
test('5 ordinary credits + 5 local cache plays; pause/skip, retry, restart, unlike and relike never reset',async t=>{
 const {open,sent}=setup(t)
 let w=open()
 for(let i=1;i<=3;i++){
  start(w,'normal'+i)
  if(i===3)assert.equal(w.like(token,id,true).status,200)
  assert.equal((await send(w,'normal'+i)).status,204)
 }
 const skipped=await replay(w)
 assert.equal((await send(w,skipped,59)).status,400)
 for(let i=0;i<5;i++){

  if(i===2)w=open()
  const s=await replay(w);assert.match(s,/^local-/)
  for(const r of await Promise.all([send(w,s),send(w,s)]))assert.deepEqual(r,{status:200,data:{local:true}})
  assert.equal(w.like(token,id,false).status,200)
  assert.equal(w.like(token,id,true).status,200)
 }
 assert.equal(sent.length,3)
 w=open()
 assert.equal(await replay(w),null)
 for(let i=4;i<=5;i++){
  start(w,'normal'+i)
  assert.equal((await send(w,'normal'+i)).status,204)
 }
 assert.deepEqual(sent,['normal1','normal2','normal3','normal4','normal5'])
})
test('stream, account switch, server switch, withdrawal and discard',async t=>{
 const {open,sent}=setup(t)
 const w=open()
 start(w,'n')
 assert.equal(w.like(token,id,true).status,200)
 assert.equal(start(open('second'),'foreign').liked,false)
 assert.equal(start(open('first','other'),'other').liked,false)
 start(w,'stream',false)
 assert.equal((await send(w,'stream')).status,204)
 await send(w,'n')
 const withdrawn=await replay(w)
 w.offline.receive({withdrawn:[id]})
 assert.equal((await send(w,withdrawn)).status,410)
 assert.equal(w.like(token,id,true).status,403)
 assert.deepEqual(sent,['stream','n'])
 const other=open('second')
 start(other,'a')
 assert.equal(other.like(token,id,true).status,200)
 assert.equal(other.like(token,id,false,true).status,200)
 assert.equal(other.like(token,id,true).status,409)
})
test('cache mismatch, no credit, rejected HEAD, old batch and per-track limit',async t=>{
 const {open,sent}=setup(t),w=open()
 start(w,'one',true,2)
 w.like(token,id,true)
 assert.equal(await replay(w),null)
 await send(w,'one')
 w.api.valid=false
 assert.equal(await replay(w),null)
 w.api.valid=true
 assert.equal(await replay(w,false),null)
 assert.equal(w.api.head,0)
 w.api.status=404
 assert.equal(await replay(w),null)
 w.api.status=401
 assert.equal((await replay(w)).status,401)
 w.api.status=200
 for(let i=0;i<2;i++)assert.equal((await send(w,await replay(w))).data.local,true)
 assert.equal(await replay(w),null)
 assert.deepEqual(sent,['one'])
})
test('v3 held old batch uses verified SQLite bytes + HEAD, never reserves a session or submits demand',async t=>{
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'hearts-v3-'))
 const cache=require('../desktop/cache.cjs').createCache(home,4)
 const box=outbox(home,codec)
 box.bind('fixture',false,Date.now()+3600000,['fixture','user'])
 const calls=[],style='winterlake'
 const roll={headline_batch:2,threshold:100,remaining_plays:100,can_request:false,pending_batch:null,retained_batches:[1]}
 const manifest={revision:0,version:3,style,rolling_main:roll,batches:{main:2,emergency:0},play_policy:{version:1,play_limit:10},batch_policy:{main:{batch:2,play_limit:10}},main_enabled:true,add:[]}
 const device={active:x=>x===token,request:async(_,route,method,body)=>{
  calls.push(route)
  if(route==='pools/manifest'){
   assert(!body.includes('demand'));manifest.revision++
   return Response.json(manifest)
  }
  if(route==='report')return {status:204}
  assert.equal(route,'audio/'+id);assert.equal(method,'HEAD')
  return {ok:true,status:200}
 }}
 const w=create({home,device,cache,outbox:box})
 t.after(()=>{w.close();fs.rmSync(home,{recursive:true,force:true})})
 const pool=require('../desktop/pools.cjs').pools(cache,device,home,w.receive)
 await cache.offer(id,Buffer.from('fixture'))
 const sync=async()=>assert.equal((await pool.sync(token,style,[id],true)).status,200)
 await sync()
 start(w,'ordinary')
 await send(w,'ordinary')
 assert.equal(w.like(token,id,true).status,200)
 const draw=async(name=style)=>{
  const q={style:name,pool:'main',candidates:[{id,batch:1}],report_mode:'played60'}
  return w.next(token,q,async()=>null,x=>pool.replayable(token,q,x))
 }
 assert.equal(await draw('lofi'),null)
 const result=await draw()
 assert(result?.localReplay)
 assert.equal(result.track.play_limit,5)
 assert(await cache.readVerified(id,result.sha))
 w.register(token,result.track,null,true)
 assert(w.started(token,result.track.session))
 assert.equal((await send(w,result.track.session)).data.local,true)
 assert.deepEqual(calls,['pools/manifest','report','audio/'+id])
 roll.retained_batches=[]
 await sync()
 assert.equal(await draw(),null)
 roll.retained_batches=[1];manifest.retired=[id]
 await sync()
 assert.equal(await draw(),null)
 assert.equal(calls.length,5)
})
