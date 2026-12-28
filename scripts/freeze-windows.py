"""Validate both packages and freeze new archives without touching historical assets."""
import hashlib, pathlib, subprocess, sys, zipfile
root=pathlib.Path(__file__).resolve().parents[1]
v=(root/'VERSION').read_text().strip()
build=pathlib.Path(sys.argv[1] if len(sys.argv)>1 else root/'dist').resolve()
subprocess.run(['node','scripts/audit-windows.cjs',str(build)],cwd=root,check=True)
out=build/'candidates'
out.mkdir(exist_ok=True)
for name in ('Roostone-Solo','Roostone-Wing-Window'):
    d=build/(name+'-win32-x64')
    z=out/f'{name}-{v}-win32-x64.zip'
    with zipfile.ZipFile(z,'x',compression=zipfile.ZIP_DEFLATED,compresslevel=6) as f:
        for p in sorted(d.rglob('*')):
            if p.is_symlink() or not p.resolve().is_relative_to(d): raise ValueError(p)
            if p.is_file(): f.write(p,p.relative_to(build))
    with zipfile.ZipFile(z) as f:
        assert f.testzip() is None
        for entry in f.namelist():
            assert f.read(entry)==(build/entry).read_bytes(),entry
    print(z.name,z.stat().st_size,hashlib.sha256(z.read_bytes()).hexdigest(),flush=True)
