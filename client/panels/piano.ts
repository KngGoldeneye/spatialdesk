import type * as Y from 'yjs'
import { h } from '../dom.ts'
import type { Panel, PanelContext } from '../windows.ts'

const LOW = 60, COUNT = 24, BLACK = [1, 3, 6, 8, 10], NAMES = ['C', 'C sharp', 'D', 'D sharp', 'E', 'F', 'F sharp', 'G', 'G sharp', 'A', 'A sharp', 'B']
/** The middle row of the keyboard plays the white keys, and the row above it the black ones. */
const KEYS = ['KeyA', 'KeyW', 'KeyS', 'KeyE', 'KeyD', 'KeyF', 'KeyT', 'KeyG', 'KeyY', 'KeyH', 'KeyU', 'KeyJ', 'KeyK', 'KeyO', 'KeyL', 'KeyP', 'Semicolon']
const MAX_NOTES = 800

/** Everyone near it hears what anyone plays. */
export function pianoPanel({ id, win, room }: PanelContext): Panel {
  const notes: Y.Map<number> = win.get('notes')
  const keys = new Map<number, HTMLElement>()
  let taping: { from: number; tune: [number, number][] } | null = null, pending: number[] = []
  const sound = (n: number) => {
    const p = room.items.get(id)?.group.position
    if (p) room.sound?.piano(p.x, p.y, p.z, n)
    const k = keys.get(n)
    if (k) { k.classList.remove('down'); void k.offsetWidth; k.classList.add('down') }
  }
  const press = (n: number) => {
    notes.set(String(n), ((Number(notes.get(String(n))) || 0) + 1) % 1e6)
    if (taping && taping.tune.length < MAX_NOTES) { taping.from ||= performance.now(); taping.tune.push([n, Math.round(performance.now() - taping.from)]) }
  }
  const heard = (e: Y.YMapEvent<number>) => { for (const k of e.keysChanged) { const n = Number(k); if (Number.isInteger(n) && keys.has(n)) sound(n) } }
  const tune = (): [number, number][] => { const t = win.get('tune'); return Array.isArray(t) ? t.slice(0, MAX_NOTES).filter((x) => Array.isArray(x) && keys.has(x[0]) && Number.isFinite(x[1]) && x[1] >= 0 && x[1] < 600_000) : [] }

  const bed = h('div', { class: 'keybed', tabIndex: 0, role: 'group', 'aria-label': 'Piano keys' })
  let whites = 0
  for (let i = 0; i < COUNT; i++) {
    const n = LOW + i, black = BLACK.includes(i % 12)
    const k = h('button', { type: 'button', tabIndex: -1, class: black ? 'black' : 'white', 'aria-label': NAMES[i % 12] + (i < 12 ? '' : ', high'), style: black ? `left:${(whites / 14) * 100}%` : undefined }, black ? null : h('span', {}, NAMES[i % 12]))
    k.addEventListener('pointerdown', (e) => { if (e.button) return; k.releasePointerCapture?.(e.pointerId); press(n) })
    k.addEventListener('pointerenter', (e) => { if (e.buttons & 1) press(n) }) // slide along the keys
    k.addEventListener('click', (e) => { if (!e.detail) press(n) }) // a screen reader, or Enter
    if (!black) whites++
    keys.set(n, k); bed.append(k)
  }
  bed.addEventListener('keydown', (e) => {
    const i = KEYS.indexOf(e.code)
    if (i < 0 || e.ctrlKey || e.metaKey || e.altKey) return
    e.preventDefault(); e.stopPropagation() // or W, A, S and D would walk you away
    if (!e.repeat) press(LOW + i)
  })
  const record = h('button', { type: 'button', onclick: () => {
    if (taping) { if (taping.tune.length) win.set('tune', taping.tune); taping = null } else { hush(); taping = { from: 0, tune: [] }; bed.focus() }
    draw()
  } })
  const play = h('button', { type: 'button', onclick: () => win.set('plays', ((Number(win.get('plays')) || 0) + 1) % 1e6) }, 'Play it back')
  const hush = () => { pending.forEach(clearTimeout); pending = [] }
  const draw = () => { record.textContent = taping ? 'Stop' : 'Record'; record.classList.toggle('taping', !!taping); play.hidden = !!taping || !tune().length }
  const changed = (e: Y.YMapEvent<any>) => {
    if (e.keysChanged.has('plays')) { hush(); pending = tune().map(([n, at]) => window.setTimeout(() => sound(n), at)) }
    draw()
  }
  notes.observe(heard); win.observe(changed); draw()
  return { body: h('div', { class: 'piano-case' }, bed, h('p', {}, 'Click the keys, or play with A to ; on your keyboard.')), tools: [play, record], focus: () => bed.focus(), dispose: () => { hush(); notes.unobserve(heard); win.unobserve(changed) } }
}
