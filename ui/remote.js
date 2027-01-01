// Renderer adapter. Decoding, mixing, transitions and retries stay in RoomAudio.
import {budgets} from './cache-targets.js';
import {styles,ambience} from './catalog.js';
const desktop=window.roomHost,events=[],plays=new Map(),prepared=new Map();
const history=JSON.parse(localStorage.getItem('room-history')||'[]');
const recent=JSON.parse(localStorage.getItem('room-cache-info')||'{}');
function diagnostic(detail){
 if(typeof CustomEvent==='function')window.dispatchEvent(new CustomEvent('room-diagnostic',{detail}));
}
let warnedDisk=false;
let token='',offline=false,saveTimer;
async function login(value,password){
 const previous=token;
 if(desktop&&password!==undefined){
  const result=await desktop.signIn(value,password);
  if(result.status!==200)throw Error(({timeout:'连接超时，请检查代理或网络后重试。',dns:'无法解析曲库地址。',tls:'无法验证曲库的安全证书。',proxy:'无法连接代理，请检查系统代理设置。',network:'无法连接曲库，请检查网络。'})[result.reason]||(result.status===426?'请更新栖声后继续登录。':result.status===429?'登录过于频繁，请稍后重试。':[400,401,403].includes(result.status)?'账号或密码不正确，或账号已停用。':'暂时无法登录，请稍后重试。'));
  token=result.id;
 }else token=desktop?await desktop.listener(value.trim()):value.trim();
 if(previous===token)return;
 resetPools();prepared.clear();for(const p of plays.values())clearTimeout(p.timer);plays.clear();events.length=0;
 window.dispatchEvent(new Event(token?'room-login':'room-logout'));
}
function log(code,detail,level='info'){
 const entry={time:Date.now(),id:crypto.randomUUID(),code,detail,level};
 events.unshift(entry);events.length=Math.min(events.length,30);
 return entry;
}
let cacheLimit=112,priority=[],activeStyle='',switched=true,legacy=false,working=false,timer;
const fallback=new Set();
const rolling=new Map(),mixedStyles=new Set(),leases=new Map();
const tombstones=new Set(),evictable=new Set(),unavailable=new Set(),tried=new Map();
const all=styles.map(s=>s.id),due=new Map(),enabled=new Set(),subscriptions=new Map(),held=new Map(),generations=new Map(),pending=new Map(),bulk=new Map(),syncing=new Map(),tasks=new Set();
try{
 const saved=JSON.parse(localStorage.getItem('cache-priority')||'[]');
 priority=all.filter(s=>saved.includes(s));
}catch{}
function resetPools(){
 fallback.clear();clearTimeout(timer);tasks.clear();due.clear();enabled.clear();generations.clear();pending.clear();bulk.clear();syncing.clear();
 legacy=false;switched=true;
 rolling.clear();mixedStyles.clear();leases.clear();subscriptions.clear();tombstones.clear();evictable.clear();unavailable.clear();tried.clear();
 for(const id of held.values())desktop?.hold?.(id,false).catch(()=>{});
 held.clear();
}
function release(id){
 if(!id||[...held.values()].includes(id)||[...plays.values()].some(p=>p.track===id))return;
 desktop?.hold?.(id,false).catch(()=>{});
}
function ended(session){
 const id=held.get(session);held.delete(session);release(id);
}
function plan(){
 const frequent=[...enabled].sort((a,b)=>Number(b===activeStyle)-Number(a===activeStyle));
 return budgets(all,priority,activeStyle,cacheLimit,frequent);
}
function leaseFor(info){
 const l=leases.get(info?.id);
 return l&&l.style===info.style&&l.pool===info.pool&&l.batch===info.batch&&l.expires_at*1000>Date.now()?l:null;
}
function obsolete(info,online=false){
 if(!info)return true;
 if(online&&info.localPermit&&desktop?.ready)return unavailable.has(info.id);
 const current=generations.get(info.style)?.[info.pool];
 const r=rolling.get(info.style+':'+info.pool);
 if(r?.pilot&&online)return unavailable.has(info.id)||tombstones.has(info.id);
 if(r)return unavailable.has(info.id)||tombstones.has(info.id)||!info.batch||
   (info.batch!==r.headline_batch&&!r.retained_batches.includes(info.batch));
 return unavailable.has(info.id)||tombstones.has(info.id)||
  current!==undefined&&info.batch!==current&&!(mixedStyles.has(info.style)&&info.batch>0&&info.batch<current)&&!leaseFor(info);
}
async function manifest(style,force=false){
 if(!desktop?.poolSync||!token||legacy||!all.includes(style))return;
 if(syncing.has(style))return syncing.get(style);
 if(!force&&(due.get(style)||0)>Date.now())return;
 const key=token;
 const job=(async()=>{
  due.set(style,Date.now()+60000);
  const ids=(await desktop.ids()).filter(id=>recent[id]?.style===style);
  const explicit=subscriptions.get(style);
  const opt=explicit??((priority.includes(style)||style===activeStyle)&&!enabled.has(style)?true:undefined);
  if(key!==token)return;
  const m=await desktop.poolSync(key,style,ids,opt);
  if(key!==token)return;
  if(m.status===404){legacy=true;return}
  if(m.status===401){await login('');window.dispatchEvent(new Event('room-expired'));return}
  if(m.status!==200){due.set(style,Date.now()+1000*Math.max(60,m.retry||0));return}
  const unchanged=subscriptions.get(style)===explicit;
  if(unchanged)subscriptions.delete(style);
  for(const id of ids)evictable.delete(id);
  for(const id of m.evict||[])evictable.add(id);
  for(const id of [...(m.retired||[]),...(m.safe||[])])unavailable.add(id);
  for(const id of m.tombstones||[])tombstones.add(id);
  // Only an explicit current-generation offer can reinstate a batch tombstone.
  for(const t of m.add||[])tombstones.delete(t.id);
  // A manifest stamps only the named batch. Never rewrite old limits to the new default.
  for(const item of m.add||[])if(ids.includes(item.id)&&item.play_limit&&recent[item.id]?.batch===item.batch)
   recent[item.id].play_limit=item.play_limit;
  for(const pool of ['main','emergency']){
   const lane=style+':'+pool, r=m['rolling_'+pool];
   if(r)rolling.set(lane,r);else rolling.delete(lane);
  }
  if(m.mixed)mixedStyles.add(style);else mixedStyles.delete(style);
  for(const id of ids)leases.delete(id);
  for(const l of m.leases||[])leases.set(l.id,{...l,style});
  const prior=generations.get(style);
  if(m.version>=2)generations.set(style,m.batches);
  const changed=m.version>=2&&['main','emergency'].some(k=>m.batches[k]>0&&m.batches[k]!==prior?.[k]);
  if(style===activeStyle&&(m.seconds>0||m.add.length||changed)&&typeof CustomEvent==='function')
   window.dispatchEvent(new CustomEvent('room-available',{detail:style}));
  if(m.bootstrap)fallback.add(style);else fallback.delete(style);
  if(m.main||m.bootstrap)enabled.add(style);else enabled.delete(style);
  if(['waiting_stock','awaiting_main_rotation'].includes(m.pilot?.emergency_fallback)||Object.values(m.pilot?.get_wait||{}).some(v=>v==='waiting_stock'||v==='waiting_new_online'))diagnostic('empty');

  const now=Date.now();
  due.set(style,Math.max(now+30000,m.at*1000>now?m.at*1000:now+1000*m.retry));
  if(!unchanged){due.delete(style);tasks.add(style);return}
  return m;
 })().finally(()=>{if(syncing.get(style)===job)syncing.delete(style)});
 syncing.set(style,job);
 return job;
}
function schedule(){
 clearTimeout(timer);
 if(!desktop?.poolSync||!token||legacy||!all.length)return;
 const next=Math.min(...all.map(k=>due.get(k)||Date.now()));
 timer=setTimeout(()=>warm(activeStyle),Math.max(1000,Math.min(2147483647,next-Date.now())));
}
async function fill(style,m){
 const key=token,{reserve,main}=plan();
 if(!m||!key||!reserve[style])return;
 const yLow=m.pilot?.pools?.emergency;
 const rescue=m.bootstrap||yLow&&yLow.remaining_plays<yLow.threshold&&(yLow.pending||yLow.can_request);
 const allowMain=m.bootstrap||m.main&&(main[style]||rescue);
 const cap=reserve[style]+main[style];
 const jobs=[...m.add].sort((a,b)=>Number(a.pool==='main')-Number(b.pool==='main'));

 for(const info of jobs){
  if(token!==key||pending.has(style))break;
  if(m.bulk&&pending.size){bulk.set(style,m);break}
  if(!m.bulk&&pending.has(activeStyle)&&style!==activeStyle){pending.set(style,m);break}
  if(obsolete(info))continue;
  if(prepared.size&&style!==activeStyle)await new Promise(resolve=>setTimeout(resolve,150));
  if(info.pool==='main'&&!allowMain)continue;
  const live=await desktop.ids();
  if(live.includes(info.id)||prepared.has(info.id))continue;
  // Only fill this granted cohort. Earlier eligible cohorts remain playable.
  const count=live.filter(id=>recent[id]?.style===style&&recent[id].pool===info.pool&&recent[id].batch===info.batch).length;
  if(count>=(info.pool==='main'?(main[style]||m.pilot?.pools?.main?.size||0):reserve[style]))continue;
  if(key!==token)break;
  const saved=await desktop.warm(key,info.id).catch(()=>({status:503}));
  if(saved?.status&&saved.status!==429){due.set(style,Date.now()+30000+Math.random()*5000);schedule();break}
  if(saved?.status===429){due.set(style,Date.now()+saved.retry*1000);schedule();break}
  if(saved==='full'){diagnostic('cache');break}
  if(saved!==true||key!==token)continue;

  if(obsolete(info))continue;
  recent[info.id]=info;
  localStorage.setItem('room-cache-info',JSON.stringify(recent));
 }
}
// Serialize byte transfers, never the metadata channel behind an audio download.
async function drain(){
 if(working)return;
 working=true;
 try{
  while((pending.size||bulk.size)&&token&&!legacy){
   const queue=pending.size?pending:bulk;
   const s=queue.has(activeStyle)?activeStyle:queue.keys().next().value;
   const m=queue.get(s);queue.delete(s);
   await fill(s,m).catch(()=>{});
  }
 }finally{working=false}
}
function enqueue(style,m){
 if(!m)return;
 // One main seed for continuity, then other styles' Y before bulk X.
 const main=m.add.filter(t=>t.pool==='main');
 const urgent=m.add.filter(t=>t.pool==='emergency');
 if(m.bootstrap&&main.length)urgent.unshift(main.shift());
 if(!m.bootstrap&&style===activeStyle&&main.length)urgent.push(main.shift());
 pending.set(style,{...m,add:urgent});
 if(main.length)bulk.set(style,{...m,bulk:true,add:main});else bulk.delete(style);
 drain();
}
let syncingTasks=false;
async function warm(active,force=false){
 if(!desktop?.poolSync||!token||legacy)return;
 if(force&&active){due.delete(active);tasks.add(active)}
 for(const s of plan().order)if((due.get(s)||0)<=Date.now())tasks.add(s);
 if(syncingTasks)return;
 syncingTasks=true;
 try{
  while(tasks.size&&token&&!legacy){
   const s=tasks.has(activeStyle)?activeStyle:tasks.values().next().value;
   tasks.delete(s);
   try{enqueue(s,await manifest(s))}catch{due.set(s,Date.now()+60000)}
  }
 }finally{syncingTasks=false;schedule()}
}
async function refreshAfterPlay(style,key){
 // Batch transitions and personal play limits are decided across devices on the server.
 // Never let an earlier in-flight snapshot stand in for a post-ack sync.
 await syncing.get(style)?.catch(()=>{});
 if(key===token)await warm(style,true);
}
function switchPool(style){
 activeStyle=style;switched=true;
 warm(style,true).catch(()=>{});
}
async function select(q,credential,retry=true){
 const style=q.get('style'),exclude=q.get('exclude');
 const base={style,exclude,report_mode:'played60'};
 if(desktop?.poolSync&&!legacy){
  if((due.get(style)||0)<=Date.now()||syncing.has(style)){
   const m=await manifest(style).catch(()=>null);
   if(m)enqueue(style,m);
  }
  if(!legacy){
   try{
   const lanes=generations.get(style);
   if(lanes&&lanes.main===0&&lanes.emergency===0&&mixedStyles.has(style))
    return call('next',{...base,history},false,credential);
   const waitingX=fallback.has(style)&&!(await desktop.ids()).some(id=>recent[id]?.style===style&&recent[id]?.pool==='main'&&!obsolete(recent[id]));
   const first=waitingX?'emergency':rolling.get(style+':main')?.pilot&&enabled.has(style)?'main':switched||!enabled.has(style)?'emergency':'main';
   let wait=0,disconnected=false;
   for(const pool of [first,first==='main'?'emergency':'main']){
    const generation=generations.get(style)?.[pool];
    if(generation===0&&!rolling.get(style+':'+pool)?.retained_batches.length)continue;
    const choice={...base,pool,generation};
    // The service ranks tracks across all held batches and devices. Do not
    // force an old replay, a latest-only generation, or a cached preference.
    const neutral=rolling.has(style+':'+pool);
    if(neutral){
     delete choice.generation;
     choice.candidates=(await desktop.ids()).filter(id=>recent[id]?.style===style&&recent[id].pool===pool&&!obsolete(recent[id]))
       .map(id=>({id,batch:recent[id].batch}));
    }
    const local=neutral?[]:(await desktop.ids()).filter(id=>id!==exclude&&!obsolete(recent[id])&&recent[id]?.style===style&&recent[id]?.pool===pool);
    const candidate=local.sort((a,b)=>(tried.get(a)||0)-(tried.get(b)||0))[0];
    let result;
    if(candidate){
     tried.set(candidate,Date.now());
     const l=leaseFor(recent[candidate]);
     const old=l?{cached:true,generation:l.batch,audio_sha256:l.audio_sha256}:{};
     try{result=await call('next',{...choice,...old,track_id:candidate},false,credential)}
     catch(e){if(!l||![403,404,409].includes(e.status))throw e;leases.delete(candidate)}

    }

    if(!result?.track)result=await call('next',choice,false,credential);
    if(result.track&&(obsolete(result.track,true)||generation&&result.track.pool!==pool))
     throw Object.assign(Error('曲目已更新。'),{status:409});
    if(result.track){
     if(result.track.style!==style)throw Error('曲风不匹配，请稍后重试。');
     tried.set(result.track.id,Date.now());
     if(tried.size>512)tried.delete(tried.keys().next().value);
     if(style===activeStyle)switched=false;
     return result;
    }
    disconnected||=result.disconnected===true;
    const seconds=Number(result.retry_after);
    if(seconds>0)wait=wait?Math.min(wait,seconds):seconds;
   }
   if(exclude&&['main','emergency'].some(k=>rolling.get(style+':'+k)?.pilot)){
    const next=new URLSearchParams(q);next.delete('exclude');
    return select(next,credential,false);
   }
   // Empty generations need a fresh manifest too; /next alone cannot
   // discover the first positive generation. Coalesce with the playback retry.
   due.set(style,Math.min(due.get(style)||Infinity,Date.now()+15000));
   schedule();
   return {track:null,retry_after:wait||120,disconnected};
   }catch(e){
    if(e.status!==409||!retry||credential!==token)throw e;
    const fresh=await manifest(style,true);
    if(!fresh||credential!==token)throw e;
    enqueue(style,fresh);
    return select(q,credential,false);
   }
  }
 }
 return call('next',{...base,history},false,credential);
}
function settings(){return {cacheLimit,priority,crossfade:Number(localStorage.crossfade??6)}}
async function call(path,body,binary=false,credential=token){
 if(!credential||credential!==token)throw Error('请先登录。');
 const method=binary?'GET':'POST',payload=body===undefined?undefined:JSON.stringify(body);
 let status,data,retryAfter,lowDisk;
 try{
  if(desktop)({status,data,retryAfter,lowDisk}=await desktop.call(path,method,credential,payload));
  else{
   const headers=credential?{Authorization:'Bearer '+credential}:{};
   headers['X-AMN-Client-Protocol']='3';
   if(path==='next')headers['X-AMN-Report']='played60';
   if(payload)headers['Content-Type']='application/json';
   const r=await fetch('/v2/'+path,{method,body:payload,redirect:'error',cache:'no-store',credentials:'omit',headers,signal:AbortSignal.timeout(binary?60000:8000)});
   status=r.status;
   retryAfter=r.headers.get('retry-after');
   if(r.ok&&status!==204)data=binary?new Uint8Array(await r.arrayBuffer()):await r.json();
   if(path==='next'&&data&&r.headers.get('X-AMN-Report')==='played60')data.report_mode='played60';
  }
 }catch{offline=true;diagnostic('offline');throw Error('正在连接声音库')}
 offline=false;
 if(credential!==token)throw Error('登录状态已更改。');
 if(binary&&desktop){
  if(lowDisk)diagnostic('cache');
  if(lowDisk&&!warnedDisk)window.dispatchEvent(new Event('room-low-space'));
  warnedDisk=Boolean(lowDisk);
 }
 if(status>=500||status===429)diagnostic('retry');
 if(status===429&&path!=='report'){

  retryAfter=Math.max(1,Number(retryAfter)||Math.ceil((Date.parse(retryAfter)-Date.now())/1000)||60)+1+Math.floor(Math.random()*5);
 }
 if(status===401){
  if(credential===token){await login('');window.dispatchEvent(new Event('room-expired'))}
  throw Error('登录已失效，密码可能已更改或授权已撤销，请重新登录。')
 }
 if(status<200||status>=300||path==='report'&&status!==204&&!(desktop&&status===200&&data?.local===true))throw Object.assign(Error('声音库暂时不可用，稍后将重试。'),{status,retryAfter});
 if(path==='next'&&status===204)return {track:null,retry_after:Number(retryAfter)||0};
 return data;
}
function cancel(id){
 const p=plays.get(id);
 if(p)clearTimeout(p.timer);
 plays.delete(id);release(p.track);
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
   const result=await call('report',payload,false,p.credential);
   if(active()&&desktop&&result?.local===true){cancel(id);log('本机收藏播放',Math.floor(payload.listened_ms/1000)+' s');return}
   if(active()){
    const style=p.style;
    if(style)refreshAfterPlay(style,p.credential).catch(()=>{});
    cancel(id);log('played',Math.floor(payload.listened_ms/1000)+' s')}
  }catch(error){
   if(!active())return;
   const status=error.status;
   const after=error.retryAfter;
   const wait=after?(Number.isFinite(Number(after))?Number(after)*1000:Date.parse(after)-Date.now()):0;
   if(retries<delays.length&&(!status||[408,425,429,503].includes(status)||status>=500&&wait>0)){
    const delay=Math.max(delays[retries++],wait||0)+(status===429?1+Math.floor(Math.random()*1500):0);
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
 if(method==='POST'&&/^\/tracks\/[a-f0-9]{32}\/like$/.test(path)&&typeof body?.liked==='boolean'){
  if(!desktop)throw Error('请在桌面客户端使用本机收藏。');
  const id=path.split('/')[2],credential=token;
  const result=await call('like',{id,liked:body.liked},false,credential);
  if(credential!==token||result?.id!==id||result.liked!==body.liked)throw Error('未确认喜欢状态');
  return result;
 }
 if(path==='/configuration/save'){
  if(desktop&&Number.isSafeInteger(body.settings.cacheLimit)&&body.settings.cacheLimit!==cacheLimit)cacheLimit=await desktop.cacheLimit(body.settings.cacheLimit);
  for(const k of all)if(priority.includes(k)!==body.settings.priority.includes(k)){
   subscriptions.set(k,body.settings.priority.includes(k));due.delete(k);
  }
  priority=body.settings.priority.slice(0,2);
  warm(activeStyle).catch(()=>{});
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
  const {track,report_mode,retry_after,disconnected}=await select(q,credential);
  if(track){
   if(report_mode!=='played60'||!Number.isFinite(track.duration)||track.duration<=0||!track.session)throw Error('声音库尚未就绪，稍后将重试。');
   const {session,...info}=track;
   prepared.set(track.id,{ticket:session,credential,info,expires:issued+3600000});
   if(prepared.size>20)prepared.delete(prepared.keys().next().value);
   return {track:info};
  }
  diagnostic(disconnected?'offline':'empty');
  return {track:null,retry_after};
 }
 if(path==='/plays'){
  const id=crypto.randomUUID(),t=prepared.get(body.track_id);
  if(!t||!token||t.credential!==token||Date.now()>=t.expires)throw Error('请重新连接声音库。');
  if(desktop?.hold){held.set(id,body.track_id);await desktop.hold(body.track_id,true)}
  prepared.delete(body.track_id);
  if(t.credential!==token||obsolete(t.info,true)||desktop?.ready&&!await desktop.ready(token,t.ticket)){
   ended(id);
   throw Object.assign(Error('曲目已更新。'),{staleBatch:true});
  }
  history.unshift(body.track_id);history.length=Math.min(150,history.length);
  localStorage.setItem('room-history',JSON.stringify(history));
  plays.set(id,{ticket:t.ticket,credential:t.credential,expires:t.expires,track:body.track_id,style:t.info.style});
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
 started(id){
  const p=plays.get(id);
  if(p&&desktop?.started)desktop.started(p.credential,p.ticket).catch(()=>{});
 },
 pilot:style=>Boolean(rolling.get(style+':main')?.pilot||rolling.get(style+':emergency')?.pilot),
 request,login,warm,switchPool,ended,loggedIn:()=>Boolean(token),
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
    const {liked,...metadata}=prepared.get(id)?.info||{};recent[id]=metadata;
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
