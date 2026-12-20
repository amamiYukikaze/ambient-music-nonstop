const {test}=require('node:test');
const assert=require('node:assert/strict');
test('rain coalesces, falls, leaves small beads and remains bounded',async()=>{
 const {WetGlass}=await import('../ui/glass.js');
 let seed=5;
 const glass=new WetGlass(()=>((seed=seed*16807%2147483647)/2147483647));
 const drop={x:80,y:40,r:5,age:2,ttl:80,pin:5,v:0,tail:0,phase:0};
 glass.beads=[drop,{...drop,x:81}];
 glass.step(.05,1,.4);
 assert.equal(glass.merges,1);assert.ok(glass.beads[0].r>5);
 for(let i=0;i<40;i++)glass.step(.05,1,.4);
 assert.ok(glass.beads.some(d=>d.y>40&&d.x<95&&d.x>65&&d.r<2.1));
 for(let i=0;i<700;i++)glass.step(.1,1,1);
 assert.ok(glass.beads.length<=1450&&glass.beads.every(d=>Number.isFinite(d.x+d.y+d.v+d.r)));
});
test('all eight portraits move with wind but leave props and faces intact',async()=>{
 const {HairRig,hairSize}=await import('../ui/hair.js');
 const {portraitPose}=await import('../ui/portraits.js');
 const contacts={
  guzheng:[[1101,671],[1304,709],[1032,755]],
  anime_daily:[[1204,754],[1376,736]],
  lofi:[[1280,756],[1305,585]],
  ambient:[[1209,681],[1170,745],[1550,748]],
  daily_piano:[[1142,723],[1164,756],[1281,739]],
  orchestral:[[1314,686],[1412,675],[1440,735]],
  guitar:[[1150,620],[1440,542],[1588,463],[1291,615]],
  winterlake:[[1229,698],[1170,745],[1521,742]]
 };
 const styles=require('../server/styles.json').map(s=>s.id).sort();
 assert.deepEqual(Object.keys(contacts).sort(),styles);
 for(const style of styles){
  const rig=new HairRig(style);
  const {eyes}=portraitPose(style);
  assert.ok(rig.guides.length>=30&&rig.fibres.length>350,style);
  assert.ok(rig.indices.every(i=>2*i<rig.uv.length));
  assert.ok(rig.uv.every(n=>Number.isFinite(n)&&n>=0&&n<=1));
  assert.ok(rig.weights.every(n=>Number.isFinite(n)&&n>=0&&n<=1));
  for(let i=0;i<60;i++)rig.advance(i/18,1/18,1);
  const a=rig.vertices;
  assert.ok(a.every(v=>Number.isFinite(v)&&Math.abs(v)<28),style);
  assert.ok(rig.guides.every(g=>g.nodes[0].dx===0&&g.nodes.some(n=>Math.abs(n.dx)>.02)),style);
  for(const [x,y] of [eyes,...contacts[style]]){
   const j=Math.round((y-182)/4),i=Math.round((x-800)/4);
   const idx=j*(hairSize[0]+1)+i,label=style+' '+x+','+y;
   assert.equal(a[idx*4],0,label);assert.equal(a[idx*4+1],0,label);
   const weight=rig.weights[3*idx]+rig.weights[3*idx+1];
   if(x===eyes[0]&&y===eyes[1])assert.ok(weight>1.5,label);
   else assert.equal(weight,0,label);
  }
 }
 assert.equal(new HairRig('custom').fibres.length,0);
});
