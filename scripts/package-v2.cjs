const {packager}=require('@electron/packager')
const path=require('node:path')
packager({dir:'dist/client',out:process.env.AMN_OUT||'dist',name:'AMN',icon:path.resolve('desktop/icon.ico'),
 platform:'win32',arch:'x64',asar:true,prune:false,electronVersion:require('../package.json').devDependencies.electron,
 ...(process.env.AMN_ELECTRON_ZIP?{electronZipDir:process.env.AMN_ELECTRON_ZIP}:{})
}).then(paths=>{
 for(const dir of paths)require('./notices.cjs')(dir)
 console.log(paths)
}).catch(e=>{console.error(e);process.exitCode=1})
