import {helpButton,loginMessage} from './diagnostics.js';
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
 const account=isOfficial?'官方曲库仅限受邀，自建服务不受此限制。':'请向这台自建服务器的管理员索取听众账号与密码。';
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
 if(host.diagnostics)dialog.append(helpButton('page-hint'));
 content=dialog.querySelector('#setup-content'),message=dialog.querySelector('#setup-message');
 }
 async function openLogin(recovery=false){
  mount();
  dialog.querySelector('h2').textContent='登录曲库';
  dialog.querySelectorAll('li').forEach((li,i)=>li.classList.toggle('active',i===1));
  message.textContent='';
  content.innerHTML='<p class="fine"></p><form class="settings-card storage-card"><label class="field-label">账号<input required autocomplete="username" type="text"></label><label class="field-label">密码<input required type="password" autocomplete="current-password"></label><div class="inline-actions"><button class="glass" type="submit">登录</button><span class="fine">登录后直接进入房间，无需另存设置。</span></div></form><details><summary class="text-button"></summary><div class="inline-actions"><input type="url" placeholder="https://…"><button class="glass" type="button">切换服务</button><button class="glass" type="button">使用官方服务</button></div></details>';
  content.querySelector('p').textContent=(isOfficial?'':current+' · ')+account;
  content.querySelector('summary').textContent=isOfficial?'使用自建服务':'更换服务';
  const form=content.querySelector('form'),[user,password,address]=content.querySelectorAll('input'),[login,apply,reset]=content.querySelectorAll('button');
  address.setAttribute('aria-label','自建 HTTPS 服务地址');
  reset.hidden=isOfficial;
  const fields=[user,password,address,login,apply,reset];
  let invite,toggle,repeat;
  function setInvite(on){
   if(!toggle)return;
   user.value=password.value=invite.value=repeat.value='';message.textContent='';
   invite.parentElement.hidden=repeat.parentElement.hidden=!on;invite.required=repeat.required=on;
   password.autocomplete=on?'new-password':'current-password';
   user.placeholder=on?'1–40 位字母、数字、下划线或短横线':'';
   password.placeholder=on?'设置 12–128 位密码':'';
   login.textContent=on?'激活并登录':'登录';
   toggle.textContent=on?'已有账号':'有邀请码';
  }
  if(isOfficial){
   form.insertAdjacentHTML('afterbegin','<label class="field-label" hidden>邀请码<input type="password" autocomplete="off" pattern="[a-zA-Z0-9]{16}" placeholder="16 位字母和数字，区分大小写" title="请输入 16 位大小写字母或数字"></label>');
   invite=form.querySelector('input');
   password.parentElement.insertAdjacentHTML('afterend','<label class="field-label" hidden>确认密码<input type="password" autocomplete="new-password"></label>');
   repeat=password.parentElement.nextElementSibling.querySelector('input');
   toggle=document.createElement('button');toggle.type='button';toggle.className='text-button';
   login.after(toggle);fields.push(toggle,invite,repeat);setInvite(false);
   toggle.onclick=()=>{setInvite(!invite.required);(invite.required?invite:user).focus()};
  }
  const busy=value=>{for(const el of fields)el.disabled=value};
  const select=async target=>{
   setInvite(false);busy(true);password.value='';user.value='';
   try{const r=await host.chooseService(target);message.textContent=r.error||''}
   catch{message.textContent='切换服务失败，请重试。'}finally{busy(false)}
  };
  address.oninput=()=>{setInvite(false);user.value=password.value='';login.disabled=user.disabled=password.disabled=!!address.value.trim();if(toggle)toggle.disabled=login.disabled};
  apply.onclick=()=>select(address.value.trim()).then(address.oninput);
  reset.onclick=()=>select(official).then(address.oninput);
  form.onsubmit=async e=>{
   e.preventDefault();if(login.disabled||address.value.trim())return;
   if(invite?.required){
    user.value=user.value.normalize('NFKC').trim();
    if(!/^[\p{L}\p{N}_-]{1,40}$/u.test(user.value)){message.textContent='用户名可用 1–40 位字母、数字、下划线或短横线。';user.focus();return}
    if(!password.value.trim()||[...password.value].length<12||[...password.value].length>128){message.textContent='密码须为 12–128 位，不能全为空白。';password.focus();return}
    if(password.value!==repeat.value){message.textContent='两次输入的密码不一致。';repeat.focus();return}
   }
   busy(true);message.textContent=invite?.required?'正在激活…':'正在登录…';
   try{
    if(invite?.required){
     const request=host.redeem(invite.value,user.value.trim(),password.value);
     invite.value='';
     const {status}=await request.catch(()=>({status:503}));
     const errors={426:'请更新栖声后继续激活。',400:'请检查邀请码、用户名和密码格式。',403:'邀请码不可用，请检查是否输入正确或已使用。',409:'用户名已被使用，请更换用户名并重新输入邀请码。',429:'操作过于频繁，请稍后重试。'};
     if(errors[status])throw Error(errors[status]);
     const name=user.value,secret=password.value;
     setInvite(false);user.value=name;message.textContent='正在登录…';
     // A lost response may still have consumed the invite. Try one normal login.
     try{await room.login(name,secret)}
     catch{throw Error(status===201?'已激活，请用刚设置的账号和密码登录。':'暂时无法确认激活结果，请稍后先尝试直接登录。')}
    }else try{await room.login(user.value.trim(),password.value)}catch{throw Error(await loginMessage())}
    localStorage.setItem('room-entered','1');dialog.close();dialog.remove();done(true);
   }catch(e){message.textContent=e.message}
   finally{if(invite)invite.value=repeat.value='';password.value='';busy(false)}
  };
  if(recovery){
   const back=document.createElement('button');back.type='button';back.className='text-button';back.textContent='返回房间';
   back.onclick=()=>{if(!password.disabled||address.value.trim()){if(invite)invite.value=repeat.value='';password.value='';dialog.close();dialog.remove()}};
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
