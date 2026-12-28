'use strict'
const fs=require('node:fs'),path=require('node:path')
const {DatabaseSync}=require('node:sqlite')
const {randomUUID,createHash}=require('node:crypto')
const digest=b=>createHash('sha256').update(b).digest('hex')
const key=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(s)
const positive=n=>Number.isSafeInteger(n)&&n>0
function valid(item){
 return item&&/^[a-f0-9]{32}$/.test(item.id)&&key(item.revision)&&
  positive(item.bytes)&&item.bytes<=200000000&&/^[0-9a-f]{64}$/.test(item.sha256)&&
  /^"[\x21\x23-\x7e]{1,160}"$/.test(item.etag)&&positive(item.expires_at)&&
  item.url==='/v2/pilot/download/'+item.revision+'/'+item.id
}
function store(home,scope){
 // The journal never contains bearer credentials. Uncommitted bytes are
 // unreachable from the audio cache and isolated by the encrypted session ID.
 const file=path.join(home,'amn-incomplete-v1.sqlite3')
 function run(fn){
  if(!key(scope()))throw Error('No download scope')
  for(const p of [file,file+'-journal']){
   if(!fs.existsSync(p))continue
   const st=fs.lstatSync(p)
   if(!st.isFile()||st.nlink!==1)throw Error('Unsafe journal')
  }
  const db=new DatabaseSync(file)
  try{
   db.exec('PRAGMA trusted_schema=OFF; PRAGMA synchronous=FULL; PRAGMA journal_mode=DELETE; BEGIN IMMEDIATE;'+
    'CREATE TABLE IF NOT EXISTS jobs(k TEXT PRIMARY KEY, body TEXT NOT NULL);'+
    'CREATE TABLE IF NOT EXISTS parts(k TEXT PRIMARY KEY, identity TEXT, n INTEGER, touched INTEGER);'+
    'CREATE TABLE IF NOT EXISTS chunks(k TEXT, pos INTEGER, data BLOB, PRIMARY KEY(k,pos))')
   const value=fn(db,scope())
   db.exec('COMMIT')
   return value
  }finally{db.close()}
 }
 function intent(style,pools){
  return run((db,owner)=>{
   const k=owner+':'+style
   const old=db.prepare('SELECT body FROM jobs WHERE k=?').get(k)
   if(old)return JSON.parse(old.body)
   if(!pools.length)return null
   const body={get_id:randomUUID(),get_pools:pools}
   db.prepare('INSERT INTO jobs VALUES (?,?)').run(k,JSON.stringify(body))
   return body
  })
 }
 function ack(style,job){
  run((db,owner)=>db.prepare('DELETE FROM jobs WHERE k=? AND body=?').run(owner+':'+style,JSON.stringify(job)))
 }
 function remove(db,k){
  db.prepare('DELETE FROM chunks WHERE k=?').run(k)
  db.prepare('DELETE FROM parts WHERE k=?').run(k)
 }
 function part(item){
  if(!valid(item))throw Error('Invalid download receipt')
  const owner=scope(),k=owner+':'+item.id
  const identity=JSON.stringify([item.revision,item.etag,item.bytes,item.sha256])
  const tx=fn=>run((db,current)=>{
   if(current!==owner)throw Error('Listener changed')
   return fn(db)
  })
  const reset=()=>tx(db=>remove(db,k))
  function start(){
   return tx(db=>{
    const disk=fs.statfsSync(home)
    if(disk.bavail*disk.bsize<item.bytes+Math.min(disk.blocks*disk.bsize*.01,2*1024**3))throw Error('Disk reserve')
    const row=db.prepare('SELECT identity,n FROM parts WHERE k=?').get(k)
    if(row?.identity===identity&&row.n>=0&&row.n<=item.bytes)return row.n
    remove(db,k)
    for(const r of db.prepare('SELECT k FROM parts ORDER BY touched DESC LIMIT -1 OFFSET 3').all())remove(db,r.k)
    db.prepare('INSERT INTO parts VALUES (?,?,0,?)').run(k,identity,Date.now())
    return 0
   })
  }
  function append(n,buf){
   if(!buf.length||n+buf.length>item.bytes)throw Error('Invalid range')
   tx(db=>{
    if(!db.prepare('UPDATE parts SET n=n+?,touched=? WHERE k=? AND identity=? AND n=?').run(buf.length,Date.now(),k,identity,n).changes)throw Error('Moved cursor')
    db.prepare('INSERT INTO chunks VALUES (?,?,?)').run(k,n,buf)
   })
  }
  function finish(){
   const data=tx(db=>{
    const r=db.prepare('SELECT identity,n FROM parts WHERE k=?').get(k)
    if(r?.identity!==identity||r.n!==item.bytes)throw Error('Incomplete')
    return Buffer.concat(db.prepare('SELECT data FROM chunks WHERE k=? ORDER BY pos').all(k).map(c=>c.data))
   })
   if(data.length!==item.bytes||digest(data)!==item.sha256){reset();throw Error('Integrity failure')}
   return data
  }
  return {start,append,finish,reset}
 }
 async function fetchItem(item,request,live){
  const p=part(item)
  const guard=()=>{if(!live()||item.expires_at*1000<=Date.now())throw Error('Expired grant')}
  guard()
  let n=p.start(),resets=0
  for(;;){
   guard()
   const r=await request(item.url.slice(4),n?{Range:'bytes='+n+'-','If-Range':item.etag}:{})
   guard()
   const h=name=>r.headers?.get(name)
   const cancel=()=>r.body?.cancel?.().catch(()=>{})
   if(r.status===416){
    await cancel()
    if(n===item.bytes&&h('Content-Range')==='bytes */'+item.bytes&&h('ETag')===item.etag)return {data:p.finish(),done:p.reset}
    if(!n||resets++)throw Error('Invalid offset')
    p.reset();n=p.start();continue
   }
   if(![206,200].includes(r.status)){
    await cancel()
    if([409,410].includes(r.status))p.reset()
    return {error:r}
   }
   const start=r.status===200?0:n
   const cr=h('Content-Range')
   if(h('ETag')!==item.etag||!['identity',null].includes(h('Content-Encoding'))||
     Number(h('Content-Length'))!==item.bytes-start||
     (r.status===206?cr!=='bytes '+start+'-'+(item.bytes-1)+'/'+item.bytes:cr!==null)){
    await cancel()
    if(h('ETag')!==item.etag)p.reset()
    throw Error('Renew immutable receipt')
   }
   if(!start&&n){p.reset();n=p.start()}
   let buffers=[],bytes=0
   function flush(){
    if(!bytes)return
    guard()
    p.append(n,Buffer.concat(buffers));n+=bytes;buffers=[];bytes=0
   }
   try{
    for await(const chunk of r.body){
     guard()
     if(n+bytes+chunk.length>item.bytes)throw Error('Oversize')
     buffers.push(chunk);bytes+=chunk.length
     if(bytes>=262144)flush()
    }
   }finally{flush()}
   guard()
   return {data:p.finish(),done:p.reset}
  }
 }
 // Restore metadata only when re-authorized. Bytes alone never confer playback.
 function reconcile(style,items,add,ids,blocked,offered){
  if(!items.size)return
  run((db,owner)=>{
   const k=owner+':meta:'+style
   const prev=JSON.parse(db.prepare('SELECT body FROM jobs WHERE k=?').get(k)?.body||'{}')
   const next={}
   for(const [id,item] of items){
    if(blocked.has(id)||ids.has(id)||!offered(item.pool,item.batch))continue
    const fresh=add.find(t=>t.id===id)
    const t=fresh||prev[id]?.track
    if(!t||t.pool!==item.pool||t.batch!==item.batch||t.style!==style||t.id!==id||!Number.isFinite(t.duration)||t.duration<=0||!Number.isSafeInteger(t.play_limit))continue
    if(!fresh&&prev[id].sha256!==item.sha256)continue
    const track={id,style,pool:t.pool,batch:t.batch,duration:t.duration,title:String(t.title||'').slice(0,256),play_limit:t.play_limit,bytes:item.bytes}
    next[id]={sha256:item.sha256,track}
    if(!fresh&&add.length<150)add.push(track)
   }
   db.prepare('INSERT OR REPLACE INTO jobs VALUES (?,?)').run(k,JSON.stringify(next))
  })
 }
 return {intent,ack,fetchItem,part,reconcile}
}
module.exports={store,valid}
