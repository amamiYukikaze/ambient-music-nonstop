const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path')
const {randomUUID}=require('node:crypto')
const source=name=>fs.readFileSync(path.join(__dirname,'../ui/'+name+'.js'),'utf8').replace(/^import .*;$/gm,'')
function fixture(){
 const events=[],responses=[],timers=new Map(),id='a'.repeat(32)
 let seq=0
 const window={dispatchEvent(){},roomHost:{
  listener:async value=>value,ids:async()=>[],
  async call(route,method,token,body){
   if(route==='next')return {status:200,data:{report_mode:'played60',track:{id,title:'fixture',duration:100,session:String(++seq)}}}
   events.push({route,body:JSON.parse(body)})
   const status=responses.shift()??204
   if(status===0)throw Error('network')
   return {status}
  }
 }}
 const ctx={performance:{now:()=>clock.context.currentTime*1000},window,URLSearchParams,Event,localStorage:{getItem(){},setItem(){}},crypto:{randomUUID},styles:[],ambience:[],
  setTimeout(fn,delay){timers.set(fn,delay);return fn},clearTimeout(fn){timers.delete(fn)}}
 vm.runInNewContext(source('remote'),ctx)
 const Audio=vm.runInNewContext(source('audio').replaceAll('export ','')+'; RoomAudio',ctx)
 const {request,login}=window.ambient
 const clock=Object.assign(Object.create(Audio.prototype),{context:{currentTime:0},api:request,notify:assert.fail})
 const pick=()=>request('GET','/next?style=ambient')
 const start=async()=>{
  const {session_id}=await request('POST','/plays',{track_id:id})
  return {session:session_id,start:0,sampled:0,audioEnd:100,wall:0,threshold:60000,heard:0}
 }
 const log=async()=>(await request('GET','/state')).events
 const flush=()=>new Promise(resolve=>setImmediate(resolve))
 const retry=async()=>{const fn=timers.keys().next().value;timers.delete(fn);await fn();await flush()}
 const discard=()=>request('POST','/tracks/'+id+'/discard',{})
 return {clock,pick,login,start,events,log,flush,retry,discard,timers,responses}
}
test('no playback requests on preparation, pause, seek, early stop, start or finish',async()=>{
 const f=fixture()
 await f.login('test');await f.pick()
 const v=await f.start()
 for(let i=0;i<60;i++){f.clock.context.currentTime=i;f.clock.account(v)}
 v.start=-400
 for(let n=0;n<100;n++)f.clock.account(v)
 await f.flush()
 assert.equal(f.events.length,0)
 f.clock.context.currentTime=60;f.clock.account(v)
 f.clock.context.currentTime=100;f.clock.account(v,true)
 await f.flush()
 assert.deepEqual(f.events.map(x=>x.route),['report'])
 assert.deepEqual(Array.from(await f.log(),x=>x.code),['played'])
 await f.pick()
 const short=await f.start()
 f.clock.context.currentTime=59.9;f.clock.account(short,true)
 await f.flush()
 assert.equal(f.events.length,1)
 await f.discard()
 assert.equal(f.events.length,2)
 assert.equal((await f.log())[0].code,'reported discard')
})
test('lost acknowledgement and service outage retry identical payload, one log, logout cancels',async()=>{
 const f=fixture()
 await f.login('test');await f.pick()
 const v=await f.start()
 f.responses.push(0,503,204);f.clock.context.currentTime=61;f.clock.account(v)
 await f.flush();assert.deepEqual([...f.timers.values()],[2000])
 await f.retry();assert.deepEqual([...f.timers.values()],[5000])
 await f.retry()
 assert.equal(f.events.length,3)
 assert.deepEqual(f.events[0].body,{session:'1',played:true,listened_ms:61000})
 assert.deepEqual(f.events[0],f.events[1]);assert.deepEqual(f.events[1],f.events[2])
 assert.equal((await f.log()).length,1)
 await f.pick()
 f.responses.push(503)
 f.clock.account(await f.start());await f.flush()
 assert.equal(f.timers.size,1)
 await f.login('');assert.equal(f.timers.size,0)
 assert.equal((await f.log()).length,0)
})

test('short fixtures cannot start a cascade of overlapping voices; normal transitions stay at 6s',()=>{
 for(const [duration,edge] of [[5,3.75],[150,144]]){
  const {clock}=fixture()
  let transitions=0
  Object.assign(clock,{current:{start:0,buffer:{duration}},prepared:{},playing:true,voices:[],crossfade:6,next(){transitions++}})
  clock.context.currentTime=edge-.1;clock.tick();assert.equal(transitions,0)
  clock.context.currentTime=edge+.1;clock.tick();assert.equal(transitions,1)
 }
})

test('empty pool wakes only for matching style, respects pause and Retry-After, one pending pick',async()=>{
 const {clock}=fixture()
 let picks=0,unblock
 Object.assign(clock,{voices:[],style:'winterlake',playing:true,notify(){},changed(){},api:async()=>{
  picks++;if(picks===2)await new Promise(r=>unblock=r)
  return {track:null,retry_after:7200}
 }})
 clock.context.resume=async()=>{}
 await clock.next()
 assert(clock.nextAttempt>Date.now()&&clock.nextAttempt<=Date.now()+8000)
 const deadline=clock.nextAttempt
 clock.wake('lofi');assert.equal(clock.nextAttempt,deadline)
 clock.playing=false;clock.wake('winterlake');clock.tick();assert.equal(picks,1)
 clock.playing=true;clock.wake('winterlake');clock.tick();clock.tick()
 await new Promise(setImmediate);assert.equal(picks,2)
 unblock();await new Promise(setImmediate)
 clock.defer(120,true);clock.wake('winterlake');clock.tick()
 assert.equal(picks,2);assert(clock.nextAttempt>=Date.now()+119000)
})
test('empty lookahead discarded before retry even after previous voice ends',async()=>{
 const {clock}=fixture()
 let picks=0
 Object.assign(clock,{voices:[],style:'winterlake',playing:true,current:{track:{id:'old'},session:'s'},notify(){},changed(){},api:async()=>{picks++;return {track:null}}})
 clock.context.resume=async()=>{}
 await clock.prepare();assert(clock.prepared.empty)
 clock.current=null;clock.nextAttempt=clock.waitUntil=0;clock.tick()
 await new Promise(setImmediate);assert.equal(picks,2)
})
