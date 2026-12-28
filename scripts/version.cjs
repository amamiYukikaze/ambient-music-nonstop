const fs=require('node:fs'),path=require('node:path')
const v=fs.readFileSync(path.join(__dirname,'..','VERSION'),'utf8').trim()
if(!/^\d+\.\d+\.\d+$/.test(v)||[require('../package.json').version,require('../package-lock.json').version,require('../package-lock.json').packages[''].version].some(x=>x!==v))throw Error('Reconcile VERSION and npm metadata before building')
if(require('../roost/package.json').version!==v||fs.readFileSync(path.join(__dirname,'..','roost','VERSION'),'utf8').trim()!==v)throw Error('Roost version mismatch')
module.exports=v
