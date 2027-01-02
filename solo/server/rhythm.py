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


def percussion_report(signal):
    """Solo heuristic, mono 12 kHz. Count persistent, prominent broadband attacks.
    Ignore sub-bass in the onset detector; a kick by itself is not excessive.
    """
    n=8*12000
    window=np.hanning(480).astype(np.float32)
    counts=[]
    for start in range(0,len(signal)-n+1,n):
        audio=signal[start:start+n]
        frames=np.lib.stride_tricks.sliding_window_view(audio,480)[::120]
        power=np.abs(np.fft.rfft(frames*window))**2
        # 25 Hz bins. Require simultaneous low-mid and upper transients,
        # strong relative to the entire mix, not merely an audible hi-hat.
        mid=power[:,8:64].sum(axis=1)
        high=power[:,64:220].sum(axis=1)
        mix=power[:,1:].sum(axis=1)
        floor=max(float(np.mean(mix)),1e-10)
        def attacks(band,level):
            before=np.median(np.lib.stride_tricks.sliding_window_view(band,6)[:-2],axis=1)
            return (band[7:]>4*before)&(band[7:]>level*floor)
        peaks=np.flatnonzero(attacks(mid,.12)&attacks(high,.06))
        # Cluster adjacent attack frames and flams.
        counts.append(int(np.count_nonzero(np.diff(peaks,prepend=-100)>=9)))
    dense=sum(c>=32 for c in counts)
    return dict(method='solo-broadband-v1',window_seconds=8,windows=len(counts),
                dense_windows=dense,attacks=counts,
                rejected=len(counts)>=3 and 3*dense>=2*len(counts))


def inspect_groove(path,bpm):
    signal=decode(path,12000,channels=1).ravel()
    report={}
    if bpm:
        import librosa
        flux=librosa.onset.onset_strength(y=signal,sr=12000,hop_length=120,n_fft=1024)
        report=pulse_report(flux,bpm)
    percussion=percussion_report(signal)
    report['percussion']=percussion
    if percussion['rejected'] and not report.get('rejected'):
        report.update(rejected=True,reason='dominant_percussion')
    report.setdefault('rejected',False)
    return report


def require_groove(report):
    if report['rejected']:raise Rejection('lofi_rhythm: '+report['reason'])
