"""Inventory staged public blobs (never untracked machine state) before tagging."""
import hashlib,json,pathlib,subprocess
root=pathlib.Path(__file__).resolve().parents[1]
name='public-source-manifest.json'
def run(*args,data=None):
    return subprocess.check_output(['git',*args],cwd=root,input=data)
rows=[]
for raw in run('ls-files','-s','-z').split(b'\0'):
    if not raw:continue
    meta,p=raw.split(b'\t',1)
    mode,oid,stage=meta.decode().split()
    if mode not in ('100644','100755') or stage!='0':raise ValueError(raw)
    if p.decode()!=name:rows.append((p.decode(),oid))
from io import BytesIO
blobs=BytesIO(run('cat-file','--batch',data=''.join(oid+'\n' for p,oid in rows).encode()))
files=[]
for p,oid in rows:
    got,kind,size=blobs.readline().decode().split()
    assert got==oid and kind=='blob'
    data=blobs.read(int(size))
    assert blobs.read(1)==b'\n'
    if p=='BUILD':build=int(data.decode().strip())
    if p=='VERSION':version=data.decode().strip()
    files.append(dict(path=p,bytes=len(data),sha256=hashlib.sha256(data).hexdigest()))
out=dict(schema_version=1,version=version,build=build,files=files)
(root/name).write_bytes((json.dumps(out,ensure_ascii=False,indent=2)+'\n').encode())
print('Indexed',len(files),'staged files for',version)
