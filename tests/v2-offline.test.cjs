'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {offline,unreachable}=require('../desktop/offline.cjs')
const {outbox}=require('../desktop/outbox.cjs')
const now=Math.floor(Date.now()/1000),style='winterlake',pool='main',id='a'.repeat(32)
const q={style,pool},t={...q,id,session:'synthetic-ticket-1',device:'install-01',title:'A',duration:12,
 batch:1,play_limit:5,sha256:'2'.repeat(64),expires_at:now+900,report_until:now+1800}
function setup(ctx){
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'amn-test-receipts-'))
 ctx.after(()=>fs.rmSync(home,{force:true,recursive:true}))
 const install=name=>fs.writeFileSync(path.join(home,'pool-device-v1'),name)
 install(t.device)
 const safe={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()}
 const cache={readVerified:async(x,h)=>x===id&&h===t.sha256?Buffer.from('verified'):null}
 function boot(refresh='one',hard){
  const box=outbox(home,safe);box.bind(refresh,false,hard)
  const api=offline({home,cache,device:{active:k=>k==='live'},outbox:box})
  const grant=(o={},m={})=>api.receive({offline_version:1,offline_allowances:[{...t,...o}],...m},style,t.device)
  return {...api,grant,box,use:()=>api.take('live',q)}
 }
 const first=boot('one',(now+3600)*1000)
 return {...first,boot,install,safe}
}
test('one durable reservation across concurrent selection, rotation, receipt expiry and restarts',async c=>{
 const x=setup(c);x.grant()
 x.receive({tombstones:[id],pilot:{resume:[],pools:{main:{assigned_batch:2,retained_batches:[1]}}}},style,t.device)
 const y=x.boot()
 assert.equal((await Promise.all([y.use(),y.use()])).filter(Boolean).length,1)
 const z=x.boot();z.grant()
 assert.equal(await z.use(),undefined)
})
test('authenticated withdrawal alone persists despite stale offers; no grant from transfer lease or copied file',async c=>{
 const x=setup(c)
 x.receive({leased_cache:[t],pilot:{resume:[t]}},style,t.device)
 assert.equal(await x.use(),undefined)
 x.grant();x.receive({withdrawn:[id]},style,t.device)
 const y=x.boot();y.grant()
 assert(y.denied(id));assert.equal(await y.use(),undefined)
})
test('wrong account/device/style/pool, expired or unverifiable bytes, missing session deadline and logout',async c=>{
 const x=setup(c)
 for(const o of [{sha256:'3'.repeat(64)},{expires_at:now-1},{report_until:now+4000},{device:'not-here'},{style:'lofi'}]){
  x.grant(o);assert.equal(await x.use(),undefined);x.box.saveOffline({offers:[],used:[],blocked:[],last:0})
 }
 x.grant()
 assert.equal(await x.take('',q),undefined)
 assert.equal(await x.take('live',{style,pool:'emergency'}),undefined)
 assert.equal(await x.boot('other').use(),undefined)
 x.install('new-device');assert.equal(await x.use(),undefined)
 x.install(t.device);x.box.forget()
 const y=x.boot();assert.equal(await y.use(),undefined)
 y.grant();assert.equal(await y.use(),undefined)
})
test('write failure cannot spend and keeps existing pending reports',async c=>{
 const x=setup(c);x.grant()
 const b={session:'older',played:true,listened_ms:7500}
 x.box.queue(b,Date.now()+200000)
 x.safe.isEncryptionAvailable=()=>false
 assert.equal(await x.use(),undefined)
 x.safe.isEncryptionAvailable=()=>true
 const y=x.boot();assert.equal(await y.use(),undefined)
 const sent=[]
 await y.box.recover(async body=>{sent.push(body);return 204},()=>true)
 assert.deepEqual(sent,[b])
})
test('lost acknowledgement replay uses same session through renewal, no second credit',async c=>{
 const x=setup(c);x.grant()
 const {session}=await x.use(),b={session,played:true,listened_ms:7300}
 x.box.queue(b,t.report_until*1000);x.box.queue(b,t.report_until*1000)
 const credits=new Set(),attempts=[]
 const send=async body=>{credits.add(body.session);attempts.push(body);return attempts.length===1?503:204}
 await x.box.recover(send,()=>true)
 x.box.bind('two',true,(now+3600)*1000)
 await x.boot('two').box.recover(send,()=>true)
 await x.boot('two').box.recover(send,()=>true)
 assert.deepEqual(attempts,[b,b]);assert.equal(credits.size,1)
 assert.equal(await x.boot('two').use(),undefined)
})
test('only transport unreachable, never HTTP status, certificate or invalid response',()=>{
 assert(unreachable({code:'ENETUNREACH'}))
 for(const e of [{status:404},{status:410},{status:503},{code:'CERT_HAS_EXPIRED'},Error('bad response')])assert(!unreachable(e))
})
