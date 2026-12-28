'use strict'
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto')
const {store}=require('../desktop/resume.cjs'),{pools}=require('../desktop/pools.cjs'),{parse,rescue,wanted}=require('../desktop/receipt.cjs')
const style='winterlake',pool='main',id='a'.repeat(32),revision='b'.repeat(32),data=crypto.randomBytes(500000)
const sha256=crypto.createHash('sha256').update(data).digest('hex'),etag='"'+sha256+'"'
const item={id,bytes:data.length,sha256,etag,revision,url:'/v2/pilot/download/'+revision+'/'+id,expires_at:Math.floor(Date.now()/1000)+604800}
const grant={style,pool,batch:3,revision,expires_at:item.expires_at,items:[item]}
const ok=()=>true
function setup(t){
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'amn-part-'))
 t.after(()=>fs.rmSync(home,{recursive:true,force:true}))
 return {home,open:(s='A')=>store(home,()=>s)}
}
function response(n=0,status=n?206:200,extra={}){
 return new Response(data.subarray(n),{status,headers:{ETag:etag,'Content-Length':String(data.length-n),...(n?{'Content-Range':'bytes '+n+'-'+(data.length-1)+'/'+data.length}:{}),...extra}})
}
function broken(){
 return {status:200,headers:response().headers,body:(async function*(){yield data.subarray(0,314159);throw Error('disconnected')})()}
}
test('disconnect -> restart -> exact If-Range; no other profile shares partial',async t=>{
 const {open}=setup(t)
 await assert.rejects(open().fetchItem(item,broken,ok),/disconnected/)
 assert.equal(open('B').part(item).start(),0)
 const r=await open().fetchItem(item,(route,h)=>{
  assert.equal(route,item.url.slice(4));assert.deepEqual(h,{Range:'bytes=314159-','If-Range':etag})
  return response(314159)
 },ok)
 assert.deepEqual(r.data,data);r.done();assert.equal(open().part(item).start(),0)
})
test('200 replaces, different validator requires fresh receipt, bytes cannot splice',async t=>{
 const {open}=setup(t)
 const p=open().part(item);p.start();p.append(0,Buffer.from('bad'))
 assert.deepEqual((await open().fetchItem(item,()=>response(),ok)).data,data)
 await assert.rejects(open().fetchItem(item,()=>response(0,200,{ETag:'"changed"'}),ok))
 assert.equal(p.start(),0)
 p.append(0,Buffer.from('a'))
 await assert.rejects(open().fetchItem(item,()=>response(2),ok))
 assert.equal(p.start(),1)
 await assert.rejects(open().fetchItem(item,()=>response(1),ok),/Integrity/)
 assert.equal(p.start(),0)
})
test('416 exact-end digest, incomplete single reset, 410 and 409 invalidate only one',async t=>{
 const {open}=setup(t),s=open(),p=s.part(item)
 const range=()=>new Response(null,{status:416,headers:{ETag:etag,'Content-Range':'bytes */'+data.length}})
 p.start();p.append(0,data);assert.deepEqual((await s.fetchItem(item,range,ok)).data,data)
 p.reset();p.start();p.append(0,data.subarray(0,49))
 let tries=0
 await assert.rejects(s.fetchItem(item,()=>{tries++;return range()},ok));assert.equal(tries,2)
 for(const status of [410,409]){
  p.append(0,data.subarray(0,15))
  assert.equal((await s.fetchItem(item,()=>new Response(null,{status}),ok)).error.status,status)
  assert.equal(p.start(),0)
 }
 await assert.rejects(s.fetchItem({...item,expires_at:1},broken,ok),/Expired/)
})
function manifest(n){
 return {version:3,style,revision:n,main_enabled:true,play_policy:{version:1,play_limit:5},batch_policy:{main:{batch:3,play_limit:5}},
 batches:{main:3,emergency:0},add:[{id,batch:3,style,pool,play_limit:5,duration:5,title:'fixture'}],
 pilot:{version:1,timezone:'Asia/Shanghai',checkpoint_seconds:7200,next_checkpoint_at:123,resume_version:1,resume:[],downloads:{},pools:{main:{size:40,threshold:100,remaining_plays:100,head_batch:3,assigned_batch:3,retained_batches:[3],can_request:false,pending:null}}}}
}
test('lost response, restart, checkpoint with retained grant, verified commit without ordinary audio fetch',async t=>{
 const {home,open}=setup(t)
 let n=0,attempt=0,job,bytes,cache={ids:async()=>[],space:ok,retire:async()=>{},offer:async(_,b)=>{bytes=b;return true}}
 const device={active:ok,request:async(token,route,verb,body,h)=>{
  if(route===item.url.slice(4)){
   if(!attempt++)return broken()
   assert.equal(h.Range,'bytes=314159-');return response(314159)
  }
  assert.equal(route,'pools/manifest')
  const q=JSON.parse(body),m=manifest(++n)
  assert.equal(q.demand_pools,undefined)
  if(q.get_id){
   if(!job){job=q.get_id;throw Error('lost')}
   assert.equal(job,q.get_id)
   m.pilot.downloads.main=grant
  }
  if(job)m.pilot.resume=[grant]
  if(attempt){
   m.batches.main=m.batch_policy.main.batch=4
   Object.assign(m.pilot.pools.main,{assigned_batch:4,head_batch:4,retained_batches:[3,4]})
   m.add=[]
  }
  return Response.json(m)
 }}
 const make=()=>pools(cache,device,home,null,open())
 await assert.rejects(make().sync('token',style,[],true),/lost/)
 let p=make();assert.equal((await p.sync('token',style,[],true)).status,200)
 await assert.rejects(p.warm('token',id),/disconnected/);assert(!bytes)
 p=make();const snap=await p.sync('token',style,[],true)
 assert.equal(snap.add[0].batch,3);assert.equal(snap.add[0].play_limit,5)
 assert(await p.warm('token',id));assert.deepEqual(bytes,data)
})
test('current Y half with older aggregate 60 bootstraps X only, no re-grant if held',()=>{
 const m=manifest(1),p=m.pilot
 m.main_enabled=false;p.pools.emergency={assigned_batch:2,head_batch:2,remaining_plays:60,retained_batches:[1,2]}
 assert(!rescue(p));p.emergency_fallback='granted_current';assert(rescue(p))
 p.downloads.main=grant
 assert.deepEqual(wanted(m,false,new Set(),parse(p,style)),[])
 p.emergency_fallback='waiting_stock';assert(!rescue(p))
 p.resume=[{...grant,items:[{...item,url:'https://invalid.example'}]}]
 assert.throws(()=>parse(p,style))
})
test('current online cohort catch-up only once per outstanding get, independent of demand',t=>{
 const {open}=setup(t),m=manifest(1)
 const x=m.pilot.pools.main
 x.head_batch=4
 const needed=wanted(m,true,new Set([id]),new Map())
 assert.deepEqual(needed,['main'])
 const job=open().intent(style,needed)
 assert.deepEqual(open().intent(style,[]),job)
 assert.notEqual(open('B').intent(style,needed).get_id,job.get_id)
 open().ack(style,job)
 x.assigned_batch=4
 assert.deepEqual(wanted(m,true,new Set([id]),new Map()),[])
 assert.equal(open().intent(style,[]),null)
 m.pilot.emergency_fallback='existing'
 assert(rescue(m.pilot))
})
test('outbox and grant journal retain stable identity through refresh, reboot and revoked session',async t=>{
 const {home}=setup(t)
 const codec={isEncryptionAvailable:()=>true,encryptString:x=>Buffer.from(x),decryptString:b=>b.toString()}
 const load=()=>require('../desktop/outbox.cjs').outbox(home,codec)
 const a=load()
 a.bind('test-one')
 const job=store(home,a.transferScope).intent(style,['main'])
 const event={session:'fixture-play',played:true,listened_ms:3000}
 a.queue(event,Date.now()+60000)
 a.bind('test-two',true)
 const b=load();b.bind('test-two')
 assert.deepEqual(store(home,b.transferScope).intent(style,[]),job)
 const seen=new Set()
 await b.recover(async e=>{seen.add(e.session);throw Error('response lost')},ok)
 const c=load();c.bind('test-two')
 await c.recover(async e=>{seen.add(e.session);return 204},ok)
 assert.equal(seen.size,1)
 c.forget();c.bind('test-three')
 assert.equal(store(home,c.transferScope).intent(style,[]),null)
})
test('expired or foreign receipt is never used to promote bytes',async t=>{
 const {open}=setup(t),p=open().part(item)
 p.start();p.append(0,data.subarray(0,24))
 const replacement={...item,revision:'e'.repeat(32),url:item.url.replace(revision,'e'.repeat(32))}
 assert.equal(open().part(replacement).start(),0)
 await assert.rejects(open().fetchItem(replacement,broken,()=>false))
 assert.throws(()=>parse({resume_version:1,resume:[{...grant,style:'other'}]},style))
})
