import {modelTerms} from './model-terms.js';
const id='ace-music-v1-flash';
export function flashOptions(host,models){
 const model=models.find(m=>m.id===id);
 if(!model?.quantizations?.length)throw Error('未收到 Flash 权重清单，请检查本地声音服务。');
 const list=model.quantizations;
 const current=list.find(q=>q.id===model.quantization&&q.eligible)||list.find(q=>q.eligible);
 host.replaceChildren();
 const title=document.createElement('p');
 title.className='fine';
 title.textContent='ACE Music v1 Flash · '+(model.installed?'已校验 '+model.quantization:'启用前请校验权重')+'。选择模型总目录，包含 ace-music-v1-flash 和 clap 两个子目录。';
 const credit=document.createElement('button');credit.type='button';credit.className='ace-link';credit.textContent='ACE Music';credit.onclick=()=>window.ambient.aceMusic();
 const review=document.createElement('button');review.type='button';review.className='ace-link';review.textContent='模型许可与使用政策';review.onclick=()=>modelTerms(true);
 host.append(credit,review,title);
 for(const q of list){
  const label=document.createElement('label'),r=document.createElement('input');
  label.className='choice';
  r.type='radio';r.name=host.id+'-quantization';r.value=q.id;r.disabled=!q.eligible;r.checked=q===current;
  label.append(r,q.id+' · '+(q.bytes/1e9).toFixed(2)+' GB · 显存 ≥ '+q.vram_gb+' GB'+(q.eligible?'':' · 暂不可用'));
  host.append(label);
 }
 const detail=document.createElement('p');detail.className='fine';host.append(detail);
 function describe(){
  const picked=list.find(q=>q.id===host.querySelector('input:checked')?.value);
  detail.textContent=picked?picked.filename+' · 仅计权重文件。实际显存还受时长和其他程序影响。显存紧张时优先用 Q4_0。':'请先扫描设备并确认显卡和驱动符合要求。';
 }
 host.onchange=describe;describe();
}
export function chosenModels(host){
 const choice=host.querySelector('input:checked:not(:disabled)');
 if(!choice)throw Error('没有可用的权重，请重新检查设备。');
 return [id,choice.value];
}
