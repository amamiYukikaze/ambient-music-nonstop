import {coverLayout} from './framing.js';
import {portraitPose} from './portraits.js';
import {HairRig} from './hair.js';
import {WetGlass} from './glass.js';
import {setClock} from './painting.js';

// Fixed frame, refractive exterior and a separate skinned desk/character mesh.
// Bind positions are in illustration pixels. The wrist, instrument, book and
// table have zero joint weight. Skin weights taper through the upper sleeves.
const vertex=`#version 300 es
precision highp float;
precision highp int;
layout(location=0) in vec2 uv;
layout(location=1) in vec4 strand;
layout(location=2) in vec3 joint;
out vec2 tone;
uniform int pass;
uniform vec2 neck,breathing;
uniform float t,amount;
out vec2 v;
void main(){
 v=uv; tone=strand.zw*amount*joint.z;
 vec2 size=vec2(1672.,941.),p=uv*size;
 if(pass>0){
  float phase=t*breathing.x;
  float breath=sin(phase+.32*sin(.37*t))+.15*sin(phase*2.);
  float lean=sin(t*.64)+.27*sin(t*1.17);
  float head=joint.x*breathing.y,shoulder=joint.y*breathing.y;
  vec3 local=vec3(p-neck,24.);
  float pitch=(.012*lean+.004*breath)*amount*head;
  float yaw=.025*sin(.59*t+.8)*head*amount;
  local.xy=mat2(cos(pitch),sin(pitch),-sin(pitch),cos(pitch))*local.xy;
  local.xz=mat2(cos(yaw),sin(yaw),-sin(yaw),cos(yaw))*local.xz;
  local.xy+=amount*shoulder*vec2(1.55*lean,-2.45*breath);
  local.xy+=strand.xy*amount*joint.z;
  p=neck+local.xy*(920./(944.-local.z));
 }
 gl_Position=vec4(p/size*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);
}`;
const fragment=`#version 300 es
precision highp float;
precision highp int;
in vec2 v;
in vec2 tone;
out vec4 color;
uniform sampler2D outside,wood,desk,beads;
uniform float t,amount;
uniform int pass,wet,water;
void main(){
 if(pass>0){
  color=texture(desk,v);
  color.rgb*=1.+tone.x;
  if(pass==2)color*=tone.y;
  return;
 }
 vec2 p=v;
 if(water>0){
  float y=p.y;
  float pool=smoothstep(.75,.80,y)*smoothstep(.2,.24,p.x)*(1.-smoothstep(.48,.55,p.x));
  float falls=smoothstep(.588,.623,y)*(1.-smoothstep(.72,.77,y))*(1.-smoothstep(.05,.095,abs(p.x-.275)));
  if(water==2){pool=smoothstep(.735,.765,y)*smoothstep(.51,.56,p.x);falls=0.;}
  vec2 q=p-vec2(.304,.794);
  float ring=sin(length(q*vec2(1.,1.8))*580.-t*4.)*.36;
  float ripples=sin(y*241.+sin(64.*p.x+t)+t*1.4)+.55*sin(483.*y-t*2.4+p.x*110.)+ring;
  p.y+=amount*(pool*ripples*.0018+falls*.004*sin(y*165.+23.*p.x-t*9.));
  p.x+=amount*pool*.0009*sin(y*245.+t*.9);
 }
 vec3 sky=texture(outside,p).rgb;
 if(wet==1){
  vec2 d=vec2(.0009765625,.00173611);
  float h=texture(beads,v).a;
  if(h>.002){
   vec2 slope=vec2(texture(beads,v+vec2(d.x,0.)).a-texture(beads,v-vec2(d.x,0.)).a,
    texture(beads,v+vec2(0.,d.y)).a-texture(beads,v-vec2(0.,d.y)).a);
   vec3 n=normalize(vec3(slope*3.4,1.));
   vec3 transmitted=texture(outside,p+n.xy*vec2(.029,.052)).rgb;
   float spec=pow(max(0.,dot(n,normalize(vec3(.32,.71,1.)))),32.);
   float rim=pow(1.-n.z,2.);
   vec3 bead=transmitted*(.84-.27*n.y)+vec3(.69,.86,1.)*(spec*.83+rim*.38+max(0.,-n.y)*.22);
   sky=mix(sky,bead,smoothstep(0.,.16,h)*.89*amount);
  }
 }
 vec4 frame=texture(wood,v);
 color=vec4(sky*(1.-frame.a)+frame.rgb,1.);
}`;

function mesh(gl){
 const weights=gl.createBuffer(),coords=gl.createBuffer(),elements=gl.createBuffer(),joints=gl.createBuffer();
 let rig;
 function attribute(index,buffer,size,data,usage){
  gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
  gl.bufferData(gl.ARRAY_BUFFER,data,usage);
  gl.vertexAttribPointer(index,size,gl.FLOAT,false,0,0);
  gl.enableVertexAttribArray(index);
 }
 return {
  bind(style){
   rig=new HairRig(style);
   attribute(0,coords,2,rig.uv,gl.STATIC_DRAW);
   attribute(1,joints,4,rig.vertices,gl.DYNAMIC_DRAW);
   attribute(2,weights,3,rig.weights,gl.STATIC_DRAW);
   gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,elements);
   gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,rig.indices,gl.STATIC_DRAW);
  },
  draw(loc,t,dt,wind){
   if(rig.guides.length){
    gl.bindBuffer(gl.ARRAY_BUFFER,joints);
    gl.bufferSubData(gl.ARRAY_BUFFER,0,rig.advance(t,dt,wind));
   }
   for(let pass=0;pass<2;pass++){
    gl.uniform1i(loc.pass,pass);gl.drawElements(gl.TRIANGLES,rig.baseCount,gl.UNSIGNED_INT,0);
   }
   if(rig.fibres.length){
    gl.uniform1i(loc.pass,2);
    gl.drawElements(gl.TRIANGLES,rig.indices.length-rig.baseCount,gl.UNSIGNED_INT,rig.baseCount*4);
   }
  },
  get counts(){return [rig.guides.length,rig.fibres.length];}
 };
}
// Render the same wet-glass height field directly into texture unit 3.
// One dynamic buffer, one instanced draw. No per-bead canvas calls or readback.
function makeBeads(gl,texture){
 const program=gl.createProgram();
 for(const [type,source] of [[gl.VERTEX_SHADER,`#version 300 es
 layout(location=0) in vec2 corner;
 layout(location=1) in vec4 ellipse;
 out vec2 uv;
 void main(){
  uv=corner;
  gl_Position=vec4((ellipse.xy+uv*ellipse.zw)/vec2(512.,288.)-1.,0.,1.);
 }`],[gl.FRAGMENT_SHADER,`#version 300 es
 precision mediump float;
 in vec2 uv;
 out vec4 color;
 void main(){
  float r=length(uv);
  float h=r<.5?1.-.4*r:r<.76?.8-(r-.5)*(.28/.26):r<.92?.52-(r-.76)*(.33/.16):max(0.,(1.-r)*(.19/.08));
  color=vec4(h);
 }`]]){
  const shader=gl.createShader(type);gl.shaderSource(shader,source);gl.compileShader(shader);
  if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))return null;
  gl.attachShader(program,shader);gl.deleteShader(shader);
 }
 gl.linkProgram(program);
 if(!gl.getProgramParameter(program,gl.LINK_STATUS))return null;
 gl.activeTexture(gl.TEXTURE3);gl.bindTexture(gl.TEXTURE_2D,texture);
 gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1024,576,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
 const fb=gl.createFramebuffer();
 gl.bindFramebuffer(gl.FRAMEBUFFER,fb);
 gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,texture,0);
 const ok=gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE;
 gl.bindFramebuffer(gl.FRAMEBUFFER,null);
 if(!ok)return null;
 const vao=gl.createVertexArray(),buffer=gl.createBuffer(),data=new Float32Array(1450*8);
 gl.bindVertexArray(vao);gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
 gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);
 gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,2,gl.FLOAT,false,0,0);
 gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,data.byteLength,gl.DYNAMIC_DRAW);
 gl.enableVertexAttribArray(1);gl.vertexAttribPointer(1,4,gl.FLOAT,false,0,0);gl.vertexAttribDivisor(1,1);
 gl.bindVertexArray(null);
 return beads=>{
  let n=0;
  for(const d of beads){
   const r=d.r*Math.min(1,d.age*2),h=r*(1.09+d.v*.005);
   data[n++]=d.x;data[n++]=d.y;data[n++]=r;data[n++]=h;
   if(d.v>10){data[n++]=d.x;data[n++]=d.y-1.1*h;data[n++]=.44*r;data[n++]=.9*h;}
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER,fb);gl.viewport(0,0,1024,576);
  gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);
  gl.useProgram(program);gl.bindVertexArray(vao);gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
  gl.bufferSubData(gl.ARRAY_BUFFER,0,data,0,n);
  gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,n/4);
  gl.bindVertexArray(null);gl.bindFramebuffer(gl.FRAMEBUFFER,null);
 };
}
function makeStage(fx){
 const el=document.createElement('canvas');
 const widget=fx.closest('#wallpaper-stack')&&document.body.classList.contains('widget');
 el.width=widget?1:1672;el.height=widget?1:941;el.className='moving-room';
 el.style.cssText='position:absolute;inset:0;width:100%;height:100%;pointer-events:none;object-fit:cover';
 const gl=el.getContext('webgl2',{alpha:false,antialias:false,powerPreference:'low-power',depth:false});
 if(!gl)return null;
 const program=gl.createProgram();
 for(const [kind,src] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]){
  const shader=gl.createShader(kind);gl.shaderSource(shader,src);gl.compileShader(shader);
  if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader));
  gl.attachShader(program,shader);
 }
 gl.linkProgram(program);
 if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
 gl.useProgram(program);
 const loc=Object.fromEntries(['pass','neck','breathing','t','wet','water','amount'].map(k=>[k,gl.getUniformLocation(program,k)]));
 gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);
 gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
 const surface=mesh(gl);
 let beadTexture,stamp,viewport;
 for(const [index,name] of ['outside','wood','desk','beads'].entries()){
  gl.uniform1i(gl.getUniformLocation(program,name),index);gl.activeTexture(gl.TEXTURE0+index);
  const tex=gl.createTexture();if(index===3)beadTexture=tex;
  gl.bindTexture(gl.TEXTURE_2D,tex);
  for(const key of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,key,gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
 }
 function upload(index,image){
  gl.activeTexture(gl.TEXTURE0+index);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,image);
 }
 let current,rain,minute;
 el.addEventListener('webglcontextlost',()=>{el.hidden=true;});
 fx.before(el);
 return {el,get counts(){return surface.counts;},render(art,s,t,dt,layers,amount){
  if(gl.isContextLost())return false;
  // Crop the WebGL viewport to the visible illustration. Keep the same
  // illustration-space mesh and projection, even on very wide displays.
  if(widget){
   const stack=fx.parentElement,w=stack.clientWidth,h=stack.clientHeight;
   if(!w||!h)return false;
   if(this.width!==w||this.height!==h||current!==s.id){
    this.width=w;this.height=h;
    const frame=coverLayout(w,h,1672,941,s.focus);
    const k=Math.min(devicePixelRatio,1672/frame.width,1);
    el.width=Math.max(1,Math.round(w*k));el.height=Math.max(1,Math.round(h*k));
    el.style.objectFit='fill';
    viewport=[Math.round(frame.left*k),Math.round((h-frame.top-frame.height)*k),
                Math.round(frame.width*k),Math.round(frame.height*k)];
    gl.viewport(...viewport);
   }
  }
  if(current!==s.id||art!==this.art){
   if(this.style!==s.style){surface.bind(s.style);this.style=s.style;}
   this.art=art;current=s.id;
   if(s.clock)setClock(art.plates[1]);
   art.plates.forEach((image,i)=>upload(i,image));
   rain=s.sky==='rain'?new WetGlass():null;
   minute=new Date().getMinutes();
   gl.uniform1i(loc.wet,rain?1:0);
   const pose=portraitPose(s.style);
   gl.uniform2fv(loc.neck,pose.neck);
   gl.uniform2f(loc.breathing,pose.rate,pose.strength);
   gl.uniform1i(loc.water,s.style==='guzheng'&&s.environment==='forest'?1:s.style==='anime_daily'&&s.environment==='train'?2:0);
  }
  if(s.clock&&minute!==new Date().getMinutes()){
   minute=new Date().getMinutes();setClock(art.plates[1]);upload(1,art.plates[1]);
  }
  const wind=layers.get('wind')||0;
  if(rain){
   rain.step(dt,layers.get('rain')||0,wind);
   if(widget&&stamp===undefined)stamp=makeBeads(gl,beadTexture);
   if(stamp){stamp(rain.beads);gl.viewport(...viewport);gl.useProgram(program);}
   else upload(3,rain.texture());
  }
  gl.uniform1f(loc.t,t);gl.uniform1f(loc.amount,amount);
  surface.draw(loc,t,dt,wind);
  el.style.objectPosition=art.style.objectPosition;el.hidden=false;
  return true;
 }};
}

export class LivingRoom{
 constructor(canvas){this.fx=canvas;}
 hide(){if(this.stage)this.stage.el.hidden=true;}
 render(art,scene,t,dt,layers,amount){
  if(!art.plates||!this.fx.isConnected||this.failed||!amount)return false;
  try{
   this.stage??=makeStage(this.fx);
   if(!this.stage){this.failed=true;return false;}
   if(this.stage.el.nextSibling!==this.fx)this.fx.before(this.stage.el);
   return this.stage.render(art,scene,t,dt,layers,amount);
  }catch(error){
   this.hide();this.failed=true;console.warn('静态窗景回退',error.message);return false;
  }
 }
 foreground(c,s,x,y,size,t,amount){
  if(!amount||s.custom)return;
  const [faceX,faceY]=portraitPose(s.style).eyes;
  c.save();c.translate(x,y);c.scale(size/1672,size/1672);

  c.globalCompositeOperation='screen';
  for(let i=0;i<56;i++){
   const depth=(i*.618)%1;
   const age=(i*.347+t*(.012+.009*depth))%1;
   const px=88+((i*173.29)%1390)+20*Math.sin(.36*t+4*i)+32*age;
   const py=783-605*age+14*Math.sin(.46*t+i);
   if(px>faceX-134&&py>faceY-169&&py<faceY+110)continue;
   const r=.6+depth**4*2.9;
   c.globalAlpha=amount*Math.sin(Math.PI*age)**2*(.22+.15*Math.sin(t*.93+i));
   c.fillStyle='#ffe4b8';c.beginPath();c.arc(px,py,r,0,2*Math.PI);c.fill();
   c.globalAlpha*=.18;c.beginPath();c.arc(px,py,r*2.6,0,2*Math.PI);c.fill();
  }
  c.restore();
 }
}
