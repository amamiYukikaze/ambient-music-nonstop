// Renderer adapter. Decoding, mixing, transitions and retries stay in RoomAudio.
import {targets} from './cache-targets.js';
import {styles,ambience} from './catalog.js';
const desktop=window.roomHost,events=[],plays=new Map(),prepared=new Map();
const history=JSON.parse(localStorage.getItem('room-history')||'[]');
const recent=JSON.parse(localStorage.getItem('room-cache-info')||'{}');
let token='',offline=false,saveTimer;
async function login(value,password){
 const previous=token;
 if(desktop&&password!==undefined){
  const result=await desktop.signIn(value,password);
  if(result.status!==200)throw Error(result.status===429?'登录过于频繁，请稍后重试。':[400,401,403].includes(result.status)?'账号或密码不正确，或账号已停用。':'暂时无法登录，请稍后重试。');
  token=result.id;
 }else token=desktop?await desktop.listener(value.trim()):value.trim();
 if(previous===token)return;
 prepared.clear();for(const p of plays.values())clearTimeout(p.timer);plays.clear();events.length=0;
 window.dispatchEvent(new Event(token?'room-login':'room-logout'));
}
function log(code,detail,level='info'){
 const entry={time:Date.now(),id:crypto.randomUUID(),code,detail,level};
 events.unshift(entry);events.length=Math.min(events.length,30);
 return entry;
}
let cacheLimit=80,priority=[],cursor=0;
try{
 const saved=JSON.parse(localStorage.getItem('cache-priority')||'[]');
 priority=styles.filter(s=>saved.includes(s.id)).map(s=>s.id);
}catch{}
async function warm(active){
 if(!desktop||!token||offline)return;
 const credential=token,ids=await desktop.ids();
 if(ids.length>=cacheLimit||credential!==token)return;
 const plan=targets(styles.map(s=>s.id),priority,active,cacheLimit);
 const needed=Object.keys(plan).filter(style=>ids.filter(id=>recent[id]?.style===style).length<plan[style]);
 if(!needed.length)return;
 const info=await desktop.warm(credential,needed[cursor++%needed.length]);
 if(!info||credential!==token)return;
 recent[info.id]=info;
 localStorage.setItem('room-cache-info',JSON.stringify(recent));
}
function settings(){return {cacheLimit,priority,crossfade:Number(localStorage.crossfade??6)}}
async function call(path,body,binary=false,credential=token){
 if(!credential||credential!==token)throw Error('请先登录。');
 const method=binary?'GET':'POST',payload=body===undefined?undefined:JSON.stringify(body);
 let status,data,retryAfter;
 try{
  if(desktop)({status,data,retryAfter}=await desktop.call(path,method,credential,payload));
  else{
   const headers=credential?{Authorization:'Bearer '+credential}:{};
   if(path==='next')headers['X-AMN-Report']='played60';
   if(payload)headers['Content-Type']='application/json';
   const r=await fetch('/v2/'+path,{method,body:payload,redirect:'error',cache:'no-store',credentials:'omit',headers,signal:AbortSignal.timeout(binary?60000:8000)});
   status=r.status;
   retryAfter=r.headers.get('retry-after');
   if(r.ok&&status!==204)data=binary?new Uint8Array(await r.arrayBuffer()):await r.json();
   if(path==='next'&&data&&r.headers.get('X-AMN-Report')==='played60')data.report_mode='played60';
  }
 }catch{offline=true;throw Error('正在连接声音库')}
 offline=false;
 if(credential!==token)throw Error('登录状态已更改。');
 if(status===429&&path!=='report')window.dispatchEvent(new Event('room-limited'));
 if(status===401){
  if(credential===token){await login('');window.dispatchEvent(new Event('room-expired'))}
  throw Error('登录已失效，密码可能已更改或授权已撤销，请重新登录。')
 }
 if(status<200||status>=300||path==='report'&&status!==204)throw Object.assign(Error('声音库暂时不可用，稍后将重试。'),{status,retryAfter});
 return data;
}
function cancel(id){
 const p=plays.get(id);
 if(p)clearTimeout(p.timer);
 plays.delete(id);
}
function account(id,body){
 const p=plays.get(id);
 if(!p||p.sent)return;
 if(!body.eligible){cancel(id);return}
 p.sent=true;
 const payload={session:p.ticket,played:true,listened_ms:body.listened_ms};
 const delays=[2000,5000,15000,30000,60000,120000,240000,480000];
 let retries=0;
 const active=()=>plays.get(id)===p&&p.credential===token;
 async function submit(){
  if(!active())return;
  try{
   await call('report',payload,false,p.credential);
   if(active()){cancel(id);log('played',Math.floor(payload.listened_ms/1000)+' s')}
  }catch(error){
   if(!active())return;
   const status=error.status;
   const after=error.retryAfter;
   const wait=after?(Number.isFinite(Number(after))?Number(after)*1000:Date.parse(after)-Date.now()):0;
   if(retries<delays.length&&(!status||[408,425,429,503].includes(status)||status>=500&&wait>0)){
    const delay=Math.max(delays[retries++],wait||0);
    if(Date.now()+delay>=p.expires){cancel(id);log('播放上报失败','本次播放授权已过期。','error');return}
    p.timer=setTimeout(submit,delay);
   }else{
    cancel(id);log('播放上报失败',error.message,'error');
   }
  }
 }
 submit();
}
async function request(method,path,body){
 if(path==='/configuration/save'){
  if(desktop&&body.settings.cacheLimit!==cacheLimit)cacheLimit=await desktop.cacheLimit(body.settings.cacheLimit);
  priority=body.settings.priority;
  localStorage.setItem('cache-priority',JSON.stringify(priority));
  localStorage.crossfade=body.settings.crossfade;
 }
 if(path==='/configuration'||path==='/configuration/save'){
  const locations=await window.ambient.folders();
  return {revision:1,config:{settings:settings()},config_path:locations.files||'localStorage'};
 }
 if(path==='/state'){
  const ids=desktop?await desktop.ids():[];
  if(desktop&&ids.length<=cacheLimit&&Object.keys(recent).some(id=>!ids.includes(id))){
   for(const id of Object.keys(recent))if(!ids.includes(id))delete recent[id];
   localStorage.setItem('room-cache-info',JSON.stringify(recent));
  }
  return {styles,ambience,cacheCount:ids.length,tracks:ids.map(id=>recent[id]).filter(Boolean),events,offline,settings:settings()};
 }
 if(path.startsWith('/ambience/'))return {decoded_bytes:180*24000*2*4};
 if(path.startsWith('/next?')){
  const q=new URLSearchParams(path.split('?')[1]),credential=token;
  const issued=Date.now();
  const {track,report_mode}=await call('next',{report_mode:'played60',style:q.get('style'),exclude:q.get('exclude'),history},false,credential);
  if(track){
   if(report_mode!=='played60'||!Number.isFinite(track.duration)||track.duration<=0||!track.session)throw Error('声音库尚未就绪，稍后将重试。');
   const {session,...info}=track;
   prepared.set(track.id,{ticket:session,credential,info,expires:issued+3600000});
   if(prepared.size>20)prepared.delete(prepared.keys().next().value);
   return {track:info};
  }
  return {track:null};
 }
 if(path==='/plays'){
  const id=crypto.randomUUID(),t=prepared.get(body.track_id);
  if(!t||!token||t.credential!==token||Date.now()>=t.expires)throw Error('请重新连接声音库。');
  history.unshift(body.track_id);history.length=Math.min(150,history.length);
  localStorage.setItem('room-history',JSON.stringify(history));
  plays.set(id,{ticket:t.ticket,credential:t.credential,expires:t.expires,track:body.track_id});
  return {session_id:id};
 }
 if(path.startsWith('/plays/')){account(path.slice(7),body);return}
 if(method==='POST'&&/^\/tracks\/[a-f0-9]{32}\/discard$/.test(path)){

  const id=path.split('/')[2];
  await call(path.slice(1),{});
  for(const [key,p] of plays)if(p.track===id)cancel(key);
  log('reported discard','');delete recent[id];
  return;
 }
 throw Error('此功能不在播放器中提供。');
}
window.ambient={
 request,login,warm,loggedIn:()=>Boolean(token),
 async restore(){
  if(!desktop)return;
  cacheLimit=await desktop.cacheLimit();
  token=await desktop.listener();
  const saved=await desktop.prefs();
  if(saved.preferences&&!localStorage.getItem('room-preferences'))localStorage.setItem('room-preferences',saved.preferences);
 },
 persist(value){if(desktop){clearTimeout(saveTimer);saveTimer=setTimeout(()=>desktop.prefs(value).catch(()=>{}),250)}},
 folders:()=>desktop?desktop.folders():Promise.resolve({}),
 pick:kind=>desktop?.pick(kind),
 async paint(render,scene){
  if(!desktop)return render(scene);
  const urls=new Map();
  try{
   for(const name of [scene.asset,scene.frame,scene.overlay]){
    const file=name+'.webp',bytes=await desktop.image(file);
    if(bytes)urls.set('assets/'+file,URL.createObjectURL(new Blob([bytes],{type:'image/webp'})));
   }
   return await render(scene,undefined,file=>urls.get(file)||file);
  }finally{for(const url of urls.values())URL.revokeObjectURL(url)}
 },
 async audio(kind,id){
  if(kind==='audio'){
   const data=await call('audio/'+id,undefined,true,prepared.get(id)?.credential);
   if(desktop){
    const ids=await desktop.ids();
    recent[id]=prepared.get(id)?.info;
    for(const old of Object.keys(recent))if(!ids.includes(old))delete recent[old];
    localStorage.setItem('room-cache-info',JSON.stringify(recent));
   }
   return data;
  }
  if(!ambience.some(item=>item.id===id))throw Error('环境声不可用');
  if(desktop)return desktop.sound(id);
  return new Uint8Array(await (await fetch('sounds/'+id+'.opus')).arrayBuffer());
 },
 setUnsaved:value=>desktop?.unsaved(value),
 onCloseRequest:fn=>desktop?.closeRequest(fn),
 window:action=>action==='close-saved'?desktop?.closeSaved():desktop?desktop.fullscreen():document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen(),
 aceMusic:()=>desktop?desktop.credit():window.open('https://acemusic.ai','_blank','noopener'),
 brightness:arg=>desktop?desktop.brightness(arg):Promise.resolve({supported:false,monitors:[]}),
 onVisibility:fn=>{document.addEventListener('visibilitychange',()=>fn(!document.hidden));desktop?.visibility(fn);},
 onBattery:fn=>{if(desktop)desktop.battery(fn);else navigator.getBattery?.().then(b=>{const update=()=>fn(!b.charging);b.onchargingchange=update;update()})}
};
