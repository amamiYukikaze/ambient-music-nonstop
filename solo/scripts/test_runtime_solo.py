"""Run from solo/ on Windows. Uses synthetic cached ZIPs and stubs every external tool."""
from pathlib import Path
import sys,json,tempfile,hashlib,subprocess,zipfile,shutil
sys.dont_write_bytecode=True
sys.path.insert(0,'scripts')
import runtime_health as health
for p in Path('scripts').glob('*.py'):
 compile(p.read_bytes(),str(p),'exec')
with tempfile.TemporaryDirectory(dir='scripts',prefix='probe-') as workspace:
 root=Path(workspace).resolve()
 scripts=root/'scripts'
 scripts.mkdir()
 s=json.loads(Path('scripts/runtime-spec.json').read_text())
 dlls=s['engine']['required']
 assets={'uv':['uv.exe'],'ffmpeg':['ffmpeg-9.0.2-essentials_build/bin/'+f+'.exe' for f in ['ffmpeg','ffprobe']],'flash':['bin/'+f for f in dlls[:4]],'cudart':['cuda/'+f for f in dlls[4:]]}
 downloads=root/'.downloads'
 downloads.mkdir()
 for name,files in assets.items():
  z=downloads/(name+'.zip')
  with zipfile.ZipFile(z,'w') as out:
   for fn in files:out.writestr(fn,b'fixture')
  s[name]['sha256']=health.sha256(z)
  s[name]['url']='invalid://no-network'
 digest=hashlib.sha256(b'fixture').hexdigest()
 s['uv']['executable_sha256']=s['engine']['cli_sha256']=digest
 s['ffmpeg']['executables']={'ffmpeg':digest,'ffprobe':digest}
 shutil.copy('scripts/runtime-backend.lock',scripts)
 spec=scripts/'runtime-spec.json'
 spec.write_text(json.dumps(s))
 script=Path('scripts/install-runtime.ps1').read_text()
 script='\n'.join('$global:LASTEXITCODE=0' if line.startswith(('& $uvExe','& $basePython')) else line for line in script.splitlines())
 script=script.replace('-lt 25GB','-lt 0GB')
 assert '& $uvExe' not in script and '& $basePython' not in script
 assert 'invalid://no-network' in spec.read_text()
 inst=scripts/'install-runtime.ps1'
 inst.write_text(script)
 r=subprocess.run(['powershell.exe','-NoProfile','-NonInteractive','-File',str(inst)],capture_output=True)
 if r.returncode:print(r.stdout.decode('utf8','replace')[-900:],r.stderr.decode('utf8','replace')[-600:])
 assert r.returncode==0
 assert len(health.engine_manifest(root,s))==len(dlls)
 def command(args,*a,**kw):
  key=Path(args[0]).stem
  return {'nvidia-smi':'8192','python':'{"ok":true,"errors":[]}', 'ffmpeg':'ffmpeg version 9.0.2','ffprobe':'ffprobe version 9.0.2','uv':'uv 0.12.17 (test)'}.get(key,'')
 health.command=command
 import runtime_cache
 runtime_cache.driver_identity=lambda:'mock'
 (root/'.venv-solo').mkdir()
 result=health.check_runtime(root,spec,complete_install=True)
 assert result['ok'],result
 assert health.check_runtime(root,spec)['ok']
 (root/s['engine']['folder']/dlls[-1]).write_bytes(b'changed')
 assert not health.check_runtime(root,spec)['ok']
 print('pass: PS5 cached archive layout, mocked tools, lock, boot, staged receipt, DLL tamper detection')
