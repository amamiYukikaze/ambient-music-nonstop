// Millimetre-scale water beads on the outer pane. Each moving bead has a
// volume, a contact threshold and a trail of smaller beads. The GPU receives
// a height field, not a photo of rain.
export class WetGlass{
 constructor(random=Math.random){
  this.random=random;this.beads=[];this.birth=0;this.merges=0;
  for(let i=0;i<780;i++)this.spawn(true);
 }
 spawn(initial){
  const r=this.random,size=.66+r()**3*2.95;
  this.beads.push({x:r()*1024,y:r()*576,r:size,age:initial?4:0,
   ttl:12+32*r(),pin:2.72+1.39*r(),v:0,tail:0,phase:r()*90});
 }
 step(dt,rain,wind){
  const list=this.beads,grid=new Map(),rand=this.random;
  this.birth+=dt*(22+rain*24);
  while(this.birth>=1){this.birth--;if(list.length<1400)this.spawn(false);}
  const trails=[];
  for(const d of list){
   d.age+=dt;
   if(d.age>d.ttl)d.r-=dt*.8;
   if(d.r<.5||d.y>590)continue;
   const target=d.r>d.pin?Math.min(155,(d.r-d.pin)*52+12):0;
   d.v+=(target-d.v)*(1-Math.exp(-dt*7));
   const dy=d.v*dt;
   d.y+=dy;d.tail+=dy;
   d.x+=dy*(.067*Math.sin(.078*d.y+d.phase)-.05*wind);
   if(d.tail>7&&d.r>1.9){
    d.tail=0;
    const size=.68+rand()*.73;
    if(list.length+trails.length<1450)trails.push({...d,y:d.y-d.r*1.7,r:size,age:1,v:0,ttl:3+rand()*6});
    d.r=Math.cbrt(d.r**3-size**3)*.966;
   }
   // Spatial bins bound collision work even in a downpour.
   const i=Math.floor(d.x/24)+48*Math.floor(d.y/24);
   for(const offset of [-49,-48,-47,-1,0,1,47,48,49]){
    const cell=grid.get(i+offset);
    if(!cell)continue;
    for(const b of cell){
     if(!b.r||(b.x-d.x)**2+(b.y-d.y)**2>(b.r+d.r)**2*.82)continue;
     const a=d.r**3,k=b.r**3;
     d.x=(a*d.x+k*b.x)/(a+k);d.y=(a*d.y+k*b.y)/(a+k);
     d.r=Math.min(6.6,Math.cbrt(a+k));d.v=Math.max(d.v,b.v);b.r=0;this.merges++;
    }
   }
   if(!grid.has(i))grid.set(i,[]);
   grid.get(i).push(d);
  }
  this.beads=list.filter(d=>d.r>=.5&&d.y<590).concat(trails);
 }
 texture(){
  if(!this.map){
   this.map=document.createElement('canvas');this.map.width=1024;this.map.height=576;
   this.stamp=document.createElement('canvas');this.stamp.width=this.stamp.height=48;
   const c=this.stamp.getContext('2d'),g=c.createRadialGradient(24,24,0,24,24,24);
   for(const [r,a] of [[0,1],[.5,.8],[.76,.52],[.92,.19],[1,0]])g.addColorStop(r,'rgba(255,255,255,'+a+')');
   c.fillStyle=g;c.fillRect(0,0,48,48);
  }
  const c=this.map.getContext('2d');
  c.clearRect(0,0,1024,576);
  for(const d of this.beads){
   const r=d.r*Math.min(1,d.age*2),h=r*(1.09+d.v*.005);
   c.drawImage(this.stamp,d.x-r,d.y-h,r*2,h*2);
   if(d.v>10)c.drawImage(this.stamp,d.x-r*.44,d.y-h*2,r*.88,h*1.8);
  }
  return this.map;
 }
}
