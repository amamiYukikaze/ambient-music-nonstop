'use strict'
const fs=require('node:fs'),path=require('node:path')
const valid=id=>typeof id==='string'&&/^[0-9a-f]{32}$/.test(id)
const unreachable=e=>['ENETUNREACH','EHOSTUNREACH','ECONNREFUSED','ENOTFOUND','EAI_AGAIN','ENETDOWN'].includes(e?.cause?.code||e?.code)
function offline({home,cache,device,outbox}){
 function installed(){
  try{return fs.readFileSync(path.join(home,'pool-device-v1'),'utf8')}catch{return null}
 }
 const state=()=>outbox?.offlineState?.()
 const denied=id=>!!state()?.book.blocked.includes(id)
 function receive(m,style,installation){
  const ids=[m.retired,m.withdrawn].filter(Array.isArray).flat().filter(valid)
  if(!ids.length&&m.offline_version!==1)return
  const s=state()
  if(!s)return
  const {book,hard}=s,now=Date.now()
  book.blocked=[...new Set([...book.blocked,...ids])]
  book.used=book.used.filter(t=>t.until>now)
  book.offers=book.offers.filter(t=>t.until>now&&!book.blocked.includes(t.id))
  if(book.last<=now&&m.offline_version===1&&installation&&installed()===installation&&Array.isArray(m.offline_allowances)){
   for(const t of m.offline_allowances.slice(0,150)){
    if(!valid(t?.id)||book.blocked.includes(t.id)||t.style!==style||t.device!==installation||
     !['main','emergency'].includes(t.pool)||!Number.isSafeInteger(t.batch)||t.batch<1||
     !Number.isSafeInteger(t.play_limit)||t.play_limit<1||typeof t.title!=='string'||t.title.length>256||
     !Number.isFinite(t.duration)||t.duration<=0||typeof t.session!=='string'||!/^[a-zA-Z0-9_-]{16,128}$/.test(t.session)||
     !/^[a-f0-9]{64}$/.test(t.sha256)||!Number.isSafeInteger(t.expires_at)||!Number.isSafeInteger(t.report_until))continue
    const until=t.expires_at*1000,report=t.report_until*1000
    if(!(until>now&&until<=now+3600000&&report>=until&&report<=hard)||
     book.offers.length>=512||book.used.length>=2048||
     book.used.some(x=>x.session===t.session)||book.offers.some(x=>x.session===t.session||x.id===t.id))continue
    const {id,pool,batch,play_limit,title,duration,session,sha256}=t
    book.offers.push({id,style,pool,batch,play_limit,title,duration,session,sha256,device:installation,until,report})
   }
  }
  book.last=Math.max(book.last,now)
  if(!outbox.saveOffline(book))throw Error('Offline state unavailable')
 }
 function allowed(t){
  const s=state(),now=Date.now()
  return !!s&&now>=s.book.last&&now+t.duration*1000<Math.min(t.until,s.hard)&&
   installed()===t.device&&!s.book.blocked.includes(t.id)
 }
 async function take(token,q){
  if(!device.active(token))return
  const options=state()?.book.offers.filter(t=>t.style===q.style&&(!q.pool||q.pool===t.pool)&&allowed(t))||[]
  options.sort((a,b)=>Number(a.id===q.exclude)-Number(b.id===q.exclude))
  for(const t of options){
   if(!device.active(token))return
   if(!await cache.readVerified(t.id,t.sha256))continue
   if(!device.active(token)||!allowed(t))return
   const {book}=state()
   const i=book.offers.findIndex(x=>x.session===t.session&&x.id===t.id)
   if(i<0||book.used.length>=2048)continue
   book.offers.splice(i,1)
   book.used.push({session:t.session,until:t.report})
   book.last=Date.now()
   if(!outbox.saveOffline(book))return
   return t
  }
 }
 return {receive,denied,take,allowed}
}
module.exports={offline,unreachable}
