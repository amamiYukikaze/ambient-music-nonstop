"""Flash is installed separately. No inference or live-library mutation in unit tests."""
import json
from test_lifecycle import system

def test_arrangements_survive_restart(system):
    db,_,queue,cfg=system
    style='winterlake'
    n=len(cfg.STYLE_MAP[style]['prompts'])
    assert n>=3
    sequence=[]
    for step in range(n+1):
        if step==1:db.initialize()
        job=queue.enqueue(style)
        request=json.loads(db.rows('SELECT params FROM jobs WHERE id=?',(job,))[0]['params'])
        assert request['key'] in request['prompt']
        assert str(request['bpm']) in request['prompt']
        sequence.append(request['arrangement'])
    assert sorted(sequence[:-1])==list(range(n))
    assert sequence[-2]!=sequence[-1]

def test_native_command_has_fixed_executable_and_no_reference_audio(system,tmp_path):
    from server import flash
    p={'model_root':str(tmp_path/'folder with spaces'),'seed':22,'duration':120,
       'prompt':'A soft "piano" & bells | --out surprise'}
    cmd=flash.command(p,tmp_path/'test.wav')
    assert cmd[0]==str(flash.CLI) and cmd[0]!=str(tmp_path/'audiocpp_cli.exe')
    assert cmd[cmd.index('--text')+1]==p['prompt'] and cmd.count('--out')==1
    assert 'duration_sec=120' in cmd and 'mem_saver=true' in cmd
    assert '--audio' not in cmd and '--lyrics' not in cmd

def test_flash_requires_local_engine_and_gpu(system,monkeypatch,tmp_path):
    from server import flash,provisioning
    hw=dict(ace=True,gpus=[dict(vram_gb=8)])
    monkeypatch.setattr(flash,'CLI',tmp_path/'test.exe')
    assert not provisioning.flash_supported(hw)
    flash.CLI.touch()
    assert provisioning.flash_supported(hw)
    hw['gpus'][0]['vram_gb']=4
    assert not provisioning.flash_supported(hw)
    assert not provisioning.flash_supported(None)

def test_flash_failure_cannot_publish_old_audio(system,monkeypatch):
    from server import flash
    db,_,queue,cfg=system
    ident=queue.enqueue('winterlake')
    job=db.rows('SELECT * FROM jobs WHERE id=?',(ident,))[0]
    work=cfg.DATA/'staging'/ident
    work.mkdir()
    for name in ['result.json','qc-result.json']:
        (work/name).write_text('{"success":true}')
    for path in [*flash.required(cfg.DATA/'models'/flash.ID),cfg.DATA/'models/clap/pytorch_model.bin']:
        path.parent.mkdir(exist_ok=True,parents=True)
        path.touch()
    queue.Producer().process_job(job)
    assert db.rows('SELECT error_code FROM jobs WHERE id=?',(ident,))[0]['error_code']=='model_load_error'
    assert not (work/'qc-result.json').exists()
    assert not db.rows('SELECT * FROM tracks')
