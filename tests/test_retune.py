import json
import numpy as np
import pytest
from test_lifecycle import system


def test_positive_major_evidence():
    from server.tonality import major_rejection
    assert major_rejection(.82,-.14,.08) is None
    assert major_rejection(.82,.02,.08)=='major_not_established'
    assert major_rejection(.82,-.10,.5)=='sustained_minor_sections'
    assert major_rejection(.49,-.3,0)=='undetermined_tonality'


def test_city_and_school_have_separate_instrumentation():
    from server.style_qc import inspect_style
    from pathlib import Path
    with np.load(Path(__file__).resolve().parents[1]/'server/style_reference_v5.npz') as bank:
        anchors=dict(zip(bank['text_labels'].tolist(),bank['text_vectors']))
    assert not inspect_style(anchors['daily_piano'],'anime_daily')['passed']
    assert not inspect_style(anchors['anime_daily'],'daily_piano')['passed']
    assert not inspect_style(anchors['lofi'],'guzheng')['passed']


def test_lofi_pulse_allows_a_fill_but_rejects_drift():
    from server.rhythm import pulse_report,require_groove
    from server.qc import Rejection
    flux=np.zeros(6400)
    flux[::80]=1
    flux[42::80]=.3
    flux[1800:2000]=0
    report=pulse_report(flux,75)
    assert not report['rejected'] and report['dominant_bpm']==75
    flux[3200:]=0
    assert pulse_report(flux,75)['rejected']
    flux[3200::68]=1
    with pytest.raises(Rejection,match='tempo_break'):
        require_groove(pulse_report(flux,75))


def test_retired_style_does_not_reset_preferences(system):
    db,_,_,cfg=system
    from server import preferences
    c=preferences.read_config()
    c['styles'].append(dict(c['styles'][0],id='artcore'))
    weights={'lofi':10,'ambient':10,'daily_piano':10,'anime_daily':10,
             'orchestral':7,'guzheng':10,'guitar':10,'artcore':5,'winterlake':28}
    c['settings'].update(style_weights=weights,enabled_styles=list(weights),
                         style_pins=['artcore','winterlake'],auto_generate=False)
    c['setup']['first_library']={'path':str(cfg.DATA/'MusicLib'),'styles':['lofi','artcore']}
    cfg.CONFIG_FILE.write_text(json.dumps(c))
    db.initialize()
    migrated=preferences.read_config()
    assert 'recovery' not in migrated
    state=db.settings()
    assert 'artcore' not in state['enabled_styles'] and 'artcore' not in state['style_weights']
    assert not state['auto_generate'] and state['style_pins']==['winterlake']
    assert state['style_weights']['winterlake']==28 and sum(state['style_weights'].values())==100
    assert migrated['setup']['first_library']['styles']==['lofi']
    db.initialize()
    assert state==db.settings()


def test_all_guitar_meters_and_gong_keys(system):
    db,_,queue,cfg=system
    def params(style):
        return json.loads(db.rows('SELECT params FROM jobs WHERE id=?',(queue.enqueue(style),))[0]['params'])
    guitar=[params('guitar') for _ in cfg.STYLE_MAP['guitar']['prompts']]
    assert {p['timesignature'] for p in guitar}=={'3','4','6'}
    assert all(p['key'] in p['prompt'] and str(p['bpm']) in p['prompt'] for p in guitar)
    for _ in cfg.STYLE_MAP['guzheng']['prompts']:
        p=params('guzheng')
        assert '{' not in p['prompt'] and p['key'] in p['prompt']
        assert p['model_variant']=='ace-music-v1-flash'
    with pytest.raises(ValueError,match='Unknown style'):params('artcore')
