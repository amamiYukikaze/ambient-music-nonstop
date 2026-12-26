'use strict'
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),net=require('node:net')
const OFFICIAL='https://amn-api.amamiykkz.work'
function validate(value){
 if(typeof value!=='string'||value.length>280||!/^https:\/\/[a-z0-9.-]+(:[0-9]{1,5})?\/?$/i.test(value))throw Error('请输入完整的 HTTPS 服务地址，不含路径。')
 const u=new URL(value),host=u.hostname
 // Accept only canonical private LAN IPv4 literals. TLS still checks the IP SAN.
 if(net.isIPv4(host)){
  const [a,b]=host.split('.').map(Number)
  if(value.split('/')[2].split(':')[0]!==host||u.port==='0'||!(a===10||a===172&&b>=16&&b<=31||a===192&&b===168))throw Error('请使用 HTTPS 域名或局域网地址。')
  return u.origin
 }
 if(!host.includes('.')||net.isIP(host)||host.endsWith('.localhost')||host.endsWith('.local')||u.port==='0'||host.length>253||
    host.split('.').some(s=>!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(s)))throw Error('请使用有有效证书的服务域名。')
 return u.origin
}
function service(root){
 const file=path.join(root,'amn-source.json')
 let origin=OFFICIAL
 if(fs.existsSync(file)){
  try{origin=validate(JSON.parse(fs.readFileSync(file,'utf8')).origin)}
  catch{throw Error('服务地址配置损坏，请检查 amn-source.json。')}
 }
 const key=crypto.createHash('sha256').update(origin).digest('hex')
 const home=origin===OFFICIAL?root:path.join(root,'service-'+key)
 if(!fs.existsSync(home))fs.mkdirSync(home,{mode:0o700,recursive:true})
 const stat=fs.lstatSync(home)
 if(!stat.isDirectory()||stat.isSymbolicLink())throw Error('服务目录不可用。')
 async function select(value,confirm){
  const next=validate(value)
  if(next===origin||!await confirm(next))return false
  const temp=file+'.'+crypto.randomUUID()
  fs.writeFileSync(temp,JSON.stringify({origin:next}),{flag:'wx',mode:0o600,flush:true})
  fs.renameSync(temp,file)
  return true
 }
 return {home,origin,select,partition:origin===OFFICIAL?'':'persist:amn-'+key}
}
module.exports={OFFICIAL,validate,service}
