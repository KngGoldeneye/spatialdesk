import { calculate } from '../../shared/calc.ts'
import { h } from '../dom.ts'
import type { Panel, PanelContext } from '../windows.ts'

const KEYS = ['C', '(', ')', '÷', '7', '8', '9', '×', '4', '5', '6', '−', '1', '2', '3', '+', '0', '.', '⌫', '=', '√', '^', '%', 'π']
export function calculatorPanel({ win }: PanelContext): Panel {
  const sum = h('input', { class: 'sum', type: 'text', inputmode: 'decimal', 'aria-label': 'Sum', maxlength: '120', spellcheck: 'false', autocomplete: 'off' }), answer = h('output', { class: 'answer', 'aria-live': 'polite' })
  const draw = () => {
    const s = String(win.get('sum') ?? '')
    if (sum.value !== s) sum.value = s
    try { answer.textContent = s ? calculate(s).toLocaleString('en-GB', { maximumFractionDigits: 10 }) : '0'; answer.classList.remove('wrong') } catch (e: any) { answer.textContent = /finished/.test(e.message) ? '…' : e.message; answer.classList.add('wrong') }
  }
  const equals = () => { try { win.set('sum', String(calculate(sum.value)).replace('-', '−')) } catch { /* the display already says what is wrong */ } }
  const press = (k: string) => {
    if (k === '=') return equals()
    const s = sum.value
    win.set('sum', k === 'C' ? '' : k === '⌫' ? s.slice(0, -1) : (s + k).slice(0, 120))
  }
  sum.addEventListener('input', () => win.set('sum', sum.value.replace(/\*/g, '×').replace(/\//g, '÷').replace(/-/g, '−').replace(/[^0-9.+−×÷()^%√πe, ]/g, '')))
  sum.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === '=') { e.preventDefault(); equals() } })
  win.observe(draw); draw()
  return { body: h('div', { class: 'calc' }, sum, answer, h('div', { class: 'keys' }, ...KEYS.map((k) => h('button', { type: 'button', class: k === '=' ? 'primary' : /[0-9.]/.test(k) ? '' : 'op', 'aria-label': { C: 'Clear', '⌫': 'Delete', '÷': 'Divide', '×': 'Times', '−': 'Minus', '√': 'Square root', '^': 'To the power of' }[k] ?? k, onclick: () => press(k) }, k)))), focus: () => sum.focus(), dispose: () => win.unobserve(draw) }
}
