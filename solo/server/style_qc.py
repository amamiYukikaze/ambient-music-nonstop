"""Conservative semantic drift gate, not proof of instrumentation or genre."""
from pathlib import Path
import numpy as np
from .qc import Rejection

# Calibrated against local reference excerpts; CLAP confuses related acoustic timbres.
LIMITS={'guitar':(.46,.05),'guzheng':(.37,.035),'lofi':(.52,0),
        'daily_piano':(.40,.03),'anime_daily':(.43,.035),'orchestral':(.38,.02)}

def inspect_style(vector,style):
    if style not in LIMITS:return None
    with np.load(Path(__file__).with_name('style_reference_v5.npz'),allow_pickle=False) as bank:
        labels=bank['text_labels'].tolist()
        scores=dict(zip(labels,map(float,bank['text_vectors']@vector)))
        reference=float(bank[style]@vector) if style in bank else None
    target,margin=LIMITS[style]
    evidence=scores[style]
    distinct=True
    if style in ('anime_daily','daily_piano'):
        # Text-only timbre anchors. A high generic anime score also matches solo piano.
        ensemble=max(scores['winds'],scores['pizzicato'])
        if style=='anime_daily':
            evidence=max(evidence,ensemble)
            distinct=ensemble>=.36 and ensemble>scores['ambient_piano']+.035
        else:
            distinct=scores['ambient_piano']>=ensemble-.045
    report={'version':6,'text_scores':scores,'reference_cosine':reference,
            'target_score':evidence,'distinct_timbre':distinct,
            'lofi_margin':evidence-scores['lofi'],'minimum_target':target,'minimum_margin':margin,
            'limitation':'Semantic screening only; not an instrument separation, tempo or human listening verdict.'}
    report['passed']=distinct and evidence>=target and report['lofi_margin']>=margin
    return report

def require_style(report):
    if report and not report['passed']:
        raise Rejection(f'style_mismatch: target {report["target_score"]:.3f}, margin {report["lofi_margin"]:.3f}, distinct timbre {report["distinct_timbre"]}')
