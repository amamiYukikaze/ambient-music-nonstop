const fs=require('node:fs'),path=require('node:path')
module.exports=dir=>{
 const root=path.join(dir,'Notices')
 for(const name of ['LICENSE','LICENSES','THIRD_PARTY_NOTICES.md','AMBIENCE_ATTRIBUTION.md','builtin-ambience/manifest.json','builtin-ambience/provenance.json','ui/assets/fonts/OFL-1.1.txt','ui/assets/fonts/COPYING.txt','ui/assets/fonts/FONTLOG.txt']){
  const target=path.join(root,name)
  fs.mkdirSync(path.dirname(target),{recursive:true})
  fs.cpSync(name,target,{recursive:true})
 }
}
