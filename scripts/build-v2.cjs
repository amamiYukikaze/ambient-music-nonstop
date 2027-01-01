const fs=require('node:fs'),path=require('node:path')
const out=process.env.AMN_BUILD||'dist'
const web=path.join(out,'web'),client=path.join(out,'client')
if(fs.existsSync(web)||fs.existsSync(client))throw Error('Use a fresh build directory')
fs.mkdirSync(web,{recursive:true})
const files=new Set(['index.html','assets'])
function include(name){
 if(files.has(name))return
 files.add(name)
 if(name.endsWith('.js'))for(const m of fs.readFileSync('ui/'+name,'utf8').matchAll(/import\s*(?:[^'";]*?from\s*)?['"]\.\/([^'"]+)['"]/g)){
  if(!m[1].startsWith('assets/')&&m[1]!=='catalog.js')include(m[1])
 }
}
include('app.js')
include('remote.js')
for(const f of ['mini.js','mini.html','mini.css','widget.css','typography.css','room-interactions.css'])include(f)
for(const m of fs.readFileSync('ui/index.html','utf8').matchAll(/href="([^"]+\.css)"/g))include(m[1])
for(const name of files)fs.cpSync('ui/'+name,web+'/'+name,{recursive:true})
const styles=require('../server/styles.json').map(({id,name,subtitle})=>({id,name,subtitle}))
const ambience=require('../builtin-ambience/manifest.json').map(({id,sources})=>({id,sources}))
fs.writeFileSync(web+'/catalog.js','export const styles='+JSON.stringify(styles)+',ambience='+JSON.stringify(ambience)+';')
fs.mkdirSync(web+'/sounds')
for(const {id} of ambience)fs.copyFileSync('builtin-ambience/'+id+'.opus',web+'/sounds/'+id+'.opus')
for(const f of ['LICENSE','THIRD_PARTY_NOTICES.md','AMBIENCE_ATTRIBUTION.md'])fs.copyFileSync(f,web+'/'+f)
fs.cpSync('LICENSES',web+'/LICENSES',{recursive:true})
fs.mkdirSync(web+'/builtin-ambience')
for(const f of ['manifest.json','provenance.json'])fs.copyFileSync('builtin-ambience/'+f,web+'/builtin-ambience/'+f)
fs.mkdirSync(client+'/desktop',{recursive:true})
fs.cpSync(web,client+'/web',{recursive:true})
for(const name of ['forms.cjs','forms-preload.cjs','offline.cjs','resume.cjs','receipt.cjs','diagnostics.cjs','hearts.cjs','pilot.cjs','outbox.cjs','rotation.cjs','player.cjs','player-preload.cjs','listener.cjs','service.cjs','protocol.cjs','pools.cjs','cache.cjs','local-folders.cjs','security.cjs','brightness.cjs','brightness.ps1','icon.ico'])fs.copyFileSync('desktop/'+name,client+'/desktop/'+name)
fs.writeFileSync(client+'/package.json',JSON.stringify({name:'ambient-music-nonstop',productName:'Roostone Wing Window',version:require('./version.cjs'),license:'LicenseRef-ApacheNC-1.0',main:'desktop/player.cjs'}))
