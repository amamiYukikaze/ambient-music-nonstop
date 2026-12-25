export function playSetupIntro(host){
 if(host.dataset.introPlayed)return;
 host.dataset.introPlayed='true';host.classList.add('setup-enter');
 const light=document.createElement('div');light.className='setup-intro';light.setAttribute('aria-hidden','true');
 light.innerHTML='<div class="intro-halo"></div><img src="assets/brand.svg" alt="">';host.append(light);
 setTimeout(()=>{light.remove();host.classList.remove('setup-enter');},1100);
}
const pathStep='room-path-confirmed-v2';
export async function firstVisit(){
 const host=window.roomHost,room=window.ambient;
 if(!host)return false;
 let dialog,content,message,done=()=>{};
 const {current,official,pathConfirmed}=await host.service();
 const isOfficial=current===official;
 const account=isOfficial?'官方听众账号由官方曲库管理员开通，请向管理员索取账号与密码。':'请向这台自建服务器的管理员索取听众账号与密码。';
 document.getElementById('ace-source').hidden=!isOfficial;
 const resume=document.getElementById('resume-library');
 resume.onclick=()=>openLogin(true);
 const sync=()=>{resume.hidden=room.loggedIn()};
 window.addEventListener('room-login',sync);
 window.addEventListener('room-logout',sync);
 sync();
 if(room.loggedIn()||localStorage.getItem('room-preferences')||localStorage.getItem('room-entered'))return false;

 function mount(){
  if(dialog?.open)return;
  dialog=document.createElement('dialog');dialog.className='management-page setup-page';dialog.id='first-setup';dialog.setAttribute('aria-label','首次设置');
 dialog.innerHTML=`<header><div><p class="eyebrow">WELCOME TO YOUR SOUNDING HOME</p><h2>先为声音，安一个家。</h2></div><span class="setup-orbit" aria-hidden="true"><img class="brand-emblem" src="assets/brand.svg" alt=""></span></header><ol class="setup-steps"><li>本地存储</li><li>登录曲库</li></ol><section id="setup-content" class="scroll-area"></section><p id="setup-message" role="status"></p>`;document.body.append(dialog);dialog.addEventListener('cancel',e=>e.preventDefault());dialog.showModal();
 content=dialog.querySelector('#setup-content'),message=dialog.querySelector('#setup-message');
 }
 async function openLogin(recovery=false){
  mount();
  dialog.querySelector('h2').textContent='登录曲库';
  dialog.querySelectorAll('li').forEach((li,i)=>li.classList.toggle('active',i===1));
  message.textContent='';
  content.innerHTML='<p class="fine"></p><form class="settings-card storage-card"><label class="field-label">账号<input required autocomplete="username" type="text"></label><label class="field-label">密码<input required type="password" autocomplete="current-password"></label><div class="inline-actions"><button class="glass" type="submit">登录</button><span class="fine">登录后直接进入房间，无需另存设置。</span></div></form><details><summary class="text-button"></summary><div class="inline-actions"><input type="url" placeholder="https://…"><button class="glass" type="button">切换服务</button><button class="glass" type="button">使用官方服务</button></div></details>';
  content.querySelector('p').textContent=(isOfficial?'官方曲库 · ':current+' · ')+account;
  content.querySelector('summary').textContent=isOfficial?'使用自建服务':'更换服务';
  const form=content.querySelector('form'),[user,password,address]=content.querySelectorAll('input'),[login,apply,reset]=content.querySelectorAll('button');
  address.setAttribute('aria-label','自建 HTTPS 服务地址');
  reset.hidden=isOfficial;
  const busy=value=>{for(const el of [user,password,address,login,apply,reset])el.disabled=value};
  const select=async target=>{
   busy(true);password.value='';user.value='';
   try{const r=await host.chooseService(target);message.textContent=r.error||''}
   catch{message.textContent='切换服务失败，请重试。'}finally{busy(false)}
  };
  address.oninput=()=>{user.value=password.value='';login.disabled=user.disabled=password.disabled=!!address.value.trim()};
  apply.onclick=()=>select(address.value.trim()).then(address.oninput);
  reset.onclick=()=>select(official).then(address.oninput);
  form.onsubmit=async e=>{
   e.preventDefault();if(login.disabled||address.value.trim())return;
   busy(true);message.textContent='正在登录…';
   try{
    await room.login(user.value.trim(),password.value);
    localStorage.setItem('room-entered','1');dialog.close();dialog.remove();done(true);
   }catch(e){message.textContent=e.message}
   finally{password.value='';busy(false)}
  };
  if(recovery){
   const back=document.createElement('button');back.type='button';back.className='text-button';back.textContent='返回房间';
   back.onclick=()=>{if(!password.disabled||address.value.trim()){dialog.close();dialog.remove()}};
   content.append(back);
  }
  content.scrollTop=0;user.focus();
 }

 const finished=new Promise(resolve=>{done=resolve});
 if(pathConfirmed||localStorage.getItem(pathStep))openLogin();
 else{
  mount();playSetupIntro(dialog);
  dialog.querySelector('li').classList.add('active');
  content.innerHTML='<h3>文件保存位置</h3><p class="fine">栖声会在本机存放缓存、环境声和壁纸，不需要导入你的歌曲。这里选择房间设置的保存位置，可沿用默认值。缓存、环境声和壁纸的目录可在高级设置中分别调整。</p><output id="setup-library-path" class="path-display"></output><div class="inline-actions"><button class="glass">选择新的空目录…</button><button class="glass">下一步</button></div>';
  const out=content.querySelector('output'),[choose,next]=content.querySelectorAll('button');
  out.textContent=(await room.folders()).files;
  choose.onclick=async()=>{
   next.disabled=choose.disabled=true;
   try{const value=await room.pick('files');if(value)out.textContent=value;message.textContent=''}
   catch{message.textContent='请选择可写的空目录。'}
   finally{next.disabled=choose.disabled=false}
  };
  next.onclick=async()=>{next.disabled=true;try{await host.confirmPath();localStorage.setItem(pathStep,'1');await openLogin()}catch{message.textContent='无法保存设置，请重试。';next.disabled=false}};
 }
 return finished;
}
