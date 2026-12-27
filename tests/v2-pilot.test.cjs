const test=require('node:test'),assert=require('node:assert/strict')
const {choose,record}=require('../desktop/rotation.cjs')
const {create}=require('../desktop/pilot.cjs')
const {outbox}=require('../desktop/outbox.cjs')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
test('shuffle favors unseen, avoids previous when alternatives exist, allows singleton and fair slot',()=>{
 const a={id:1},b={id:2},c={id:3},s={at:new Map(),count:0}
 record(s,1,0);record(s,2,100)
 assert.equal(choose([a,b,c],s,null,100,()=>.5),c)
 assert.equal(choose([a,b],s,null,100),a)
 assert.equal(choose([b],s,2,100),b)
 record(s,3,110);record(s,2,120)
 assert.equal(choose([a,b,c],s,null,125,()=>.95),a)
})
test('one encrypted pending event survives restart and rotation, no cross-account replay',async t=>{
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'pilot-'))
 t.after(()=>fs.rmSync(home,{recursive:true,force:true}))
 const codec={isEncryptionAvailable:()=>true,encryptString:x=>Buffer.from(Buffer.from(x).toString('base64')),decryptString:x=>Buffer.from(x.toString(),'base64').toString()}
 const open=()=>outbox(home,codec)
 const a=open(),body={session:'example-ticket',played:true,listened_ms:3000}
 a.bind('A');assert(a.queue(body,Date.now()+10000));assert(a.queue(body,Date.now()+10000));a.bind('B',true)
 const rows=[],send=async b=>{rows.push(b);return 204}
 const other=open();other.bind('C');await other.recover(send,()=>true);assert(!rows.length)
 const b=open();b.bind('B');await b.recover(async()=>503,()=>true);await b.recover(send,()=>true)
 const c=open();c.bind('B');await c.recover(send,()=>true)
 assert.deepEqual(rows,[body])
})
test('60% requires a real start and same session retries serialize',async()=>{
 let sends=0
 const device={active:x=>x==='a',request:async()=>{sends++;return {status:204}}}
 const pilot=create({device}),t={id:'a'.repeat(32),session:'s',style:'winterlake',pool:'main',duration:.1}
 pilot.register('a',t)
 const post=()=>pilot.report('a',{session:'s',played:true,listened_ms:60})
 assert.equal((await post()).status,400)
 assert(!pilot.started('b','s'));assert(pilot.started('a','s'))
 assert.equal((await pilot.report('a',{session:'s',played:true,listened_ms:59})).status,400)
 await new Promise(r=>setTimeout(r,80))
 await Promise.all([post(),post()]);await post();assert.equal(sends,1)
})

