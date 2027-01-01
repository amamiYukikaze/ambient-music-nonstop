'use strict'
const fs=require('node:fs'),path=require('node:path'),{randomUUID}=require('node:crypto')
const valid=x=>typeof x==='string'&&/^[a-f0-9]{32}$/.test(x)
const names=['main','emergency']
function installation(home){
 const file=path.join(home,'pool-device-v1')
 if(!fs.existsSync(file))fs.writeFileSync(file,randomUUID(),{flag:'wx',mode:0o600})
 if(!fs.lstatSync(file).isFile())throw Error('Invalid installation')
 const id=fs.readFileSync(file,'utf8')
 if(!/^[a-zA-Z0-9_-]{8,64}$/.test(id))throw Error('Invalid installation')
 return id
}
function pilotRoll(lane){
 const pending=lane.pending===false||lane.pending===null?null:lane.pending
 return {pilot:true,headline_batch:lane.assigned_batch??0,retained_batches:lane.retained_batches,
  remaining_plays:lane.remaining_plays,threshold:lane.threshold,pending_batch:pending,can_request:lane.can_request}
}
const receipt=require('./receipt.cjs')
function pools(cache,device,home,receive,journal){
 const permits=new Map()
 let busy=false,owner,blockedUntil=0
 function backoff(r){
  const h=r.headers?.get('Retry-After')
  const seconds=Number(h)||Math.ceil((Date.parse(h)-Date.now())/1000)||60
  const retry=Math.max(1,seconds)+1+Math.floor(Math.random()*5)
  blockedUntil=Math.max(blockedUntil,Date.now()+retry*1000)
  return {status:429,retry}
 }
 const lanes=new Map(),pulling=new Set(),attribution=new Map()
 function rolling(token,style,pool='main'){
  return owner===token&&device.active(token)&&names.includes(pool)&&!!lanes.get(style)?.[pool]
 }
 function held(lane,batch){
  return batch>0&&(lane.headline_batch===batch||lane.retained_batches.includes(batch))
 }
 function belongs(id,style,pool){
  const known=attribution.get(id)
  return !known||known.style===style&&(!pool||known.pool===pool)
 }
 function accepts(token,choice,track){
  if(!device.active(token)||!choice||!valid(track?.id)||track.style!==choice.style)return false
  if(choice.pool&&(!names.includes(choice.pool)||track.pool!==choice.pool))return false
  if(owner!==token)return !choice.pool
  if(removed.has(track.id)||!belongs(track.id,choice.style,track.pool))return false
  const active=lanes.get(choice.style),lane=active?.[track.pool]
  if(active?.main?.pilot||active?.emergency?.pilot){
   if(!names.includes(track.pool))return false
  }
  if(lane&&!held(lane,track.batch)){
   // pilot_legacy entries can have an unrelated pre-enrollment batch label.
   // Only /next itself may select these: no targeted replay, prefetch or
   // offline capability follows from this one-use online session.
   if(!lane.pilot||choice.pool!==track.pool||choice.track_id||choice.generation||choice.cached||
      choice.report_mode!=='played60'||typeof track.session!=='string'||!track.session||
      !Number.isSafeInteger(track.batch)||track.batch<=0||
      !Number.isSafeInteger(track.play_limit)||track.play_limit<=0)return false
  }
  if(names.includes(track.pool))attribution.set(track.id,{style:choice.style,pool:track.pool})
  return true
 }
 const versions=new Map(),batches=new Map(),high=new Map(),removed=new Set(),evictable=new Map(),offset=new Map()
 function scope(token){
  if(token===owner)return
  blockedUntil=0;owner=token;permits.clear();lanes.clear();pulling.clear();attribution.clear();removed.clear();batches.clear();versions.clear();high.clear();evictable.clear();offset.clear()
 }
 async function sync(token,style,have,main,demand=null){
  if(!device.active(token))return {status:401}
  if(typeof style!=='string'||!/^[a-z_]{1,32}$/.test(style)||!Array.isArray(have)||!have.every(valid))return {status:400}
  scope(token)
  if(blockedUntil>Date.now())return {status:429,retry:Math.ceil((blockedUntil-Date.now())/1000)}
  const ids=new Set(await cache.ids())
  if(owner!==token||!device.active(token))return {status:401}
  const owned=[...new Set(have)].filter(x=>ids.has(x)&&belongs(x,style))
  const cursor=demand?.cursor??(owned.length>150?(offset.get(style)||0)%owned.length:0)
  const local=owned.slice(cursor).concat(owned.slice(0,cursor)).slice(0,150)
  const body={version:3,style,device:installation(home),have:local}
  if(typeof main==='boolean')body.main=main
  if(demand){
   if(lanes.get(style)!==demand.lanes)return {status:409}
   if(demand.pilot){
    body.demand_pools=demand.pools
    // Bootstrap X immediately without crediting Y to X or advancing X.
    if(!demand.resumable&&demand.pools.includes('emergency')&&!demand.lanes.main?.headline_batch)body.main=true
   }
   else body.demand_main=true
  }
  const send=()=>device.request(token,'pools/manifest','POST',JSON.stringify(body))
  let r=await send()
  // Old self-hosts can negotiate legacy formats. Never downgrade after
  // a protocol gate or after seeing a newer manifest for this style.
  while([400,422,505].includes(r.status)&&owner===token&&device.active(token)&&!versions.has(style)&&body.version>1){
   body.version--;r=await send()
  }
  if(r.status===429)return backoff(r)
  if(!r.ok)return {status:r.status,retry:Number(r.headers?.get('Retry-After'))||60}
  let m=await r.json()
  if(!device.active(token)||![1,2,3].includes(m.version)||m.style!==style||!Array.isArray(m.add))return {status:503}
  if(owner!==token)return {status:401}
  if(!require('./protocol.cjs').manifest(m))return {status:503}
  let downloads=receipt.parse(m.pilot,style)
  let bootstrap=receipt.rescue(m.pilot)
  if(journal&&!demand&&m.pilot?.resume_version===1){
   const needed=receipt.wanted(m,main,ids,downloads)
   const job=journal.intent(style,needed)
   if(job){
    const x=await device.request(token,'pools/manifest','POST',JSON.stringify({...body,...job}))
    if(x.status===429)return backoff(x)
    if(!x.ok)return {status:x.status,retry:30}
    const assigned=await x.json()
    if(owner!==token||!device.active(token))return {status:401}
    if(assigned.version!==3||assigned.style!==style||assigned.pilot?.resume_version!==1||
      !require('./protocol.cjs').manifest(assigned)||assigned.revision<m.revision)return {status:409}
    downloads=receipt.parse(assigned.pilot,style)
    m=assigned
    bootstrap=receipt.rescue(m.pilot)
    if(job.get_pools.every(k=>m.pilot.downloads?.[k]||['expired','waiting_stock','waiting_new_online'].includes(m.pilot.get_wait?.[k])))journal.ack(style,job)
   }
  }
  const v2=m.version>=2,key=m.version+':'+style
  if(m.version<(versions.get(style)||0))return {status:409}
  if(!Number.isSafeInteger(m.revision)||m.revision<0||m.revision<=(high.get(key)??-1))return {status:409}
  // Only committed generations advance. A staged successor is not playable.
  const current={...batches.get(style)}
  const pilot=m.version===3?m.pilot:null
  if(v2)for(const pool of names){
   const n=m.batches?.[pool]
   if(n===undefined)return {status:503}
   // A newly activated pilot lane has its own sequence, starting at one
   // even if legacy labels were larger. Revisions still fence late packets.
   const enroll=pilot?.pools[pool]&&!lanes.get(style)?.[pool]?.pilot
   if(!Number.isSafeInteger(n)||n<0||!enroll&&n<(current[pool]??0))return {status:409}
   current[pool]=n
  }
  // Mixed membership publishes the newest number alongside earlier live members.
  const mixed=m.version===3&&m.sizes&&Object.keys(m.sizes).length===0
  const active={}
  if(m.version===3)for(const pool of names){
   const lane=pilot?.pools[pool]?pilotRoll(pilot.pools[pool]):pool==='main'?m.rolling_main:null
   if(lane)active[pool]=lane
  }
  lanes.set(style,active)
  function offered(pool,batch){
   if(!v2)return true
   if(active[pool])return held(active[pool],batch)
   if(!current[pool])return false
   return batch===current[pool]||mixed&&batch>0&&batch<current[pool]
  }
  batches.set(style,current)
  versions.set(style,m.version)
  high.set(key,m.revision)
  offset.set(style,cursor+150)
  for(const [id,s] of evictable)if(s===style)evictable.delete(id)
  const evict=!active.main&&Array.isArray(m.evictable_main)?m.evictable_main.filter(id=>local.includes(id)&&belongs(id,style,'main')):[]
  for(const id of evict)evictable.set(id,style)
  const safe=Array.isArray(m.safe_delete)?m.safe_delete.filter(x=>local.includes(x)):[]
  const retired=[m.retired,m.version===3?m.withdrawn:null].filter(Array.isArray).flat().filter(id=>valid(id)&&belongs(id,style))
  for(const id of retired)removed.add(id)
  const tombstones=v2&&Array.isArray(m.tombstones)?m.tombstones.filter(x=>local.includes(x)):[]
  const blocked=new Set([...safe,...removed,...tombstones])
  if(journal&&pilot?.resume_version===1)journal.reconcile(style,downloads,m.add,ids,blocked,offered)
  for(const [id,g] of permits)if((g.style===style&&(!v2||g.version!==m.version||!offered(g.pool,g.batch)||!m.add.some(t=>t?.id===id&&t.pool===g.pool&&t.batch===g.batch)))||blocked.has(id)||g.until<Date.now()||g.token!==token)permits.delete(id)
  await cache.retire(safe)
  if(owner!==token||!device.active(token)||versions.get(style)!==m.version||high.get(key)!==m.revision)return {status:409}
  if(receive&&m.version===3){
   await receive(token,style,m,body.device)
   if(owner!==token||!device.active(token)||high.get(key)!==m.revision)return {status:409}
  }
  const leases=[]
  for(const l of Array.isArray(m.leased_cache)?m.leased_cache.slice(0,150):[]){
   if(!l||!local.includes(l.id)||blocked.has(l.id)||!names.includes(l.pool)||!belongs(l.id,style,l.pool)||
    (l.style!=null&&l.style!==style)||(active[l.pool]&&!held(active[l.pool],l.batch))||
    !Number.isSafeInteger(l.batch)||l.batch<=0||l.batch>=current[l.pool]||
    !Number.isSafeInteger(l.expires_at)||l.expires_at*1000<=Date.now()||!/^[a-f0-9]{64}$/.test(l.audio_sha256))continue
   attribution.set(l.id,{style,pool:l.pool})
   leases.push({id:l.id,pool:l.pool,batch:l.batch,expires_at:l.expires_at,audio_sha256:l.audio_sha256})
  }
  const add=[],seen=new Set()
  for(const t of m.add.slice(0,150)){
   if(!t||t.style!==style||!valid(t.id)||blocked.has(t.id)||!['main','emergency'].includes(t.pool)||!Number.isFinite(t.duration)||t.duration<=0)continue
   const {id,duration,pool,batch,play_limit}=t
   const item=downloads.get(id)
   if(journal&&pilot?.resume_version===1&&pilot.pools[pool]&&!item&&!ids.has(id))continue
   if(item&&(item.batch!==batch||item.pool!==pool))continue
   if(seen.has(id)||!offered(pool,batch)||!belongs(id,style,pool))continue
   seen.add(id)
   const prior=permits.get(id)
   if(prior&&(prior.style!==style||prior.pool!==pool||prior.batch!==batch))continue
   attribution.set(id,{style,pool})
   if(!ids.has(id)&&(!prior||prior.item?.revision!==item?.revision||prior.item?.expires_at!==item?.expires_at))permits.set(id,{style,token,pool,batch,play_limit,item,bytes:item?.bytes??(Number.isSafeInteger(t.bytes)&&t.bytes>0?t.bytes:0),mixed,version:m.version,until:Date.now()+300000})
   add.push({id,duration,pool,batch,play_limit,style,title:String(t.title||'').slice(0,256)})
  }
  const seconds=['main','emergency'].reduce((sum,pool)=>{
   const n=m.remaining?.[pool]?.seconds
   return sum+(Number.isFinite(n)&&n>0?n:0)
  },0)
  const summary=pilot&&{...pilot}
  if(summary){delete summary.resume;delete summary.downloads}
  const snapshot={status:200,bootstrap,seconds,mixed,leases,pilot:summary,rolling_main:active.main,rolling_emergency:active.emergency,play_policy:m.play_policy,batch_policy:m.batch_policy,version:m.version,tombstones,batches:current,prefetch:v2&&m.main_enabled===true&&m.prefetch_main===true,revision:m.revision,add,retired,safe,evict,main:m.main_enabled===true,retry:Number(m.retry_after)||300,at:Number(m.next_sync_at)||0}
  // Only the server knows the account's credited consumption across devices.
  // Never infer demand from preferences, slot counts or the headline alone.
  const needed=names.filter(pool=>{
   const lane=active[pool]
   return (!pilot||lane?.pilot)&&lane?.can_request===true&&lane.headline_batch>0&&lane.pending_batch===null&&lane.remaining_plays<lane.threshold
  })
  if(!demand&&needed.length&&!pulling.has(style)){
   pulling.add(style)
   try{
    const pulled=await sync(token,style,have,undefined,{lanes:active,pools:needed,cursor,pilot:!!pilot,resumable:pilot?.resume_version===1})
    if(pulled.status===200){
     // The second delta may no longer mention IDs removed by the first.
     // Never let a new same-poll offer reinstate a personal retirement.
     for(const key of ['safe','retired','tombstones']){
      pulled[key]=[...new Set([...snapshot[key],...pulled[key]])]
     }
     pulled.bootstrap||=bootstrap
     return pulled
    }
    if(pulled.status===401||pulled.status===426)return pulled
   }catch{/* A lost response is reconciled by the next ordinary poll. */}
   finally{if(owner===token)pulling.delete(style)}
   if(owner!==token||!device.active(token)||high.get(key)!==m.revision)return {status:409}
   snapshot.retry=30;snapshot.at=0
  }
  return snapshot
 }
 async function warm(token,id,victim){
  const grant=permits.get(id)
  if(blockedUntil>Date.now())return {status:429,retry:Math.ceil((blockedUntil-Date.now())/1000)}
  if(busy||!grant||grant.token!==token||grant.until<=Date.now()||!device.active(token))return false
  if(victim!==undefined&&(!valid(victim)||!evictable.has(victim)))return false
  busy=true
  try{
   const existing=await cache.ids()
   if(grant.item&&journal){
    const active=()=>owner===token&&device.active(token)&&permits.get(id)===grant&&!removed.has(id)&&grant.item.expires_at*1000>Date.now()
    if(existing.includes(id))return true
    if(!await cache.space(grant.item.bytes))return 'full'
    const fetched=await journal.fetchItem(grant.item,(route,headers)=>device.request(token,route,'GET',undefined,headers),active)
    if(fetched.error)return fetched.error.status===429?backoff(fetched.error):{status:fetched.error.status}
    if(!active()||!await cache.space(fetched.data.length)||!active())return false
    const saved=await cache.offer(id,fetched.data,victim)
    if(saved){fetched.done();permits.delete(id)}
    return saved&&owner===token&&device.active(token)&&!removed.has(id)
   }
   if(existing.includes(id))return true
   if(grant.bytes>200000000)return false
   if(existing.length>=cache.limit||grant.bytes&&!await cache.space(grant.bytes)){
    if(!victim||lanes.get(grant.style)?.[grant.pool]||evictable.get(victim)!==grant.style)return 'full'
    if(!device.active(token)||permits.get(id)!==grant||!evictable.has(victim)||!await cache.evict(victim))return false
    evictable.delete(victim)
    if(grant.bytes&&!await cache.space(grant.bytes))return 'full'
   }
   if(!device.active(token)||permits.get(id)!==grant)return false
   const r=await device.request(token,'audio/'+id,'GET')
   if(r.status===429)return backoff(r)
   if(r.status!==200||Number(r.headers.get('Content-Length'))>200000000)return false
   const size=Number(r.headers.get('Content-Length'))
   if(size>0&&!await cache.space(size)){await r.body?.cancel?.();return 'full'}
   const bytes=new Uint8Array(await r.arrayBuffer())
   if(!device.active(token)||permits.get(id)!==grant)return false
   if(grant.bytes&&grant.bytes!==bytes.length)return false
   if(!await cache.space(bytes.length))return 'full'
   if(!device.active(token)||permits.get(id)!==grant)return false
   permits.delete(id)
   const saved=await cache.offer(id,bytes)
   const lane=lanes.get(grant.style)?.[grant.pool]
   return saved&&owner===token&&!removed.has(id)&&versions.get(grant.style)===grant.version&&
    (lane?held(lane,grant.batch):grant.mixed||(batches.get(grant.style)?.[grant.pool]??grant.batch)===grant.batch)
  }finally{busy=false}
 }
 function replayable(token,q,t){
  if(owner!==token||!names.includes(q.pool)||!accepts(token,q,t))return false
  const lane=lanes.get(q.style)?.[q.pool]
  return lane?held(lane,t.batch):q.generation===t.batch&&batches.get(q.style)?.[q.pool]===t.batch
 }
 return {sync,warm,rolling,accepts,replayable}
}
module.exports={pools}
