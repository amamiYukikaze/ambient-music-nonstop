import {bubblePress} from './glass-motion.js';
import {attachAdvanced} from './advanced-settings.js';
import {mark,paneTransition,reduced,switches} from './settings-material.js';

/** Third snapped page. One draft and one save boundary across every tab. */
export function librarySettings({api,audio,getState,refresh,restoreLayers,navigation}){
 const page=document.createElement('section');page.id='advanced';page.className='page management-page';page.inert=true;page.setAttribute('aria-label','高级设置');
 page.innerHTML=`<header class="advanced-header"><div><p class="eyebrow">A ROOM, ENTIRELY YOURS <span>03 / 03</span></p><h2 id="advanced-title" tabindex="-1">慢慢调，都是喜欢的声音。</h2><p class="advanced-subtitle"></p></div><div class="settings-now advanced-now"><div class="transport-anchor" data-transport-slot="advanced" aria-hidden="true"></div><button class="glass advanced-back" id="management-close">${mark('up')}<span>返回设置</span></button></div></header><nav class="advanced-tabs" role="tablist" aria-label="高级设置分类"><button class="glass advanced-tab" data-section="storage">${mark('storage')}<span>曲库位置</span></button></nav><div id="advanced-content"><section id="advanced-storage" class="advanced-section scroll-area" data-section="storage"><div class="section-heading"><div><span class="section-number">02 / A NEW HOME</span><h3>为声音，换一个新家。</h3></div></div><div id="local-folders"></div><p id="storage-message" class="fine" role="status"></p></section></div><footer class="advanced-footer"><div class="draft-status"><span class="draft-dot"></span><div><strong id="draft-status">设置已保存</strong><small id="draft-message" role="status">更改后手动保存，无需重启。</small></div></div><div class="draft-actions"><button id="advanced-discard" class="glass quiet-action" disabled>放弃修改</button><button id="advanced-save" class="glass primary-action" disabled>${mark('save')}<span>保存设置</span></button></div></footer><button id="advanced-return-hint" class="page-hint">上滑，回到房间设置 <span>↑</span></button>`;
 const guard=document.createElement('dialog');guard.id='unsaved-settings';guard.className='draft-dialog';guard.setAttribute('aria-labelledby','draft-dialog-title');
 guard.innerHTML=`<div class="draft-dialog-mark" aria-hidden="true"><img class="brand-emblem" src="assets/brand.svg" alt=""></div><p class="eyebrow">A LITTLE SOMETHING TO KEEP</p><h2 id="draft-dialog-title">这些调整，要留下吗？</h2><p>还有未保存的设置。保存后生效，<br>也可以放弃这次修改，再返回。</p><p id="draft-dialog-error" class="fine" role="status"></p><div class="draft-dialog-actions"><button id="draft-save" class="glass primary-action">保存并返回</button><button id="draft-discard" class="glass">放弃修改</button><button id="draft-stay" class="text-button">继续编辑</button></div>`;
 document.getElementById('pages').append(page);document.body.append(guard);
 const $=id=>document.getElementById(id);let editor,styleIds='',active='storage',destination=null,busy=false,saving=null,discarding=null,locked=false,wasPlaying=false,retryTarget=null,releaseRecovery,decision=null,resolveDecision;
 const advanced=attachAdvanced(page,{api,refresh,changed:dirtyChanged});
 function dirtyChanged(){const dirty=advanced.isDirty();page.dataset.dirty=String(dirty);$('advanced-save').disabled=$('advanced-discard').disabled=!dirty||locked;$('draft-status').textContent=saving?'正在保存…':dirty?'有未保存的调整':'设置已保存';window.ambient.setUnsaved(dirty);}
 function section(id){if(!advanced.session)return;const previous=page.querySelector(`section[data-section="${active}"]`),next=page.querySelector(`section[data-section="${id}"]`);const tabs=[...page.querySelectorAll('nav button')];if(id!==active)paneTransition(previous,next,tabs.findIndex(t=>t.dataset.section===id)>tabs.findIndex(t=>t.dataset.section===active)?1:-1);active=id;tabs.forEach(t=>{t.setAttribute('aria-selected',String(t.dataset.section===id));t.tabIndex=t.dataset.section===id?0:-1;});advanced.enterSection(id);}
 const tabs=[...page.querySelectorAll('nav button')];tabs.forEach((b,i)=>{b.id='tab-'+b.dataset.section;b.setAttribute('role','tab');b.setAttribute('aria-controls','advanced-'+b.dataset.section);const pane=$('advanced-'+b.dataset.section);pane.setAttribute('role','tabpanel');pane.setAttribute('aria-labelledby',b.id);b.onclick=()=>{bubblePress(b);section(b.dataset.section);};b.onkeydown=e=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;e.preventDefault();const n=e.key==='Home'?0:e.key==='End'?tabs.length-1:(i+(e.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;tabs[n].focus();bubblePress(tabs[n]);section(tabs[n].dataset.section);};});

 let syncAccess;
 window.addEventListener("room-logout",()=>syncAccess?.());
 async function load(){
  await refresh();await advanced.load();
  $('local-folders').replaceChildren();
  const locations=await window.ambient.folders();
  for(const [kind,label] of Object.entries({files:'文件保存位置',cache:'缓存曲库',sounds:'白噪声',images:'壁纸文件'})){
   const card=document.createElement('div');card.className='settings-card storage-card';
   card.innerHTML=`<div class="card-heading"><span class="card-symbol">${mark('storage')}</span><div><h4>${label}</h4></div></div><output class="path-display"></output><button class="glass">选择新的空目录…</button>`;
   const output=card.querySelector('output'),button=card.querySelector('button');
   output.textContent=locations[kind]||'跟随系统默认设置';
   button.disabled=!window.roomHost;
   button.onclick=async()=>{button.disabled=true;try{const selected=await window.ambient.pick(kind);if(selected){output.textContent=selected;await refresh()}}catch(e){$('storage-message').textContent=e.message}finally{button.disabled=false}};
   if(kind==='cache'&&window.roomHost){
    const tile=document.createElement('label');tile.className='number-tile';
    tile.innerHTML='<span>缓存上限</span><div><input id="cfg-cacheLimit" type="number" min="1" max="256" step="1" required aria-label="缓存上限"><small>首</small></div>';
    const input=tile.querySelector('input');
    input.value=advanced.session.value.settings.cacheLimit;
    input.oninput=()=>{advanced.session.value.settings.cacheLimit=input.valueAsNumber;advanced.notify()};
    const grid=document.createElement('div');grid.className='generation-grid';grid.append(tile);
    const group=document.createElement('div');group.className='switch-choices';
    for(const style of getState().styles){
     const label=document.createElement('label');label.className='switch-label';
     const check=document.createElement('input');check.type='checkbox';check.value=style.id;check.name='cache-priority';
     check.checked=advanced.session.value.settings.priority.includes(style.id);
     check.onchange=()=>{
      advanced.session.value.settings.priority=[...group.querySelectorAll('input:checked')].map(c=>c.value);
      advanced.notify();
     };
     label.append(check,style.name);group.append(label);
    }
    switches(group);
    const title=document.createElement('h4');title.textContent='优先缓存风格';
    card.append(grid,title,group);
   }
   $('local-folders').append(card);
  }
  const access=document.createElement('div');access.className='settings-card storage-card';
  const accounts=!!window.roomHost;
  access.innerHTML=accounts
   ?'<label class="field-label">账号<input type="text" autocomplete="username"></label><label class="field-label">密码<input type="password" autocomplete="current-password"></label><button class="glass"></button>'
   :'<label class="field-label">听众通行证<input type="password" autocomplete="off"></label><button class="glass"></button>';
  const connect=access.querySelector('button'),secret=access.querySelector('input[type=password]'),user=access.querySelector('input[type=text]');
  if(accounts){
   const {current,official}=await window.roomHost.service();
   const hint=document.createElement('p');hint.className='fine';
   hint.textContent=(current===official?'官方曲库采用免费邀请制，可在房间的登录页激活邀请码。':'请向自建服务管理员索取账号。')+'登录无需另存设置。';
   access.prepend(hint);
   const server=document.createElement('div');server.className='settings-card storage-card';
   server.innerHTML='<label class="field-label">服务地址<input type="url" autocomplete="off" spellcheck="false" maxlength="280"></label><button class="glass">切换服务</button><button class="glass">使用官方服务</button>';
   const input=server.querySelector('input'),[apply,reset]=server.querySelectorAll('button');
   input.value=current;
   const update=()=>{
    const changed=input.value.trim()!==current;
    apply.disabled=!changed;reset.disabled=input.value.trim()===official;
    if(changed){user.value='';secret.value=''}
    user.disabled=secret.disabled=connect.disabled=changed;
   };
   input.oninput=update;
   apply.onclick=async()=>{
    const result=await window.roomHost.chooseService(input.value.trim());
    $('storage-message').textContent=result.error||'';
   };
   reset.onclick=()=>{input.value=official;update();if(!apply.disabled)apply.click()};
   update();$('local-folders').append(server);
  }
  function sync(){
   const active=window.ambient.loggedIn();
   for(const el of access.querySelectorAll('label'))el.hidden=active;
   if(accounts)access.querySelector('p').hidden=active;
   connect.textContent=active?'退出':accounts?'登录':'使用通行证';
  }
  syncAccess=sync;
  connect.onclick=async()=>{
   const value=secret.value;secret.value='';connect.disabled=true;$('storage-message').textContent='';
   try{
    if(window.ambient.loggedIn())await window.ambient.login('');
    else if(accounts)await window.ambient.login(user.value,value);
    else await window.ambient.login(value);
   }catch(e){$('storage-message').textContent=e.message}
   finally{connect.disabled=false;sync()}
  };
  if(user)user.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();secret.focus()}};
  secret.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();connect.click()}};
  sync();
  $('local-folders').append(access);
  section(active);
 }
 function lock(value){locked=value;$('advanced-content').inert=value;page.querySelector('nav').inert=value;guard.querySelectorAll('button').forEach(b=>b.disabled=value);dirtyChanged();}
 async function save(){if(discarding)return false;if(saving)return saving;saving=(async()=>{lock(true);$('draft-message').textContent='正在保存设置…';try{await advanced.save(message=>$('draft-message').textContent=message);$('draft-message').textContent='已保存。';return true;}catch(e){$('draft-message').textContent=$('draft-dialog-error').textContent=e.message;return false;}finally{saving=null;lock(false);}})();dirtyChanged();return saving;}
 async function discard(){if(discarding)return discarding;if(saving)return false;discarding=(async()=>{lock(true);try{await advanced.discard();$('draft-message').textContent='已恢复到上次保存的设置。';return true;}catch(e){$('draft-message').textContent=$('draft-dialog-error').textContent=e.message;return false;}finally{discarding=null;lock(false);}})();return discarding;}
 function finishDecision(value){guard.close();resolveDecision?.(value);decision=null;resolveDecision=null;}
 async function canLeave(){if(discarding&&!await discarding)return false;if(saving&&!await saving)return false;if(!advanced.isDirty())return true;if(decision)return decision;navigation.rebound();decision=new Promise(resolve=>resolveDecision=resolve);$('draft-dialog-error').textContent='';setTimeout(()=>{guard.showModal();$('draft-stay').focus();},reduced()?0:250);return decision;}
 $('draft-stay').onclick=()=>finishDecision(false);guard.addEventListener('cancel',e=>{e.preventDefault();finishDecision(false);});
 $('draft-save').onclick=async()=>{if(await save())finishDecision(true);};$('draft-discard').onclick=async()=>{if(await discard())finishDecision(true);};
 $('advanced-save').onclick=save;$('advanced-discard').onclick=discard;
 const go=id=>navigation.go(id).catch(e=>$('draft-message').textContent=e.message);
 $('manage-library').onclick=$('advanced-hint').onclick=()=>go('advanced');$('management-close').onclick=$('advanced-return-hint').onclick=()=>go('settings');
 navigation.register('advanced',{enter:async()=>{if(!advanced.isDirty())await load();},leave:async()=>{const yes=await canLeave();return yes;}});
 window.ambient.onCloseRequest(async()=>{if(await canLeave())window.ambient.window('close-saved');});
 return {get busy(){return busy;},async recover(){}};
}
