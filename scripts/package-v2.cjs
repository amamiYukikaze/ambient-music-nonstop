const {packager}=require('@electron/packager')
const fs=require('node:fs'),path=require('node:path')
const version=require('./version.cjs')
const buildNumber=Number(fs.readFileSync(path.join(__dirname,'..','BUILD'),'utf8').trim())
if(!Number.isSafeInteger(buildNumber)||buildNumber<101)throw Error('Invalid BUILD')
const base=process.env.AMN_BUILD||'dist', out=process.env.AMN_OUT||base
const copy=(src,dest)=>fs.cpSync(src,dest,{recursive:true,filter:p=>!/(?:__pycache__|\.pyc$|\.log$|\.env$|\.sqlite)/i.test(p)})
const common=['AMBIENCE_ATTRIBUTION.md','builtin-ambience/manifest.json','builtin-ambience/provenance.json','ui/assets/fonts/OFL-1.1.txt','ui/assets/fonts/COPYING.txt','ui/assets/fonts/FONTLOG.txt']
async function bundle(solo){
 const name=solo?'Roostone-Solo':'Roostone-Wing-Window',dir=path.join(base,solo?'solo':'client')
 if(solo){
  fs.mkdirSync(dir,{recursive:true})
  for(const folder of ['desktop','ui'])copy('solo/'+folder,path.join(dir,folder))
  for(const f of require('./form-files.cjs'))copy(f,path.join(dir,f))
  fs.writeFileSync(path.join(dir,'package.json'),JSON.stringify({name:'roostone-solo',productName:'Roostone Solo',version,license:'AGPL-3.0-only',main:'desktop/main.cjs'}))
 }
 const meta=JSON.parse(fs.readFileSync(path.join(dir,'package.json')))
 if(meta.version!==version)throw Error('stale staging')
 fs.writeFileSync(path.join(dir,'package.json'),JSON.stringify({...meta,buildNumber}))
 const [d]=await packager({dir,out,name,buildVersion:version+'.'+buildNumber,icon:path.resolve(dir,'desktop/icon.ico'),platform:'win32',arch:'x64',asar:true,prune:false,electronVersion:require('../package.json').devDependencies.electron,...(process.env.AMN_ELECTRON_ZIP?{electronZipDir:process.env.AMN_ELECTRON_ZIP}:{})})
 if(!d)throw Error('Use an empty destination')
 if(!solo)require('./notices.cjs')(d)
 else{
  const back=path.join(d,'resources/backend')
  copy('solo/desktop/ace',path.join(d,'Notices/ACE-Music'))
  copy('solo/server',path.join(back,'server'))
  copy('builtin-ambience',path.join(back,'builtin-ambience'))
  copy(path.join(dir,'package.json'),path.join(back,'package.json'))
  for(const f of ['qc_worker.py','worker_watchdog.py','window_visibility.py','install-runtime.ps1','runtime_health.py','runtime_cache.py','runtime-spec.json','runtime-backend.lock'])copy('solo/scripts/'+f,path.join(back,'scripts',f))
  copy('solo/scripts/runtime-spec.json',path.join(d,'resources/runtime.json'))
  for(const f of common)copy(f,path.join(d,'Notices',f))
  for(const f of ['LICENSE','THIRD_PARTY_NOTICES.md'])copy('solo/'+f,path.join(d,'Notices',f))
 }
 console.log(d)
}
;(async()=>{
 const only=process.argv[2]
 if(!only||only==='window')await bundle(false)
 if(!only||only==='solo')await bundle(true)
})().catch(e=>{console.error(e);process.exitCode=1})
