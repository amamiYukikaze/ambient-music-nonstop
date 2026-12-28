'use strict'
const fs=require('node:fs')
const path=require('node:path')
const {performance}=require('node:perf_hooks')
const {failure}=require('./protocol.cjs')

// Keep a small session-only ring. Never accept renderer-provided text, endpoint,
// path, headers or timestamps. Only an explicit user action can export this.
const allowed=new Set(['ready','connected','access','expired','upgrade','retry','empty','cache','disk','crash','dns','tls','proxy','timeout','offline','network','service','internal'])
const signals=new Set(['empty','cache','disk','retry','offline','expired','internal'])
function record(version,category,status,latency,id){
 const row={version:/^\d+\.\d+\.\d+(?:-private\.\d+)?$/.test(version)?version:'unknown',
  time:new Date().toISOString(),category:allowed.has(category)?category:'internal',platform:process.platform}
 if(Number.isSafeInteger(status)&&status>=100&&status<=599)row.status=status
 if(Number.isFinite(latency)&&latency>=0)row.latency_ms=Math.min(600000,Math.round(latency))
 if(typeof id==='string'&&/^(?:[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}|[a-f\d]{32})$/i.test(id))row.request_id=id.toLowerCase()
 return row
}
function classify(status,login){
 if(status===426)return 'upgrade'
 if(status===429||status===408)return 'retry'
 if(login&&[400,401,403].includes(status))return 'access'
 if([401,403].includes(status))return 'expired'
 return 'service'
}
function classifyError(e){
 const code=e?.cause?.code||e?.code
 if(['EAI_AGAIN','ENOTFOUND','ERR_NAME_NOT_RESOLVED'].includes(code))return 'dns'
 if(['ENOSPC','EDQUOT'].includes(code))return 'disk'
 if(['ETIMEDOUT','UND_ERR_CONNECT_TIMEOUT'].includes(code))return 'timeout'
 if(['ENETDOWN','ENETUNREACH','EHOSTUNREACH'].includes(code))return 'offline'
 if(typeof code==='string'&&/CERT|TLS|SSL/.test(code)||/^Private identity /.test(e?.message||''))return 'tls'
 return failure(e)
}
function install({app,win,ipc,sendRequest,origin='',electron=()=>require('electron')}){
 const marker=path.join(app.getPath('userData'),'amn-running-v1')
 const entries=[]
 const make=(...args)=>record(app.getVersion(),...args)
 function remember(row){
  if(entries.length&&row.category===entries.at(-1).category&&row.status===entries.at(-1).status)entries.pop()
  entries.push(row)
  if(entries.length>20)entries.shift()
  return row
 }
 let crashed=false,owned=false,recover=false,storageError=false
 try{
  try{fs.writeFileSync(marker,'1',{flag:'wx',mode:0o600});owned=true}
  catch(e){
   if(e.code!=='EEXIST')throw e
   const stat=fs.lstatSync(marker)
   if(!stat.isFile()||stat.nlink!==1||stat.size!==1||fs.readFileSync(marker,'utf8')!=='1')throw e
   recover=true;owned=true;remember(make('crash'))
  }
 }catch{storageError=true;remember(make('disk'))}
 win.webContents.on('render-process-gone',(_,detail)=>{
  if(detail?.reason!=='clean-exit'){crashed=true;remember(make('crash'))}
 })
 app.once('will-quit',()=>{if(owned&&!crashed)try{fs.unlinkSync(marker)}catch{}})
 async function transport(url,options){
  const start=performance.now()
  try{
   const res=await sendRequest(url,options)
   // An expired grant may be refreshed by the listener; only the final
   // renderer notification or a rejected login/refresh means auth failed.
   const login=url.endsWith('/session/login')
   if(!res.ok&&(login||url.endsWith('/session/refresh')||res.status>=500||[426,429].includes(res.status)))
    remember(make(classify(res.status,login),res.status,performance.now()-start,res.headers?.get('x-request-id')))
   return res
  }catch(e){remember(make(classifyError(e),undefined,performance.now()-start));throw e}
 }
 let checking=false,availableAt=0,exporting=false
 async function probe(){
  if(!origin)return remember(make('network'))
  if(checking||performance.now()<availableAt)return {busy:true}
  checking=true
  const start=performance.now()
  try{
   // This valid route rejects an empty JSON object before account lookup.
   // No listener, bearer, username, password, cookie, refresh or playback.
   const res=await sendRequest(origin+'/v2/session/login',
    {method:'POST',headers:{'Content-Type':'application/json'},body:'{}',credentials:'omit',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000)})
   const kind=[400,422].includes(res.status)?'connected':classify(res.status,false)
   return remember(make(kind,res.status,performance.now()-start,res.headers?.get('x-request-id')))
  }catch(e){return remember(make(classifyError(e),undefined,performance.now()-start))}
  finally{checking=false;availableAt=performance.now()+5000}
 }
 function last(){return entries.at(-1)||make('ready')}
 ipc.handle('diagnostics',async(_,action)=>{
  if(action==='check')return probe()
  if(action==='status')return {recover,storageError,last:last(),count:entries.length}
  if(signals.has(action)){
   // Preserve the precise transport code if a generic player signal follows.
   const prior=last()
   if(Date.now()-Date.parse(prior.time)<3000&&(
    action==='offline'&&['dns','tls','proxy','timeout','network','disk'].includes(prior.category)||
    action==='retry'&&prior.status>=400||action===prior.category))return prior
   return remember(make(action))
  }
  if(action==='copy'){
   try{electron().clipboard.writeText(JSON.stringify(last(),null,2));return {ok:true}}
   catch{return {ok:false}}
  }
  if(action==='export'&&!exporting){
   exporting=true
   try{
    const choice=await electron().dialog.showSaveDialog(win,{title:'导出脱敏诊断',defaultPath:'AMN-diagnostics.json',filters:[{name:'JSON',extensions:['json']}]})
    if(choice.canceled)return {cancelled:true}
    if(path.extname(choice.filePath).toLowerCase()!=='.json'||/^\\\\/.test(choice.filePath))return {ok:false}
    await fs.promises.writeFile(choice.filePath,JSON.stringify(entries.length?entries:[last()],null,2),{flag:'wx',mode:0o600})
    return {ok:true}
   }catch{return {ok:false}}
   finally{exporting=false}
  }
  return null
 })
 return {transport}
}
module.exports={install,record,classify,classifyError}

