"""Detect clear tempo breaks within a lo-fi track, independently of mix width."""
import numpy as np
from .qc import Rejection,decode


def pulse_report(flux, bpm):
    """Autocorrelation on a 100 Hz onset envelope. Swing can vary within a beat."""
    period=6000/float(bpm)
    lags=np.arange(max(2,round(period*.78)),round(period*1.28)+1)
    windows=[]
    for start in range(0,len(flux)-999,400):
        y=flux[start:start+1000]
        y=y-y.mean()
        ac=np.correlate(y,y,'full')[len(y)-1:]
        ac/=max(ac[0],1e-9)
        # Include every other beat, so ghost notes and a quiet backbeat are OK.
        support=ac[lags]+.5*np.maximum(ac[lags*2-1],np.maximum(ac[lags*2],ac[lags*2+1]))
        windows.append(support)
    if not windows:
        return dict(rejected=True,reason='too_short')
    evidence=np.stack(windows)
    common=lags[np.argmax(np.median(evidence,axis=0))]
    nearby=evidence[:,abs(lags-common)<=max(2,.05*common)].max(axis=1)
    peak=evidence.max(axis=1)
    distant=abs(lags[evidence.argmax(axis=1)]-common)>.085*common
    # Only a sustained, confident shift with no support for the original pulse
    # is a tempo break. A single fill or quiet phrase is not sufficient.
    breaks=distant & (peak>.22) & (nearby<peak*.4)
    lost=(nearby<.08)
    reason=None
    if (breaks[1:] & breaks[:-1]).any():reason='tempo_break'
    elif np.mean(lost)>.45 or (lost[1:-1] & lost[:-2] & lost[2:]).any():reason='missing_pulse'
    return dict(rejected=bool(reason),reason=reason,dominant_bpm=round(6000/float(common),1),
                windows=len(windows),weak_windows=int(lost.sum()),shift_windows=int(breaks.sum()),
                method='10 s onset autocorrelation, 4 s hop; tempo estimates may have metrical ambiguity')


def inspect_groove(path,bpm):
    import librosa
    signal=decode(path,12000,channels=1).ravel()
    flux=librosa.onset.onset_strength(y=signal,sr=12000,hop_length=120,n_fft=1024)
    return pulse_report(flux,bpm)


def require_groove(report):
    if report['rejected']:raise Rejection('lofi_rhythm: '+report['reason'])

def inspect_percussion(source):
    """Run gate 63 on the 48 kHz generator WAV, never the normalized archive."""
    from .beats import measure, classify
    rows=measure(source)
    if len(rows)<21:
        # Short Solo renders are outside the calibrated range. Keep the tempo gate.
        return dict(version=63,decision='out_of_scope',windows=len(rows))
    return classify(rows)


def require_percussion(report):
    if report['decision']=='review':
        raise Rejection('lofi_rhythm: dominant_percussion')
