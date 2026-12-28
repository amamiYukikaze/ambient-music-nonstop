// SPDX-License-Identifier: AGPL-3.0-only
const fs=require('node:fs'), path=require('node:path'), cp=require('node:child_process');
process.chdir(__dirname);
if(require('./package.json').version!==fs.readFileSync('VERSION','utf8').trim())throw Error('Version mismatch');
process.env.PYTHONUTF8='1';
const win=process.platform==='win32',py=path.resolve('.venv',win?'Scripts/python.exe':'bin/python');
function run(exe,args){
 const r=cp.spawnSync(exe,args,{stdio:'inherit'});
 if(r.error)throw r.error;
 if(r.status!==0)process.exit(r.status||1);
}
let args=process.argv.slice(2);
if(args[0]==='install'){
 const exe=process.env.ROOST_PYTHON||(win?'py':'python3');
 const prefix=win&&!process.env.ROOST_PYTHON?['-3.12']:[];
 run(exe,[...prefix,'-c','import sys; sys.exit(0 if sys.version_info >= (3,11) else "Python 3.11+ required")']);
 run(exe,[...prefix,'-m','venv','.venv']);
 run(py,['-m','pip','install','--only-binary=:all:','-r','requirements.txt']);
 run(py,['-m','pip','check']);
}else{
 if(!fs.existsSync(py))throw Error('Run npm run setup first');
 if(args[0]==='test'){for(const file of ['test_server.py','test_roost.py'])run(py,['-B',file])}
 else{
 const child=cp.spawn(py,['-B','-m','amn_server',...args],{stdio:'inherit'});
 for(const sig of ['SIGTERM','SIGINT'])process.on(sig,()=>child.kill(sig));
 child.once('exit',code=>process.exit(code??1));
 }
}
