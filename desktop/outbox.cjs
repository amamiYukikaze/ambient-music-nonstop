'use strict'
const fs=require('node:fs'),path=require('node:path'),{createHash,randomUUID}=require('node:crypto')
const digest=x=>createHash('sha256').update(x).digest('hex')
function outbox(home,safe){
 const file=path.join(home,'amn-reports-v1.bin')
 let data,scope
 function save(){
  if(!data||!scope||!safe.isEncryptionAvailable())return false
  const tmp=file+'.'+randomUUID()
  try{
   const sealed=safe.encryptString(JSON.stringify(data))
   if(sealed.length>=2097152)return false
   fs.writeFileSync(tmp,sealed,{mode:0o600,flag:'wx',flush:true})
   fs.renameSync(tmp,file)
   return true
  }catch{try{fs.unlinkSync(tmp)}catch{}return false}
 }
 function bind(refresh,continued=false,hard,identity){
  const sum=digest(refresh)
  if(continued&&data&&scope){data.key=sum;data.hard=hard;save();return}
  scope=null;data=null
  try{
   const st=fs.lstatSync(file)
   if(st.isFile()&&st.nlink===1&&st.size<2097152){
    const d=JSON.parse(safe.decryptString(fs.readFileSync(file)))
    if(d.key===sum&&Array.isArray(d.pending))data=d
   }
  }catch{}
  if(!data){
   try{
    const backup=fs.readFileSync(file+'.pending-only')
    const d=JSON.parse(safe.decryptString(backup))
    if(d.key===sum&&Array.isArray(d.pending)){
     data=d
     if(data.offline)data.offline.offers=[]
    }
   }catch{}
  }
  data??={key:sum,pending:[]}
  if(hard)data.hard=hard
  scope=randomUUID()
  if(identity){data.listenerKey=digest(JSON.stringify(identity));save()}
 }
 function forget(){
  scope=null;data=null
  try{fs.unlinkSync(file)}catch{}
  try{fs.unlinkSync(file+'.pending-only')}catch{}
 }
 function queue(body,until){
  if(!data||!scope)return false
  if(data.pending.some(r=>r.body.session===body.session))return true
  if(data.pending.length>=1024)return false
  data.pending.push({body,until})
  if(save())return true
  data.pending.pop();return false
 }
 function ack(ticket){
  if(!data)return
  data.pending=data.pending.filter(r=>r.body.session!==ticket)
  save()
 }
 let drain
 function recover(send,active){
  if(!scope||!data?.pending.length||drain)return
  const initial=scope
  drain=(async()=>{
   for(const r of [...data.pending]){
    if(initial!==scope||!active())return
    if(Date.now()>=r.until){ack(r.body.session);continue}
    const status=await send(r.body)
    if(scope!==initial||!active()||![204,400,403,404,409,410].includes(status))return
    ack(r.body.session)
   }
  })().catch(()=>{}).finally(()=>{drain=null})
  return drain
 }
 function transferScope(){
  if(!scope||!data)return null
  if(!data.transfer){data.transfer=randomUUID();if(!save()){delete data.transfer;return null}}
  return data.transfer
 }
 function offlineState(){
  if(!scope||!data)return null
  return {hard:data.hard,book:structuredClone(data.offline||{offers:[],used:[],blocked:[],last:0})}
 }
 function saveOffline(book){
  if(!scope||!data)return false
  data.offline=book
  if(save())return true
  data.offline.offers=[]
  // Preserve already queued receipts even on disk pressure. This fallback
  // is only ever opened for recovery with all authorizations stripped.
  try{fs.renameSync(file,file+'.pending-only')}catch{}
  return false
 }
 return {heartOwner:()=>data?.listenerKey||transferScope(),bind,forget,queue,ack,recover,transferScope,offlineState,saveOffline}
}
module.exports={outbox}
