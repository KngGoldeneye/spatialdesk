import * as Y from 'yjs'
import { BOARD_COLUMNS } from '../../shared/windows.ts'
import { h, icon } from '../dom.ts'
import type { Panel, PanelContext } from '../windows.ts'
import { titleField } from './common.ts'

/** Cards in three columns. Drag one across, or use its arrows. */
export function boardPanel({ win }: PanelContext): Panel {
  const cards: Y.Array<Y.Map<any>> = win.get('cards')
  const col = (c: Y.Map<any>) => (BOARD_COLUMNS[c.get('col')] ? (c.get('col') as number) : 0)
  let dragged: Y.Map<any> | null = null
  const columns = BOARD_COLUMNS.map((name, i) => {
    const list = h('ul'), count = h('span', { class: 'count' })
    const el = h('section', { class: 'column', 'aria-label': name }, h('h3', {}, name, count), list)
    el.addEventListener('dragover', (e) => { if (dragged) { e.preventDefault(); el.classList.add('over') } })
    el.addEventListener('dragleave', () => el.classList.remove('over'))
    el.addEventListener('drop', (e) => { e.preventDefault(); el.classList.remove('over'); if (dragged?.doc && col(dragged) !== i) dragged.set('col', i); dragged = null })
    return { el, list, count }
  })
  const draw = () => {
    const all = cards.toArray().filter((c) => c instanceof Y.Map)
    columns.forEach(({ list, count }, i) => {
      const mine = all.filter((c) => col(c) === i)
      count.textContent = mine.length ? String(mine.length) : ''
      list.replaceChildren(...mine.map((c) => {
        const text = String(c.get('text') ?? ''), go = (to: number) => h('button', { type: 'button', class: 'icon', 'aria-label': `Move ${text} to ${BOARD_COLUMNS[to]}`, title: BOARD_COLUMNS[to], onclick: () => c.set('col', to) }, to < i ? '‹' : '›')
        const el = h('li', { draggable: true }, h('span', {}, text), h('div', { class: 'moves' }, i > 0 && go(i - 1), i < 2 && go(i + 1),
          h('button', { type: 'button', class: 'icon', 'aria-label': `Remove ${text}`, onclick: () => { const at = cards.toArray().indexOf(c); if (at >= 0) cards.delete(at) } }, icon('close'))))
        el.addEventListener('dragstart', (e) => { dragged = c; e.dataTransfer?.setData('text/plain', text) })
        el.addEventListener('dragend', () => { dragged = null })
        return el
      }))
    })
  }
  const field = h('input', { type: 'text', placeholder: 'Add a card', 'aria-label': 'New card', maxlength: '160' })
  const form = h('form', { onsubmit: (e: Event) => {
    e.preventDefault()
    const text = field.value.trim()
    if (!text || cards.length >= 120) return
    cards.push([new Y.Map<any>([['text', text], ['col', 0]])])
    field.value = ''
  } }, field, h('button', { type: 'submit', class: 'primary' }, 'Add'))
  cards.observeDeep(draw); draw()
  const t = titleField(win, 'Board name')
  return { body: h('div', { class: 'sheet' }, h('div', { class: 'columns' }, ...columns.map((c) => c.el)), form), title: t.el, focus: () => field.focus(), dispose: () => { cards.unobserveDeep(draw); t.off() } }
}
