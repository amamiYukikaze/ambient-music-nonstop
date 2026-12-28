// The main process validates transport, network scope and base path before probing.
export function serverAddress(current,changed){
 current=current||'';
 const element=document.createElement('div');
 element.className='settings-card storage-card server-address';
 element.innerHTML='<label class="field-label">服务器地址<input type="text" spellcheck="false" autocomplete="off" autocapitalize="off" placeholder="192.168.1.20:8080 或 https://music.example:8443/roost" maxlength="280"></label><label class="choice"><input type="checkbox">使用局域网或本机 HTTP（不加密）</label><p class="fine">默认使用 HTTPS。HTTP 会明文传输账号、密码和播放凭证，仅在可信网络使用。</p><div class="inline-actions"><button type="button" class="glass">检查并连接</button><span class="fine" role="status"></span></div>';
 const [input,http]=element.querySelectorAll('input'),apply=element.querySelector('button'),note=element.querySelector('[role=status]');
 input.value=current;
 http.checked=current.startsWith('http://');
 let probing=false,locked=false;
 function value(){
  const raw=input.value.trim();
  if(!raw||/\s/.test(raw))return '';
  const prefix=http.checked?'http://':'https://';
  return /^[a-z][\w+.-]*:\/\//i.test(raw)?raw.toLowerCase().startsWith(prefix)?raw:'':prefix+raw;
 }
 function ready(){return !!current&&!probing&&input.value.trim()===current&&value()===current}
 function update(){
  input.disabled=http.disabled=locked||probing;
  apply.disabled=locked||probing||!value();
  if(!probing&&!locked)note.textContent=ready()?'已选择此服务':!input.value.trim()?'请输入服务器地址。':value()?'连接成功后再登录。':/^http:\/\//i.test(input.value.trim())?'请先确认使用不加密的 HTTP。':'请检查协议、地址和空格。';
  changed(ready());
 }
 input.oninput=()=>{
  if(input.value.trim()===current&&current)http.checked=current.startsWith('http://');
  else if(!input.value.trim()||/^https:\/\//i.test(input.value.trim()))http.checked=false;
  update();
 };
 http.onchange=()=>{
  const raw=input.value.trim();
  if(/^https?:\/\//i.test(raw))input.value=raw.replace(/^https?:\/\//i,http.checked?'http://':'https://');
  update();
 };
 apply.onclick=async()=>{
  if(apply.disabled)return;
  const target=value();
  probing=true;update();note.textContent='正在检查服务器…';
  let message;
  try{
   const r=await window.roomHost.probeService(target);
   if(!r?.ok||!r.origin||!r.origin.startsWith(http.checked?'http://':'https://'))message=r?.message||'请检查服务器地址。';
   else if(r.origin===current){input.value=current;message='服务器连接正常。'}
   else{
    const result=await window.roomHost.chooseService(r.origin);
    if(result?.ok)locked=true;
    message=result?.error||(result?.ok?'正在切换服务器…':'已取消切换。');
   }
  }catch{message='无法连接，请检查地址和网络后重试。'}
  finally{probing=false;update();note.textContent=message}
 };
 input.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();apply.click()}};
 update();
 return {element,input,ready,blocked:()=>locked||probing,lock:on=>{locked=on;update()}};
}
