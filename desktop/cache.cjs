'use strict'
const fs = require('node:fs')
const path = require('node:path')
const {DatabaseSync} = require('node:sqlite')

// The manifest bounds prefetch. MAX_SAFE_INTEGER is an IPC/JSON-safe
// sentinel for no quota, not a target number of files to request.
const NO_QUOTA = Number.MAX_SAFE_INTEGER
const MAX_AUDIO_BYTES = 200_000_000
const validId=id=>typeof id==='string'&&/^[a-f0-9]{32}$/.test(id)
const sha=data=>require('node:crypto').createHash('sha256').update(data).digest('hex')
// No disk .part or WAL. Measure full SQLite pages, not just BLOB lengths.
function usage(db){
  return db.prepare('PRAGMA page_size').get().page_size*db.prepare('PRAGMA page_count').get().page_count
}
function growth(db,bytes){
  const page=db.prepare('PRAGMA page_size').get().page_size
  return (Math.ceil(bytes/(page-4))+4)*page
}
function diskAvailable(root){
  try{
    const stat=fs.statfsSync(root)
    // Leave free space for the OS and concurrent player state writes.
    // This is a free-volume floor, independent of AMN's database size.
    const reserve=Math.min(2*1024**3,Math.ceil(stat.blocks*stat.bsize*.01))
    return Math.max(0,stat.bavail*stat.bsize-reserve)
  }catch{return 0}
}
const diskFull=e=>e.code==='ENOSPC'||e.code==='EDQUOT'||e.errcode===13
const validLimit=n=>Number.isSafeInteger(n)&&n>=1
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
    db.exec('PRAGMA temp_store=MEMORY; PRAGMA journal_mode=MEMORY;')
    if (fresh) db.exec('PRAGMA auto_vacuum=FULL; BEGIN IMMEDIATE; PRAGMA application_id='+MAGIC+'; '+SCHEMA+'; COMMIT;')
    const schema=db.prepare("SELECT sql FROM sqlite_schema WHERE sql IS NOT NULL").all()
    if (schema.length!==1 || schema[0].sql!==SCHEMA) throw Error('缓存格式不匹配')
    return db
  } catch (e) { db.close(); throw e }
}

function transaction(root,fn) {
  const db=open(root)
  try {
    db.exec('BEGIN IMMEDIATE')
    const result=fn(db)
    db.exec('COMMIT')
    return result
  } finally { db.close() }
}

function createCache(root,initial,byteLimit=NO_QUOTA,available=diskAvailable) {
  if(!Number.isSafeInteger(byteLimit)||byteLimit<65536)throw RangeError('Invalid cache budget')
  let initialized=false
  function transact(folder,fn){
    const result=transaction(folder,db=>{
      // Negative sequence numbers mark demand-only handoff rows. Reap orphans
      // after a crash without touching durable entries or any user media.
      if(!initialized)db.exec('DELETE FROM audio WHERE seq<0')
      return fn(db)
    })
    initialized=true
    return result
  }
  function room(db,size,folder=root){
    if(!Number.isSafeInteger(size)||size<=0||size>MAX_AUDIO_BYTES)return false
    const need=growth(db,size)
    return (byteLimit===NO_QUOTA||usage(db)+need<=byteLimit)&&available(folder)>=need
  }
  let limit=validLimit(initial)?initial:NO_QUOTA
  // Serialize asynchronous downloads with folder changes. No SQLite lock is
  // held while waiting for the network. A failed operation never poisons the queue.
  const pinned=new Set(),retired=new Set()
  function reap(db,keep){
    for(const {id} of db.prepare('SELECT id FROM audio WHERE seq<0').all()){
      if(id!==keep&&!pinned.has(id))db.prepare('DELETE FROM audio WHERE id=?').run(id)
    }
  }
  function protect(db,n){
    if(n>=NO_QUOTA-1)return true
    const keys=db.prepare('SELECT id FROM audio ORDER BY seq DESC').all()
    let excess=keys.length-n
    for(const {id} of keys.reverse()){
      if(excess<=0)break
      if(!pinned.has(id)){db.prepare('DELETE FROM audio WHERE id=?').run(id);excess--}
    }
    return excess<=0
  }
  let pending=Promise.resolve()
  function queue(fn) {
    const result=pending.then(fn)
    pending=result.catch(()=>{})
    return result
  }
  const clear=()=>transact(root,db=>db.exec('DELETE FROM audio'))
  return {
    get limit(){return limit},
    digest:id=>queue(()=>transact(root,db=>{
      if(!validId(id)||retired.has(id))return ''
      const data=db.prepare('SELECT data FROM audio WHERE id=?').get(id)?.data
      return data?sha(data):''
    })),
    // Integrity check only. The caller must validate a current device-scoped
    // offline allowance before it requests bytes. No network or recency writes.
    readVerified:(id,hash)=>queue(()=>{
      if(!validId(id)||retired.has(id)||typeof hash!=='string'||!/^[a-f0-9]{64}$/.test(hash))return null
      if(!fs.existsSync(path.join(root,DIR,NAME)))return null
      return transact(root,db=>{
        const data=db.prepare('SELECT data FROM audio WHERE id=? AND seq>0 AND length(data) BETWEEN 1 AND ?').get(id,MAX_AUDIO_BYTES)?.data
        return data&&sha(data)===hash?data:null
      })
    }),
    bytes:()=>queue(()=>transact(root,usage)),
    space:bytes=>queue(()=>transact(root,db=>room(db,bytes))),
    pin(id){if(/^[a-f0-9]{32}$/.test(id))pinned.add(id)},
    evict(id){
      return queue(()=>!pinned.has(id)&&transact(root,db=>db.prepare('DELETE FROM audio WHERE id=?').run(id).changes===1))
    },
    release(id){
      pinned.delete(id)
      return queue(()=>transact(root,db=>{
        if(!pinned.has(id))db.prepare('DELETE FROM audio WHERE id=? AND seq<0').run(id)
        if(!pinned.has(id)&&retired.has(id)){
          db.prepare('DELETE FROM audio WHERE id=?').run(id);retired.delete(id)
        }
      }))
    },
    retire(ids){
      return queue(()=>transact(root,db=>{
        for(const id of ids){
          if(typeof id!=='string'||!/^[a-f0-9]{32}$/.test(id))continue
          if(pinned.has(id))retired.add(id)
          else db.prepare('DELETE FROM audio WHERE id=?').run(id)
        }
      }))
    },
    setLimit(next,persist=()=>{}) {
      return queue(()=>{
        if(!validLimit(next))throw RangeError('缓存数量无效')
        // Existing databases predate auto_vacuum. Migrate on explicit shrink,
        // after validating the schema and before opening the write transaction.
        if(next<limit){
          const db=open(root)
          try{
            if(!db.prepare('PRAGMA auto_vacuum').get().auto_vacuum)
              db.exec('PRAGMA auto_vacuum=FULL; VACUUM')
          }finally{db.close()}
        }
        transact(root,db=>{if(!protect(db,next))throw Error('当前混音结束后请重试');persist(next)})
        limit=next
        return limit
      })
    },
    // Speculative downloads never evict an existing entry, even after a resize.
    offer(id,data,victim) {
      return queue(()=>{
        if(!validId(id)||!(data instanceof Uint8Array)||!data.length||data.length>MAX_AUDIO_BYTES)return false
        return transact(root,db=>{
          if(db.prepare('SELECT 1 FROM audio WHERE id=?').get(id)||retired.has(id))return false
          if(!room(db,data.length))return false
          if(victim||db.prepare('SELECT count(*) n FROM audio').get().n>=limit){
            if(!victim||pinned.has(victim)||!db.prepare('DELETE FROM audio WHERE id=?').run(victim).changes)return false
          }
          return db.prepare('INSERT INTO audio(id,data) VALUES (?,?)').run(id,data).changes===1
        })
      }).catch(e=>{if(diskFull(e))return false;throw e})
    },
    get(id,load,verify,options={}) {
      return queue(async()=>{
        if (typeof id!=='string' || !/^[a-f0-9]{32}$/.test(id)) throw Error('无效曲目')
        let hit
        try{hit=!options.stream&&transact(root,db=>{
          const row=db.prepare('SELECT data FROM audio WHERE id=?').get(id)
          if (!row) return
          if(!options.noEviction&&!options.playback)db.prepare('UPDATE audio SET seq=(SELECT max(seq)+1 FROM audio) WHERE id=?').run(id)
          return row.data
        })}catch(e){
          if(!diskFull(e)||!options.playback)throw e
          options.lowDisk=true
        }
        if (hit) { if(verify)await verify(); return hit }
        const data=await load()
        if (!(data instanceof Uint8Array) || !data.length || data.length>MAX_AUDIO_BYTES) throw Error('音频无效或过大')
        if(options.stream||options.lowDisk)return data
        try{
          transact(root,db=>{
            if(options.playback)reap(db,id)
            if(available(root)<growth(db,data.length)){options.lowDisk=true;return}
            if(options.noEviction&&db.prepare('SELECT count(*) n FROM audio').get().n>=limit)return
            if(usage(db)+growth(db,data.length)>byteLimit){
              // Only a /next-authorized load can borrow space. At most one
              // unpinned next track plus the voices still playing/reporting.
              if(options.playback&&!retired.has(id))db.prepare(
                'INSERT OR IGNORE INTO audio(seq,id,data) SELECT min(0,coalesce(min(seq),0))-1,?,? FROM audio'
              ).run(id,data)
              return
            }
            db.prepare('DELETE FROM audio WHERE id=?').run(id)
            if(!protect(db,limit-1))return
            db.prepare('INSERT INTO audio(id,data) VALUES (?,?)').run(id,data)
          })
        }catch(e){
          if(!diskFull(e))throw e
          options.lowDisk=true
        }
        return data
      })
    },
    ids:()=>queue(()=>transact(root,db=>{protect(db,limit);return db.prepare('SELECT id FROM audio ORDER BY seq DESC').all().map(r=>r.id)})),
    drop:id=>queue(()=>{
      if (typeof id!=='string' || !/^[a-f0-9]{32}$/.test(id)) throw Error('无效曲目')
      return transact(root,db=>db.prepare('DELETE FROM audio WHERE id=?').run(id).changes>0)
    }),
    setRoot(next) {
      return queue(()=>{
        const destination=safeDir(next)
        if (!path.relative(root,destination)) return
        // A user-requested move keeps durable, still-eligible rows. Copy one
        // BLOB at a time. A failed destination transaction leaves source intact.
        transact(root,source=>transaction(destination,db=>{
          if(db.prepare('SELECT 1 FROM audio LIMIT 1').get())throw Error('请选择新的空目录')
          const add=db.prepare('INSERT INTO audio(seq,id,data) VALUES (?,?,?)')
          for(const {seq,id,data} of source.prepare('SELECT seq,id,data FROM audio WHERE seq>0 ORDER BY seq').iterate()){
            if(retired.has(id))continue
            if(!room(db,data.length,destination))throw Error('缓存目录空间不足')
            add.run(seq,id,data)
          }
        }))
        clear()
        root=destination;initialized=false
      })
    },
    size:()=>queue(()=>transact(root,db=>db.prepare('SELECT count(*) n FROM audio').get().n)),
    clear:()=>queue(clear)
  }
}
module.exports={createCache}
