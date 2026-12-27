'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {pools}=require('../desktop/pools.cjs')
const id=n=>n.toString(16).padStart(32,'0')
const style='winterlake'
const now=Math.floor(Date.now()/1000)
const row=(n,pool,batch,play_limit=5)=>({style,id:id(n),pool,batch,play_limit,duration:180})
const old=row(1,'main',1,4),current=row(2,'main',2),y=row(3,'emergency',1)
function lane(size,head){
 return {size,threshold:size===40?100:20,remaining_plays:size*5,head_batch:head,
  assigned_batch:head,pending:false,can_request:false,wait_reason:null,retained_batches:head===1?[]:[1]}
}
function fixture(t){
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'amn-stock-'))
 t.after(()=>fs.rmSync(home,{recursive:true,force:true}))
 const X=lane(40,2),Y=lane(8,1),requests=[],received=[],files=new Set([id(1)])
 const data={version:3,style,revision:0,main_enabled:true,batches:{main:2,emergency:1},
  play_policy:{version:1,play_limit:5},batch_policy:{main:{batch:2,play_limit:5},emergency:{batch:1,play_limit:5}},
  pilot:{version:1,timezone:'Asia/Shanghai',checkpoint_seconds:7200,next_checkpoint_at:now+300,pools:{main:X,emergency:Y}},
  add:[old,current,y,row(4,'main',3)],offline_allowances:[{marker:'main-process-only'}]}
 const cache={ids:async()=>[...files],retire:async ids=>ids.forEach(i=>files.delete(i))}
 let user='alpha'
 const device={active:k=>user===k,request:async(k,route,method,b)=>{
  assert.equal(route,'pools/manifest');assert.equal(method,'POST')
  const q=JSON.parse(b);requests.push(q)
  data.revision++
  if(q.demand_pools)for(const pool of q.demand_pools)data.pilot.pools[pool].pending=true
  return Response.json(data)
 }}
 const api=pools(cache,device,home,(...args)=>{received.push(args)})
 return {X,Y,requests,received,files,data,api,device,setUser:v=>{user=v},poll:main=>api.sync(user,data.style,[...files],main)}
}
test('strict account-specific X and Y demand, pending suppression, no demand on priority alone',async t=>{
 const {X,Y,poll,requests,api,data}=fixture(t)
 const check=async expected=>{
  requests.length=0
  const out=await poll(true)
  assert.equal(out.status,200)
  assert.equal(requests[0].main,true)
  assert.equal(requests[0].demand_pools,undefined)
  assert.equal(requests.length,expected.length?2:1)
  if(expected.length){
   assert.deepEqual(requests[1].demand_pools,expected)
   assert(!('main' in requests[1]));assert(!('demand_main' in requests[1]))
  }
  assert.deepEqual(out.pilot,data.pilot)
  assert.deepEqual(out.add.map(a=>a.play_limit),[4,5,5])
 }
 X.remaining_plays=1;Y.remaining_plays=1;await check([])
 X.can_request=Y.can_request=true
 X.remaining_plays=100;Y.remaining_plays=20;await check([])
 X.remaining_plays=99;await check(['main']);await check([])
 Y.remaining_plays=19;await check(['emergency']);await check([])
 X.pending=3;Y.pending=2;await check([])
 X.pending=Y.pending=null;await check(['main','emergency'])
 assert(api.rolling('alpha',style,'main'));assert(api.rolling('alpha',style,'emergency'))
 assert(!api.rolling('beta',style));assert(!api.rolling('alpha','lofi'))
})
test('only assigned and retained rows, never pending, cross-style, crossed Y or retired',async t=>{
 const {poll,api,data,X,files,received,requests}=fixture(t)
 const accepts=(track,pool='main')=>api.accepts('alpha',{style,pool},track)
 X.head_batch=3
 const out=await poll()
 assert.deepEqual(out.add.map(a=>a.id),[old.id,current.id,y.id])
 assert(accepts(old));assert(accepts(current));assert(accepts(y,'emergency'))
 assert(!accepts({...old,style:'lofi'}));assert(!accepts(y));assert(!accepts({...y,pool:'main'}))
 assert(!accepts(row(4,'main',3)));assert(!accepts(row(5,'emergency',2),'emergency'))
 assert.equal(received[0][3],requests[0].device)
 assert.equal(received[0][2].offline_allowances[0].marker,'main-process-only')
 assert(!JSON.stringify(out).includes('main-process-only'))
 data.safe_delete=[old.id];data.retired=[old.id];await poll()
 assert(!files.has(old.id));assert(!accepts(old))
 data.safe_delete=data.retired=[]
 assert(!(await poll()).add.some(a=>a.id===old.id));assert(!accepts(old))
 data.revision=0;assert.equal((await poll()).status,409);assert(!accepts(old))
})
test('separate alpha, beta and gamma grants and unrelated styles, no stale account reuse',async t=>{
 const {api,poll,data,setUser,X,requests,files}=fixture(t)
 for(const user of ['alpha','beta','gamma']){
  setUser(user);X.remaining_plays=99;X.pending=false;X.can_request=user==='alpha'
  requests.length=0;await poll()
  assert.equal(requests.length,user==='alpha'?2:1)
  assert(api.accepts(user,{style,pool:'main'},old))
  assert(!api.accepts(user==='alpha'?'beta':'alpha',{style,pool:'main'},old))
 }
 data.style='lofi';data.safe_delete=[old.id];data.retired=[old.id];data.add=[{...old,style:'lofi'}]
 assert.deepEqual((await poll()).add,[])
 assert(files.has(old.id));assert(api.accepts('gamma',{style,pool:'main'},old))
})
test('lost response recovers pending from poll, no duplicate demand or cross-account replay',async t=>{
 const {api,poll,X,device,requests}=fixture(t)
 const original=device.request
 X.can_request=true;X.remaining_plays=99
 device.request=async(...args)=>{
  const r=await original(...args)
  if(JSON.parse(args[3]).demand_pools)throw Error('connection lost after acceptance')
  return r
 }
 assert.equal((await poll()).status,200)
 assert.equal((await poll()).pilot.pools.main.pending,true)
 assert.equal(requests.filter(q=>q.demand_pools).length,1)
 assert(api.accepts('alpha',{style,pool:'main'},old))
})
test('no arbitrary cache count ceiling, bounded inventory deltas and invalid crossed manifests fail closed',async t=>{
 const {files,poll,requests,data,X}=fixture(t)
 for(let i=1;i<=350;i++)files.add(id(i))
 for(let n=0;n<3;n++)assert.equal((await poll()).status,200)
 assert(requests.every(q=>q.have.length<=150))
 assert.equal(new Set(requests.flatMap(q=>q.have)).size,350)
 data.add.push({...old,pool:'emergency'})
 assert.equal((await poll()).status,503)
 data.add.pop();X.threshold=101
 assert.equal((await poll()).status,503)
})
test('Mac pilot subset, unassigned main and legacy-only fresh online dispatch across enrollment',async t=>{
 const {data,poll,api,requests,X,Y}=fixture(t)
 const pilot=data.pilot
 delete data.pilot
 data.batches.main=data.batch_policy.main.batch=19
 assert.equal((await poll()).status,200)
 data.pilot=pilot;delete pilot.pools.emergency
 X.assigned_batch=null;X.retained_batches=[]
 data.batches.main=0;delete data.batch_policy.main
 const initial=await poll()
 assert.equal(initial.status,200)
 assert(api.rolling('alpha',style,'main'));assert(!api.rolling('alpha',style,'emergency'))
 assert.deepEqual(initial.add.map(t=>t.id),[y.id])
 X.assigned_batch=2;X.retained_batches=[2]
 data.batches.main=2;data.batch_policy.main={batch:2,play_limit:5}
 assert.equal((await poll(true)).status,200)
 const legacy={...old,batch:19,session:'online'}
 const q={style,pool:'main',report_mode:'played60'}
 assert(api.accepts('alpha',q,legacy))
 assert(!api.accepts('alpha',{...q,track_id:legacy.id},legacy))
 assert(!api.accepts('alpha',{...q,cached:true},legacy))
 assert(!api.accepts('alpha',q,{...legacy,session:''}))
 data.retired=[legacy.id];await poll()
 assert(!api.accepts('alpha',q,legacy))
 delete pilot.pools.main
 pilot.pools.emergency=Y;Y.can_request=true;Y.remaining_plays=19
 assert.equal((await poll()).status,200)
 assert.deepEqual(requests.at(-1).demand_pools,['emergency'])
})
