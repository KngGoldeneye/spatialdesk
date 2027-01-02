import type * as Y from 'yjs'
import { h } from '../dom.ts'

/** A window title you can type over. */
export function titleField(win: Y.Map<any>, label: string) {
  const el = h('input', { class: 'filename', type: 'text', value: String(win.get('title')), 'aria-label': label, maxlength: '60', spellcheck: 'false' })
  el.addEventListener('change', () => { const v = el.value.trim(); if (v) win.set('title', v); else el.value = String(win.get('title')) })
  el.addEventListener('keydown', (e) => { if (e.key === 'Enter') el.blur() })
  const sync = () => { if (document.activeElement !== el) el.value = String(win.get('title')) }
  win.observe(sync)
  return { el, off: () => win.unobserve(sync) }
}
