// The exterior, architectural frame and desk share a single registration grid.
const W=1672,H=941;
function bitmap(w=W,h=H){
 const el=document.createElement('canvas');el.width=w;el.height=h;return el;
}
async function decode(src){
 const img=new Image();img.src=src;
 await img.decode();return img;
}
function specks(ctx,night){
 // Keep the weather visible even when battery saver stops the motion canvas.
 let seed=3917;
 const rand=()=>((seed=seed*16807%2147483647)/2147483647);
  ctx.save();
 for(let i=0;i<820;i++){
  const x=W*rand(),y=H*rand(),size=rand()**2;
  ctx.globalAlpha=(.10+size*.44)*(night ? .87:1);
  ctx.fillStyle='#fcfdff';ctx.beginPath();ctx.arc(x,y,.46+size*1.84,0,Math.PI*2);ctx.fill();
 }
 ctx.restore();
}
function exterior(ctx,image,scene){
 const wet=scene.sky==='rain',snow=scene.sky==='snow',night=scene.period==='night';
 ctx.save();
 ctx.imageSmoothingQuality='high';
 if(wet)ctx.filter=night?'saturate(.64) brightness(.75)':'saturate(.52) brightness(.66) contrast(.88)';
 if(snow)ctx.filter=night?'saturate(.68) brightness(1.07)':'saturate(.45) brightness(1.14)';
 ctx.drawImage(image,0,0,W,H);ctx.restore();
 if(!wet&&!snow)return;
 const veil=ctx.createLinearGradient(0,0,0,H);
 const tone=wet?'74,97,129':night?'103,139,181':'212,231,250';
 veil.addColorStop(0,'rgba('+tone+','+(night ? .28:.69)+')');
 veil.addColorStop(.56,'rgba('+tone+','+(night ? .13:.26)+')');
 veil.addColorStop(1,'rgba('+tone+','+(wet ? .12:.32)+')');
 ctx.fillStyle=veil;ctx.fillRect(0,0,W,H);
 if(snow)specks(ctx,night);
}
export function setClock(el,date=new Date()){
 if(!el.roomClock)return;
 const [cx,cy,r]=el.roomClock;
 const c=el.getContext('2d'),R=r*W;
 c.save();c.translate(cx*W,cy*H);
 const rim=c.createRadialGradient(0,0,R*.58,0,0,R);
 rim.addColorStop(0,'#e5c794');rim.addColorStop(1,'#a57b4e');
 c.fillStyle=rim;c.beginPath();c.arc(0,0,R*.92,0,Math.PI*2);c.fill();
 c.strokeStyle='#563620';c.lineCap='round';
 for(let i=0;i<60;i++){
  c.lineWidth=i%5===0?2:1;c.rotate(Math.PI/30);c.beginPath();c.moveTo(0,-R*.84);c.lineTo(0,-R*(i%5===0 ? .69:.8));c.stroke();
 }
 function hand(angle,length,width){
  c.save();c.rotate(angle);c.beginPath();c.lineWidth=width;c.moveTo(0,4);c.lineTo(0,-R*length);c.stroke();c.restore();
 }
 const m=date.getMinutes();
 hand((date.getHours()+m/60)*Math.PI/6,.46,4);
 hand(m*Math.PI/30,.68,2.8);c.restore();
}
function sparkleMap(ctx){
 const map=bitmap(220,124).getContext('2d');
 map.drawImage(ctx.canvas,0,0,220,124);
 const {data}=map.getImageData(0,0,220,124);
 const points=[];
 for(let y=36;y<96;y++)for(let x=12;x<152;x++){
  const i=(y*220+x)*4;
  if(data[i]<163||data[i+1]<98||data[i+2]>data[i]*.85)continue;
  if(points.some(([u,v])=>Math.hypot(u*220-x,v*124-y)<5))continue;
  points.push([x/220,y/124]);
  if(points.length===24)return points;
 }
 return points;
}
export async function paintScene(scene,customImage,resolve=file=>file){
 if(scene.custom){
  const url=URL.createObjectURL(new Blob([await customImage(scene.id)],{type:'image/webp'}));
  try{return await decode(url);}finally{URL.revokeObjectURL(url);}
 }
 const [bg,frame,desk]=await Promise.all([scene.asset,scene.frame,scene.overlay].map(file=>decode(resolve('assets/'+file+'.webp'))));
 const art=bitmap(),ctx=art.getContext('2d',{alpha:false});
 if(scene.environment==='train'&&!['ambient','guzheng'].includes(scene.style)){
  art.railTexture=await decode(resolve('assets/'+scene.asset+'-side.webp'));
 }
 exterior(ctx,bg,scene);
 const sky=bitmap();sky.getContext('2d').drawImage(art,0,0);art.plates=[sky];
 art.lights=scene.period==='night'||scene.period==='twilight'?sparkleMap(ctx):[];
 const mask=bitmap(1000,563),alpha=mask.getContext('2d');
 const sun={morning:.94,day:1,twilight:.88,night:.72}[scene.period];
 for(const img of [frame,desk]){
  alpha.drawImage(img,0,0,mask.width,mask.height);
  const plate=bitmap();
  const layer=plate.getContext('2d');
  layer.save();
  const level=(img===desk?sun:sun**1.3)*(scene.sky==='rain' ? .90:1);
  layer.filter='brightness('+level+') saturate('+(scene.sky==='clear'?1:.87)+')';
  layer.drawImage(img,0,0,W,H);layer.restore();
  if(img===frame){plate.roomClock=scene.clock;setClock(plate);}
  art.plates.push(plate);ctx.drawImage(plate,0,0);
 }
 art.occlusion=mask;art.roomClock=scene.clock;setClock(art);
 return art;
}
