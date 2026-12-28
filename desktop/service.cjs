'use strict'
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),net=require('node:net')
function validate(value){
 const invalid=()=>{throw Error('请填写有效的服务器地址，不含账号、查询参数或相对路径。')}
 if(typeof value!=='string'||value.length>280)invalid()
 if(!value.includes('://'))value='https://'+value
 const m=/^https?:\/\/(\[[\:]+1\]|[a-z0-9.-]+)(?::[0-9]{1,5})?((?:\/[a-z0-9_~.-]+)*)\/?$/i.exec(value)
 if(!m||m[2].split('/').some(s=>s==='.'||s==='..'))invalid()
 let u;try{u=new URL(value)}catch{invalid()}
 const host=u.hostname
 if(host!==m[1].toLowerCase()||u.port==='0')invalid()
 let local=['localhost','[::1]'].includes(host)
 if(net.isIPv4(host)){
  const [a,b]=host.split('.').map(Number)
  local=a===127||a===10||a===172&&b>=16&&b<=31||a===192&&b===168
  if(!local)invalid()
 }else if(!local&&(!host.includes('.')||host.endsWith('.localhost')||host.endsWith('.local')||host.length>253||
    host.split('.').some(s=>!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(s))))invalid()
 if(!local&&u.protocol!=='https:')throw Error('公网服务器必须使用 HTTPS。')
 return u.origin+m[2]
}
async function probe(value,send){
 let origin
 try{origin=validate(value)}catch(e){return {ok:false,message:e.message}}
 try{
  if(process.env.NODE_TLS_REJECT_UNAUTHORIZED==='0')throw Error('TLS')
  const r=await send(origin+'/v2/session/login',{method:'POST',body:'{}',credentials:'omit',cache:'no-store',redirect:'error',headers:{'Content-Type':'application/json','X-AMN-Client-Protocol':'3'},signal:AbortSignal.timeout(8000)})
  await r.body?.cancel()
  if([400,422].includes(r.status))return {ok:true,origin,message:'服务器可连接。'}
  const message={404:'未找到登录接口，请检查服务路径。',426:'服务要求更新客户端。',429:'请求过于频繁，请稍后重试。'}[r.status]
  return {ok:false,message:message||'登录接口未就绪，HTTP '+r.status}
 }catch(e){
  const message=/CERT|TLS|SSL/.test((e.cause?.code||'')+e.message)?'证书校验失败，请检查地址和服务器证书。':e.name==='TimeoutError'?'连接超时，请检查网络和端口。':'无法连接，请检查服务器地址、端口和网络。'
  return {ok:false,message}
 }
}
function service(root){
 const file=path.join(root,'amn-source.json')
 let origin=''
 if(fs.existsSync(file)){
  try{origin=validate(JSON.parse(fs.readFileSync(file,'utf8')).origin)}
  catch{throw Error('服务地址配置损坏，请检查 amn-source.json。')}
 }
 const digest=x=>crypto.createHash("sha256").update(x).digest("hex")
 const key=digest(origin)
 const home=path.join(root,'service-'+key)
 if(!fs.existsSync(home))fs.mkdirSync(home,{mode:0o700,recursive:true})
 const stat=fs.lstatSync(home)
 if(!stat.isDirectory()||stat.isSymbolicLink())throw Error('服务目录不可用。')
 async function select(value,confirm){
  const next=validate(value)
  if(next===origin||!await confirm(next))return false
  // Carry only the local room settings location chosen before the first service.
  // No cache, vault or listener state can follow a server change.
  if(!origin&&fs.existsSync(path.join(home,'room-locations.json'))){
   const {files}=JSON.parse(fs.readFileSync(path.join(home,'room-locations.json'),'utf8'))
   if(typeof files==='string'&&path.isAbsolute(files)){
    const dest=path.join(root,'service-'+digest(next))
    fs.mkdirSync(dest,{recursive:true})
    if(fs.lstatSync(dest).isSymbolicLink())throw Error('服务目录不可用。')
    const locations=path.join(dest,'room-locations.json')
    if(!fs.existsSync(locations))fs.writeFileSync(locations,JSON.stringify({files}),{flag:'wx',mode:0o600,flush:true})
   }
  }
  const temp=file+'.'+crypto.randomUUID()
  fs.writeFileSync(temp,JSON.stringify({origin:next}),{flag:'wx',mode:0o600,flush:true})
  fs.renameSync(temp,file)
  return true
 }
 return {home,origin,select,partition:'persist:amn-'+key}
}
module.exports={probe,validate,service}
