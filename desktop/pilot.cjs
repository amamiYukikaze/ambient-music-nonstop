'use strict'
const {choose,record}=require('./rotation.cjs')
const lane=t=>t.style+':'+t.pool
const valid=id=>typeof id==='string'&&/^[0-9a-f]{32}$/.test(id)
function create({home,device,cache,outbox,safe}){
 const held=new Map(),tracks=new Map(),tickets=new Map(),history=new Map(),sending=new Map()
 const offline=require('./offline.cjs').offline({home,device,cache,outbox})
 function reset(token){
  if(owner!==token){owner=token;nextRecovery=0;held.clear();tracks.clear();tickets.clear();history.clear()}
 }
 let owner,nextRecovery=0
 function resume(token){
  if(Date.now()<nextRecovery)return
  nextRecovery=Date.now()+30000
  outbox?.recover(async body=>{
   const running=sending.get(body.session)
   if(running)return (await running).status
   const item=tickets.get(body.session)
   if(item?.done)return 204
   const send=device.request(token,'report','POST',JSON.stringify(body)).then(r=>({status:r.status,retryAfter:r.headers?.get('retry-after')})).finally(()=>sending.delete(body.session))
   sending.set(body.session,send)
   const r=await send
   if(item&&r.status===204)item.done=true
   return r.status
  },()=>device.active(token))
 }
 function stats(key){
  if(!history.has(key))history.set(key,{count:0,at:new Map()})
  return history.get(key)
 }
 function receive(token,style,m,installation){
  if(!device.active(token))return
  reset(token)
  offline.receive(m,style,installation)
  resume(token)
  for(const id of [...m.retired||[],...m.safe_delete||[],...m.tombstones||[]])tracks.delete(id)
  for(const pool of ['main','emergency']){
   const key=style+':'+pool,x=m.pilot?.pools?.[pool]
   if(!x){held.delete(key);continue}
   held.set(key,new Set([...x.retained_batches,x.assigned_batch].filter(n=>n>0)))
  }
  for(const t of m.add)if(valid(t.id)&&t.style===style&&held.get(lane(t))?.has(t.batch))tracks.set(t.id,t)
 }
 function register(token,t,permit){
  if(!device.active(token)||!valid(t.id)||!t.session)return
  reset(token)
  tickets.set(t.session,{t,token,permit,expires:permit?.report??Date.now()+3600000})
  if(tickets.size>100)tickets.delete(tickets.keys().next().value)
 }
 function started(token,ticket){
  const item=tickets.get(ticket)
  if(!item||item.token!==token||item.start!==undefined||!device.active(token))return false
  if(offline.denied(item.t.id)||item.permit&&!offline.allowed(item.permit))return false
  item.start=performance.now()
  record(stats(lane(item.t)),item.t.id,Date.now())
  return true
 }
 async function next(token,q,fetchApi){
  const key=lane(q),batches=held.get(key)
  const hints=q.candidates;delete q.candidates
  if(owner===token&&batches&&Array.isArray(hints)){
   for(const h of hints)if(valid(h?.id)&&batches.has(h.batch)&&!tracks.has(h.id))
    tracks.set(h.id,{id:h.id,style:q.style,pool:q.pool,batch:h.batch})
  }
  if(owner===token&&batches&&!q.track_id){
   const choices=[...tracks.values()].filter(t=>!offline.denied(t.id)&&lane(t)===key&&batches.has(t.batch)&&t.id!==q.exclude)
   const verified=new Set(Array.isArray(hints)?hints.map(t=>t.id):[])
   const local=choices.filter(t=>verified.has(t.id))
   const options=local.length?local:choices
   const pick=choose(options,stats(key),q.exclude)
   if(pick&&device.active(token)){
    const r=await device.request(token,'next','POST',JSON.stringify({...q,track_id:pick.id}))
    if(!r.ok||(await r.clone().json()).track)return r
    // A second device may already hold the suggested ID. Let the server
    // choose another authorized member, including any cached legacy member.
    tracks.delete(pick.id)
   }
  }
  return fetchApi()
 }

 async function report(token,body){
  const item=tickets.get(body.session)
  if(!item||item.token!==token||!device.active(token)||item.start===undefined||
   body.played!==true||!Number.isSafeInteger(body.listened_ms)||body.listened_ms<Math.ceil(item.t.duration*600))return {status:400}
  if(item.done)return {status:204}
  if(sending.has(body.session))return sending.get(body.session)
  const send=(async()=>{
   if(body.listened_ms>Math.ceil(item.t.duration*1000)||body.listened_ms>performance.now()-item.start+250)return {status:400}
   const event={session:body.session,played:true,listened_ms:body.listened_ms}
   if(item.permit&&Date.now()>=item.expires)return {status:410}
   if(!outbox?.queue(event,item.expires)&&item.permit)return {status:503}
   const r=await device.request(token,'report','POST',JSON.stringify(event))
   if([204,400,403,404,409,410].includes(r.status))outbox?.ack(body.session)
   if(r.status===204)item.done=true
   return {status:r.status,retryAfter:r.headers?.get('retry-after')}
  })().finally(()=>sending.delete(body.session))
  sending.set(body.session,send)
  return send
 }
 function playable(token,ticket){
  const item=tickets.get(ticket)
  return !!item&&item.token===token&&device.active(token)&&!offline.denied(item.t.id)&&(!item.permit||offline.allowed(item.permit))
 }
 return {receive,next,register,report,started,offline,playable}
}
module.exports={create}
