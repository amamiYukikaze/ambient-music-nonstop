from zipfile import ZipFile,ZIP_DEFLATED
from pathlib import Path
import hashlib
import sys
root=Path(sys.argv[1])
# Point at a fresh, audited two-edition build. Never overwrite a prior binary.
version=Path('VERSION').read_text().strip()
build=int(Path('BUILD').read_text())
assert build>=101 and all(x.isdecimal() for x in version.split('.'))
assert not (root/'SHA256SUMS.txt').exists()
lines=[]
for name in (['Roostone-Solo'] if sys.argv[2:]==['--solo'] else ['Roostone-Wing-Window','Roostone-Solo']):
 folder=root/(name+'-win32-x64')
 out=root/(f'{name}-{version}-Build{build}-win32-x64.zip')
 files=sorted(x for x in folder.rglob('*') if x.is_file())
 assert files and (folder/(name+'.exe')).is_file()
 with ZipFile(out,'x',ZIP_DEFLATED,compresslevel=5) as z:
  for f in files:
   assert not f.is_symlink()
   z.write(f,f.relative_to(root))
 with ZipFile(out) as z:
  assert len(files)==len(z.namelist()) and z.testzip()==None
  for f in files:
   assert hashlib.sha256(z.read(f.relative_to(root).as_posix())).digest()==hashlib.sha256(f.read_bytes()).digest()
 line=hashlib.sha256(out.read_bytes()).hexdigest()+'  '+out.name
 print(line,len(files),out.stat().st_size,flush=True)
 lines.append(line)
(root/'SHA256SUMS.txt').write_text('\n'.join(lines)+'\n')
