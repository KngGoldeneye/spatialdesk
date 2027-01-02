import * as Y from 'yjs'
import { h } from '../dom.ts'
import type { Panel, PanelContext } from '../windows.ts'
import { titleField } from './common.ts'

/** The deck is shared. Which card you are on, and which side, is your own business. */
export function flashcardsPanel({ win }: PanelContext): Panel {
  const cards: Y.Array<Y.Map<any>> = win.get('cards')
  let order: Y.Map<any>[] = [], at = 0, flipped = false
  const side = h('small'), words = h('span'), card = h('button', { type: 'button', class: 'flash', onclick: () => { if (order.length) { flipped = !flipped; draw() } } }, side, words)
  const where = h('span', { class: 'count' })
  const step = (n: number) => { if (order.length) { at = (at + n + order.length) % order.length; flipped = false; draw() } }
  const back = h('button', { type: 'button', onclick: () => step(-1) }, 'Back'), next = h('button', { type: 'button', onclick: () => step(1) }, 'Next')
  const shuffle = h('button', { type: 'button', onclick: () => { for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [order[i], order[j]] = [order[j], order[i]] } at = 0; flipped = false; draw() } }, 'Shuffle')
  const remove = h('button', { type: 'button', onclick: () => { const i = cards.toArray().indexOf(order[at]); if (i >= 0) cards.delete(i) } }, 'Remove card')
  const draw = () => {
    const c = order[at]
    side.textContent = c ? (flipped ? 'Answer' : 'Question') : ''
    words.textContent = c ? String(c.get(flipped ? 'back' : 'front') ?? '') : 'No cards yet. Write both sides below.'
    card.classList.toggle('flipped', flipped && !!c); card.disabled = !c
    where.textContent = c ? `${at + 1} of ${order.length}` : ''
    for (const b of [back, next, shuffle]) b.disabled = order.length < 2
    remove.hidden = !c
  }
  const sync = () => {
    const all = cards.toArray().filter((c) => c instanceof Y.Map), was = order[at]
    order = [...order.filter((c) => all.includes(c)), ...all.filter((c) => !order.includes(c))]
    const i = order.indexOf(was)
    if (i >= 0) at = i; else { at = Math.min(at, Math.max(0, order.length - 1)); flipped = false }
    draw()
  }
  const front = h('input', { type: 'text', placeholder: 'Question', 'aria-label': 'Question', maxlength: '200' }), answer = h('input', { type: 'text', placeholder: 'Answer', 'aria-label': 'Answer', maxlength: '200' })
  const form = h('form', { onsubmit: (e: Event) => {
    e.preventDefault()
    const [f, b] = [front.value.trim(), answer.value.trim()]
    if (!f) return front.focus()
    if (!b) return answer.focus()
    if (cards.length >= 300) return
    cards.push([new Y.Map<any>([['front', f], ['back', b]])])
    front.value = answer.value = ''; front.focus()
  } }, front, answer, h('button', { type: 'submit', class: 'primary' }, 'Add'))
  cards.observeDeep(sync); sync()
  const t = titleField(win, 'Deck name')
  return { body: h('div', { class: 'sheet' }, card, h('div', { class: 'deal' }, back, where, next, shuffle), form), title: t.el, tools: [remove], focus: () => (order.length ? card : front).focus(), dispose: () => { cards.unobserveDeep(sync); t.off() } }
}
