from pathlib import Path
import sys,zipfile,json
repo=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(repo/'solo'))
import subprocess
historic=json.loads(subprocess.check_output(['git','show','b4d9a2427b182bb42f962c76a38d5817613963f8:server/styles.json'],cwd=repo))
from tempfile import TemporaryDirectory
from unittest.mock import patch
import os,json,hashlib
with TemporaryDirectory() as folder:
    os.environ['AMBIENT_DATA_DIR']=folder
    from server import provisioning as p,flash,config,preferences as prefs,database as db,queue
    # Isolated mock only. Never create a real acceptance record.
    with patch.object(flash,'terms_accepted',return_value=False):
        for local in [True,False]:
            try:p.start_download([flash.ID,'Q4_0'],folder,local_only=local)
            except ValueError as e:assert 'ACE Music' in str(e)
            else:raise AssertionError('model access before consent')
        try:flash.render(None,{},None)
        except ValueError as e:assert 'ACE Music' in str(e)
        else:raise AssertionError('render before consent')
        with patch.object(queue,'settings',return_value={}), patch.object(queue,'rows',return_value=[]), patch.object(prefs,'read_config',return_value={'setup':{'models_verified':True}}):
            try:queue.enqueue('lofi')
            except ValueError as e:assert 'ACE Music' in str(e)
            else:raise AssertionError('queue before consent')
    import shutil
    notices=Path(folder)/'notices'
    shutil.copytree(repo/'solo'/'desktop'/'ace',notices)
    p.check_notices(notices)
    (notices/'NOTICE').write_bytes(b'invalid')
    try:p.check_notices(notices)
    except ValueError:pass
    else:raise AssertionError('modified conversion notice')
    print('offline license, conversion and pre-consent guards OK')
    flash.terms_accepted=lambda:True
    root=Path(folder).resolve()
    assert config.DATA==root
    with patch('server.builtin_assets.repair_builtins'):db.initialize()
    import logging
    for h in logging.getLogger('ambient').handlers:h.close()
    data=prefs.read_config()
    prefs.validate_styles(data['styles'])
    shipped={s['id']:s for s in data['styles']}
    data['styles']=historic
    data['setup'].update(models=['acestep-v15-turbo','clap'],models_verified=True,complete=True,hardware={'ace':True,'sa3':False,'gpus':[{'vram_gb':8}]})
    data['styles'][0].update(model_variant='acestep-v15-sft',prompts=['custom {key} {bpm}'])
    data['styles'][3]['model_variant']='stable-audio-3-medium'
    data['settings'].update(duration=150,auto_generate=True)
    raw=json.dumps(data).encode()
    config.CONFIG_FILE.write_bytes(raw)
    with db.connection() as c:
        c.execute("INSERT INTO tracks VALUES ('a','lofi','t','p',180,1,3,'ready','', '{}',NULL,NULL)")
    prefs.initialize_config()
    migrated=prefs.read_config()
    assert all(s['model_variant']==flash.ID for s in migrated['styles'])
    assert migrated['styles'][0]['prompts']==['custom {key} {bpm}']
    assert len(migrated['styles'])==8
    assert all(s==shipped[s['id']] for s in migrated['styles'][1:])
    assert db.settings()['duration']==150 and db.settings()['auto_generate']
    assert migrated['setup']['complete'] and not migrated['setup']['models_verified']
    assert migrated['settings']['duration']==150 and migrated['settings']['auto_generate']
    assert migrated['paths']==data['paths']
    assert next(root.glob('config.before-solo-*.json')).read_bytes()==raw
    assert db.rows("SELECT plays FROM tracks WHERE id='a'")[0]['plays']==3
    prefs.initialize_config()
    assert prefs.read_config()==migrated
    try:queue.enqueue('lofi')
    except ValueError:pass
    else:raise AssertionError('stale verification')
    print('config migration, backup, restart, prompt/path/history, unverified generation blocked OK')
    flash.CLI=root/'stub';flash.CLI.write_bytes(b'stub')
    for i,q in enumerate(flash.WEIGHTS):
        selection=[flash.ID,q]
        items=list(p._manifest(q))
        assert len(items)==13 and sum(1 for r in items if r['remote'].endswith('.gguf'))==1
        assert items[0]['remote']==flash.WEIGHTS[q][0]
        assert p.flash_supported({'ace':True,'gpus':[{'vram_gb':flash.WEIGHTS[q][3]}]},q)
        assert not p.flash_supported({'ace':True,'gpus':[{'vram_gb':flash.WEIGHTS[q][3]-1}]},q)
        command=flash.command(dict(model_root=str(root),quantization=q,seed=1,prompt='fixture',duration=180),'fake.wav')
        assert command[command.index('--model')+1]==str(root/items[0]['remote'])
        assert flash.selected(selection)==q
        print(q,'pinned manifest, tier, CLI OK')
    stub=root/'stub'
    assert p._verified(stub,dict(size=4,checksum=hashlib.sha256(b'stub').hexdigest()))
    assert not p._verified(stub,dict(size=4,checksum='0'*64))
    with patch.object(p,'_manifest',lambda quantization:[dict(size=4,checksum=hashlib.sha256(b'stub').hexdigest(),relative='stub')]):
        p.start_download([flash.ID,'Q4_0'],folder,local_only=True)
        p._thread.join(3)
        assert p.snapshot()['phase']=='done',p.snapshot()
    prefs.replace_styles(list(shipped.values()))
    for name,style in config.STYLE_MAP.items():
        job=queue.enqueue(name)
        req=json.loads(db.rows('SELECT params FROM jobs WHERE id=?',(job,))[0]['params'])
        assert req['key'] in style['keys']
        assert (req['bpm'] is None and name=='guzheng') or style['bpm'][0]<=req['bpm']<=style['bpm'][1]
        assert req['quantization']=='Q4_0'
        assert req['prompt']==style['prompts'][req['arrangement']].replace('{bpm}',str(req['bpm'])).replace('{key}',req['key']).replace('{tonic}',req['key'].split()[0])
    print('offline checksum, mock verify, queue all eight exact prompts OK')
    import logging
    for h in logging.getLogger('ambient').handlers:h.close()
