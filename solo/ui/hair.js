import {portraitGuides,jointWeights,hairFreedom} from './portraits.js';
// Groom guides in the two 1672×941 drawings, ordered back to front.
// Each record gives a coverage radius, freedom at the tip, and cubic Bézier
// control points. Bound sections move with the skull. Loose ends have inertia.
const grooms={
 ...portraitGuides,
 guzheng:[
  // Back hair, lengths over the left sleeve, free ends beside the zither.
  [38,4,1362,350,1380,415,1420,473,1460,508],
  [34,6,1382,379,1419,480,1463,464,1501,564],
  [24,5,1395,408,1422,480,1519,521,1535,610],
  [24,4,1470,522,1490,580,1560,586,1573,670],
  [25,3,1503,582,1564,624,1600,713,1627,753],
  [19,4,1540,626,1604,692,1580,703,1601,746],
  [23,4,1198,470,1178,525,1156,541,1117,552],
  [18,6,1138,486,1160,504,1133,537,1126,548],
  [21,3,1022,595,955,623,923,659,906,686],
  [17,4,985,619,940,684,888,709,860,750],
  [22,3,959,663,896,707,873,677,826,753],
  // Crown, braided bun and fringe.
  [31,.65,1193,320,1235,287,1303,249,1346,298],
  [33,.8,1211,322,1255,313,1298,354,1364,318],
  [30,.8,1300,314,1378,235,1432,362,1373,371],
  [26,1.6,1188,328,1236,301,1304,402,1357,372],
  [19,2.2,1192,334,1242,329,1272,414,1335,399],
  [20,2.3,1197,339,1232,364,1244,384,1265,400],
  [22,2.5,1181,334,1189,388,1219,408,1247,422],
  [19,2.4,1174,341,1160,378,1197,417,1214,441],
  [17,2.9,1163,352,1144,398,1182,444,1194,453],
  [20,4.7,1158,350,1129,402,1167,467,1210,487],
  [18,6.2,1152,346,1111,409,1122,459,1153,501],
  [15,5,1142,382,1104,465,1187,462,1158,514],
  // Face framing pieces, two separate locks hanging over the robe.
  [19,4,1171,438,1193,475,1218,496,1195,527],
  [17,4.7,1192,463,1232,509,1198,527,1163,542],
  [20,4.4,1259,499,1259,556,1190,618,1183,693],
  [18,5,1249,489,1254,558,1195,581,1186,630],
  [16,3,1267,506,1259,569,1201,644,1210,689],
  [17,4.8,1331,426,1339,544,1381,555,1368,651],
  [14,4.6,1318,439,1317,536,1339,583,1384,609],
  [18,4,1337,416,1347,515,1370,551,1393,647],
  [15,3,1336,412,1368,486,1384,507,1433,511],
  // Pendant strings swing from the hairpin.
  [9,3.3,1365,342,1362,366,1368,409,1369,427],
  [7,4.8,1372,340,1377,376,1378,415,1381,459]],
 anime_daily:[
  // The tied ponytail, ribbons, and loose ends on the far shoulder.
  [34,1.2,1278,262,1314,211,1383,237,1397,296],
  [36,2,1314,259,1366,217,1400,290,1418,327],
  [32,6,1403,315,1477,349,1497,427,1504,472],
  [37,7,1407,334,1483,392,1451,441,1498,523],
  [27,7.5,1419,371,1422,442,1497,500,1503,551],
  [32,5,1395,399,1411,475,1505,518,1525,603],
  [25,4,1456,490,1497,550,1500,584,1572,647],
  [19,4,1482,550,1512,620,1563,630,1587,664],
  [18,4.7,1373,294,1412,317,1414,382,1431,430],
  [17,3.3,1360,291,1396,286,1405,310,1428,317],
  // Broad wavy curtain on the near side, behind the sleeve.
  [28,6.7,1150,401,1132,514,1087,568,1067,633],
  [23,7.5,1138,400,1092,457,1167,476,1109,531],
  [28,7.5,1144,489,1107,568,1046,597,1036,688],
  [21,4.2,1100,559,1096,635,1031,646,1025,717],
  [24,4.5,1155,491,1152,565,1095,611,1077,641],
  [18,3.5,1163,511,1149,606,1069,619,1060,669],
  [19,4.8,1197,504,1172,545,1150,599,1126,611],
  // Hairline, fringe above the glasses, and temples.
  [31,.8,1209,352,1197,324,1219,288,1253,276],
  [34,1.2,1218,356,1266,310,1340,364,1370,331],
  [30,1.4,1262,329,1320,347,1382,330,1356,280],
  [27,1.7,1214,352,1269,333,1356,421,1388,386],
  [27,2.4,1213,360,1285,364,1304,442,1366,446],
  [21,2.5,1215,365,1252,385,1288,449,1330,448],
  [18,2.7,1205,357,1222,412,1278,462,1298,462],
  [19,2.8,1199,358,1198,406,1227,464,1260,475],
  [18,2.6,1193,362,1174,413,1210,472,1234,483],
  [24,3.3,1182,365,1145,419,1192,484,1210,497],
  [18,4.5,1161,385,1124,448,1163,500,1201,522],
  [16,5.3,1143,405,1091,478,1181,452,1155,536],
  [16,4.5,1365,409,1365,498,1372,542,1432,513],
  [17,4.5,1382,406,1396,476,1410,475,1455,504],
  // Front tresses hanging over the uniform.
  [16,4,1212,506,1215,555,1255,567,1233,633],
  [17,6,1234,516,1251,583,1204,651,1248,677],
  [13,5.4,1242,521,1263,592,1218,626,1231,668],
  [19,4.8,1354,465,1349,542,1325,584,1376,635],
  [16,5.6,1361,486,1327,576,1423,613,1370,668],
  [16,5.7,1349,534,1340,593,1404,644,1356,676]]
};

// Reserve precision for the character. The rest of the frame needs just
// straight edges. One shared indexed surface plus overlapping hair ribbons.
const nx=215,ny=150,step=4,left=800,topEdge=182,sections=18;
export const hairGrid=(x,y)=>[x===0?0:x===nx?1672:left+x*step,y===0?0:y===ny?941:topEdge+y*step];
export const hairSize=[nx,ny];
const cubic=(a,b,c,d,u)=>a*(1-u)**3+3*b*u*(1-u)**2+3*c*u*u*(1-u)+d*u**3;

function makeGuide([width,freedom,x0,y0,x1,y1,x2,y2,x3,y3],number){
 const nodes=[];
 for(let j=0;j<=sections;j++){
  const u=j/sections;
  nodes.push({u,x:cubic(x0,x1,x2,x3,u),y:cubic(y0,y1,y2,y3,u),s:0,v:0,z:0,vz:0});
 }
 for(let j=0;j<nodes.length;j++){
  const a=nodes[Math.max(j-1,0)],b=nodes[Math.min(j+1,sections)];
  const len=Math.hypot(b.x-a.x,b.y-a.y)||1;
  nodes[j].nx=(b.y-a.y)/len;nodes[j].ny=(a.x-b.x)/len;
 }
 return {nodes,width,freedom,phase:number*2.39996};
}
// Pin the spectacle bridge, lenses and eyes to the head bone. The separate
// hair cards can pass in front of the frame without stretching the face.
function bindSurface(guides,style){
 const influence=new Map();
 for(const {nodes,width} of guides)for(const n of nodes){
  const reach=width*(1.4-.23*n.u);
  for(let j=Math.ceil((n.y-reach-topEdge)/step);j<=(n.y+reach-topEdge)/step;j++)
   for(let i=Math.ceil((n.x-reach-left)/step);i<=(n.x+reach-left)/step;i++){
    const x=left+i*step,y=topEdge+j*step;
    if(i<1||i>=nx||j<1||j>=ny||y>758)continue;
    const f=1-((n.x-x)**2+(n.y-y)**2)/reach**2;
    if(f<=0)continue;
    const k=j*(nx+1)+i;
    if(!influence.has(k))influence.set(k,{index:k,total:0,links:[]});
    const v=influence.get(k),weight=f**3;
    v.total+=weight;v.links.push({node:n,weight});
   }
 }
 for(const v of influence.values()){
  const [x,y]=hairGrid(v.index%(nx+1),Math.floor(v.index/(nx+1)));
  const scale=hairFreedom(style,x,y)/Math.max(.58,v.total);
  for(const link of v.links)link.weight*=scale;
 }
 return [...influence.values()];
}

export class HairRig{
 constructor(style){
  this.guides=(grooms[style]||[]).map(makeGuide);
  this.surface=bindSurface(this.guides,style);
  this.fibres=[];
  // Each pair of edge vertices samples the *actual* painted lock beneath it.
  // No fill colour substituted for hair. The thin top layer has its own tips.
  for(const guide of this.guides){
   const count=Math.max(3,Math.round(guide.width*.56));
   for(let strand=0;strand<count;strand++){
    const u=(strand+.5)/count,phase=strand*1.31+guide.phase;
    this.fibres.push({guide,phase,across:(u-.5)*1.3,
     radius:(strand%4===0?2.1:.42+.24*Math.cos(phase))*Math.min(1,guide.width/15),
     separation:Math.sin(phase)*.29,light:.055*Math.sin(phase*5)});
   }
  }
  this.stride=(nx+1)*(ny+1);
  this.vertices=new Float32Array((this.stride+this.fibres.length*(sections+1)*2)*4);
  const uv=[],indices=[];
  for(let j=0;j<=ny;j++)for(let i=0;i<=nx;i++){
   const [x,y]=hairGrid(i,j);
   uv.push(x/1672,y/941);
   if(j!==ny&&i!==nx){const a=j*(nx+1)+i,b=a+nx+1;indices.push(a,b,a+1,a+1,b,b+1);}
  }
  this.baseCount=indices.length;
  for(const f of this.fibres){
   const {guide,across,radius,phase}=f;
   for(const n of guide.nodes){
    const w=1-n.u**2.7;
    const distance=guide.width*(across*(1-.48*n.u)+.065*Math.sin(5*n.u+phase));
    const k=uv.length/2;
    for(const side of [-1,1]){
     const offset=distance+side*radius*w;
     uv.push((n.x+n.nx*offset)/1672,(n.y+n.ny*offset)/941);
    }
    if(n.u<1)indices.push(k,k+1,k+2,k+2,k+1,k+3);
   }
  }
  this.uv=new Float32Array(uv);this.indices=new Uint32Array(indices);
  this.weights=new Float32Array(uv.length/2*3);
  if(this.guides.length)for(let i=0;i<uv.length/2;i++){
   const x=uv[2*i]*1672,y=uv[2*i+1]*941;
   const [head,shoulder]=jointWeights(style,x,y);
   this.weights[3*i]=head;this.weights[3*i+1]=shoulder;
   // Never stamp a second copy of the glasses onto a moving ribbon.
   this.weights[3*i+2]=i<this.stride?1:hairFreedom(style,x,y);
  }
 }
 advance(t,dt,wind){
  // Integrate in small substeps. Roots are kinematic, free ends trail the
  // preceding section. Bend impulses are transverse to the local tangent.
  const substeps=Math.ceil(Math.min(dt,.12)*90)||1,h=Math.min(dt,.12)/substeps;
  for(const {nodes,freedom,phase} of this.guides){
   const gust=(.67*Math.sin(1.36*t+.6*Math.sin(.43*t))+.30*Math.sin(2.16*t+.32)+
    .24*Math.cos(.69*t+phase))*(1+wind*1.15);
   for(let j=0;j<=sections;j++){
    const n=nodes[j],a=nodes[Math.max(0,j-1)];
    const force=freedom*(.14+.86*n.u)*(gust+.21*Math.sin(2.7*t+phase-n.u*2));
    const target=j?.83*a.s+.22*force:0;
    const depth=j?.83*a.z+.12*freedom*n.u*Math.sin(1.52*t+phase+.7):0;
    for(let k=0;k<substeps;k++){
     n.v+=(100*(target-n.s)-10*n.v)*h;n.s+=n.v*h;
     n.vz+=(100*(depth-n.z)-10*n.vz)*h;n.z+=n.vz*h;
    }
    n.dx=n.s*(.5+.5*n.nx*n.nx)+n.z*.14;
    n.dy=n.s*.5*n.nx*n.ny-Math.abs(n.z)*.19;
   }
  }
  const data=this.vertices;
  for(const v of this.surface){
   let x=0,y=0,z=0;
   for(const {node:n,weight:w} of v.links){x+=w*n.dx;y+=w*n.dy;z+=w*n.z;}
   const i=v.index*4;data[i]=x;data[i+1]=y;data[i+2]=z*.009;
  }
  let i=this.stride*4;
  for(const {guide,phase,separation,light} of this.fibres){
   const drift=Math.sin(t*1.7+phase)*.16+separation;
   for(const n of guide.nodes){
    const d=guide.freedom*drift*n.u**1.7;
    const shade=light+.013*n.z;
    for(let side=0;side<2;side++){
     data[i++]=n.dx+d*n.nx;data[i++]=n.dy+d*n.ny;
     data[i++]=shade+(side?.025:-.025);data[i++]=.72*Math.min(n.u*6,1);
    }
   }
  }
  return data;
 }
}
