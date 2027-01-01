'use strict'
const fs=require('node:fs'),path=require('node:path'),{randomUUID}=require('node:crypto')
const {validate}=require('./service.cjs')
// The v2 segment is part of the API route. Never accept a renderer-selected origin.
function endpoint(origin,route){
 if(process.env.NODE_TLS_REJECT_UNAUTHORIZED==='0')throw Error('TLS verification required')
 return origin+'/v2/'+route
}
const valid=x=>typeof x==='string'&&/^[A-Za-z0-9._~-]{16,512}$/.test(x)
function waitUntil(r){
 const value=r.headers.get('Retry-After')
 const seconds=Number(value)
 return Date.now()+Math.max(1000,seconds>0?seconds*1000:(Date.parse(value)-Date.now()||60000))
}
function listener(home,storage,net,post=(url,o)=>globalThis.fetch(url,o),selected,outbox){
 if(!selected){
  const unavailable=async()=>({status:400})
  return {request:unavailable,active:()=>false,signIn:unavailable,redeem:unavailable,restore:()=>'',logout:async()=>''}
 }
 const origin=validate(selected)
 const file=path.join(home,'amn-refresh-v2.bin')
 let current,loggingIn=false,loginAfter=0,loaded=false
 function available(){
  return storage.isEncryptionAvailable()&&(process.platform!=='linux'||!['basic_text','unknown',undefined].includes(storage.getSelectedStorageBackend?.()))
 }
 function forget(){
  try{fs.unlinkSync(file)}catch(e){if(e.code!=='ENOENT')throw Error('无法清除本机授权')}
 }
 function clear(s){
  if(current!==s)return
  current=null;forget();outbox?.forget()
 }
 function persist(s){
  if(current!==s)return
  const tmp=file+'.'+randomUUID()
  try{
   if(!available())return
   fs.writeFileSync(tmp,storage.encryptString(s.refresh),{flag:'wx',mode:0o600,flush:true})
   fs.renameSync(tmp,file)
  }catch{try{fs.unlinkSync(tmp)}catch{}}
 }
 function restore(){
  if(!loaded){
   loaded=true
   try{
    const stat=fs.lstatSync(file)
    if(stat.isFile()&&stat.nlink===1&&stat.size<=16384&&available()){
     const refresh=storage.decryptString(fs.readFileSync(file))
     if(valid(refresh)){current={refresh,id:randomUUID(),expires:0};outbox?.bind(refresh)}
    }
   }catch{}
  }
  return current?.id||''
 }
 const active=id=>!!current&&current.id===id
 async function exchange(action,data){
  const response=await post(endpoint(origin,'session/'+action),{method:'POST',headers:{'Content-Type':'application/json'},
   body:JSON.stringify(data),redirect:'error',cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(10000)})
  if(response.status===429)return {status:429,until:waitUntil(response)}
  if(response.status!==200||action==='logout')return {status:response.status}
  if(!response.headers.get('content-type')?.startsWith('application/json'))throw Error('invalid session response')
  const v=await response.json()
  if(!valid(v.token)||!valid(v.refresh_token)||v.token===v.refresh_token||
    !Number.isSafeInteger(v.expires_at)||!Number.isSafeInteger(v.refresh_expires_at)||
    v.expires_at*1000<=Date.now()||v.refresh_expires_at*1000<=Date.now())throw Error('invalid session response')
  return {status:200,token:v.token,refresh:v.refresh_token,expires:v.expires_at*1000,hard:v.refresh_expires_at*1000}
 }
 async function redeem(code,name,password){
  const username=typeof name==='string'?name.normalize('NFKC').trim():''
  if(typeof code!=='string'||!/^[A-Za-z0-9]{16}$/.test(code)||
    !/^[\p{L}\p{N}_-]{1,40}$/u.test(username)||
    typeof password!=='string'||!password.trim()||[...password].length<12||[...password].length>128)return {status:400}
  if(loggingIn||restore())return {status:429}
  if(Date.now()<loginAfter)return {status:429}
  loggingIn=true
  try{
   // Never retry a single-use exchange automatically or relay its response text.
   const r=await post(endpoint(origin,'invites/redeem'),{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({code,username,password}),redirect:'error',cache:'no-store',
    credentials:'omit',signal:AbortSignal.timeout(10000)})
   if(r.status===429)loginAfter=waitUntil(r)
   if(r.status===201){
    if(!r.headers.get('content-type')?.startsWith('application/json')||(await r.json())?.ok!==true)return {status:503}
    return {status:201}
   }
   return {status:[400,403,409,426,429].includes(r.status)?r.status:503}
  }catch{return {status:503}}finally{loggingIn=false}
 }
 async function signIn(name,password){
  if(typeof name!=='string'||!name.trim()||name.length>128||typeof password!=='string'||!password||password.length>1024)return {status:400}
  if(loggingIn||restore())return {status:409}
  if(Date.now()<loginAfter)return {status:429}
  loggingIn=true
  try{
   const g=await exchange('login',{name:name.trim(),password})
   if(g.status===429)loginAfter=g.until
   if(g.status!==200)return {status:g.status}
   forget()
   current={...g,id:randomUUID()};persist(current);outbox?.bind(current.refresh,false,current.hard,[origin,name.normalize('NFKC').trim().toLowerCase()])
   return {status:200,id:current.id}
  }catch(e){return {status:503,reason:require('./protocol.cjs').failure(e)}}finally{loggingIn=false}
 }
 async function renew(s){
  if(s.refreshing)return s.refreshing
  if(s.hard&&s.hard<=Date.now()){clear(s);return 401}
  if(s.retryAt>Date.now()||net.isOnline?.()===false)return 503
  s.submitted=false
  s.refreshing=(async()=>{
   // Neither fetch backend reliably identifies whether a reset preceded a write.
   // Check the same origin without submitting the grant. A rejected HEAD
   // (e.g. 404/405 for a POST-only route) still confirms HTTPS reachability.
   if(net.probe){
    try{
     const check=await net.probe(endpoint(origin,'session/refresh'),{
      method:'HEAD',credentials:'omit',cache:'no-store',redirect:'error',
      signal:AbortSignal.timeout(6000)})
     if(check.status===426)return 426
     if(check.status===429){s.blockedUntil=waitUntil(check);return 429}
     if(check.status===408||check.status>=500&&check.status!==501)throw Error('Service unavailable')
    }catch{
     s.retryAt=Date.now()+5000
     return 503
    }
    if(current!==s)return 401
    if(s.hard&&s.hard<=Date.now()){clear(s);return 401}
   }
   // Remove the single-use grant before transmission. Never replay it after a crash or a lost response.
   forget()
   s.submitted=true
   let g
   try{g=await exchange('refresh',{refresh_token:s.refresh})}
   catch(e){
    // A connection failure before TLS establishment cannot consume the grant.
    // Do not reuse a secret if a response may have been lost after transmission.
    if(require('./offline.cjs').unreachable(e)){
     persist(s);return 503
    }
    clear(s);return 401
   }
   if(current!==s){
    if(g.status===200&&g.refresh!==s.refresh)s.revoke=g.refresh
    return 401
   }
   if(g.status===426){persist(s);return 426}
   if(g.status===200&&g.refresh!==s.refresh){
    Object.assign(s,g);persist(s);outbox?.bind(s.refresh,true,s.hard)
    return 200
   }
   if(g.status===429||g.status===404){
    if(g.status===429)s.blockedUntil=g.until
    persist(s);return g.status
   }
   clear(s);return 401
  })()
  try{return await s.refreshing}finally{s.refreshing=null}
 }
 async function logout(){
  const s=current
  if(!s)return ''
  clear(s)
  const flight=s.refreshing
  if(flight)await flight.catch(()=>{})
  const revoke=flight&&s.submitted?s.revoke:s.refresh
  if(revoke)try{await exchange('logout',{refresh_token:revoke})}catch{}
  return ''
 }
 async function request(id,route,method,body,range={}){
  const resuming=typeof route==='string'&&/^pilot\/download\/[a-f0-9]{32}\/[a-f0-9]{32}$/.test(route)
  if(Object.keys(range).length&&(!resuming||method!=='GET'||Object.keys(range).length!==2||
    !/^bytes=[1-9]\d{0,8}-$/.test(range.Range)||!/^"[a-f0-9]{64}"$/.test(range['If-Range'])))throw Error('Invalid byte range')
  const audio=resuming||typeof route==='string'&&/^audio\/[a-f0-9]{32}$/.test(route)
  if(typeof route!=='string'||!(audio&&['GET','HEAD'].includes(method)||method==='POST'&&
   (route==='pools/manifest'||route==='next'||route==='report'||/^tracks\/[a-f0-9]{32}\/discard$/.test(route))))throw Error('Invalid route')
  if(body!==undefined&&(audio||typeof body!=='string'||Buffer.byteLength(body)>8192))throw Error('Invalid request')
  const deny=status=>({status,ok:false,...(status===503?{unreachable:true}:{})})
  if(!active(id))return deny(401)
  const s=current
  if(s.blockedUntil>Date.now())return deny(429)
  const due=s.refreshing||!s.token||s.expires<=Date.now()+60000||s.hard<=Date.now()
  if(due){
   const status=await renew(s)
   if(current!==s||status!==200)return deny(current===s?status:401)
  }
  const send=token=>net.fetch(endpoint(origin,route),{method,body,headers:{...range,...(route==='pools/manifest'?{'X-AMN-Offline':'1'}:{}),Authorization:'Bearer '+token,...(route==='next'?{'X-AMN-Report':'played60'}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},
   redirect:'error',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(audio?60000:8000)})
  const used=s.token
  let r=await send(used)
  if(current===s&&r.status===401&&!due){
   const status=used===s.token?await renew(s):200
   if(current!==s||status!==200)return deny(current===s?status:401)
   r=await send(s.token)
  }
  if(current!==s)return deny(401)
  if(r.status===429)s.blockedUntil=waitUntil(r)
  if(r.status===401)clear(s)
  return r
 }
 return {request,active,signIn,redeem,restore,logout}
}
module.exports={listener}
