import { STATIONS } from '../../shared/windows.ts'
import { doc } from '../net.ts'
import { h } from '../dom.ts'
import { beatOf } from '../radio.ts'
import type { Panel, PanelContext } from '../windows.ts'

export function radioPanel({ win }: PanelContext): Panel {
  const station = () => { const n = Number(win.get('station')); return Number.isInteger(n) && n >= 0 ? n % STATIONS.length : 0 }
  const bars = Array.from({ length: 22 }, () => h('i'))
  const name = h('output', { class: 'station' }), go = h('button', { type: 'button', class: 'primary', onclick: () => win.set('on', win.get('on') !== true) })
  const keys = STATIONS.map((s, i) => h('button', { type: 'button', onclick: () => doc.transact(() => { win.set('station', i); win.set('on', true) }) }, s))
  const draw = () => {
    const on = win.get('on') === true
    name.textContent = on ? STATIONS[station()] : 'Off'
    go.textContent = on ? 'Turn off' : 'Turn on'
    keys.forEach((k, i) => k.setAttribute('aria-pressed', String(on && i === station())))
  }
  const tick = setInterval(() => {
    const on = win.get('on') === true, b = beatOf(station())
    bars.forEach((el, i) => { const k = on ? 0.16 + 0.84 * Math.abs(Math.sin(b * Math.PI + i * 0.9) * Math.sin(i * 1.7 + b * 0.8)) : 0.05; el.style.transform = `scaleY(${k.toFixed(2)})` })
  }, 90)
  win.observe(draw); draw()
  return { body: h('div', { class: 'tuner' }, h('div', { class: 'dial' }, name, h('div', { class: 'bars', 'aria-hidden': 'true' }, ...bars)), h('div', { class: 'keys' }, ...keys), go), dispose: () => { clearInterval(tick); win.unobserve(draw) } }
}
