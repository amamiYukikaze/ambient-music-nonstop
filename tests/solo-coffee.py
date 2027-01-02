"""CPU-only Solo tests. No model or music files needed."""
from pathlib import Path
from unittest.mock import patch
import json, os, sys, tempfile
import numpy as np

sys.path.insert(0,str(Path(sys.argv[1]).resolve() if len(sys.argv)>1 else Path(__file__).resolve().parents[1]/'solo'))
import io,soundfile as sf
from server.beats import measure, classify
from server.rhythm import inspect_percussion, require_percussion
from server.qc import Rejection

rng=np.random.default_rng(63)
for label,freq,level,expect in [('low-only',4,0,'clear'),('soft-taps',1.5,.014,'clear'),('continuous-bursts',5,.17,'review'),('short-fill',5,.17,'clear')]:
 a=rng.normal(0,.0001,180*48000).astype('f')
 for i in range(5000,len(a)-8000,24000):
  t=np.arange(8000)/48000
  a[i:i+8000]+=.3*np.sin(2*np.pi*68*t)*np.exp(-32*t)
 for i in range(6000,(180 if label!='short-fill' else 14)*48000-3200,int(48000/freq)):
  a[i:i+3200]+=level*rng.normal(size=3200)*np.exp(-np.arange(3200)/790)
 b=io.BytesIO();sf.write(b,a,48000,format='WAV');b.seek(0)
 v=inspect_percussion(b);print(label,v['decision'],len(v['busy_s']),v['hits_s'],v['strong_s'])
 assert v['decision']==expect
 b.seek(0)
 assert v==classify(measure(b))
 try:require_percussion(v)
 except Rejection:assert expect=='review'
 else:assert expect=='clear'


b=io.BytesIO()
sf.write(b,a[:30*48000],48000,format='WAV')
b.seek(0)
assert inspect_percussion(b)['decision']=='out_of_scope'
b=io.BytesIO()
sf.write(b,a,44100,format='WAV')
b.seek(0)
try:inspect_percussion(b)
except ValueError:pass
else:raise AssertionError('wrong sample rate')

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
