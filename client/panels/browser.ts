import { h, toast } from '../dom.ts'
import type { Panel, PanelContext } from '../windows.ts'

export function browserPanel({ win }: PanelContext): Panel {
  // Separate origin or not at all: a page from this server inside the frame could reach the room.
  const parse = (raw: string) => {
    try {
      const u = new URL(/^[a-z]+:\/\//i.test(raw) ? raw : 'https://' + raw)
      return ['http:', 'https:'].includes(u.protocol) && u.origin !== location.origin ? u.href : null
    } catch { return null }
  }
  const address = h('input', { class: 'address', type: 'text', placeholder: 'Type a web address', 'aria-label': 'Web address', spellcheck: 'false' })
  const open = h('button', { type: 'button', onclick: () => { const u = parse(win.get('url')); if (u) window.open(u, '_blank', 'noopener') } }, 'Open in a tab')
  const body = h('div', { class: 'page' })
  let shown: string | null = null
  const show = () => {
    const url = win.get('url') ? parse(String(win.get('url'))) : null
    if (document.activeElement !== address) address.value = url ?? ''
    open.hidden = !url
    if (url === shown && body.childElementCount) return
    shown = url
    body.replaceChildren(url
      ? h('iframe', { src: url, title: url, sandbox: 'allow-scripts allow-same-origin allow-forms allow-popups', referrerpolicy: 'no-referrer' })
      : h('p', { class: 'empty' }, 'Type an address above to put a page here for everyone. Sites that refuse to be embedded stay blank; open those in a tab.'))
  }
  address.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return
    const u = parse(address.value.trim())
    if (!u) return toast('That address will not work here. Use one that starts with https://')
    win.set('url', u); win.set('title', new URL(u).hostname)
    address.blur()
  })
  win.observe(show)
  show()
  return { body, title: address, tools: [open], focus: () => { if (!shown) address.focus() }, dispose: () => win.unobserve(show) }
}
