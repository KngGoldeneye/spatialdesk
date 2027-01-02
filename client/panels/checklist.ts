import * as Y from 'yjs'
import { h, icon } from '../dom.ts'
import { titleField } from './common.ts'
import type { Panel, PanelContext } from '../windows.ts'

export function checklistPanel({ win }: PanelContext): Panel {
  const items: Y.Array<Y.Map<any>> = win.get('items')
  const list = h('ul', { class: 'checks' }), done = h('progress', { max: 1, 'aria-label': 'Done so far' }), count = h('span', { class: 'count' })
  const field = h('input', { type: 'text', placeholder: 'Add something to do', 'aria-label': 'New item', maxlength: '200' })
  const draw = () => {
    const all = items.toArray().filter((i) => i instanceof Y.Map), ticked = all.filter((i) => i.get('done') === true).length
    list.replaceChildren(...all.map((it) => h('li', { class: it.get('done') === true ? 'done' : '' },
      h('label', {}, h('input', { type: 'checkbox', checked: it.get('done') === true, onchange: () => it.set('done', it.get('done') !== true) }), h('span', {}, String(it.get('text') ?? ''))),
      h('button', { type: 'button', class: 'icon', 'aria-label': `Remove ${it.get('text')}`, onclick: () => { const at = items.toArray().indexOf(it); if (at >= 0) items.delete(at) } }, icon('close')))))
    if (!all.length) list.append(h('li', { class: 'empty' }, 'Nothing to do yet. Add something below.'))
    done.value = all.length ? ticked / all.length : 0
    count.textContent = all.length ? `${ticked} of ${all.length}` : ''
  }
  const form = h('form', { onsubmit: (e: Event) => {
    e.preventDefault()
    const text = field.value.trim()
    if (!text || items.length >= 200) return
    items.push([new Y.Map<any>([['text', text], ['done', false]])])
    field.value = ''; list.scrollTop = list.scrollHeight
  } }, field, h('button', { type: 'submit', class: 'primary' }, 'Add'))
  items.observeDeep(draw); draw()
  const t = titleField(win, 'List name')
  return { body: h('div', { class: 'sheet' }, h('div', { class: 'progress' }, done, count), list, form), title: t.el, focus: () => field.focus(), dispose: () => { items.unobserveDeep(draw); t.off() } }
}
