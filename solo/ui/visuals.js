import {drawSpectrum,sampleBands} from './spectrum.js'
import {RoomAtmosphere} from './room-atmosphere.js';
/** Spectrum at 24 fps, room sprites at 18 fps; no refresh while hidden. */
export function visuals(audio, getEffects) {
  const spectrum=document.querySelector('#spectrum');
  const sc=spectrum.getContext('2d');
  const roomCanvas=document.querySelector('#scene-fx'),room=new RoomAtmosphere(roomCanvas,getEffects);
  const bins=new Uint8Array(audio.analyser.frequencyBinCount), levels=new Float32Array(64);
  let visible=true, battery=false, reduced=matchMedia('(prefers-reduced-motion: reduce)').matches, last=0, lastDraw=0, frame=null;
  let asleep=false;
  const resize=()=>{
    if(asleep)return;
    for(const canvas of [spectrum,roomCanvas]){const r=canvas.getBoundingClientRect(),scale=Math.min(1,1440/r.width);canvas.width=Math.round(r.width*scale);canvas.height=Math.round(r.height*scale);}
  };new ResizeObserver(resize).observe(spectrum);window.addEventListener('resize',resize);resize();
  function schedule(){
    if(frame!==null)cancelAnimationFrame(frame);
    frame=null;
    if(asleep)return;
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
    drawSpectrum(sc,levels,sampleBands(audio,bins),dt)
  }schedule();
  function sleep(value){
    if(asleep===value)return;
    asleep=value;
    if(asleep){
      schedule();
      room.setScene(null,null);
      // Hiding the WebGL layer alone retains its texture atlas and art plates.
      const stage=room.living.stage;
      if(stage){
        room.living.stage=null;
        stage.art=null;
        stage.el.remove();
        stage.el.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
      }
      for(const canvas of [spectrum,roomCanvas])canvas.width=canvas.height=0;
      levels.fill(0);
    }else{
      resize();
      schedule();
    }
  }
  return {sleep,painting(scene,image){room.setScene(scene,image);},reduce(value){reduced=value;document.body.classList.toggle('reduced',value);schedule();},get reduced(){return reduced;},get throttled(){return reduced||battery;},get stats(){return room.stats;}};
}
