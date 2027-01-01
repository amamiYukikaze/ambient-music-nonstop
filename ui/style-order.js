// Keep the original popover's orbit positions, spring and selection handlers.
// Only the order of the buttons in those slots is a room preference.
const key = 'roostone.style-order.v1'
let order = []
try {
 const saved = JSON.parse(localStorage.getItem(key))
 if (Array.isArray(saved)) order = [...new Set(saved.filter(id => typeof id === 'string'))]
} catch {}

function sorted(items, id) {
 const ranks = new Map(order.map((value, i) => [value, i]))
 return [...items].sort((a, b) => (ranks.get(id(a)) ?? order.length) - (ranks.get(id(b)) ?? order.length))
}

export function orderStyles(styles = []) {
 return sorted(styles, style => style.id)
}

function move(items, from, to) {
 const next = [...items]
 next.splice(to, 0, next.splice(from, 1)[0])
 return next
}

let applyFromWidget
export function applyOrder(ids,styles){
 const valid=styles.map(s=>s.id)
 if(!Array.isArray(ids)||ids.length!==valid.length||new Set(ids).size!==ids.length||!ids.every(id=>valid.includes(id)))return
 order=ids.concat(order.filter(id=>!ids.includes(id)))
 try{localStorage.setItem(key,JSON.stringify(order))}catch{}
 applyFromWidget?.()
}
export function bind(panel,send) {
 let slots = send?[...panel.children]:[...panel.querySelectorAll(':scope > .bubble-orbit')]
 const id = button => send?button.dataset.id:button.dataset.value
 let buttons = send?[...slots]:sorted(slots.map(slot => slot.querySelector('.style-bubble')), id)
 const caption = panel.querySelector('.bubble-caption')
 if(caption)caption.textContent += ' · 拖动排序'
 const motion = () => !document.body.classList.contains('reduced') && !matchMedia('(prefers-reduced-motion: reduce)').matches
 let drag, suppress = false

 function place(next, focus, save = true) {
  buttons = next
  if(send){
   if(save)send(buttons.map(id))
   return
  }
  slots.forEach((slot, i) => {
   if (slot.firstElementChild !== buttons[i]) slot.replaceChildren(buttons[i])
  })
  focus?.focus({preventScroll: true})
  if (!save) return
  const current = buttons.map(id)
  order = current.concat(order.filter(value => !current.includes(value)))
  try { localStorage.setItem(key, JSON.stringify(order)) } catch {}
 }
 if(!send)applyFromWidget=()=>place(sorted(buttons,id),null,false)
 place(buttons, null, false)
 for (const b of buttons) {
  b.style.touchAction = 'none'
  b.style.userSelect = 'none'
  if (!send&&!b.disabled) b.title = [b.title, '拖动排序 · Alt + 方向键调整位置'].filter(Boolean).join(' · ')
 }
 const center = slot => [slot.offsetLeft + slot.offsetWidth / 2, slot.offsetTop + slot.offsetHeight / 2]
 function preview() {
  const {from, to, dx, dy, points} = drag
  move(slots, from, to).forEach((slot, dest) => {
   const i = slots.indexOf(slot)
   const x = i === from ? dx : points[dest][0] - points[i][0]
   const y = i === from ? dy : points[dest][1] - points[i][1]
   slot.style.translate = `${x}px ${y}px`
  })
 }
 function finish(commit) {
  if (!drag) return
  const {from, to, button, active, pointerId} = drag
  drag = null
  if (button.hasPointerCapture(pointerId)) button.releasePointerCapture(pointerId)
  if (!active) return
  suppress = true
  button.style.cursor = button.style.scale = ''
  slots[from].style.zIndex = ''
  const before = buttons.map(b => b.getBoundingClientRect())
  slots.forEach(slot => { slot.style.transition = slot.style.translate = '' })
  const previous = buttons
  if (commit && from !== to) place(move(buttons, from, to), button)
  if (!send && motion() && panel.matches(':popover-open')) {
   const after = previous.map(b => b.getBoundingClientRect())
   previous.forEach((b, i) => {
    const x = before[i].left - after[i].left, y = before[i].top - after[i].top
    if (Math.hypot(x, y) > 1) b.animate([{translate: `${x}px ${y}px`}, {translate: '0 0'}],
     {duration: 420, easing: 'cubic-bezier(.16,1.1,.27,1)'})
   })
  }
 }
 panel.addEventListener('pointerdown', e => {
  if (!e.isPrimary || e.button !== 0 || drag) return
  suppress = false
  const button = e.target.closest('.style-bubble')
  if (!button || button.disabled) return
  if(send)buttons=slots=[...panel.children]
  const from = buttons.indexOf(button)
  button.setPointerCapture(e.pointerId)
  drag = {button, from, to: from, pointerId: e.pointerId, x: e.clientX, y: e.clientY, points: slots.map(center)}
 })
 panel.addEventListener('pointermove', e => {
  if (!drag || e.pointerId !== drag.pointerId) return
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y
  if (!drag.active) {
   if (Math.hypot(dx, dy) < 7) return
   drag.active = true
   drag.button.style.cursor = 'grabbing'
   drag.button.style.scale = '1.08'
   slots[drag.from].style.zIndex = '3'
   slots.forEach((slot, i) => {
    slot.style.transition = i === drag.from || !motion() ? 'none' : 'translate 310ms cubic-bezier(.2,.88,.25,1)'
   })
  }
  drag.dx = dx
  drag.dy = dy
  const [x, y] = drag.points[drag.from]
  const distances = drag.points.map(([a, b]) => Math.hypot(x + dx - a, y + dy - b))
  const closest = distances.indexOf(Math.min(...distances))
  if (distances[closest] + 6 < distances[drag.to]) drag.to = closest
  preview()
 })
 for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  panel.addEventListener(type, e => {
   if (e.pointerId === drag?.pointerId) finish(type === 'pointerup')
  })
 }
 panel.addEventListener('click', e => {
  if (suppress && e.detail !== 0) {
   e.preventDefault()
   e.stopImmediatePropagation()
  }
 }, true)
 panel.addEventListener('beforetoggle', () => finish(false))
 // Native listbox navigation originally indexes the immutable styles array.
 panel.addEventListener('keydown', e => {
  if (drag && e.key === 'Escape') {
   e.preventDefault()
   e.stopImmediatePropagation()
   finish(false)
   return
  }
  if(send)buttons=slots=[...panel.children]
  const step = {ArrowRight: 1, ArrowLeft: -1, ArrowDown: send?panel.style.getPropertyValue('--cols')*1:5, ArrowUp: send?-panel.style.getPropertyValue('--cols'): -5}[e.key]
  if (!step && !['Home', 'End'].includes(e.key)) return
  e.preventDefault()
  e.stopImmediatePropagation()
  if (drag) return
  const from = buttons.indexOf(document.activeElement), n = buttons.length
  let to = e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : (from + step + n) % n
  if (e.altKey && from >= 0) return place(move(buttons, from, to), buttons[from])
  for (let i = 0; i < n; i++) {
   if (!buttons[to].disabled) return buttons[to].focus({preventScroll: true})
   to = (to + (e.key === 'End' || step < 0 ? -1 : 1) + n) % n
  }
 }, true)
}

let installed = false
export function installStyleOrder() {
 if (installed) return
 installed = true
 // Both editions rebuild the popover when the available model list changes.
 let current
 function attach() {
  const panel = document.getElementById('style-bubbles')
  if (panel && panel !== current) {
   current = panel
   bind(panel)
  }
 }
 attach()
 new MutationObserver(attach).observe(document.body, {childList: true})
}
