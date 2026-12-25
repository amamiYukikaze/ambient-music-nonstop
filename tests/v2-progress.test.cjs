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
