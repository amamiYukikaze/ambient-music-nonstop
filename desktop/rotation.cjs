'use strict'
// Only server-authorized candidates enter this draw. Advance on actual source.start.
function choose(rows,starts,exclude,now=Date.now(),random=Math.random){
 const unique=[...new Map(rows.map(t=>[t.id,t])).values()]
 if(!unique.length)return null
 const last=exclude||starts.last
 const pool=unique.length>1?unique.filter(t=>t.id!==last):unique
 const age=t=>starts.at.has(t.id)?Math.max(0,now-starts.at.get(t.id)):Infinity
 if(starts.count%5===4)return pool.reduce((best,t)=>age(t)>age(best)?t:best)
 const weights=pool.map(t=>age(t)===Infinity?2.5:.12+.88*Math.min(1,age(t)/7200000))
 let n=random()*weights.reduce((a,b)=>a+b,0)
 return pool.find((_,i)=>(n-=weights[i])<0)||pool.at(-1)
}
function record(s,id,now){
 s.at.set(id,now);s.last=id;s.count++
}
module.exports={choose,record}
