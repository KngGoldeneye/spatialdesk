import * as Y from 'yjs'
import { h, icon } from '../dom.ts'
import { doc } from '../net.ts'
import type { Panel, PanelContext } from '../windows.ts'

/** One vote for each browser. Coming back later, you can still change yours. */
const voter = (() => { try { let v = localStorage.getItem('voter'); if (!v) localStorage.setItem('voter', (v = crypto.randomUUID().slice(0, 12))); return v } catch { return crypto.randomUUID().slice(0, 12) } })()

export function pollPanel({ win }: PanelContext): Panel {
  const options: Y.Array<Y.Map<any>> = win.get('options'), votes: Y.Map<string> = win.get('votes')
  const question = h('input', { class: 'question', type: 'text', placeholder: 'Ask everyone something', 'aria-label': 'Question', maxlength: '140' })
  question.addEventListener('change', () => win.set('question', question.value.trim()))
  question.addEventListener('keydown', (e) => { if (e.key === 'Enter') { question.blur(); field.focus() } })
  const list = h('ul', { class: 'choices' }), total = h('p', { class: 'count' })
  const field = h('input', { type: 'text', placeholder: 'Add an answer', 'aria-label': 'New answer', maxlength: '80' })
  const draw = () => {
    if (document.activeElement !== question) question.value = String(win.get('question') ?? '')
    const all = options.toArray().filter((o) => o instanceof Y.Map), ids = new Set(all.map((o) => o.get('id'))), cast = [...votes.values()].filter((v) => ids.has(v)), mine = votes.get(voter)
    const most = Math.max(0, ...all.map((o) => cast.filter((v) => v === o.get('id')).length))
    list.replaceChildren(...all.map((o) => {
      const n = cast.filter((v) => v === o.get('id')).length, me = mine === o.get('id')
      return h('li', {},
        h('button', { type: 'button', class: 'choice' + (n && n === most ? ' ahead' : ''), 'aria-pressed': String(me), style: `--share:${cast.length ? (n / cast.length) * 100 : 0}%`, onclick: () => (me ? votes.delete(voter) : votes.set(voter, o.get('id'))) }, h('span', {}, String(o.get('text') ?? '')), h('b', {}, String(n))),
        h('button', { type: 'button', class: 'icon', 'aria-label': `Remove ${o.get('text')}`, onclick: () => { const at = options.toArray().indexOf(o); if (at >= 0) options.delete(at) } }, icon('close')))
    }))
    total.textContent = all.length < 2 ? 'Add at least two answers.' : cast.length === 1 ? '1 vote' : `${cast.length} votes`
  }
  const form = h('form', { onsubmit: (e: Event) => {
    e.preventDefault()
    const text = field.value.trim()
    if (!text || options.length >= 8) return
    options.push([new Y.Map<any>([['id', crypto.randomUUID().slice(0, 8)], ['text', text]])])
    field.value = ''
  } }, field, h('button', { type: 'submit', class: 'primary' }, 'Add'))
  const all = () => draw()
  win.observe(all); options.observeDeep(all); votes.observe(all); draw()
  return {
    body: h('div', { class: 'sheet' }, question, list, total, form), focus: () => (question.value ? field : question).focus(),
    tools: [h('button', { type: 'button', onclick: () => doc.transact(() => { for (const k of [...votes.keys()]) votes.delete(k) }) }, 'Reset votes')],
    dispose: () => { win.unobserve(all); options.unobserveDeep(all); votes.unobserve(all) },
  }
}
