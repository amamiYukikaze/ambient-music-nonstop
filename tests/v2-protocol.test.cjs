'use strict'
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm')
const protocol=require('../desktop/protocol.cjs')
const id='a'.repeat(32),style='winterlake',pool='main'
test('gate sends protocol on all calls, never retries or trusts a supplied download URL',async()=>{
 let shown=0
 const seen=[]
 const send=protocol.transport(async(route,o)=>{
  seen.push([route,o.headers['X-AMN-Client-Protocol']])
  assert.equal(o.redirect,'error')
  return new Response(null,{status:route==='gate'?426:204})
 },()=>shown++)
 for(const item of ['session/login','session/refresh','invites/redeem','pools/manifest','next','audio','HEAD','report','discard','session/logout','gate','again'])await send(item,{redirect:'error',headers:{}})
 assert.equal(shown,1);assert.equal(seen.length,11);assert(seen.every(([,v])=>v==='3'))
})
test('stamped limit takes precedence over new defaults, no guessed policy',()=>{
 const m={version:3,batches:{main:1,emergency:0},play_policy:{version:1,play_limit:9},batch_policy:{main:{batch:1,play_limit:4}},add:[{id,batch:1,play_limit:4}]}
 assert(protocol.manifest(m));assert(protocol.dispatch({track:m.add[0],play_policy:m.play_policy}))
 for(const play_limit of [0,-1,'6',undefined,Infinity])assert(!protocol.manifest({...m,add:[{...m.add[0],play_limit}]}))
 assert(!protocol.manifest({...m,batches:{main:2,emergency:0}}))
 assert(!protocol.dispatch({track:{batch:1},play_policy:m.play_policy}))
})
test('no endpoint, credential or raw error crosses the login failure boundary',()=>{
 assert.equal(protocol.failure(Error('ERR_CERT_INVALID')),'tls')
 assert.equal(protocol.failure(Error('ERR_PROXY_CONNECTION_FAILED')),'proxy')
 assert.equal(protocol.failure(Error('ERR_NAME_NOT_RESOLVED')),'dns')
 assert.equal(protocol.failure({name:'TimeoutError'}),'timeout')
 assert.equal(protocol.failure(Error('arbitrary details')),'network')
})
async function room(manifest,recent,answer){
 const {budgets}=await import('../ui/cache-targets.js')
 const sent=[]
 const window={dispatchEvent(){},roomHost:{ids:async()=>Object.keys(recent),listener:async v=>v,poolSync:async()=>manifest,
  call:async(r,m,t,b)=>{const q=JSON.parse(b);sent.push(q);return {status:200,data:{report_mode:'played60',track:answer(q)}}}}}
 const ctx={budgets,window,styles:[{id:style}],ambience:[],URLSearchParams,Event,localStorage:{getItem:k=>k==='room-cache-info'?JSON.stringify(recent):null,setItem(){}},setTimeout(){},clearTimeout(){}}
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../ui/remote.js'),'utf8').replace(/^import .*;$/gm,''),ctx)
 const a=window.ambient;await a.login('test');a.switchPool(style)
 const {track}=await a.request('GET','/next?style='+style)
 return {sent,track}
}
const meta={id,style,pool,duration:5,batch:1,play_limit:4}
const base={status:200,version:3,main:true,add:[],retry:300,batches:{main:2,emergency:0}}
test('flat zero-cohort server asks for a fresh online dispatch, including empty pool',async()=>{
 for(const available of [true,false]){
  const {sent,track}=await room({...base,mixed:true,batches:{main:0,emergency:0}},{},()=>available?{...meta,pool:undefined,batch:0,session:'s'}:null)
  assert.equal(sent.length,1);assert(!('pool' in sent[0]));assert.equal(!!track,available)
 }
})
test('previous batch requires a live server lease and digest, retirement wins',async()=>{
 const l={id,pool,batch:1,audio_sha256:'c'.repeat(64),expires_at:Math.ceil(Date.now()/1000)+100}
 for(const kind of ['valid','expired','retired','missing']){
  const {sent,track}=await room({...base,retired:kind==='retired'?[id]:[],leases:kind==='missing'?[]:[kind==='expired'?{...l,expires_at:1}:l]},{[id]:meta},q=>q.cached?{...meta,session:'s'}:null)
  if(kind==='valid'){assert.equal(track.play_limit,4);assert.equal(sent[0].generation,1);assert.equal(sent[0].audio_sha256,l.audio_sha256)}
  else{assert(!track);assert(sent.every(x=>!x.cached&&!x.track_id))}
 }
})
test('mixed membership can dispatch a still-active earlier batch after a newer batch appears',async()=>{
 const {track}=await room({...base,mixed:true},{[id]:meta},()=>({...meta,session:'s'}))
 assert.equal(track.play_limit,4)
})

