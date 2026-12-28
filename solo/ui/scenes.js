import {ROOMS} from './assets/rooms.js';
import {coverLayout} from './framing.js';

export const PERIODS={morning:'清晨',day:'白天',twilight:'黄昏',night:'夜晚'};
export const LOCATIONS={ocean:'海边',forest:'森林',train:'列车',city:'城市'};
export const SKIES={clear:'晴',rain:'雨',snow:'雪'};
const themes={
 guzheng:['山居琴室','forest','石上清泉，檐下一盏茶。','琴声停在山水之间。'],
 anime_daily:['站前阅览角','train','回家之前，再看两页。','下一班车，还隔着一段旋律。'],
 winterlake:['临水书房','ocean','水面很静，书页很轻。','把一点微光夹进书里。'],
 lofi:['唱片咖啡店','city','磁带转过，咖啡还温着。','把片刻，留给耳机里的歌。'],
 ambient:['云间静室','ocean','让呼吸，跟着光慢下来。','给心事留一点空白。'],
 daily_piano:['高层观景室','city','远方的光，一点点亮起来。','把眼前的风景，写成一行音符。'],
 orchestral:['庭园温室','forest','谱页轻轻，像一封来信。','有一段旋律，沿着花影展开。'],
 guitar:['原木练习室','forest','一把木吉他，一段慢时光。','等最后一根弦安静下来。']
};
export const STYLE_ENVIRONMENTS=Object.fromEntries(Object.entries(themes).map(([s,v])=>[s,v[1]]));
export function timePeriod(hour){return hour<5||hour>=20?'night':hour<8?'morning':hour<17?'day':'twilight';}
export const SCENES=Object.create(null);
export const SCENE_OPTIONS=[{value:'auto',label:'随曲风与窗景组合'}];
const key=(s,e,t,w)=>['view',s,e,t,w].join('-');
for(const [style,[room,,...quotes]] of Object.entries(themes)){
 const anchors=ROOMS[style];
 for(const environment in LOCATIONS)for(const period in PERIODS)for(const sky in SKIES){
  const id=key(style,environment,period,sky);
  SCENES[id]={id,style,environment,period,sky,quotes,...anchors,
   name:room+' · '+LOCATIONS[environment]+' '+PERIODS[period]+SKIES[sky],
   asset:'landscapes/'+style+'-'+environment+'-'+period,
   frame:'rooms/'+style+'-frame',overlay:'rooms/'+style+'-desk'};
 }
}
export const DEFAULT_SCENE=key('lofi','city','day','clear');
const soundPlaces={train:'train',forest:'forest',ocean:'ocean',beach:'ocean'};
export function soundEnvironment(layers,previous){
 let best=0,source;
 for(const sound of Object.keys(soundPlaces)){
  const level=layers.get(sound)||0;
  if(level>best||(level===best&&level>0&&previous===sound)){source=sound;best=level;}
 }
 return source||(layers.get('stream')>0?'stream':undefined);
}
export function resolveWeather(layers,override='auto'){
 if(override!=='auto')return override;
 const snow=layers.get('snow')||0,rain=layers.get('rain')||0;
 if(snow>0&&snow>=rain)return 'snow';
 if(rain>0||layers.get('thunder')>0)return 'rain';
 return 'none';
}
// Only a sustained change in the loudest location sound should move the scene.
// The host schedules exactly one recheck at nextAt, including after a drag ends.
export function locationSelector(){
 let active,candidate,since=0,hold=0,started=false;
 return (layers,now,reset=false)=>{
  const target=soundEnvironment(layers,active);
  const strength=id=>layers.get(id)||0;
  if(reset||!started){
   started=true;active=target;candidate=null;hold=0;
  }
  const leaving=!!active&&!strength(active);
  const weaker=!leaving&&active&&active!=='stream'&&strength(target)<strength(active)+.15;
  if(target===active||weaker){candidate=null;return {active};}
  if(candidate!==target){candidate=target;since=now;}
  const nextAt=Math.max(hold,since+(leaving?3000:5000));
  if(now<nextAt)return {active,nextAt};
  active=target;candidate=null;hold=now+30000;
  return {active};
 };
}
export function chooseScene({hour,dominant,weather='none',style='lofi',environment='auto',period='auto',manual=false}){
 if(!Object.hasOwn(themes,style))style='lofi';
 if(!Object.hasOwn(PERIODS,period))period=timePeriod(hour);
 const env=Object.hasOwn(LOCATIONS,environment)?environment:soundPlaces[dominant]||(dominant==='stream'?'forest':STYLE_ENVIRONMENTS[style]);
 const sky=weather==='snow'?'snow':weather==='rain'?'rain':'clear';
 if(!manual){
  const custom=SCENE_OPTIONS.filter(({value})=>{
   const s=SCENES[value];
   const fits=s?.environment==='any'||s?.environment===env||(s?.environment==='snow'&&sky==='snow')||(dominant==='stream'&&s?.environment==='stream');
   return s?.custom&&fits&&(s.period==='any'||s.period===period||(s.period==='twilight'&&period==='morning'))
     &&(!s.styles?.length||s.styles.includes(style));
  });
  if(custom.length)return custom[Math.floor(hour/2)%custom.length].value;
 }
 return key(style,env,period,sky);
}
export function migrateScene(p){
 const old=p.scene;
 if(!old||old==='auto'||SCENES[old]||/^custom_[a-f0-9]{32}$/.test(old))return false;
 p.previousScene=old;p.scene='auto';
 const preset={rain:'city night rain',snow:'city night snow',morning:'city morning none',forest:'forest day none',seaside:'ocean day none',
  train:'train night none','pavilion-rain':'forest day rain',garden:'forest day none','coast-night':'ocean night none',
  'train-day':'train day none','snow-day':'forest day snow','city-night':'city night none'};
 const m=/^(city|forest|stream|snow|train|ocean)-(day|night|twilight)-v10$/.exec(old);
 if(m||Object.hasOwn(preset,old)){
  const [env,period,weather]=m?[['snow','stream'].includes(m[1])?'forest':m[1],m[2],m[1]==='snow'?'snow':'none']:preset[old].split(' ');
  p.viewLocation=env;p.viewPeriod=period;
  if(!p.weather||p.weather==='auto')p.weather=weather;
 }else{p.viewLocation='auto';p.viewPeriod='auto';}
 return true;
}
export function coverPoint(x,y,w,h,iw=1672,ih=941,focus){const r=coverLayout(w,h,iw,ih,focus);return [r.left+x*r.width,r.top+y*r.height];}
