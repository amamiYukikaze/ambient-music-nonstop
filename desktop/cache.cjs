'use strict'
const fs = require('node:fs')
const path = require('node:path')
const {DatabaseSync} = require('node:sqlite')

const DEFAULT_LIMIT = 80
const validLimit=n=>Number.isInteger(n)&&n>=1&&n<=256
function trim(db,n) {
  db.prepare('DELETE FROM audio WHERE seq IN (SELECT seq FROM audio ORDER BY seq DESC LIMIT -1 OFFSET ?)').run(n)
}
const MAGIC = 0x414d4e32
const DIR = '.amn-cache-v2'
const NAME = 'tracks.sqlite3'
const SCHEMA = 'CREATE TABLE audio (seq INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL, data BLOB NOT NULL)'

function safeDir(dir) {
  if (typeof dir !== 'string' || !path.isAbsolute(dir)) throw Error('请选择绝对路径')
  const resolved = path.resolve(dir)
  const base = path.parse(resolved).root
  if (process.platform === 'win32' && !/^[A-Za-z]:[\\/]$/.test(base)) throw Error('请选择本机磁盘')
  let part = base
  for (const segment of resolved.slice(base.length).split(path.sep).filter(Boolean)) {
    if (process.platform === 'win32' && (/[:]/.test(segment) || /[. ]$/.test(segment))) throw Error('目录名称无效')
    part = path.join(part, segment)
    const item = fs.lstatSync(part, {throwIfNoEntry:false})
    if (!item) fs.mkdirSync(part, {mode:0o700})
    else if (!item.isDirectory() || item.isSymbolicLink()) throw Error('缓存路径不可包含链接或文件')
  }
  if (path.relative(resolved,fs.realpathSync.native(resolved))) throw Error('缓存路径重定向')
  return resolved
}

// No recursive deletion, file moves or media-directory scans. Only rows in the
// app-owned database are subject to eviction. Never adopt an existing directory.
function open(root) {
  const dir = path.join(safeDir(root),DIR)
  const file = path.join(dir,NAME)
  const fresh = !fs.lstatSync(dir,{throwIfNoEntry:false})
  if (fresh) {
    fs.mkdirSync(dir,{mode:0o700})
    fs.closeSync(fs.openSync(file,'wx',0o600))
  }
  safeDir(dir)
  if (fs.readdirSync(dir).some(name=>name!==NAME && name!==NAME+'-journal')) throw Error('缓存目录中有其他文件')
  for (const candidate of [file,file+'-journal']) {
    const item = fs.lstatSync(candidate,{throwIfNoEntry:false})
    if (!item && candidate!==file) continue
    if (!item || !item.isFile() || item.isSymbolicLink() || item.nlink!==1) throw Error('不安全的缓存文件')
  }
  if (!fresh) {
    const fd=fs.openSync(file,fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0))
    try {
      const h=Buffer.alloc(72)
      if (fs.readSync(fd,h,0,h.length,0)!==h.length || h.readUInt32BE(68)!==MAGIC) throw Error('非栖声缓存')
    } finally { fs.closeSync(fd) }
  }
  const db=new DatabaseSync(file,{allowExtension:false})
  try {
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA secure_delete=ON; PRAGMA busy_timeout=3000;')
    if (fresh) db.exec('PRAGMA auto_vacuum=FULL; BEGIN IMMEDIATE; PRAGMA application_id='+MAGIC+'; '+SCHEMA+'; COMMIT;')
    const schema=db.prepare("SELECT sql FROM sqlite_schema WHERE sql IS NOT NULL").all()
    if (schema.length!==1 || schema[0].sql!==SCHEMA) throw Error('缓存格式不匹配')
    return db
  } catch (e) { db.close(); throw e }
}

function transact(root,fn) {
  const db=open(root)
  try {
    db.exec('BEGIN IMMEDIATE')
    const result=fn(db)
    db.exec('COMMIT')
    return result
  } finally { db.close() }
}

function createCache(root,initial) {
  let limit=validLimit(initial)?initial:DEFAULT_LIMIT
  // Serialize asynchronous downloads with folder changes. No SQLite lock is
  // held while waiting for the network. A failed operation never poisons the queue.
  let pending=Promise.resolve()
  function queue(fn) {
    const result=pending.then(fn)
    pending=result.catch(()=>{})
    return result
  }
  const clear=()=>transact(root,db=>db.exec('DELETE FROM audio'))
  return {
    get limit(){return limit},
    setLimit(next,persist=()=>{}) {
      return queue(()=>{
        if(!validLimit(next))throw RangeError('缓存上限为 1 至 256 首')
        // Existing databases predate auto_vacuum. Migrate on explicit shrink,
        // after validating the schema and before opening the write transaction.
        if(next<limit){
          const db=open(root)
          try{
            if(!db.prepare('PRAGMA auto_vacuum').get().auto_vacuum)
              db.exec('PRAGMA auto_vacuum=FULL; VACUUM')
          }finally{db.close()}
        }
        transact(root,db=>{trim(db,next);persist(next)})
        limit=next
        return limit
      })
    },
    // Speculative downloads never evict an existing entry, even after a resize.
    offer(id,data) {
      return queue(()=>{
        if(!/^[a-f0-9]{32}$/.test(id)||!(data instanceof Uint8Array)||!data.length||data.length>200000000)return false
        return transact(root,db=>db.prepare('INSERT OR IGNORE INTO audio(id,data) SELECT ?,? WHERE (SELECT count(*) FROM audio)<?').run(id,data,limit).changes===1)
      })
    },
    get(id,load,verify) {
      return queue(async()=>{
        if (typeof id!=='string' || !/^[a-f0-9]{32}$/.test(id)) throw Error('无效曲目')
        const hit=transact(root,db=>{
          const row=db.prepare('SELECT data FROM audio WHERE id=?').get(id)
          if (!row) return
          db.prepare('UPDATE audio SET seq=(SELECT max(seq)+1 FROM audio) WHERE id=?').run(id)
          return row.data
        })
        if (hit) { if(verify)await verify(); return hit }
        const data=await load()
        if (!(data instanceof Uint8Array) || !data.length || data.length>200000000) throw Error('音频无效或过大')
        transact(root,db=>{
          db.prepare('DELETE FROM audio WHERE id=?').run(id)
          trim(db,limit-1)
          db.prepare('INSERT INTO audio(id,data) VALUES (?,?)').run(id,data)
        })
        return data
      })
    },
    ids:()=>queue(()=>transact(root,db=>{trim(db,limit);return db.prepare('SELECT id FROM audio ORDER BY seq DESC').all().map(r=>r.id)})),
    drop:id=>queue(()=>{
      if (typeof id!=='string' || !/^[a-f0-9]{32}$/.test(id)) throw Error('无效曲目')
      return transact(root,db=>db.prepare('DELETE FROM audio WHERE id=?').run(id).changes>0)
    }),
    setRoot(next) {
      return queue(()=>{
        const destination=safeDir(next)
        if (!path.relative(root,destination)) return
        transact(destination,db=>trim(db,limit))
        clear()
        root=destination
      })
    },
    size:()=>queue(()=>transact(root,db=>db.prepare('SELECT count(*) n FROM audio').get().n)),
    clear:()=>queue(clear)
  }
}
module.exports={createCache}
