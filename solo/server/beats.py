import numpy as np,soundfile as sf
from scipy.ndimage import median_filter
from scipy.signal import find_peaks
def measure(src):
 x,s=sf.read(src,dtype='float32',always_2d=True)
 if s!=48000 or not np.isfinite(x).all():raise ValueError('invalid')
 x=x.mean(axis=1)
 w=np.hanning(1920).astype('f')
 rows=[]
 for off in range(0,len(x)-s*8+1,s*8):
  z=np.lib.stride_tricks.sliding_window_view(x[off:off+s*8],1920)[::480]
  p=abs(np.fft.rfft(z*w))**2
  bands=np.stack([p[:,l:h].sum(axis=1) for l,h in [(1,5),(5,12),(12,40),(40,100),(100,200),(200,360),(360,640)]],1)
  total=bands.sum(1).mean()+1e-8
  bands/=total
  delta=np.maximum(0,bands-median_filter(bands,(27,1)))
  hi=delta[:,4:].sum(1)
  mid=delta[:,1:4].sum(1)
  peak=find_peaks(hi,distance=7,prominence=.015)[0]
  hard=peak[(mid[peak]>.075)&(hi[peak]>.045)]
  rows.append([off//s,len(peak)/8,len(hard)/8,hi.mean(),np.percentile(hi,99),mid.mean(),delta[:,0].mean(),bands[:,4:].sum(1).mean(),delta.sum(1).mean()])
 return np.array(rows)
def classify(a):
 if not 21<=len(a)<=23:raise ValueError('scope')
 busy=(a[:,1]>=2.5)&(a[:,2]>=1)&(a[:,3]>=.006)
 review=bool(busy.mean()>=.66 and a[:,1].mean()>=2.5 and a[:,2].mean()>=1.1)
 return dict(version=63,decision='review' if review else 'clear',windows=len(a),busy_s=a[busy,0].astype(int).tolist(),hits_s=round(float(a[:,1].mean()),3),strong_s=round(float(a[:,2].mean()),3))
if __name__=='__main__':
 import sys,io,hashlib,json
 from pathlib import Path
 p=Path(sys.argv[1])
 if p.resolve()!=p or not 0<p.stat().st_size<=80000000:raise ValueError('scope')
 b=p.read_bytes()
 if hashlib.sha256(b).hexdigest()!=sys.argv[2]:raise ValueError('digest')
 print(json.dumps(classify(measure(io.BytesIO(b))),allow_nan=False))
