import {RailPass} from './rail.js';
import {LivingRoom} from './living.js';
import {coverPoint} from './scenes.js';
const palette={amber:'255,191,99',sun:'255,224,162',ice:'166,209,243',mint:'201,234,163',steam:'243,242,237',shade:'0,0,0'};
function sprite(color){const c=document.createElement('canvas');c.width=c.height=96;const x=c.getContext('2d'),g=x.createRadialGradient(48,48,0,48,48,48);g.addColorStop(0,`rgba(${color},.9)`);g.addColorStop(.25,`rgba(${color},.46)`);g.addColorStop(.6,`rgba(${color},.09)`);g.addColorStop(1,`rgba(${color},0)`);x.fillStyle=g;x.fillRect(0,0,96,96);return c;}
/** Capped 2D effects with an optional WebGL2 stage behind the particles. */
export class RoomAtmosphere{
 constructor(canvas,getEffects){
  this.living=new LivingRoom(canvas);this.rail=new RailPass(canvas);
  this.canvas=canvas;this.ctx=canvas.getContext('2d');this.getEffects=getEffects;
  this.sprites=Object.fromEntries(Object.entries(palette).map(([k,v])=>[k,sprite(v)]));
  this.last=0;this.frames=0;this.totalMs=0;this.maxMs=0;this.lastAnchors={};this.time=0;
 }
 setScene(scene,art){
  this.scene=scene;this.art=art;this.changed=performance.now();this.clear();
 }
 clear(){this.rail.clear();this.living.fx=this.canvas;this.living.hide();this.ctx.clearRect(0,0,this.canvas.width,this.canvas.height);}
 draw(t){
  const {scene,art}=this,options=this.getEffects();
  if(!scene||scene.custom||!options.enabled){
   if(this.wasEnabled)this.clear();
   this.wasEnabled=false;return;
  }
  this.wasEnabled=true;
  if(scene.environment==='train'){
   const {width:w,height:h}=this.canvas;
   this.rail.draw(t,scene,art,options.trainPosition,(x,y)=>coverPoint(x,y,w,h,1672,941,scene.focus));
   this.living.fx=this.rail.el||this.canvas;
  }
  // The train is drawn above at its own refresh rate. Idle ambient motion
  // needs fewer full scene passes than active pointer interactions.
  const period=1000/(this.canvas.id==='fx'&&!document.hasFocus()?12:18);
  if(t-this.last<period)return;
  const step=Math.min((t-(this.previousDraw||t))/1000,.12);
  this.previousDraw=t;this.last=t-((t-this.last)%period);this.time+=step;
  const start=performance.now(),w=this.canvas.width,h=this.canvas.height;
  this.ctx.clearRect(0,0,w,h);
  this.step=step;
  if(w&&h)this.paint(scene,this.time,Math.min(1,Math.max(0,(t-this.changed)/1750)),w,h,art,options);
  this.ctx.globalAlpha=1;this.ctx.globalCompositeOperation='source-over';
  this.frames++;const ms=performance.now()-start;this.totalMs+=ms;this.maxMs=Math.max(this.maxMs,ms);
 }
 paint(scene,t,opacity,w,h,art,{layers,weather}){
  const foreground=.7;
  const [left,top]=coverPoint(0,0,w,h,1672,941,scene.focus),[right,bottom]=coverPoint(1,1,w,h,1672,941,scene.focus);
  const c=this.ctx,unit=right-left,P=(x,y)=>[left+x*unit,top+y*(bottom-top)],draw=(key,x,y,rx,ry,a,angle=0)=>{c.save();c.translate(x,y);c.rotate(angle);c.globalAlpha=opacity*a;c.drawImage(this.sprites[key],-rx,-ry,rx*2,ry*2);c.restore();};
  const level=id=>layers.get(id)||0;
  const amount=Math.max(0,Math.min(1,(performance.now()-this.changed-2400)/900));
  this.living.render(art,scene,t,this.step||0,layers,amount);
  const {sky,period,environment:place}=scene;
  const dim=period==='twilight'||period==='night';
  const wind=level('wind');
  const water=place==='ocean'||(place==='forest'&&scene.style==='guzheng');
  const random=i=>((Math.sin(9281.41*i+71)*43113)%1+1)%1;
  c.save();c.beginPath();
  scene.opening.forEach(([x,y],i)=>i?c.lineTo(...P(x,y)):c.moveTo(...P(x,y)));
  c.closePath();c.clip();
  if(sky!=='clear'){
   const rain=sky==='rain',strength=level(rain?'rain':'snow');
   c.lineCap='round';
   for(let i=0;i<(rain?45:150)+strength*65;i++){
    const z=random(i+41),age=t*(.5+z);
    const y=(random(i)+age*(rain?.48:.043))%1;
    const x=(random(i+9)+.012*Math.sin(age+i)+100-age*(.009+wind*.05))%1;
    const p=P(x,y);
    if(rain){
     c.globalAlpha=opacity*(.05+.105*z);c.strokeStyle='#c7deef';c.lineWidth=unit*(.00042+z*.00052);
     c.beginPath();c.moveTo(...p);c.lineTo(...P(x-(.002+wind*.006)*z,y+.008+.017*z));c.stroke();
    }else{
     c.globalAlpha=opacity*(.27+.5*z);c.fillStyle='#f3f8ff';
     c.beginPath();c.arc(...p,unit*(.00046+.0012*z),0,Math.PI*2);c.fill();
    }
   }

  }
  if(water&&sky!=='snow'){
   const center=scene.style==='guzheng'&&place==='forest'?.305:.334;
   for(let i=0;i<42;i++){
    const depth=random(i),x=center+(random(200+i)-.5)*(.08+depth*.16)+.004*Math.sin(t+i);
    const y=(place==='forest'?.67:.56)+depth*.11+.002*Math.sin(.9*t+i);
    draw(dim?'ice':'sun',...P(x,y),unit*(.002+.009*depth),unit*.00094,
      (.2+.18*Math.sin(t*(.67+.05*(i%12))+i))*(1+level('stream')+level('beach')*.35));
   }
  }
  art.lights?.forEach(([x,y],i)=>draw('amber',...P(x,y),unit*.009,unit*.007,.23+.16*Math.sin(.52*t+i)));
  if(dim&&sky==='clear'&&(place==='forest'||place==='ocean')&&(weather==='fireflies'||(weather==='auto'&&level('fireflies')))){
   for(let i=0;i<19;i++){
    const p=P(.1+random(i)*.53+.018*Math.sin(.43*t+i),.32+random(i+1)*.44+.029*Math.sin(.49*t+i));
    draw('mint',...p,unit*.0048,unit*.0048,.5+.49*Math.sin(.86*t+i));
   }
  }
  if(wind||(!dim&&sky==='clear')){
   const u=.26+.18*Math.sin(.071*t+wind*t*.14);
   draw('sun',...P(u,.33),unit*.084,unit*.36,.046+.019*Math.cos(t*.39),-.41);
  }
  if(level('birds')&&!dim&&sky==='clear'&&(t%48)<9){
   const x=.08+(t%48)/13;
   c.strokeStyle='#395162';c.lineWidth=unit*.0009;
   for(let i=0;i<3;i++){
    const y=.295+.018*i+.014*Math.sin(.45*t+i),a=x-.025*i;
    c.globalAlpha=.48*opacity*Math.sin(Math.PI*(t%48)/9);c.beginPath();
    c.moveTo(...P(a-.005,y));c.quadraticCurveTo(...P(a-.003,y-.005),...P(a,y+.001));
    c.quadraticCurveTo(...P(a+.003,y-.005),...P(a+.005,y));c.stroke();
   }
  }
  c.restore();
  // Remove all outdoor particles hidden by the actual frame, desk and character.
  c.save();c.globalAlpha=1;c.globalCompositeOperation='destination-out';
  c.drawImage(art.occlusion,left,top,right-left,bottom-top);c.restore();
  this.living.foreground(c,scene,left,top,right-left,t,amount);
  const heat=Math.max(level('fireplace'),sky==='clear'?level('campfire')*.35:0);
  if(heat)draw('amber',...P(.16,.81),unit*.26,unit*.19,heat*(.16+.018*Math.sin(3.4*t)));
  c.globalCompositeOperation='screen';
  scene.glows.forEach(([x,y,r,color,strength,kind],i)=>{const fire=kind==='flame'||kind==='hearth',sway=fire?.0025:.0012,p=P(x+sway*Math.sin(t*(fire?1.5:.29)+i*2),y+.0015*Math.sin(t*(fire?1.9:.36)+i));const pulse=fire?Math.max(.28,.66+.20*Math.sin(t*3.1+i)+.11*Math.sin(t*5.3+i*.4)+.06*Math.sin(t*8.1+i*.7)):.88+.1*Math.sin(t*.5+i*2)+.02*Math.sin(t*.9+i);
   if(fire){c.globalCompositeOperation='source-over';draw('shade',...p,r*unit,r*unit*.85,(1-pulse)*.22);c.globalCompositeOperation='screen';}
   draw(color,...p,r*unit,r*unit*.8,strength*pulse*(dim?1:.56));
   if(kind==='flame')draw('sun',...p,unit*.006*foreground,unit*(.014+.007*pulse)*foreground,.45*pulse,Math.sin(t*1.4+i)*.14);
  });
  const cup=P(...scene.cup);this.lastAnchors[scene.id||scene.asset]={cup,viewport:[w,h]};
  // Steam disperses and meanders upward; never covers the girl's face.
  for(let i=0;i<20;i++){const age=(t/(6.3+i%3*.9)+i*.618)%1,drift=Math.sin(t*.57+i*1.6)*.011+Math.sin(age*6+i)*.004;const p=P(scene.cup[0]+drift*age*foreground,scene.cup[1]-(.01+age*.17)*foreground);const alpha=Math.sin(Math.PI*age)*(.20+(i%3)*.025);draw('steam',...p,unit*(.005+age*.013)*foreground,unit*(.013+age*.025)*foreground,alpha,Math.sin(t*.5+i)*.4);}
 }
 get stats(){return {frames:this.frames,averageDrawMs:this.frames?this.totalMs/this.frames:0,maxDrawMs:this.maxMs,resolution:[this.canvas.width,this.canvas.height],fpsCap:this.canvas.id==='fx'&&!document.hasFocus()?12:18,railFrames:this.rail.frames,railAverageMs:this.rail.cost/(this.rail.frames||1),railMaxMs:this.rail.maxMs,anchors:this.lastAnchors};}
}
