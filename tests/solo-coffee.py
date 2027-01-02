"""CPU-only Solo tests. No model or music files needed."""
from pathlib import Path
from unittest.mock import patch
import json, os, sys, tempfile
import numpy as np

sys.path.insert(0,str(Path(sys.argv[1]).resolve() if len(sys.argv)>1 else Path(__file__).resolve().parents[1]/'solo'))
from server.rhythm import percussion_report, inspect_groove, require_groove
from server.qc import Rejection

# Deterministic non-musical test signals, never rendered or written to disk.
rng=np.random.default_rng(108)
bed=rng.normal(0,.01,96000)
def block(interval,gain):
    x=bed.copy()
    for k in range(600,len(x)-1200,interval):
        t=np.arange(1200)/12000
        x[k:k+1200]+=.4*np.exp(-35*t)*np.sin(2*np.pi*64*t)
        x[k:k+1200]+=gain*rng.normal(size=1200)*np.exp(-70*t)
    return x

normal=block(4900,.034)
dense=block(2000,.21)
for frame in [normal,block(2000,0),block(2000,.003),block(6000,.21)]:
    assert not percussion_report(np.tile(frame,3))['rejected']
for n,expected in [(10,False),(19,True)]:
    x=np.concatenate([dense]*n+[normal]*(22-n))
    r=percussion_report(x)
    assert r['dense_windows']==n and r['rejected']==expected,r
    print('synthetic',n,r['windows'],expected)
    with patch('server.rhythm.decode',return_value=x[:,None]):
        report=inspect_groove('unused',None)
        try:require_groove(report)
        except Rejection as e:assert expected and 'dominant_percussion' in str(e)
        else:assert not expected

with tempfile.TemporaryDirectory() as profile:
    os.environ['AMBIENT_DATA_DIR']=profile
    from server import preferences as prefs, database as db, config
    assert config.DATA==Path(profile)
    with patch('server.builtin_assets.repair_builtins'):db.initialize()
    fresh=prefs.read_config()
    new=fresh['styles'][0]
    assert new['id']=='lofi' and new['prompt']==new['prompts'][0]
    assert all('quiet rounded kick' in t for t in new['prompts'])
    for custom in (False,True):
        cfg=json.loads(json.dumps(fresh))
        old=cfg['styles'][0]
        old['prompt_revision']='roostone-flash-2.1.0-r1'
        old['prompts']=[t[:t.index(' carrying the melody')]+' and gentle brushed drums.'+t.split('between hits.')[1] for t in old['prompts']]
        if custom:old['prompts'][0]+=' Custom.'
        old['prompt']=old['prompts'][0]
        raw=json.dumps(cfg).encode()
        config.CONFIG_FILE.write_bytes(raw)
        prefs.initialize_config()
        migrated=prefs.read_config()
        assert migrated['styles'][0]==(old if custom else new)
        assert migrated['styles'][1:]==fresh['styles'][1:]
        assert migrated['settings']==fresh['settings'] and migrated['setup']==fresh['setup']
        if not custom:assert any(p.read_bytes()==raw for p in Path(profile).glob('config.before-solo-*.json'))
        prefs.initialize_config()
        assert prefs.read_config()==migrated
    print('default, upgrade, backup, custom, restart OK')
    import logging
    for h in logging.getLogger('ambient').handlers:h.close()
