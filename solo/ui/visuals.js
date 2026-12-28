import {RoomAtmosphere} from './room-atmosphere.js';
/** Spectrum at 24 fps, room sprites at 18 fps; no refresh while hidden. */
export function visuals(audio, getEffects) {
  const spectrum=document.querySelector('#spectrum');
  const sc=spectrum.getContext('2d');
  const roomCanvas=document.querySelector('#scene-fx'),room=new RoomAtmosphere(roomCanvas,getEffects);
  const bins=new Uint8Array(audio.analyser.frequencyBinCount), levels=new Float32Array(64);
  let visible=true, battery=false, reduced=matchMedia('(prefers-reduced-motion: reduce)').matches, last=0, lastDraw=0, frame=null;
  const resize=()=>{
    for(const canvas of [spectrum,roomCanvas]){const r=canvas.getBoundingClientRect(),scale=Math.min(1,1440/r.width);canvas.width=Math.round(r.width*scale);canvas.height=Math.round(r.height*scale);}
  };new ResizeObserver(resize).observe(spectrum);window.addEventListener('resize',resize);resize();
  function schedule(){
    if(frame!==null)cancelAnimationFrame(frame);
    frame=null;
    if(visible&&!reduced&&!battery)frame=requestAnimationFrame(draw);
    else {sc.clearRect(0,0,spectrum.width,spectrum.height);room.clear();}
  }
  window.ambient.onBattery(value=>{battery=value;schedule();});
  window.ambient.onVisibility(value=>{visible=value;document.body.classList.toggle('low-power',!value);schedule();});
  matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change',e=>{reduced=e.matches;document.body.classList.toggle('reduced',reduced);schedule();});
  function draw(t) {
    frame=requestAnimationFrame(draw);
    if(!visible || reduced)return;
    room.draw(t,0);
    if(t-last<1000/24)return;
    const dt=Math.min((t-lastDraw)/1000,.07);lastDraw=t;last=t-((t-last)%(1000/24));
    const w=spectrum.width,h=spectrum.height;sc.clearRect(0,0,w,h);
    audio.analyser.getByteFrequencyData(bins);
    for(let i=0;i<64;i++){
      const k=Math.round(2*Math.pow(220,i/63));const target=audio.playing ? bins[Math.min(k,bins.length-1)]/255 : 0;
      const rate=target>levels[i]?10:5;levels[i]+=(target-levels[i])*(1-Math.exp(-rate*dt));
      const height=1+levels[i]**2*(h-3), x=i*w/64;
      sc.fillStyle=`rgba(215,223,220,${.22+levels[i]*.6})`;sc.beginPath();sc.roundRect(x,h-height,Math.max(2,w/64-6),height,2);sc.fill();
    }
  }schedule();
  return {painting(scene,image){room.setScene(scene,image);},reduce(value){reduced=value;document.body.classList.toggle('reduced',value);schedule();},get reduced(){return reduced;},get stats(){return room.stats;}};
}
