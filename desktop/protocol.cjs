'use strict'
// Rights come only from an authenticated server dispatch. Never derive permits
// from local progress, cache contents, or a newly announced default.
const limit=n=>Number.isSafeInteger(n)&&n>0
const batch=n=>Number.isSafeInteger(n)&&n>=0
const valid=p=>p?.version===1&&limit(p.play_limit)
const names=['main','emergency']
function enrolled(m,pool){
 const r=m['rolling_'+pool]
 if(r==null)return true
 const threshold=pool==='main'?100:20
 const previous=pool==='main'&&r.threshold===120&&m.rolling_emergency==null
 return batch(r.headline_batch)&&r.headline_batch===m.batches?.[pool]&&
   batch(r.remaining_plays)&&(r.threshold===threshold||previous)&&
   (r.can_request===undefined||typeof r.can_request==='boolean')&&
   (r.pending_batch===null||r.pending_batch===r.headline_batch+1)&&
   Array.isArray(r.retained_batches)&&r.retained_batches.every(n=>batch(n)&&n>0&&n<=r.headline_batch)
}
// head_batch belongs to the service. Only assigned_batch and this account's
// retained_batches authorize membership. An empty lane can have a null batch.
function pilotLane(x,size,threshold,assigned){
 if(x?.size!==size||x.threshold!==threshold||!batch(x.remaining_plays)||
    !(x.assigned_batch===null||batch(x.assigned_batch))||
    !limit(x.head_batch)||(x.assigned_batch??0)!==assigned||assigned>x.head_batch||
    typeof x.can_request!=='boolean'||!Array.isArray(x.retained_batches))return false
 if(!x.retained_batches.every(n=>limit(n)&&n<=assigned))return false
 return x.pending===null||typeof x.pending==='boolean'||limit(x.pending)
}
function pilot(p){
 return p?.version===1&&p.timezone==='Asia/Shanghai'&&p.checkpoint_seconds===7200&&
   batch(p.next_checkpoint_at)&&p.pools&&Object.keys(p.pools).length>0&&Object.keys(p.pools).every(k=>names.includes(k))
}
function manifest(m){
 if(m.version!==3)return true
 if(!valid(m.play_policy)||!Array.isArray(m.add)||m.pilot!=null&&!pilot(m.pilot))return false
 // Optional enrollment: only a committed headline and explicitly retained
 // cohorts are eligible. A pending successor never authorizes a file.
 for(const name of names){
  const n=m.batches?.[name],p=m.batch_policy?.[name]
  if(!batch(n)||!(n===0&&p==null||p?.batch===n&&limit(p.play_limit)))return false
  const lane=m.pilot?.pools[name]
  if(lane===undefined){if(!enrolled(m,name))return false}
  else if(!pilotLane(lane,name==='main'?40:8,name==='main'?100:20,n))return false
 }
 const seen=new Map()
 return m.add.every(x=>{
  if(!x||!limit(x.play_limit)||!batch(x.batch))return false
  const prev=seen.get(x.id)
  if(prev&&(prev.pool!==x.pool||prev.batch!==x.batch||prev.style!==x.style||prev.play_limit!==x.play_limit))return false
  seen.set(x.id,x)
  return true
 })
}
function dispatch(data){
 const t=data.track
 return !t||(!data.play_policy&&t.play_limit===undefined)||
   (valid(data.play_policy)&&limit(t.play_limit)&&(t.batch==null||batch(t.batch)))
}
function transport(send,upgrade){
 let obsolete=false
 return async(url,o)=>{
  if(obsolete)return new Response(null,{status:426})
  const r=await send(url,{...o,headers:{...o.headers,'X-AMN-Client-Protocol':'3'}})
  if(r.status===426&&!obsolete){obsolete=true;upgrade()}
  return r
 }
}
function warning(win,official){
 const {dialog,shell}=require('electron')
 dialog.showMessageBox(win,{type:'info',title:'栖声',message:'请更新栖声后继续使用曲库。',detail:'账号和本地设置会保留。',buttons:official?['稍后','下载新版']:['知道了'],defaultId:0,cancelId:0})
 .then(({response})=>{if(official&&response===1)return shell.openExternal('https://amn.amamiykkz.work/')}).catch(()=>{})
}
function failure(e){
 const code=String(e?.cause?.code||e?.message||'')
 if(/CERT|TLS|SSL/i.test(code))return 'tls'
 if(/TIMED_OUT|TIMEOUT/i.test(code)||['TimeoutError','AbortError'].includes(e?.name))return 'timeout'
 if(/PROXY|TUNNEL/i.test(code))return 'proxy'
 if(/NOT_RESOLVED|ENOTFOUND/i.test(code))return 'dns'
 return 'network'
}
module.exports={manifest,dispatch,transport,warning,failure}
