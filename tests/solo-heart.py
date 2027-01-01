"""Exercise Solo on an empty temporary profile. Never use the production library."""
import os,sys,tempfile,time
from pathlib import Path
from unittest.mock import patch

with tempfile.TemporaryDirectory() as folder:
    os.environ['AMBIENT_DATA_DIR']=folder
    sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'solo'))
    from server import database as d,library as lib
    with patch('server.builtin_assets.repair_builtins'):
        d.initialize(recover=False)
    with d.connection() as db:
        for tid in ('a','b','c'):
            db.execute("""INSERT INTO tracks(id,style,title,path,duration,bytes,plays,status,created,metadata)
              VALUES(?,?,?,?,1,1,3,'ready','today','{}')""",(tid,tid,tid,folder+'/'+tid))
    def credit(tid):
        sid=lib.start_play(tid)
        with d.connection() as db:
            db.execute("UPDATE plays SET last_ping=? WHERE id=?",(time.time()-2,sid))
        r=lib.ping_play(sid,finish=True)
        assert r['counted'] and not lib.ping_play(sid,finish=True)['counted']
        return r['retired']
    with patch.object(lib,'write_sidecar'),patch.object(lib,'safe_path',Path):
        for _ in range(2):
            assert lib.like_track('a',True)['plays']==3
        assert lib.choose('a')['liked'] and not lib.choose('b')['liked']
        assert credit('b')
        lib.like_track('c',True)
        assert not credit('c')
        assert lib.like_track('c',False)['plays']==4
        assert lib.choose('c') is None
        for _ in range(4):
            assert not credit('a')
        assert lib.choose('a')['plays']==7
        assert credit('a')
        assert lib.choose('a') is None
        for tid in ('a','b','c'):
            try:lib.like_track(tid,True)
            except ValueError:pass
            else:raise AssertionError('resurrection')
        assert [r['plays'] for r in d.rows('SELECT plays FROM tracks ORDER BY id')]==[8,4,4]
    import logging
    logging.shutdown()
    print('PASS Solo: identical like retries, 3 existing credits, retire at 8 vs 4, replay dedup')
