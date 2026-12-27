'use strict'
const {valid}=require('./resume.cjs')
const names=['main','emergency']
function parse(p,style){
 const result=new Map()
 if(p?.resume_version!==1)return result
 for(const g of [...(p.resume||[]),...Object.values(p.downloads||{})]){
  if(!g||!names.includes(g.pool)||g.style!==style||!Number.isSafeInteger(g.batch)||g.batch<=0||
     !/^[a-f0-9]{32}$/.test(g.revision)||!Array.isArray(g.items)||!g.items.length||
     g.items.length>(g.pool==='main'?40:8))throw Error('Invalid receipt')
  if(g.expires_at*1000<=Date.now())continue
  for(const entry of g.items){
   const item={...entry,revision:g.revision,expires_at:g.expires_at,pool:g.pool,batch:g.batch}
   if(!valid(item)||item.etag!=='"'+item.sha256+'"')throw Error('Invalid immutable media')
   const prior=result.get(item.id)
   if(prior&&(item.pool!==prior.pool||item.batch!==prior.batch||item.sha256!==prior.sha256))throw Error('Receipt conflict')
   result.set(item.id,item)
  }
 }
 return result
}
function rescue(p){
 if(p?.resume_version===1)return ['existing','granted_current'].includes(p.emergency_fallback)
 const y=p?.pools?.emergency
 if(!y?.assigned_batch)return false
 const left=y.active_remaining_plays??(y.retained_batches.every(b=>b===y.assigned_batch)?y.remaining_plays:null)
 return p.prefetch_main===true||y.prefetch_main===true||Number.isSafeInteger(left)&&left>=0&&left<=20
}
function wanted(m,main,ids,items){
 const p=m.pilot
 if(p?.resume_version!==1)return []
 return names.filter(pool=>{
  const x=p.pools[pool]
  if(!x)return false
  if(pool==='main'&&p.emergency_fallback==='existing'&&!main&&!m.main_enabled)return false
  if(pool==='main'&&!(main||m.main_enabled||rescue(p)))return false
  if(!x.assigned_batch||x.head_batch>x.assigned_batch)return true
  return m.add.some(t=>t.pool===pool&&t.batch===x.assigned_batch&&!ids.has(t.id)&&!items.has(t.id))
 })
}
module.exports={parse,wanted,rescue}

