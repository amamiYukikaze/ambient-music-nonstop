'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{EventEmitter}=require('node:events')
const {install,record,classify,classifyError}=require('../desktop/diagnostics.cjs')
const protocol=require('../desktop/protocol.cjs')
const fixture=t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'amn-diag-'))
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 return dir
}
function start(dir,sendRequest){
 const app=Object.assign(new EventEmitter(),{getPath:()=>dir,getVersion:()=>'2.0.5-private.1'})
 const win={webContents:new EventEmitter()}
 let call
 const ipc={handle:(k,fn)=>{assert.equal(k,'diagnostics');call=action=>fn(null,action)}}
 const state={filePath:path.join(dir,'diagnostics.json')}
 const electron=()=>({clipboard:{writeText:s=>state.clip=s},dialog:{showSaveDialog:async()=>state}})
 const {transport}=install({origin:'https://music.example.org',app,ipc,win,sendRequest,electron})
 return {call,app,win,state,transport}
}
test('probe follows real protocol wrapper with no listener, empty body and no credentials',async t=>{
 let n=0
 const send=protocol.transport(async(url,o)=>{
  n++
  assert.equal(url,'https://music.example.org/v2/session/login')
  assert.deepEqual(o.headers,{'Content-Type':'application/json','X-AMN-Client-Protocol':'3'})
  assert.equal(o.body,'{}')
  assert.equal(o.redirect,'error');assert.equal(o.credentials,'omit')
  return new Response('private response',{status:400,headers:{'x-request-id':'DO NOT COPY'}})
 },()=>assert.fail())
 const {call}=start(fixture(t),send)
 const r=await call('check')
 assert.equal(r.category,'connected');assert.equal(r.status,400)
 assert.equal(r.request_id,undefined)
 assert.equal((await call('check')).busy,true)
 assert.equal(n,1)
})
test('whitelist errors and IDs only, no paths, IP, headers, supplied text or bodies',async t=>{
 const id='01234567-89ab-cdef-0123-456789abcdef'
 assert.equal(record('x','x',200,1,id).request_id,id)
 const sample=record('not/a/path','http://x',null,Infinity,'12.0.0.1')
 assert.deepEqual(Object.keys(sample).sort(),['version','time','platform','category'].sort())
 const {call,transport,state}=start(fixture(t),async()=>new Response('private account',{status:401,headers:{'x-request-id':'test.local','set-cookie':'private'}}))
 const r=await transport('https://test.local/session/login',{body:'password'})
 assert.equal(await r.text(),'private account')
 assert.equal((await call('status')).last.category,'access')
 assert.equal(await call({action:'copy',text:'private'}),null)
 assert.equal(await call('private'),null)
 assert.equal((await call('copy')).ok,true)
 assert.doesNotMatch(state.clip,/account|test\.local|cookie|password/)
})
test('bounded session report, explicit save only, no overwrite or arbitrary file extension',async t=>{
 const dir=fixture(t)
 const {call,state}=start(dir)
 for(let i=0;i<40;i++)await call(i%2?'empty':'cache')
 assert.equal((await call('status')).count,20)
 assert.equal(fs.existsSync(state.filePath),false)
 assert.equal((await call('export')).ok,true)
 assert.equal(JSON.parse(fs.readFileSync(state.filePath)).length,20)
 assert.equal((await call('export')).ok,false)
 state.filePath=path.join(dir,'foo.other')
 assert.equal((await call('export')).ok,false)
 assert.equal(fs.existsSync(state.filePath),false)
 state.canceled=true
 assert.equal((await call('export')).cancelled,true)
})
test('crash marker persists after renderer failure and clears on subsequent normal shutdown',async t=>{
 const dir=fixture(t),first=start(dir)
 assert.equal((await first.call('status')).recover,false)
 first.win.webContents.emit('render-process-gone',{}, {reason:'crashed'})
 first.app.emit('will-quit')
 const second=start(dir)
 assert.equal((await second.call('status')).recover,true)
 assert.equal((await second.call('status')).last.category,'crash')
 second.app.emit('will-quit')
 const third=start(dir)
 assert.equal((await third.call('status')).recover,false)
 third.app.emit('will-quit')
 assert.deepEqual(fs.readdirSync(dir),[])
})
test('storage failure preserves existing data and allows diagnostics',async t=>{
 const dir=fixture(t),file=path.join(dir,'amn-running-v1')
 fs.writeFileSync(file,'owner')
 const {app,call}=start(dir)
 assert.equal((await call('status')).storageError,true)
 app.emit('will-quit')
 assert.equal(fs.readFileSync(file,'utf8'),'owner')
})
test('distinguish connectivity and login failures',()=>{
 for(const [code,kind] of [['ENOSPC','disk'],['ENETDOWN','offline'],['ETIMEDOUT','timeout'],['ENOTFOUND','dns'],['ERR_CERT_INVALID','tls']])
  assert.equal(classifyError({code}),kind)
 assert.equal(classify(401,true),'access')
 assert.equal(classify(401,false),'expired')
 assert.equal(classify(429),'retry')
 assert.equal(classify(426),'upgrade')
 assert.equal(classify(503),'service')
})

test('generic playback notices preserve a recent precise transport diagnosis',async t=>{
 const {transport,call}=start(fixture(t),async()=>{throw Object.assign(Error('private endpoint'),{code:'ENOTFOUND'})})
 await assert.rejects(transport('https://example.invalid',{}))
 await call('offline')
 assert.equal((await call('status')).last.category,'dns')
})
test('player wait categories clear when a voice starts or the listener pauses',async()=>{
 const source=fs.readFileSync(path.resolve(__dirname,'../ui/diagnostics.js'))
 const api=await import('data:text/javascript;base64,'+source.toString('base64'))
 for(const [code,id] of [['empty','P01'],['offline','N05'],['cache','D02'],['retry','P02']]){
  api.report(code)
  assert.match(api.waitMessage(),new RegExp('AMN-'+id))
  api.started({playing:true,current:{}})
  assert.equal(api.waitMessage(),undefined)
 }
 api.report('offline')
 api.started({playing:false,current:null})
 assert.equal(api.waitMessage(),undefined)
})
