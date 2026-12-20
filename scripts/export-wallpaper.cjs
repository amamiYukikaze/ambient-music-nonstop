/** Build a self-contained preview with the same registered layers as the player. */
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),ui=path.join(root,'ui');
const target=path.join(root,'release','v'+require('../package.json').version);
const assets={};
for(const file of require('./public-files.json').files){
 if(/^ui\/assets\/(rooms|landscapes)\/[a-z_-]+\.webp$/.test(file))
  assets[file.slice(3)]='data:image/webp;base64,'+fs.readFileSync(path.join(root,file)).toString('base64');
}
if(Object.keys(assets).length!==144)throw Error('Missing room artwork');
const sources=['framing.js','assets/rooms.js','scenes.js','painting.js','glass.js','portraits.js','hair.js','living.js','room-atmosphere.js'].map(f=>
 fs.readFileSync(path.join(ui,f),'utf8').replace(/^import .*$/gm,'').replace(/^export /gm,'')).join('\n');
const names=Object.fromEntries(require('../server/styles.json').map(s=>[s.id,s.name]));
const html=fs.readFileSync(path.join(__dirname,'wallpaper.html'),'utf8')
 .replace('/*ENGINE*/',()=>sources)
 .replace('/*ASSETS*/',()=>JSON.stringify(assets))
 .replace('/*STYLES*/',()=>JSON.stringify(names));
fs.mkdirSync(target,{recursive:true});
fs.writeFileSync(path.join(target,'Window.html'),html);
