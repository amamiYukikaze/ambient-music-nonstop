const path=require('node:path'),fs=require('node:fs'),crypto=require('node:crypto')
const {createCache}=require('./cache.cjs')
const {dialog}=require('electron')
const digest=data=>crypto.createHash('sha256').update(data).digest('hex')
function safe(root){
 if(!path.isAbsolute(root)||path.resolve(root)!==root||!fs.statSync(root).isDirectory())throw Error('目录不可用')
 for(let p=root;;p=path.dirname(p)){
  if(fs.lstatSync(p).isSymbolicLink())throw Error('目录不可使用链接')
  if(p===path.dirname(p))break
 }
 return root
}
function store(root,name,data){
 const file=path.join(safe(root),name),tmp=file+'.'+crypto.randomUUID()
 fs.writeFileSync(tmp,data,{flag:'wx',mode:0o600})
 fs.renameSync(tmp,file)
}
exports.localFolders=(home,web,win,ipc)=>{
 const config=path.join(home,'room-locations.json')
 const locations=fs.existsSync(config)?JSON.parse(fs.readFileSync(config,'utf8')):{}
 const cache=createCache(locations.cache||home,locations.cacheLimit)
 ipc.handle('cache-limit',(_,next)=>next===undefined?cache.limit:cache.setLimit(next,value=>{
  store(home,'room-locations.json',JSON.stringify({...locations,cacheLimit:value}))
  locations.cacheLimit=value
 }))
 const packaged={sounds:path.join(web,'sounds'),images:path.join(web,'assets')}
 const allowed={}
 for(const [key,root] of Object.entries(packaged)){
  allowed[key]=new Set(fs.readdirSync(root,{recursive:true}).map(v=>v.replaceAll('\\','/')).filter(v=>key==='sounds'?/^[a-z_]+\.opus$/.test(v):/^(rooms|landscapes)\/[a-z0-9_-]+\.webp$/.test(v)))
 }
 function read(kind,name){
  if(!allowed[kind]?.has(name))throw Error('未知素材')
  const original=fs.readFileSync(path.join(packaged[kind],name))
  if(locations[kind])try{
   const file=path.join(locations[kind],name)
   safe(path.dirname(file))
   const st=fs.lstatSync(file)
   if(st.isFile()&&st.nlink===1&&st.size===original.length){
    const data=fs.readFileSync(file)
    if(digest(data)===digest(original))return data
   }
  }catch{}
  return original
 }
 const owner=()=>locations.files||home
 const prefs='room-local-v2.json'
 function load(){
  try{
   const file=path.join(safe(owner()),prefs),st=fs.lstatSync(file)
   if(st.isFile()&&st.nlink===1&&st.size<65536)return JSON.parse(fs.readFileSync(file,'utf8'))
  }catch{}
  return {}
 }
 ipc.handle('folders',()=>({files:owner(),cache:locations.cache||home,...packaged,...locations}))
 ipc.handle('prefs',(_,value)=>{
  if(value===undefined)return load()
  if(typeof value!=='string'||value.length>16384)throw Error('设置过大')
  store(owner(),prefs,JSON.stringify({preferences:value}))
 })
 ipc.handle('ids',()=>cache.ids())
 ipc.handle('sound',(_,id)=>read('sounds',id+'.opus'))
 ipc.handle('image',(_,file)=>locations.images?read('images',file):null)
 let busy=false
 ipc.handle('folder',async(_,kind)=>{
  if(busy||!['files','cache','sounds','images'].includes(kind))return null
  busy=true
  try{
   const choice=await dialog.showOpenDialog(win,{properties:['openDirectory','createDirectory']})
   if(choice.canceled)return null
   const selected=safe(choice.filePaths[0])
   if(fs.readdirSync(selected).length)throw Error('请选择新的空目录')
   if(kind==='cache')await cache.setRoot(selected)
   else if(kind==='files')store(selected,prefs,JSON.stringify(load()))
   else for(const name of allowed[kind]){
    const target=path.join(selected,name)
    fs.mkdirSync(path.dirname(target),{recursive:true})
    safe(path.dirname(target))
    const bytes=fs.readFileSync(path.join(packaged[kind],name))
    fs.writeFileSync(target,bytes,{flag:'wx'})
    if(!bytes.equals(fs.readFileSync(target)))throw Error('素材校验失败')
   }
   locations[kind]=selected
   store(home,'room-locations.json',JSON.stringify(locations))
   return selected
  }finally{busy=false}
 })
 return cache
}
