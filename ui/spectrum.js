// One logarithmic FFT scale, envelope and bottom-up painter for every window.
export function sampleBands(audio,bins,count=64){
 audio.analyser.getByteFrequencyData(bins)
 return Array.from({length:count},(_,i)=>{
  const k=Math.round(2*Math.pow(220,i/(count-1)))
  return audio.playing?bins[Math.min(k,bins.length-1)]/255:0
 })
}
export function drawSpectrum(sc,levels,bands,dt,light=false,compact=false){
 const {width:w,height:h}=sc.canvas,count=levels.length
 const wide=compact==='widget'
 const step=w/count,gap=wide?Math.max(2,step-19):compact?2:6
 const inset=compact?(w-step*count)/2:0
 sc.clearRect(0,0,w,h)
 for(let i=0;i<count;i++){
  const target=bands[Math.round(i*(bands.length-1)/(count-1))]||0
  const rate=target>levels[i]?10:5
  levels[i]+=(target-levels[i])*(1-Math.exp(-rate*dt))
  const height=1+levels[i]**2*(h-3),x=inset+i*step
  sc.fillStyle=compact?`rgba(${light?'46,56,62':'229,233,234'},${.48+levels[i]*.47})`:`rgba(${light?'24,43,56':'215,223,220'},${.22+levels[i]*.6})`
  sc.beginPath();sc.roundRect(x,h-height,Math.max(2,step-gap),height,wide?4:compact?2.5:2);sc.fill()
 }
}
