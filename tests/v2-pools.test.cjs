'use strict'
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm')
const {pools}=require('../desktop/pools.cjs'),{createCache}=require('../desktop/cache.cjs')
const id=n=>n.toString(16).padStart(32,'0'),bytes=Uint8Array.of(1,2)
function lab(t){
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'amn-pool-test-'))
 t.after(()=>fs.rmSync(home,{recursive:true,force:true}))
 const cache=createCache(home,3),requests=[]
 const payload={version:1,style:'winterlake',add:[{style:'winterlake',pool:'emergency',batch:1,id:id(4),duration:35}]}
 const device={active:t=>t==='test',request:async(_,route,method,body)=>{
  requests.push([route,method,body&&JSON.parse(body)])
  if(route==='pools/manifest'&&payload.auto!==false)payload.revision=requests.length
  return route==='pools/manifest'?Response.json(payload):new Response(bytes)
 }}
 return {cache,requests,payload,device,api:pools(cache,device,home)}
}
test('delta only, no fabricated opt-in, valid per-install id, no eviction on cooldown',async t=>{
 const {api,cache,requests,payload}=lab(t)
 for(const i of [1,2,3])await cache.offer(id(i),bytes)
 const sync=main=>api.sync('test','winterlake',[id(1),id(3),id(99)],main)
 await sync()
 assert.deepEqual(requests[0][2].have,[id(1),id(3)])
 assert(!('main' in requests[0][2]))
 assert.match(requests[0][2].device,/^[A-Za-z0-9_-]{8,64}$/)
 payload.retired=[id(3)];payload.evictable_main=[id(3)]
 await sync(true)
 assert.equal(await cache.size(),3)
 payload.safe_delete=[id(3),id(2)]
 cache.pin(id(3));await sync(false)
 assert.equal(await cache.size(),3)
 assert.equal(requests[0][2].device,requests[2][2].device)
 assert.equal(requests[1][2].main,true);assert.equal(requests[2][2].main,false)
 assert.equal(await api.warm('test',id(4),id(3)),false)
 await cache.release(id(3))
 assert.deepEqual(await cache.ids(),[id(2),id(1)])
 await sync()
 assert.equal(await api.warm('test',id(4)),true)
 assert.equal(await api.warm('test',id(4)),false)
 assert.equal(await api.warm('other',id(1)),false)
 assert.equal(await cache.size(),3)
 assert(!requests.some(([route])=>['next','report'].includes(route)))
})
test('only surplus replaced, active survives pressure and resize',async t=>{
 const {cache}=lab(t)
 for(let i=1;i<=3;i++)await cache.offer(id(i),bytes)
 cache.pin(id(1))
 assert(!await cache.offer(id(4),bytes,id(1)))
 assert(await cache.offer(id(4),bytes,id(2)))
 await cache.setLimit(1);assert.deepEqual(await cache.ids(),[id(1)])
 assert.deepEqual(await cache.get(id(5),async()=>bytes),bytes)
 assert.deepEqual(await cache.ids(),[id(1)])
})
test('X40 active and two preferred, Y8 independently in every style regardless of old budget',async()=>{
 const {budgets}=await import('../ui/cache-targets.js')
 const s=Array.from('abcdefgh')
 for(const limit of [1,80,112,256,Number.MAX_SAFE_INTEGER]){
  const p=budgets(s,['a','b'],'g',limit,['c'])
  assert.equal(Object.values(p.main).filter(Boolean).length,3)
  for(const name of ['a','b','g'])assert.equal(p.main[name],40)
  assert.equal(p.main.c,0)
  assert(Object.values(p.reserve).every(x=>x===8))
 }
})
test('emergency on switch, main fallback then backoff, legacy and reconnect',async()=>{
 const {budgets}=await import('../ui/cache-targets.js')
 let mode=200,track=true;const seen=[]
 const window={dispatchEvent(){},roomHost:{ids:async()=>[],listener:async v=>v,poolSync:async()=>({status:mode,main:true,add:[],retry:300}),
  call:async(r,m,t,b)=>{const q=JSON.parse(b);seen.push(q.pool);return {status:200,data:{retry_after:222,report_mode:'played60',track:track?{id:id(1),style:'winterlake',duration:35,session:'ticket'}:null}}}}}
 const ctx={budgets,window,styles:[{id:'winterlake'}],ambience:[],URLSearchParams,Event,localStorage:{getItem(){},setItem(){}},setTimeout(){},clearTimeout(){}}
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../ui/remote.js'),'utf8').replace(/^import .*;$/gm,''),ctx)
 const a=window.ambient,pick=()=>a.request('GET','/next?style=winterlake')
 await a.login('token');a.switchPool('winterlake');await pick()
 track=false;assert.equal((await pick()).retry_after,222)
 assert.deepEqual(seen,['emergency','main','emergency'])
 mode=404;await a.login('other');a.switchPool('winterlake');await pick()
 assert.equal(seen.at(-1),undefined)
})

test('old batches cannot resurrect retired tracks or issue media grants',async t=>{
 const {api,payload,cache}=lab(t)
 await cache.offer(id(4),bytes)
 payload.auto=false;payload.revision=4
 payload.retired=[id(4)];payload.safe_delete=[id(4)]
 await api.sync('test','winterlake',[id(4)])
 assert.equal(await cache.size(),0)
 payload.revision=3;payload.retired=[];payload.safe_delete=[]
 assert.equal((await api.sync('test','winterlake',[])).status,409)
 payload.revision=5
 assert.deepEqual((await api.sync('test','winterlake',[])).add,[])
 assert.equal(await api.warm('test',id(4)),false)
})

test('v2 committed generations fence staged, delayed and duplicate offers independently',async t=>{
 const {api,payload,cache,requests,device}=lab(t)
 const y=payload.add[0],x={...y,id:id(5),pool:'main'}
 Object.assign(payload,{version:2,auto:false,revision:1,batches:{main:1,emergency:1},pending:{emergency:true},main_enabled:true,prefetch_main:true,add:[x,y,y,{...y,id:id(6),batch:2}]})
 const sync=async()=>api.sync('test','winterlake',await cache.ids())
 const first=await sync()
 assert.equal(requests[0][2].version,3)
 assert.deepEqual(first.add.map(t=>t.id),[x.id,y.id]);assert(first.prefetch)
 assert.equal((await sync()).status,409)
 let finish,started
 const ready=new Promise(r=>started=r),send=device.request
 device.request=(...args)=>args[1]==='audio/'+y.id?new Promise(r=>{finish=r;started()}):send(...args)
 const late=api.warm('test',y.id);await ready
 Object.assign(payload,{revision:2,batches:{main:1,emergency:2},pending:{emergency:false}})
 assert.deepEqual((await sync()).add.map(t=>t.id),[x.id,id(6)])
 finish(new Response(bytes));assert.equal(await late,false)
 assert(await api.warm('test',x.id))
 Object.assign(payload,{revision:3,batches:{main:1,emergency:1},safe_delete:[x.id]})
 assert.equal((await sync()).status,409)
 assert.deepEqual(await cache.ids(),[x.id])
 payload.batches={main:2,emergency:2};payload.safe_delete=[];payload.tombstones=[x.id]
 assert.deepEqual((await sync()).tombstones,[x.id]);assert.equal(await cache.size(),1)
 cache.pin(x.id);payload.revision++;payload.safe_delete=[x.id]
 await sync();assert.equal(await cache.size(),1)
 await cache.release(x.id);assert.equal(await cache.size(),0)
})
test('v1 fallback only for unsupported manifests, independent v2 revision and no auth downgrade',async t=>{
 const {api,device,payload}=lab(t)
 const versions=[],send=device.request,sync=()=>api.sync('test','winterlake',[])
 let status=400
 device.request=(...args)=>{
  const v=JSON.parse(args[3]).version;versions.push(v)
  return status&&v>=2?new Response(null,{status}):send(...args)
 }
 Object.assign(payload,{auto:false,revision:98})
 assert.equal((await sync()).version,1)
 status=401;assert.equal((await sync()).status,401)
 status=0;Object.assign(payload,{version:2,revision:1,batches:{main:0,emergency:1}})
 assert.equal((await sync()).version,2)
 status=400;assert.equal((await sync()).status,400)
 assert.deepEqual(versions,[3,2,1,3,3,3])
})
test('409 refreshes once, stale prepared audio never starts, Y ack enables only corresponding X',async()=>{
 const {budgets}=await import('../ui/cache-targets.js')
 let generation=1,conflicts=1,ack=0
 const warmed=[],seen=[],syncs=[]
 const window={dispatchEvent(){},roomHost:{ids:async()=>[],listener:async v=>v,
  warm:async(_,id)=>{warmed.push(id);return true},
  poolSync:async(_,style)=>{
   syncs.push(style)
   return {status:200,version:2,batches:{main:1,emergency:generation},main:style==='winterlake'&&ack>0,prefetch:style==='winterlake'&&ack>0,
    add:[{style,id:id(style==='winterlake'?44:55),pool:'main',batch:1}],retry:300}
  },
  call:async(route,m,t,b)=>{
   if(route==='report'){ack++;return {status:204}}
   const q=JSON.parse(b);seen.push(q.generation)
   if(conflicts-->0){generation++;return {status:409}}
   return {status:200,data:{report_mode:'played60',track:{id:id(generation),pool:q.pool,batch:q.generation,style:q.style,duration:35,session:'ticket'}}}
  }}}
 const ctx={budgets,window,crypto:require('node:crypto'),styles:[{id:'winterlake'},{id:'ambient'}],ambience:[],URLSearchParams,Event,localStorage:{getItem(){},setItem(){}},setTimeout(){},clearTimeout(){}}
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../ui/remote.js'),'utf8').replace(/^import .*;$/gm,''),ctx)
 const a=window.ambient,pick=()=>a.request('GET','/next?style=winterlake'),tick=()=>new Promise(r=>setImmediate(r))
 await a.login('token');a.switchPool('winterlake');await tick()
 const old=await pick();assert.deepEqual(seen,[1,2])
 generation++;await a.warm('winterlake',true)
 await assert.rejects(a.request('POST','/plays',{track_id:old.track.id}),e=>e.staleBatch)
 const {track}=await pick(),play=await a.request('POST','/plays',{track_id:track.id})
 for(let i=0;i<2;i++)await a.request('POST','/plays/'+play.session_id,{eligible:true,listened_ms:21000})
 await tick();assert.equal(ack,1);assert.deepEqual(warmed,[id(44)])
 assert.equal(syncs.filter(s=>s==='ambient').length,1)
 conflicts=2;const before=seen.length
 await assert.rejects(pick(),e=>e.status===409);assert.equal(seen.length-before,2)
})

test('429 uses Retry-After plus bounded jitter across styles without polling',async t=>{
 const {api,device}=lab(t)
 let calls=0
 device.request=async()=>{calls++;return new Response(null,{status:429,headers:{'Retry-After':'90'}})}
 const first=await api.sync('test','winterlake',[])
 assert.equal(first.status,429);assert(first.retry>=91&&first.retry<=95)
 assert.equal((await api.sync('test','lofi',[])).status,429)
 assert.equal(calls,1)
})
test('rolling main uses only credited server demand below 120, preserving earlier grants',async t=>{
 const {api,cache,requests,payload}=lab(t)
 const roll={threshold:120,headline_batch:2,pending_batch:null,retained_batches:[1],remaining_plays:270,can_request:false}
 Object.assign(payload,{version:3,rolling_main:roll,batches:{main:2,emergency:0},play_policy:{version:1,play_limit:6},batch_policy:{main:{batch:2,play_limit:6}},sizes:{main:40},main_enabled:true,add:[1,2,3].map(n=>({id:id(n),batch:n,play_limit:n===1?4:6,pool:'main',duration:35,style:'winterlake'}))})
 await cache.offer(id(1),bytes)
 async function poll(n,active,pending=null){
  Object.assign(roll,{remaining_plays:n,can_request:active,pending_batch:pending})
  const base=requests.length
  const out=await api.sync('test','winterlake',[id(1)],true)
  assert.equal(out.status,200)
  assert.deepEqual(out.add.map(a=>[a.batch,a.play_limit]),[[1,4],[2,6]])
  assert.deepEqual(await cache.ids(),[id(1)])
  assert.equal(requests[base][2].demand_main,undefined)
  return requests.slice(base).filter(r=>r[2].demand_main).length
 }
 assert.equal(await poll(270,false),0)
 assert.equal(await poll(120,true),0)
 assert.equal(await poll(119,false),0)
 assert.equal(await poll(119,true),1)
 assert.equal(requests.at(-1)[2].main,undefined)
 assert.equal(await poll(119,true,3),0)
 assert.equal(await poll(118,false,3),0)
 payload.auto=false;payload.revision=0
 assert.equal((await api.sync('test','winterlake',[])).status,409)
 assert.equal(await api.warm('test',id(3)),false)
})

