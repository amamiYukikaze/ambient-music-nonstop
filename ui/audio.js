import {departure,railPosition} from './rail.js';
export const AMBIENCE_MEMORY_BUDGET=192*1024**2;
const bufferBytes=buffer=>buffer.length*buffer.numberOfChannels*4;
/** Legacy archives keep their files; trim only a decoded copy until they rotate out. */
export function trimLegacy(context,buffer,track){
  if(track.metadata?.qc?.edge_edit)return {buffer,head:0,tail:0};
  const sr=buffer.sampleRate,hop=Math.round(sr*.01),blocks=Math.floor(buffer.length/hop),levels=[];
  for(let b=0;b<blocks;b++){let sum=0;for(let c=0;c<buffer.numberOfChannels;c++){const y=buffer.getChannelData(c);for(let j=b*hop;j<(b+1)*hop;j+=8)sum+=y[j]*y[j];}levels.push(Math.sqrt(sum/(hop/8*buffer.numberOfChannels)));}
  const middle=levels.slice(Math.floor(blocks/5),Math.floor(blocks*4/5)).sort((a,b)=>a-b),threshold=Math.max(10**(-50/20),(middle[Math.floor(middle.length/2)]||0)*.28);
  function scan(values){let run=0;for(let i=0;i<Math.min(312,values.length);i++){run=values[i]>=threshold?run+1:0;if(run>=12)return Math.max(0,Math.min(3,(i-11)*.01-.06));}return 3;}
  const cap=Math.min(3,buffer.duration*.05),head=Math.min(cap,scan(levels)),tail=Math.min(cap,scan([...levels].reverse()));
  if(head+tail<.02)return {buffer,head:0,tail:0};
  const begin=Math.round(head*sr),end=buffer.length-Math.round(tail*sr),edited=context.createBuffer(buffer.numberOfChannels,end-begin,sr);
  for(let c=0;c<buffer.numberOfChannels;c++){const y=edited.getChannelData(c);y.set(buffer.getChannelData(c).subarray(begin,end));const fade=Math.round(sr*.025);for(let i=0;i<fade;i++){y[i]*=i/fade;y[y.length-1-i]*=i/fade;}}
  return {buffer:edited,head,tail};
}
/** Actual decoded-buffer playback. Generation never runs on this clock. */
export class RoomAudio {
  constructor(api, notify, changed) {
    this.api=api; this.notify=notify; this.changed=changed;
    this.context=new AudioContext({latencyHint:'playback'});
    this.music=this.context.createGain(); this.music.gain.value=.5;
    this.analyser=this.context.createAnalyser(); this.analyser.fftSize=2048; this.analyser.smoothingTimeConstant=.7;
    this.limiter=this.context.createDynamicsCompressor(); this.limiter.threshold.value=-3; this.limiter.knee.value=3; this.limiter.ratio.value=12; this.limiter.attack.value=.004; this.limiter.release.value=.2;
    this.music.connect(this.analyser); this.analyser.connect(this.limiter); this.limiter.connect(this.context.destination);
    this.voices=new Set(); this.layers=new Map(); this.buffers=new Map(); this.current=null; this.playing=false; this.busy=false; this.style='lofi'; this.nextAttempt=0;
    setInterval(()=>this.tick(),400);
  }
  async decode(kind,id) {
    if(kind==='ambience'){
      const info=await this.api('GET',`/ambience/${id}/info`),reserved=info.decoded_bytes;
      const used=()=>[...this.buffers.values()].reduce((sum,buffer)=>sum+bufferBytes(buffer),0);
      if(!Number.isSafeInteger(reserved)||reserved<=0||reserved>AMBIENCE_MEMORY_BUDGET||used()+(this.reservedAmbienceBytes||0)+reserved>AMBIENCE_MEMORY_BUDGET)throw Error('同时开启的环境声已达到内存上限，请先关闭一层声音再试。');
      this.reservedAmbienceBytes=(this.reservedAmbienceBytes||0)+reserved;const epoch=this.ambienceEpoch;
      try{
        const data=await window.ambient.audio(kind,id),decoder=new OfflineAudioContext(2,1,24000);
        const buffer=await decoder.decodeAudioData(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength));
        if(buffer.numberOfChannels>2||buffer.duration>180.25||buffer.sampleRate!==24000||used()+this.reservedAmbienceBytes-reserved+bufferBytes(buffer)>AMBIENCE_MEMORY_BUDGET)throw Error('环境声超过内存或时长限制，请裁剪后重新导入。');
        if(!this.blocked&&epoch===this.ambienceEpoch&&this.desiredLayers?.get(id)>0)this.buffers.set(id,buffer);
        return buffer;
      }finally{this.reservedAmbienceBytes-=reserved;}
    }
    const data=await window.ambient.audio(kind,id);
    return this.context.decodeAudioData(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength));
  }
  // Only decoded, scheduled voices own a clock. AudioContext time freezes on
  // suspend and is independent of the UI playhead, seeks and the wall clock.
  account(voice,closing=false) {
    if(voice.accounted)return;
    const end=Math.min(this.context.currentTime,voice.audioEnd);
    const now=performance.now();
    voice.heard+=Math.max(0,Math.min(end-voice.sampled,(now-voice.wall)/1000));
    voice.wall=now;
    voice.sampled=end;
    const listened=Math.floor(voice.heard*1000),reached=listened>=voice.threshold;
    if(!closing&&!reached)return;
    voice.accounted=true;
    this.api('POST','/plays/'+voice.session,{eligible:reached,listened_ms:listened}).catch(e=>this.notify(e.message));
  }
  elapsed(voice=this.current) { return voice ? Math.max(0,this.context.currentTime-voice.start) : 0; }
  // One deadline, driven by tick(). No secondary retry timers.
  defer(retry,limited=false) {
    const now=Date.now();
    const delay=Math.min(60,Math.max(5,Number(retry)||30),8*2**Math.min(3,this.misses||0));
    this.misses=Math.min(3,(this.misses||0)+1);
    if(limited)this.notBefore=now+1000*(Number(retry)||60);
    this.nextAttempt=this.waitUntil=Math.max(this.notBefore||0,now+Math.floor(delay*(900+Math.random()*100)));
  }
  wake(style) {
    if(style!==this.style||this.blocked||!this.playing||!this.waitUntil)return;
    if(this.prepared?.empty)this.prepared=null;
    this.nextAttempt=this.waitUntil=Math.max(Date.now(),this.notBefore||0);
  }
  async prepare() {
    if(this.blocked)return null;
    const old=this.current;
    if(this.prepared && this.prepared.from===old?.session && this.prepared.style===this.style)return this.prepared.promise;
    const style=this.style,from=old?.session;
    const promise=(async()=>{const response=await this.api('GET',`/next?style=${style}${old?`&exclude=${old.track.id}`:''}`);if(!response.track){
      if(this.prepared?.promise===promise){this.prepared.empty=true;this.defer(response.retry_after)}
      return null;
    }
    if(this.prepared?.promise===promise)this.waitUntil=0;
    const edit=trimLegacy(this.context,await this.decode('audio',response.track.id),response.track);return {track:response.track,...edit};})();
    this.prepared={from,style,promise};
    promise.catch(()=>{if(this.prepared?.promise===promise)this.prepared=null;});
    return promise;
  }
  async add(prepared,manual=false) {
    if(this.blocked)return;
    const {track,buffer}=prepared;
    if(!this.playing)return;
    const session=(await this.api('POST','/plays',{track_id:track.id})).session_id;
    if(!this.playing){window.ambient.ended?.(session);await this.api('POST',`/plays/${session}`,{eligible:false});return;}
    const source=this.context.createBufferSource(),gain=this.context.createGain(); source.buffer=buffer;
    const start=this.context.currentTime, previous=this.current;
    const crossfade=previous?Math.min(manual?1.2:(this.crossfade??6),Math.max(0,previous.buffer.duration-this.elapsed(previous))):.025;
    gain.gain.setValueAtTime(crossfade ? 0 : 1,start);
    if(crossfade)gain.gain.linearRampToValueAtTime(1,start+crossfade);
    source.connect(gain); gain.connect(this.music);
    const voice={source,gain,track,session,start,buffer,edgeEdit:{head:prepared.head,tail:prepared.tail},sampled:start,audioEnd:start+buffer.duration,heard:0,wall:performance.now(),threshold:Math.ceil(track.duration*600),accounted:false};
    if(previous && crossfade) {
      previous.gain.gain.cancelScheduledValues(start);
      previous.gain.gain.setValueAtTime(previous.gain.gain.value,start);
      previous.gain.gain.linearRampToValueAtTime(0,start+crossfade);
    }
    if(manual)for(const old of this.voices){this.account(old,true);old.gain.gain.cancelScheduledValues(start);old.gain.gain.setValueAtTime(old.gain.gain.value,start);old.gain.gain.linearRampToValueAtTime(0,start+crossfade);old.source.stop(start+crossfade);}
    this.current=voice;this.voices.add(voice);
    source.onended=()=>{
      window.ambient.ended?.(voice.session);this.voices.delete(voice); source.disconnect(); gain.disconnect();
      this.account(voice,true);
      if(this.current===voice){this.current=null;this.nextAttempt=Math.max(this.nextAttempt,this.waitUntil||0);this.changed();}
    };
    source.start(start); window.ambient.started?.(session); this.changed();
  }
  async next(manual=false,reselect=true) {
    if(this.busy||this.blocked||Date.now()<(this.notBefore||0))return;
    this.busy=true;
    try {
      this.playing=true;
      await this.context.resume();
      const requestedStyle=this.style;
      if(this.prepared?.empty&&Date.now()>=this.waitUntil)this.prepared=null;
      const response=await this.prepare();
      this.prepared=null;
      if(!this.playing)return;
      if(requestedStyle!==this.style||response&&response.track.style!==this.style){queueMicrotask(()=>this.next(manual));return;}
      if(response) {
        this.misses=0;this.nextAttempt=this.waitUntil=0;
        this.waitingNotified=false;
        this.playing=true;
        await this.add(response,manual);
      } else {
        this.nextAttempt=this.waitUntil||Date.now()+60000;
        if(manual || !this.current && !this.waitingNotified){this.notify('这个风格还没有新的曲目，正在等待声音库。');this.waitingNotified=true;}
      }
    } catch(e) {
      if(reselect&&e.staleBatch&&this.playing){queueMicrotask(()=>this.next(manual,false));return;}
      this.defer(e.retryAfter,e.status===429||e.status===503&&e.retryAfter);this.notify(`播放未完成：${e.message}`);}
    finally {this.busy=false;this.changed();}
  }
  async toggle() {
    if(this.blocked)return;
    if(this.playing) {
      this.playing=false;await this.context.suspend();
      for(const v of this.voices)this.account(v);
    } else {
      this.playing=true;await this.context.resume();
      if(!this.current)await this.next();
    }
    this.changed();
  }
  tick() {
    for(const v of this.voices)this.account(v);
    if(this.blocked||!this.playing || this.busy || Date.now()<this.nextAttempt)return;
    if(this.prepared?.empty)this.prepared=null;
    if(this.current && (this.current.buffer.duration-this.elapsed()<18 || (window.ambient?.pilot?.(this.style)&&this.elapsed()>2)) && !this.prepared)this.prepare().catch(e=>{
      if(!this.busy){this.defer(e.retryAfter,e.status===429||e.status===503&&e.retryAfter);this.notify(e.message)}
    });
    if(!this.current || this.current.buffer.duration-this.elapsed()<Math.max(.1,Math.min(this.crossfade??6,this.current.buffer.duration/4)))this.next();
  }
  async removeCurrent() {
    if(!this.current)return;
    const id=this.current.track.id;
    await this.api('POST',`/tracks/${id}/discard`);
    this.prepared=null;
    for(const v of [...this.voices]) {v.accounted=true;await this.api('POST','/plays/'+v.session,{eligible:false});v.source.stop();}
    this.current=null;await this.next(true);
  }
  setVolume(value) { this.music.gain.setTargetAtTime(value,this.context.currentTime,.12); }
  trainPosition(){return railPosition(this)}
  async layer(id,level) {
    if(this.blocked)return;
    const epoch=this.ambienceEpoch;
    this.desiredLayers ??= new Map();this.desiredLayers.set(id,level);
    const existing=this.layers.get(id);
    if(existing) {
      clearTimeout(existing.releaseTimer);existing.gain.gain.setTargetAtTime(level*.6,this.context.currentTime,.4);
      if(!level)existing.releaseTimer=setTimeout(()=>{
        if(this.layers.get(id)!==existing||this.desiredLayers.get(id)>0)return;
        existing.source.stop();existing.source.disconnect();existing.gain.disconnect();existing.source.buffer=null;
        this.layers.delete(id);this.buffers.delete(id);this.desiredLayers.delete(id);
      },1600);
      return;
    }
    if(!level){this.buffers.delete(id);return;}
    let buffer=this.buffers.get(id);
    if(!buffer){
      this.bufferLoads??=new Map();
      let pending=this.bufferLoads.get(id);
      if(!pending){pending=this.decode('ambience',id);this.bufferLoads.set(id,pending);}
      try{buffer=await pending;}
      finally{if(this.bufferLoads.get(id)===pending)this.bufferLoads.delete(id);}
    }
    // Re-check after asynchronous loading to avoid duplicate nodes from rapid slider events.
    if(this.blocked||epoch!==this.ambienceEpoch)return;
    if(!this.desiredLayers.get(id)){this.buffers.delete(id);return;}
    if(this.layers.has(id))return this.layer(id,this.desiredLayers.get(id)||0);
    const gain=this.context.createGain();
    gain.gain.value=0;gain.connect(this.limiter);
    let source;
    if(id==='train')source=departure(this.context,buffer,gain,Math.random,this.railStyle);
    else{
      source=this.context.createBufferSource();
      source.buffer=buffer;source.loop=true;source.connect(gain);source.start();
    }
    gain.gain.setTargetAtTime((this.desiredLayers.get(id)||0)*.6,this.context.currentTime,.4);
    this.layers.set(id,{source,gain});
  }
  async suspendForMigration(){
    this.blocked=true;this.playing=false;this.prepared=null;this.ambienceEpoch=(this.ambienceEpoch||0)+1;
    const voices=[...this.voices];
    for(const v of voices)this.account(v,true);
    for(const voice of voices){window.ambient.ended?.(voice.session);voice.source.onended=null;voice.source.stop();voice.source.disconnect();voice.gain.disconnect();}
    this.voices.clear();this.current=null;
    for(const layer of this.layers.values()){clearTimeout(layer.releaseTimer);layer.source.stop();layer.source.disconnect();layer.gain.disconnect();layer.source.buffer=null;}
    this.layers.clear();this.buffers.clear();this.bufferLoads?.clear();await this.context.suspend();this.changed();
  }
}
