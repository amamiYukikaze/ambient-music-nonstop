import {popover} from './motion.js'

// The room and the widget bind the same mixer to their own layer store.
export function soundVolume(button,id,name,symbol,setLayer,returnTo){
 const panel=document.createElement('div')
 panel.className='volume-popover'
 panel.dataset.width='260'
 panel.setAttribute('role','dialog')
 panel.setAttribute('aria-label',name+'音量')
 button.setAttribute('aria-haspopup','dialog')
 const head=document.createElement('div'),label=document.createElement('span')
 head.className='popover-heading'
 label.textContent=symbol+'  '+name
 const output=document.createElement('output')
 head.append(label,output)
 const slider=document.createElement('input')
 slider.type='range'
 slider.min=0
 slider.max=100
 slider.dataset.level=id
 slider.setAttribute('aria-label',name+'音量')
 slider.oninput=()=>{
  output.textContent=slider.value+'%'
  setLayer(id,+slider.value/100)
 }
 const off=document.createElement('button')
 off.type='button'
 off.className='text-button'
 off.textContent='关闭这层声音'
 panel.append(head,slider,off)
 const pop=popover(button,panel)
 button.onclick=()=>{
  pop.toggle()
  if(panel.matches(':popover-open'))slider.focus({preventScroll:true})
 }
 off.onclick=()=>{pop.close();setLayer(id,0);returnTo.focus({preventScroll:true})}
 return {pop,output,slider}
}
