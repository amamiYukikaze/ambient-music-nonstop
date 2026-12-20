const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const base=path.join(__dirname,'../ui/assets');

test('morning and dusk are separate, weather does not replace location',async()=>{
 const {timePeriod,chooseScene,SCENES,soundEnvironment}=await import('../ui/scenes.js');
 assert.deepEqual([0,4,5,7,8,16,17,19,20,23].map(timePeriod),['night','night','morning','morning','day','day','twilight','twilight','night','night']);
 const dominant=soundEnvironment(new Map([['rain',.9],['train',.5],['ocean',.2]]));
 assert.equal(dominant,'train');
 const train=SCENES[chooseScene({hour:7,dominant,weather:'snow'})];
 assert.deepEqual([train.environment,train.period,train.sky],['train','morning','snow']);
 const clear=SCENES[chooseScene({hour:18,dominant,weather:'none',environment:'city'})];
 assert.deepEqual([clear.environment,clear.period,clear.sky],['city','twilight','clear']);
});

test('all 384 paintings preserve their rooms, anchors and publishable files',async()=>{
 const {SCENES,chooseScene,PERIODS,LOCATIONS,SKIES}=await import('../ui/scenes.js');
 const styles=require('../server/styles.json');
 const ids=new Set(),files=new Set(),point=p=>p?.length>=2&&p.slice(0,2).every(n=>Number.isFinite(n)&&n>=0&&n<=1);
 for(const {id:style} of styles)for(const environment in LOCATIONS)
 for(const period in PERIODS)for(const sky in SKIES){
  const id=chooseScene({hour:8,style,environment,period,weather:sky,manual:true});
  ids.add(id);
  const s=SCENES[id];
  assert.deepEqual([s.style,s.environment,s.period,s.sky],[style,environment,period,sky]);
  assert.equal(s.frame,'rooms/'+style+'-frame');
  assert.equal(s.overlay,'rooms/'+style+'-desk');
  assert.equal(s.asset,['landscapes/'+style,environment,period].join('-'));
  assert.ok(point(s.focus)&&point(s.cup)&&s.cup[1]>.3&&s.cup[0]>0,id);
  assert.ok(s.glows.length&&s.glows.every(g=>point(g)&&g[2]>0&&['amber','sun','ice','mint'].includes(g[3])&&g[4]>0),id);
  assert.ok(s.opening.length>=4&&s.opening.every(point));
  const [x,y,w,h]=s.window;
  assert.ok(point([x,y])&&w>0&&h>0&&x+w<=1.001&&y+h<=1.001);
  for(const asset of [s.asset,s.frame,s.overlay])files.add('ui/assets/'+asset+'.webp');
 }
 assert.equal(ids.size,384);
 assert.equal(files.size,144);
 const manifest=require('../scripts/public-files.json').files;
 for(const f of files){
  assert.ok(manifest.includes(f),f);
  assert.ok(fs.statSync(path.join(base,'../..',f)).size>2048,f);
 }
 assert.ok(!manifest.some(f=>/assets\/(atlas|.*-v\d+\.png|.*-cafe\.png)/.test(f)));
});

test('all sound combinations keep the playing style and respect weather locks',async()=>{
 const {SCENES,resolveWeather,chooseScene,soundEnvironment,STYLE_ENVIRONMENTS}=await import('../ui/scenes.js');
 const sounds=['beach','ocean','forest','train','stream','birds','fireflies','campfire','fireplace','wind','rain','thunder','snow'];
 for(let mask=0;mask<8192;mask++){
  const layers=new Map(sounds.filter((_,i)=>mask&(1<<i)).map(k=>[k,1]));
  const dominant=soundEnvironment(layers),weather=resolveWeather(layers);
  if(layers.has('snow'))assert.equal(weather,'snow');
  if(layers.has('train'))assert.equal(dominant,'train');
  assert.equal(resolveWeather(layers,'none'),'none');
  for(const style in STYLE_ENVIRONMENTS)for(const hour of [6,12,18,22]){
   const s=SCENES[chooseScene({hour,style,dominant,weather})];
   assert.equal(s.style,style);
  }
 }
});
test('sound changes have thresholds, a hold time, an exit delay and manual override',async()=>{
 const {locationSelector,resolveWeather}=await import('../ui/scenes.js');
 const select=locationSelector(),levels=new Map([['forest',.5],['train',.43]]);
 assert.equal(select(levels,0).active,'forest');
 assert.equal(select(levels.set('train',.6),1000).active,'forest');
 assert.equal(select(levels.set('train',.66),2000).nextAt,7000);
 assert.equal(select(levels,7000).active,'train');
 assert.equal(select(levels.set('forest',1),8000).nextAt,37000);
 assert.equal(select(levels,9000,true).active,'forest');
 assert.equal(select(levels.set('forest',0),10000).nextAt,13000);
 assert.equal(select(levels,13000).active,'train');
 assert.equal(resolveWeather(new Map([['snow',.2],['rain',.8],['fireflies',1]])),'rain');
});
test('migrate legacy art once without touching playback, custom images or mix',async()=>{
 const {migrateScene}=await import('../ui/scenes.js');
 const prefs={style:'guzheng',scene:'snow-night-v10',layers:{rain:.4},volume:23};
 assert.ok(migrateScene(prefs));assert.ok(!migrateScene(prefs));
 assert.deepEqual(prefs,{style:'guzheng',scene:'auto',previousScene:'snow-night-v10',layers:{rain:.4},volume:23,viewLocation:'forest',viewPeriod:'night',weather:'snow'});
 assert.ok(!migrateScene({scene:'custom_'+'a'.repeat(32)}));
});
