import type * as Y from 'yjs'
import { COLS, MAX_CELL, ROWS, workOut } from '../../shared/sheet.ts'
import { h, toast } from '../dom.ts'
import { doc } from '../net.ts'
import type { Panel, PanelContext } from '../windows.ts'
import { titleField } from './common.ts'

export function tablePanel({ win }: PanelContext): Panel {
  const cells: Y.Map<string> = win.get('cells')
  const raw = (ref: string) => { const v = cells.get(ref); return typeof v === 'string' ? v : '' }
  const put = (ref: string, v: string) => { v = v.slice(0, MAX_CELL); if (v === raw(ref)) return; if (v) cells.set(ref, v); else cells.delete(ref) }
  const hint = h('p', { class: 'count' })
  const fields = new Map<string, HTMLInputElement>()
  const HELP = 'Start with = for a sum, such as =B2*3 or =SUM(B2:B5).'
  let shown = workOut(raw)
  const say = (ref?: string) => { hint.textContent = (ref && shown.get(ref)?.wrong) || HELP; hint.classList.toggle('problem', !!(ref && shown.get(ref)?.wrong)) }
  const draw = () => {
    shown = workOut(raw)
    for (const [ref, el] of fields) {
      const s = shown.get(ref)
      if (document.activeElement !== el) el.value = s?.text ?? ''
      el.classList.toggle('number', !!s?.number); el.classList.toggle('wrong', !!s?.wrong)
      el.title = s?.wrong ?? (raw(ref).startsWith('=') ? raw(ref) : '')
    }
  }
  const go = (c: number, r: number) => fields.get(COLS[c] + r)?.focus()
  const row = (r: number) => h('tr', {}, h('th', { scope: 'row' }, String(r)), ...COLS.map((col, c) => {
    const ref = col + r, el = h('input', { type: 'text', 'aria-label': ref, maxlength: String(MAX_CELL), spellcheck: 'false', autocomplete: 'off' })
    el.addEventListener('focus', () => { el.value = raw(ref); el.select(); say(ref) })
    el.addEventListener('blur', () => { put(ref, el.value.trim()); draw(); say() })
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); if (r < ROWS) go(c, e.shiftKey ? r - 1 : r + 1); else el.blur() }
      else if (e.key === 'ArrowDown') { e.preventDefault(); go(c, r + 1) } else if (e.key === 'ArrowUp') { e.preventDefault(); go(c, r - 1) }
    })
    // Pasting from a spreadsheet fills several cells.
    el.addEventListener('paste', (e) => {
      const text = e.clipboardData?.getData('text/plain') ?? ''
      if (!/[\t\n]/.test(text.trim())) return
      e.preventDefault()
      const lines = text.replace(/\r/g, '').replace(/\n$/, '').split('\n').map((l) => l.split('\t'))
      doc.transact(() => lines.forEach((l, dr) => l.forEach((v, dc) => { if (COLS[c + dc] && r + dr <= ROWS) put(COLS[c + dc] + (r + dr), v.trim()) })))
      el.value = raw(ref)
      if (lines.length + r - 1 > ROWS || lines.some((l) => l.length + c > COLS.length)) toast('Some of it did not fit in this table.')
    })
    fields.set(ref, el)
    return h('td', {}, el)
  }))
  const body = h('div', { class: 'sheet cells' }, h('table', {}, h('thead', {}, h('tr', {}, h('th'), ...COLS.map((c) => h('th', { scope: 'col' }, c)))), h('tbody', {}, ...Array.from({ length: ROWS }, (_, i) => row(i + 1)))), hint)
  const copy = h('button', { type: 'button', onclick: async () => {
    const lines = Array.from({ length: ROWS }, (_, r) => COLS.map((c) => shown.get(c + (r + 1))?.text ?? '').join('\t').trimEnd())
    while (lines.length && !lines.at(-1)) lines.pop()
    try { await navigator.clipboard.writeText(lines.join('\n')); toast('Copied. You can paste it into a spreadsheet.') } catch { toast('This browser did not allow copying.') }
  } }, 'Copy')
  cells.observe(draw); draw(); say()
  const t = titleField(win, 'Table name')
  return { body, title: t.el, tools: [copy], focus: () => fields.get('A1')!.focus(), dispose: () => { cells.unobserve(draw); t.off() } }
}
