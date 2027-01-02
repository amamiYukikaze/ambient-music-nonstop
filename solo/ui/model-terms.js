// The native, cancel-by-default confirmation is the only writer of a receipt.
let pending
export async function modelTerms(review=false){
 const terms=await window.ambient.aceTerms()
 if(terms.accepted&&!review)return true
 if(pending)return pending
 pending=new Promise(resolve=>{
  const d=document.createElement('dialog')
  d.className='ace-terms'
  d.setAttribute('aria-labelledby','terms-heading')
  d.innerHTML='<h2 id="terms-heading">模型使用许可</h2><p><button class="ace-link">ACE Music</button> v1 Flash · 社区许可及附录 A 可接受使用政策</p><p>下载或使用已有 GGUF 权重前，请阅读并自行决定是否接受。暂不接受时，生成与自动补库暂停，已有音乐仍可播放。</p><div class="inline-actions"><button class="glass" data-section="license">协议全文</button><button class="glass" data-section="aup">定位附录 A</button></div><pre tabindex="0"></pre><div class="inline-actions"><button class="glass" data-cancel autofocus>暂不接受</button><button class="glass" data-confirm>阅读完毕，继续确认</button></div>'
  const pre=d.querySelector('pre'),confirm=d.querySelector('[data-confirm]'),cancel=d.querySelector('[data-cancel]')
  pre.textContent=terms.text
  d.querySelector('.ace-link').onclick=()=>window.ambient.aceMusic()
  d.querySelector('[data-section=license]').onclick=()=>pre.scrollTop=0
  d.querySelector('[data-section=aup]').onclick=()=>{
   const index=terms.text.lastIndexOf('Exhibit A: Acceptable Use Policy')
   if(index>=0){const range=document.createRange();range.setStart(pre.firstChild,index);range.setEnd(pre.firstChild,index+1);pre.scrollTop+=range.getBoundingClientRect().top-pre.getBoundingClientRect().top-8}
  }
  cancel.onclick=()=>d.close()
  if(terms.accepted){confirm.remove();cancel.textContent='已接受 · 关闭'}
  confirm.onclick=async()=>{
   confirm.disabled=true
   try{if(await window.ambient.confirmAce())d.close('accepted')}
   catch{confirm.textContent='未能保存，请重试'}
   finally{confirm.disabled=false}
  }
  d.onclose=()=>{pending=null;d.remove();resolve(terms.accepted||d.returnValue==='accepted')}
  document.body.append(d);d.showModal()
 })
 return pending
}
