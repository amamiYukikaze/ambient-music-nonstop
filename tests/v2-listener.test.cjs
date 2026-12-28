const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{randomUUID}=require('node:crypto')
const {listener}=require('../desktop/listener.cjs')
function lab(t){
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'amn-listener-test-'))
 t.after(()=>fs.rmSync(home,{recursive:true,force:true}))
 let persisted,access,refresh
 const calls=[],responses=[]
 const vault={isEncryptionAvailable:()=>true,getSelectedStorageBackend:()=>'gnome_libsecret',
  encryptString:s=>{persisted=s;return Buffer.from(s)},decryptString:b=>b.toString()}
 const post=async(url,o)=>{
  assert(url.startsWith('https://music.example.org/v2/session/'))
  assert.equal(o.redirect,'error');assert.equal(o.credentials,'omit')
  assert.deepEqual(o.headers,{'Content-Type':'application/json'})
  const action=url.split('/').pop(),body=JSON.parse(o.body)
  calls.push(action)
  if(action==='login')assert.deepEqual(Object.keys(body).sort(),['name','password'])
  else assert(body.refresh_token===refresh&&Object.keys(body).length===1)
  if(responses.length)return responses.shift()()
  if(action==='logout')return new Response(null,{status:204})
  access=randomUUID();refresh=randomUUID()
  const now=Math.floor(Date.now()/1000)
  return Response.json({token:access,refresh_token:refresh,expires_at:now+900,refresh_expires_at:now+2592000})
 }
 const net={fetch:async(url,o)=>{
  assert.equal(new URL(url).origin,'https://music.example.org')
  assert(url.startsWith('https://music.example.org/v2/'))
  assert.equal(o.redirect,'error')
  assert(o.headers.Authorization==='Bearer '+access)
  return new Response(null,{status:200})
 }}
 return {open:()=>listener(home,vault,net,post,"https://music.example.org"),net,vault,calls,responses,saved:()=>persisted===refresh,files:()=>fs.readdirSync(home)}
}
test('restore uses one refresh across concurrent calls and only stores the rotated refresh secret',async t=>{
 const f=lab(t),a=f.open()
 assert.equal((await a.signIn('user',randomUUID())).status,200);assert(f.saved())
 const b=f.open(),id=b.restore()
 assert(id)
 await Promise.all([b.request(id,'next','POST'),b.request(id,'audio/'+'a'.repeat(32),'HEAD')])
 assert(f.saved());await b.logout()
 assert.deepEqual(f.calls,['login','refresh','logout']);assert.equal(f.files().length,0)
})
test('lost rotation response never reuses a previously submitted secret',async t=>{
 const f=lab(t);await f.open().signIn('user',randomUUID())
 const b=f.open(),id=b.restore()
 f.responses.push(()=>{throw Error('connection lost')})
 assert.equal((await b.request(id,'next','POST')).status,401)
 assert.equal(f.open().restore(),'');assert.deepEqual(f.calls,['login','refresh'])
})
test('offline and explicit rate limit preserve grant, revoked HEAD retries only once',async t=>{
 const f=lab(t);await f.open().signIn('user',randomUUID())
 const b=f.open(),id=b.restore(),route='audio/'+'b'.repeat(32)
 f.net.isOnline=()=>false
 assert.equal((await b.request(id,route,'HEAD')).status,503)
 f.net.isOnline=()=>true
 f.responses.push(()=>new Response(null,{status:429,headers:{'Retry-After':'120'}}))
 for(let i=0;i<2;i++)assert.equal((await b.request(id,route,'HEAD')).status,429)
 assert.deepEqual(f.calls,['login','refresh'])
 const c=f.open(),h=c.restore()
 assert.equal((await c.request(h,route,'HEAD')).status,200)
 f.net.fetch=async()=>new Response(null,{status:401})
 f.responses.push(()=>new Response(null,{status:401}))
 assert.equal((await c.request(h,route,'HEAD')).status,401)
 assert(!f.open().restore());assert.deepEqual(f.calls,['login','refresh','refresh','refresh'])
})
test('no safe vault means memory only; no anonymous or legacy fallback',async t=>{
 const f=lab(t);f.vault.isEncryptionAvailable=()=>false
 const d=f.open(),g=await d.signIn('user',randomUUID())
 assert(g.id);assert.equal(f.files().length,0);assert(!f.open().restore())
 assert.equal((await d.request('', 'next','POST')).status,401)
 await assert.rejects(d.request(g.id,'device/claim','POST'))
})

test('only fixed HTTPS routes are allowed, with certificate verification enabled',async t=>{
 const f=lab(t),d=f.open()
 const {id}=await d.signIn('user',randomUUID())
 for(const route of ['https://example.org/v2/next','//example.org','next?redirect=1','../next','session/login']){
  await assert.rejects(d.request(id,route,'POST'))
 }
 const before=process.env.NODE_TLS_REJECT_UNAUTHORIZED
 try{
  process.env.NODE_TLS_REJECT_UNAUTHORIZED='0'
  await assert.rejects(d.request(id,'next','POST'),/TLS verification required/)
 }finally{
  if(before===undefined)delete process.env.NODE_TLS_REJECT_UNAUTHORIZED
  else process.env.NODE_TLS_REJECT_UNAUTHORIZED=before
 }
})

test('invite is case-sensitive, requires selected service and not saved or replayed',async t=>{
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'amn-invite-'))
 t.after(()=>fs.rmSync(home,{recursive:true,force:true}))
 const password=randomUUID(),code='Az'+randomUUID().replaceAll('-','').slice(0,14)
 const replies=[400,403,409,503,201,429],seen=[]
 const post=async(url,o)=>{
  seen.push(url)
  const body=JSON.parse(o.body)
  assert(body.code===code&&body.username==='friend'&&body.password===password)
  assert.deepEqual(Object.keys(body).sort(),['code','password','username'])
  assert.deepEqual(o.headers,{'Content-Type':'application/json'})
  assert.equal(o.method,'POST');assert.equal(o.redirect,'error')
  assert.equal(o.credentials,'omit');assert.equal(o.cache,'no-store')
  const status=replies.shift()
  if(status===503)throw Error('offline')
  if(status===201)return Response.json({ok:true},{status})
  return new Response(null,{status})
 }
 const a=listener(home,{}, {},post,'https://music.example.org')
 const b=listener(home,{}, {},post,'')
 for(const c of [code+'0',code.slice(1),code.slice(1)+'!',null,42])
  assert.equal((await a.redeem(c,'friend',password)).status,400)
 assert.equal((await b.redeem(code,'friend',password)).status,400)
 assert.equal(seen.length,0)
 for(const pw of ['short',' '.repeat(12),'a'.repeat(129)])assert.equal((await a.redeem(code,'friend',pw)).status,400)
 for(const name of ['!','a'.repeat(41),'a b'])assert.equal((await a.redeem(code,name,password)).status,400)
 for(const status of [400,403,409,503,201,429,429]){
  const result=await a.redeem(code,' ｆriend ',password)
  assert.deepEqual(result,{status})
 }
 assert.deepEqual(seen,Array(6).fill('https://music.example.org/v2/invites/redeem'))
 assert.deepEqual(fs.readdirSync(home),[])
})

for(const reason of ['net::ERR_CONNECTION_RESET','net::ERR_CONNECTION_CLOSED','EOF','timeout','503']){
 test('credential-free preflight preserves login on '+reason,async t=>{
  const f=lab(t);await f.open().signIn('fixture',randomUUID())
  let checks=0
  f.net.probe=async(url,o)=>{
   checks++
   assert.equal(url,'https://music.example.org/v2/session/refresh')
   assert.equal(o.method,'HEAD');assert.equal(o.credentials,'omit')
   assert.equal(o.redirect,'error');assert(!o.body&&!o.headers)
   if(reason==='503')return new Response(null,{status:503})
   throw Error(reason)
  }
  const d=f.open(),id=d.restore()
  for(const r of await Promise.all(Array.from({length:6},()=>d.request(id,'next','POST'))))assert.equal(r.status,503)
  assert.equal((await d.request(id,'next','POST')).status,503)
  assert.equal(checks,1);assert.deepEqual(f.calls,['login'])
  f.net.probe=async()=>new Response(null,{status:404})
  const b=f.open()
  assert.equal((await b.request(b.restore(),'next','POST')).status,200)
  assert.deepEqual(f.calls,['login','refresh'])
 })
}
test('after preflight a lost rotation still cannot replay',async t=>{
 const f=lab(t);await f.open().signIn('fixture',randomUUID())
 f.net.probe=async()=>new Response(null,{status:405})
 f.responses.push(()=>{throw Error('net::ERR_CONNECTION_RESET')})
 const d=f.open()
 assert.equal((await d.request(d.restore(),'next','POST')).status,401)
 assert.equal(f.open().restore(),'')
 assert.deepEqual(f.calls,['login','refresh'])
})
test('logout during preflight prevents subsequent refresh',async t=>{
 const f=lab(t);await f.open().signIn('fixture',randomUUID())
 let finish;f.net.probe=()=>new Promise(r=>finish=r)
 const d=f.open(),p=d.request(d.restore(),'next','POST'),logout=d.logout()
 finish(new Response(null,{status:404}))
 await logout;assert.equal((await p).status,401)
 assert.deepEqual(f.calls,['login','logout']);assert.equal(f.open().restore(),'')
})
test('logout racing rotation revokes only the new grant',async t=>{
 const f=lab(t);await f.open().signIn('fixture',randomUUID())
 f.net.probe=async()=>new Response(null,{status:405})
 const d=f.open(),p=d.request(d.restore(),'next','POST')
 await Promise.resolve()
 await d.logout();assert.equal((await p).status,401)
 assert.deepEqual(f.calls,['login','refresh','logout'])
 assert.equal(f.open().restore(),'')
})
