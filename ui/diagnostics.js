// The panel only receives a fixed schema from the main process. No form,
// location, music metadata or error text is copied from the document.
const messages={
 ready:['AMN-000','尚未检测。可在登录前检查曲库连接。'],
 connected:['AMN-001','曲库可达。未提交账号或密码，登录和曲目资格仍需单独确认。'],
 dns:['AMN-N01','找不到曲库地址。请检查联网状态和 DNS 设置。'],
 tls:['AMN-N02','无法验证安全连接。请检查系统时间和设备授权，不要关闭证书校验。'],
 proxy:['AMN-N03','无法连接代理。请检查网络和代理设置。'],
 timeout:['AMN-N04','连接超时。请检查网络，稍后再试。'],
 offline:['AMN-N05','网络已断开。请恢复联网，播放器会在需要时重试。'],
 network:['AMN-N06','无法连接曲库。请检查网络与服务是否可用。'],
 service:['AMN-N07','服务暂时不可用。请稍后重试。'],
 access:['AMN-A01','登录未通过。请检查账号和密码，确认账号仍有效。'],
 expired:['AMN-A02','登录已失效。请重新登录，或检查设备授权。'],
 upgrade:['AMN-A03','此版本需要更新。请退出后安装新版本，保留本机配置。'],
 empty:['AMN-P01','这个风格暂时没有可播曲目。保持播放，补充后会自动继续。'],
 retry:['AMN-P02','正在等待重试。请稍候，无需连续点击播放。'],
 disk:['AMN-D01','请检查磁盘剩余空间和写入权限。空间不足时会优先按需播放。'],
 cache:['AMN-D02','无法读取本地缓存。请检查原存储目录是否已连接并可读写。'],
 crash:['AMN-R01','上次未正常退出。已保留设置，本次请手动开始播放。'],
 internal:['AMN-R02','初始化未完成。请确认本地目录可用，再退出并重新打开栖声。']
}
const invoke=async action=>{try{return await window.roomHost?.diagnostics?.(action)}catch{return null}}
export function describe(category){
 const [code,hint]=Object.hasOwn(messages,category)?messages[category]:messages.internal
 return code+' · '+hint
}
let panel,home,waiting='',lastVoice
export function waitMessage(){
 return ({empty:'AMN-P01 · 暂无可播曲目',offline:'AMN-N05 · 等待联网',retry:'AMN-P02 · 等待重试',cache:'AMN-D02 · 请检查缓存'})[waiting]
}
export function report(category){
 if(!Object.hasOwn(messages,category))return
 void invoke(category)
 if(['empty','offline','retry','cache'].includes(category))waiting=category
}
export function started(audio){
 if(audio.current&&audio.playing&&audio.current!==lastVoice){lastVoice=audio.current;waiting=''}
 if(!audio.current)lastVoice=null
 if(!audio.playing)waiting=''
}
export function helpButton(className='glass'){
 const button=document.createElement('button')
 button.type='button';button.className=className;button.textContent='帮助与诊断'
 button.onclick=()=>showHelp()
 return button
}
export function showHelp(){
 if(!panel){
  panel=document.createElement('dialog')
  panel.className='draft-dialog';panel.id='room-diagnostics';panel.setAttribute('aria-labelledby','diagnostics-title')
  panel.innerHTML='<p class="eyebrow">AMBIENT MUSIC NONSTOP</p><h2 id="diagnostics-title">帮助与诊断</h2><p role="status"></p><p class="fine" data-meta style="overflow-wrap:anywhere"></p><p>检查连接不会提交账号或密码。复制仅含最近一项，导出最多包含本次运行的 20 条诊断，不会自动上传。</p><div class="draft-dialog-actions"><button class="glass primary-action" data-action="check">检查连接</button><button class="glass" data-action="copy">复制诊断</button><button class="glass" data-action="export">导出到本机</button><button class="glass" data-action="close" autofocus>关闭</button></div><p role="status" data-result></p>'
  document.body.append(panel)
  panel.onclick=async e=>{
   const action=e.target.closest('button')?.dataset.action
   if(!action)return
   if(action==='close'){panel.close();return}
   const result=panel.querySelector('[data-result]')
   const controls=panel.querySelectorAll('button:not([data-action=close])')
   controls.forEach(b=>b.disabled=true)
   try{
    result.textContent=action==='check'?'正在检查…':''
    const r=await invoke(action)
    if(action==='check'&&r&&!r.busy){display(r);result.textContent=''}
    else result.textContent=r?.busy?'请稍等几秒再检查。':r?.cancelled?'已取消导出。':r?.ok?
     action==='copy'?'已复制脱敏诊断。':'已导出脱敏诊断。':
     action==='export'?'请在可写的本地目录选择新的 JSON 文件名。':'操作未完成，请稍后再试。'
   }finally{controls.forEach(b=>b.disabled=false)}
  }
 }
 panel.querySelector('[data-result]').textContent=''
 if(!panel.open)panel.showModal()
 invoke('status').then(s=>display(s?.last))
}
function display(row){
 panel.querySelector('[role=status]').textContent=describe(row?.category)
 panel.querySelector('[data-meta]').textContent=row?[row.version,row.platform,new Date(row.time).toLocaleString(),
  row.status&&('HTTP '+row.status),row.latency_ms!==undefined&&(row.latency_ms+' ms'),row.request_id].filter(Boolean).join(' · '):''
}
export async function installHelp(){
 const s=await invoke('status')
 if(!window.roomHost?.diagnostics)return {}
 home=helpButton('glass icon floating');home.id='help-before-login'
 home.setAttribute('aria-label','帮助与诊断');home.title='帮助与诊断';home.textContent='?'
 document.querySelector('.home-header .top-actions')?.prepend(home)
 const toggle=()=>{home.hidden=!!window.ambient?.loggedIn();home.style.display=home.hidden?'none':''}
 toggle()
 window.addEventListener('room-login',toggle)
 window.addEventListener('room-logout',toggle)
 document.getElementById('advanced-hint')?.before(helpButton('page-hint'))
 window.addEventListener('room-diagnostic',e=>report(e.detail))
 window.addEventListener('room-expired',()=>report('expired'))
 window.addEventListener('room-low-space',()=>report('disk'))
 return s||{}
}
export async function loginMessage(){
 const status=await invoke('status')
 const row=status?.last
 return describe(row&&Date.now()-Date.parse(row.time)<30000&&/^(access|expired|upgrade|retry|service|network|timeout|proxy|tls|dns|offline)$/.test(row.category)?row.category:'access')
}

