'use strict'
const {DatabaseSync}=require('node:sqlite')
const {createHash}=require('node:crypto')
const path=require('node:path')
const key=(...args)=>createHash('sha256').update(JSON.stringify(args)).digest('hex')

// Preferences and local debits only. No tickets, usernames, titles or media.
// Selection and authorization still belong exclusively to the listener service.
function hearts(home,owner){
 let db
 function row(t){
  const who=owner?.()
  if(!who||!/^[0-9a-f]{32}$/.test(t.id)||!Number.isSafeInteger(t.play_limit)||t.play_limit<1)return
  if(!db){
   const conn=new DatabaseSync(path.join(home,'window-hearts-v1.sqlite'))
   try{
    conn.exec('CREATE TABLE IF NOT EXISTS hearts(k TEXT PRIMARY KEY, liked INTEGER, cap INTEGER, blocked INTEGER DEFAULT 0); CREATE TABLE IF NOT EXISTS known(k TEXT PRIMARY KEY, value TEXT); CREATE TABLE IF NOT EXISTS extra(k TEXT,s TEXT,PRIMARY KEY(k,s))')
    db=conn
   }catch(e){conn.close();throw e}
  }
  const k=key(who,t.id)
  const r=db.prepare('SELECT liked,cap,blocked,(SELECT count(*) FROM extra WHERE k=h.k) AS used FROM hearts h WHERE k=?').get(k)
  return {k,liked:!!r?.liked,blocked:!!r?.blocked,used:r?.used||0,cap:Math.min(r?.cap??t.play_limit,t.play_limit)}
 }
 function set(t,value,discard=false){
  const r=row(t)
  if(!r||r.blocked||typeof value!=='boolean')return
  db.prepare('INSERT INTO hearts VALUES(?,?,?,?) ON CONFLICT(k) DO UPDATE SET liked=excluded.liked,blocked=excluded.blocked,cap=min(cap,excluded.cap)').run(r.k,+value,r.cap,+discard)
  if(discard)db.prepare('DELETE FROM known WHERE k=?').run(r.k)
  return {id:t.id,liked:value,play_limit:t.play_limit}
 }
 // Only authenticated, credited media can become a replay candidate.
 function remember(t,sha){
  const r=row(t)
  if(!r?.liked||r.blocked||!sha)return
  const {style,pool,batch,play_limit,title,duration}=t
  db.prepare('INSERT OR REPLACE INTO known VALUES(?,?)').run(r.k,JSON.stringify({style,pool,batch,play_limit,title,duration,sha}))
 }
 function previous(id){
  const r=row({id,play_limit:1})
  if(!r?.liked||r.blocked)return
  const v=db.prepare('SELECT value FROM known WHERE k=?').get(r.k)
  if(!v)return
  const t={...JSON.parse(v.value),id}
  if(candidate(t)&&Number.isFinite(t.duration)&&t.duration>0&&/^[a-f0-9]{64}$/.test(t.sha))return t
 }
 function candidate(t){
  const r=row(t)
  return !!r?.liked&&!r.blocked&&r.used<r.cap
 }
 function debit(t){
  const r=row(t)
  if(!r||!t.session)return false
  const s=key(r.k,t.session)
  if(db.prepare('SELECT 1 FROM extra WHERE k=? AND s=?').get(r.k,s))return true
  if(r.blocked)return false
  return db.prepare('INSERT INTO extra SELECT ?,? WHERE (SELECT count(*) FROM extra WHERE k=?)<?').run(r.k,s,r.k,r.cap).changes===1
 }
 return {remember,previous,set,candidate,debit,liked:t=>row(t)?.liked,close:()=>db?.close()}
}
module.exports={hearts}
