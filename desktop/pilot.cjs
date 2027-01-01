'use strict'
const {choose,record}=require('./rotation.cjs')
const lane=t=>t.style+':'+t.pool
const valid=id=>typeof id==='string'&&/^[0-9a-f]{32}$/.test(id)
function create({home,device,cache,outbox,safe}){
 const held=new Map(),tracks=new Map(),tickets=new Map(),history=new Map(),sending=new Map()
 const hearts=home&&outbox?.heartOwner?require('./hearts.cjs').hearts(home,outbox.heartOwner):null
 function like(token,id,value,discard=false){
  if(!hearts||!device.active(token)||(!discard&&offline.denied(id)))return {status:403}
  const item=[...tickets.values()].reverse().find(x=>x.t.id===id&&x.token===token&&x.start!==undefined)
  if(!item)return {status:409}
  try{
   const data=hearts.set(item.t,value,discard)
   if(!data)return {status:409}
   if(value&&item.done&&!item.local&&item.sha)hearts.remember(item.t,item.sha)
   for(const x of tickets.values())if(x.t.id===id&&x.token===token)x.t.liked=value
   return {status:200,data}
  }catch{return {status:503}}
 }
 function delivered(token,session,data){
  const item=tickets.get(session)
  if(item&&item.token===token&&!item.permit&&device.active(token)&&hearts)
   item.sha=require('node:crypto').createHash('sha256').update(data).digest('hex')
 }
 function credited(item){
  item.done=true
  if(item.sha&&device.active(item.token))try{hearts.remember(item.t,item.sha)}catch{}
 }
 // Check the exact existing lane before requesting a fresh cache authorization.
 // Never reserve /next for a local replay or infer permission from a 404.
 async function replay(token,q,id,accept){
  if(!hearts||!accept||!valid(id)||q.exclude===id||!device.active(token)||offline.denied(id))return
  let t
  try{t=hearts.previous(id)}catch{return}
  if(!t||t.style!==q.style||t.pool!==q.pool||!accept(t))return
  if(!await cache.readVerified(id,t.sha)||!device.active(token))return
  const check=await device.request(token,'audio/'+id,'HEAD')
  if(!check.ok)return [403,404,410].includes(check.status)?undefined:check
  if(check.status!==200)return
  if(!device.active(token)||offline.denied(id)||!accept(t)||!hearts.candidate(t))return
  const {sha,...track}=t
  track.session='local-'+require('node:crypto').randomUUID()
  return {localReplay:true,track,sha}
 }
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
   if(item&&r.status===204)credited(item)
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
 function register(token,t,permit,extra=false,recheck){
  if(!device.active(token)||!valid(t.id)||!t.session)return
  reset(token)
  if(hearts){
   delete t.liked
   try{t.liked=hearts.liked(t)}catch{}
  }
  tickets.set(t.session,{t,token,permit,extra,recheck,expires:permit?.report??Date.now()+3600000})
  if(tickets.size>100)tickets.delete(tickets.keys().next().value)
 }
 function started(token,ticket){
  const item=tickets.get(ticket)
  if(!item||item.token!==token||item.start!==undefined||!device.active(token))return false
  if(offline.denied(item.t.id)||item.permit&&!offline.allowed(item.permit))return false
  if(item.extra&&!playable(token,ticket))return false
  item.start=performance.now()
  record(stats(lane(item.t)),item.t.id,Date.now())
  return true
 }
 async function next(token,q,fetchApi,accept){
  if(q.track_id){
   const bonus=await replay(token,q,q.track_id,accept)
   if(bonus)return bonus
  }
  const key=lane(q),batches=held.get(key)
  const hints=q.candidates;delete q.candidates
  if(!batches&&!q.track_id&&accept&&Array.isArray(hints)){
   const pick=choose(hints.filter(t=>valid(t?.id)&&t.id!==q.exclude),stats(key),q.exclude)
   if(pick){
    const bonus=await replay(token,q,pick.id,accept)
    if(bonus)return bonus
   }
  }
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
    const bonus=await replay(token,q,pick.id,accept)
    if(bonus)return bonus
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
  if(item.done)return item.local?{status:200,data:{local:true}}:{status:204}
  if(sending.has(body.session))return sending.get(body.session)
  const send=(async()=>{
   if(body.listened_ms>Math.ceil(item.t.duration*1000)||body.listened_ms>performance.now()-item.start+250)return {status:400}
   if(item.extra){
    if(offline.denied(item.t.id)||Date.now()>=item.expires)return {status:410}
    try{
     if(hearts.debit(item.t)){
      item.done=item.local=true
      return {status:200,data:{local:true}}
     }
     return {status:410}
    }catch{return {status:503}}
   }
   const event={session:body.session,played:true,listened_ms:body.listened_ms}
   if(item.permit&&Date.now()>=item.expires)return {status:410}
   if(!outbox?.queue(event,item.expires)&&item.permit)return {status:503}
   const r=await device.request(token,'report','POST',JSON.stringify(event))
   if([204,400,403,404,409,410].includes(r.status))outbox?.ack(body.session)
   if(r.status===204)credited(item)
   return {status:r.status,retryAfter:r.headers?.get('retry-after')}
  })().finally(()=>sending.delete(body.session))
  sending.set(body.session,send)
  return send
 }
 function playable(token,ticket){
  const item=tickets.get(ticket)
  return !!item&&item.token===token&&device.active(token)&&!offline.denied(item.t.id)&&(!item.permit||offline.allowed(item.permit))&&(!item.extra||(Date.now()<item.expires&&hearts.candidate(item.t)&&(!item.recheck||item.recheck())))
 }
 return {receive,next,register,report,started,offline,playable,like,delivered,close:()=>hearts?.close()}
}
module.exports={create}
