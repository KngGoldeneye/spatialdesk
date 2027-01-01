import { h } from '../dom.ts'
import { doc } from '../net.ts'
import type { Panel, PanelContext } from '../windows.ts'

/** A countdown everyone shares. While it runs the room stores when it ends; while paused, how much is left. */
export function timerPanel({ id, win, room }: PanelContext): Panel {
  const num = (k: string) => { const v = win.get(k); return typeof v === 'number' && Number.isFinite(v) ? v : 0 }
  const left = () => (num('ends') ? Math.max(0, num('ends') - Date.now()) : num('left'))
  const set = (ends: number, rest: number) => doc.transact(() => { win.set('ends', ends); win.set('left', rest) })
  const add = (min: number) => { const ms = Math.min(left() + min * 60_000, 99 * 60_000 + 59_000); set(num('ends') && left() ? Date.now() + ms : 0, ms) }
  const face = h('output', { class: 'digits', 'aria-live': 'off' })
  const go = h('button', { type: 'button', class: 'primary', onclick: () => { const ms = left(); if (num('ends') && ms) set(0, ms); else if (ms) set(Date.now() + ms, 0) } })
  const body = h('div', { class: 'clock' }, face,
    h('div', { class: 'row' }, ...[1, 5, 25].map((m) => h('button', { type: 'button', onclick: () => add(m) }, `+${m} min`))),
    h('div', { class: 'row' }, go, h('button', { type: 'button', onclick: () => set(0, 0) }, 'Reset')))
  let before = left()
  const tick = () => {
    const ms = left(), s = Math.ceil(ms / 1000), over = !!num('ends') && !ms
    face.textContent = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
    go.textContent = num('ends') && ms ? 'Pause' : 'Start'
    go.disabled = !ms
    body.classList.toggle('over', over)
    // Ring only if we were here when it ran out, not on finding an old one.
    if (over && before > 0 && before < 5000) room.ring(id)
    before = ms
  }
  const timer = setInterval(tick, 200)
  win.observe(tick)
  tick()
  return { body, dispose: () => { clearInterval(timer); win.unobserve(tick) } }
}
