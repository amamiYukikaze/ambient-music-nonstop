// Run against freshly packaged directories before creating joint release assets.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto')
const asar=require('@electron/asar'),version=require('./version.cjs')
const digest=b=>crypto.createHash('sha256').update(b).digest('hex')
const sounds=require('../builtin-ambience/manifest.json')
const suspect=/(?:\.sqlite(?:3)?|\.pem|\.key|\.pfx|\.log|\.bin|\.gguf|\.safetensors|\.wav|\.mp3|\.flac|\.m4a|\.pyc|\.part|\.env|(^|\/)config\.json)$|(?:__pycache__|node_modules)\//i
const secret=/-----BEGIN [^-\n]*PRIVATE KEY-----|[a-z0-9.-]*amamiykkz\.work|privateL0\d|(?:192\.168\.1\.9:178\d\d)|C:[\\/]Users[\\/]|(?:ghp_|hf_)[A-Za-z0-9]{22,}/i
function check(name,b){
 assert(!suspect.test(name),name)
 if(/\.(?:json|js|cjs|py|ps1|css|html|md|txt)$/i.test(name))assert(!secret.test(b.toString('utf8')),name)
 if(/\.opus$/i.test(name))assert.equal(digest(b),sounds.find(x=>x.file===path.basename(name))?.sha256,name)
}
for(const solo of process.argv[3]==='--solo'?[true]:[true,false]){
 const name=solo?'Roostone-Solo':'Roostone-Wing-Window'
 const root=path.resolve(process.argv[2]||'dist',name+'-win32-x64'),arc=path.join(root,'resources/app.asar')
 const files=asar.listPackage(arc).map(n=>n.replaceAll('\\','/').replace(/^\//,'')).filter(n=>!asar.statFile(arc,path.normalize(n)).files)
 const page=solo?'ui/index.html':'web/index.html'
 assert(files.includes(page))
 for(const shared of require('./form-files.cjs'))assert(files.includes(solo?shared:shared.replace(/^ui\//,'web/')),shared)
 assert(asar.extractFile(arc,path.normalize(page)).toString().includes('<span>Your listening room</span>'),page)
 for(const file of files){
  const bytes=asar.extractFile(arc,path.normalize(file))
  check(file,bytes)
  if(file==='package.json'){assert.equal(JSON.parse(bytes).version,version);assert.equal(JSON.parse(bytes).buildNumber,Number(fs.readFileSync('BUILD','utf8')))}
  if(!solo)assert(!/^server\/|^scripts\/|^ui\/|^backend\/|runtime-spec|worker\.py/.test(file),file)
  if(/^desktop\/|^ui\//.test(file))assert(bytes.equals(fs.readFileSync((solo&&!require('./form-files.cjs').includes(file)?'solo/':'')+file)),file)
  if(!solo&&/^web\/.*\.(?:js|html|css)$/.test(file)&&file!=='web/catalog.js')assert(bytes.equals(fs.readFileSync('ui/'+file.slice(4))),file)
 }
 assert(fs.existsSync(path.join(root,name+'.exe')))
 const backend=path.join(root,'resources/backend')
 assert.equal(fs.existsSync(backend),solo)
 const others=fs.readdirSync(root,{recursive:true}).filter(n=>fs.statSync(path.join(root,n)).isFile())
 for(const file of others){
  const n=file.replaceAll('\\','/')
  if(!/^(?:resources\/backend\/|Notices\/|resources\/runtime\.json)/.test(n)){
   assert(!suspect.test(n)||/^(?:snapshot_blob|v8_context_snapshot)\.bin$/.test(n),n);continue
  }
  const b=fs.readFileSync(path.join(root,n));check(n,b)
  if(/^resources\/backend\/(server|scripts)\//.test(n))assert(b.equals(fs.readFileSync('solo/'+n.slice(18))),n)
 }
 for(const {file,sha256} of sounds)assert.equal(digest(solo?fs.readFileSync(path.join(backend,'builtin-ambience',file)):asar.extractFile(arc,path.join('web','sounds',file))),sha256)
 console.log(name,version,files.length,'asar files',others.length,'loose files',sounds.length,'attributed recordings',digest(fs.readFileSync(arc)))
}

