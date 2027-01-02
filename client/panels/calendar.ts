import * as Y from 'yjs'
import { DAY_RE } from '../../shared/windows.ts'
import { h, icon } from '../dom.ts'
import type { Panel, PanelContext } from '../windows.ts'

const key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const lang = navigator.language
const first = (() => { try { const l = new Intl.Locale(lang) as any; return ((l.getWeekInfo?.() ?? l.weekInfo)?.firstDay ?? 1) % 7 } catch { return 1 } })()

/** A month at a time. Everyone shares the events; each person turns their own pages. */
export function calendarPanel({ win }: PanelContext): Panel {
  const events: Y.Map<Y.Map<any>> = win.get('events')
  let today = key(new Date()), chosen = today
  let page = new Date(new Date().getFullYear(), new Date().getMonth(), 1)
  const name = h('h3'), grid = h('div', { class: 'days' }), list = h('ul'), heading = h('b')
  const on = (day: string) => [...events].filter(([, e]) => e instanceof Y.Map && e.get('day') === day && DAY_RE.test(day))
  const draw = () => {
    name.textContent = page.toLocaleDateString(lang, { month: 'long', year: 'numeric' })
    const start = new Date(page); start.setDate(1 - ((page.getDay() - first + 7) % 7))
    const cells: HTMLElement[] = []
    for (let i = 0; i < 7; i++) { const d = new Date(start); d.setDate(d.getDate() + i); cells.push(h('span', { class: 'weekday' }, d.toLocaleDateString(lang, { weekday: 'short' }))) }
    for (let i = 0; i < 42; i++) {
      const d = new Date(start); d.setDate(d.getDate() + i)
      const k = key(d), has = on(k)
      cells.push(h('button', { type: 'button', class: [d.getMonth() !== page.getMonth() && 'other', k === today && 'today'].filter(Boolean).join(' '), 'aria-pressed': String(k === chosen), 'data-day': k,
        'aria-label': `${d.toLocaleDateString(lang, { day: 'numeric', month: 'long' })}${has.length ? `, ${has.length} planned` : ''}`, onclick: () => { chosen = k; draw() } },
        h('b', {}, String(d.getDate())), ...has.slice(0, 2).map(([, e]) => h('i', {}, String(e.get('text')))), has.length > 2 && h('i', { class: 'rest' }, `${has.length - 2} more`)))
    }
    grid.replaceChildren(...cells)
    const [y, m, d] = chosen.split('-').map(Number)
    heading.textContent = new Date(y, m - 1, d).toLocaleDateString(lang, { weekday: 'long', day: 'numeric', month: 'long' })
    list.replaceChildren(...on(chosen).map(([id, e]) => h('li', {}, h('span', {}, String(e.get('text'))), h('button', { type: 'button', class: 'icon', 'aria-label': `Remove ${e.get('text')}`, onclick: () => events.delete(id) }, icon('close')))))
  }
  const turn = (n: number) => { page = new Date(page.getFullYear(), page.getMonth() + n, 1); draw() }
  const field = h('input', { type: 'text', placeholder: 'Plan something for this day', 'aria-label': 'New event', maxlength: '120' })
  const form = h('form', { onsubmit: (e: Event) => {
    e.preventDefault()
    const text = field.value.trim()
    if (!text || events.size >= 500) return
    events.set(crypto.randomUUID().slice(0, 8), new Y.Map<any>([['day', chosen], ['text', text]]))
    field.value = ''
  } }, field, h('button', { type: 'submit', class: 'primary' }, 'Add'))
  const midnight = setInterval(() => { const now = key(new Date()); if (now !== today) { today = now; draw() } }, 30_000)
  events.observeDeep(draw); draw()
  return {
    body: h('div', { class: 'sheet' }, h('div', { class: 'month' }, h('button', { type: 'button', 'aria-label': 'Month before', onclick: () => turn(-1) }, '‹'), name, h('button', { type: 'button', 'aria-label': 'Month after', onclick: () => turn(1) }, '›')), grid, h('div', { class: 'plans' }, heading, list), form),
    tools: [h('button', { type: 'button', onclick: () => { chosen = today; const d = new Date(); page = new Date(d.getFullYear(), d.getMonth(), 1); draw() } }, 'Today')],
    focus: () => field.focus(), dispose: () => { clearInterval(midnight); events.unobserveDeep(draw) },
  }
}
