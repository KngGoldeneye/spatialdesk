import { CLAUDE_KEY_RE, DOMAIN_RE, IP_RE, newKey, serverUrl, setupScript } from '../../shared/setup.ts'
import { h, toast } from '../dom.ts'
import { CODESPACE } from '../net.ts'

/** Walks someone through getting a server, without ever opening a terminal. */
export function setupDialog(): HTMLDialogElement {
  const store = (k: string, v?: string) => { try { if (v !== undefined) sessionStorage.setItem(k, v); return sessionStorage.getItem(k) } catch { return v ?? null } }
  const key = store('setup-key') ?? newKey()
  store('setup-key', key) // the link in step 3 must match the script in step 2, even after a reload

  const domain = h('input', { type: 'text', placeholder: 'desk.example.com', spellcheck: 'false', autocapitalize: 'off' })
  const claude = h('input', { type: 'password', placeholder: 'sk-ant-…', autocomplete: 'off' })
  const problem = h('p', { class: 'problem', role: 'alert', hidden: true })
  const script = h('textarea', { readOnly: true, rows: 5, spellcheck: 'false', 'aria-label': 'Setup script' })
  const values = () => ({ key, domain: domain.value.trim().toLowerCase() || undefined, claudeKey: claude.value.trim() || undefined })
  const copy = h('button', { type: 'button', class: 'primary', onclick: async () => {
    try { await navigator.clipboard.writeText(script.value); toast('Script copied') } catch { script.select(); toast('Press Ctrl+C or Cmd+C to copy the script') }
  } }, 'Copy script')
  const write = () => {
    const v = values()
    const wrong = v.domain && !DOMAIN_RE.test(v.domain) ? 'That is not a domain name. Leave out https:// and anything after the name.'
      : v.claudeKey && !CLAUDE_KEY_RE.test(v.claudeKey) ? 'That is not a Claude API key. Keys start with sk-ant-' : ''
    problem.textContent = wrong; problem.hidden = !wrong; copy.disabled = !!wrong
    script.value = wrong ? '' : setupScript(v)
    address.hidden = !!v.domain
  }

  const ip = h('input', { type: 'text', placeholder: '203.0.113.7', inputmode: 'decimal', spellcheck: 'false' })
  const address = h('label', {}, 'Its IP address, from the provider’s page', ip)
  const status = h('p', { role: 'status' })
  const enter = h('a', { class: 'primary', target: '_blank', rel: 'noopener', hidden: true }, 'Open my room')
  let looking = 0
  const find = h('button', { type: 'button', class: 'primary', onclick: async () => {
    const v = values(), host = ip.value.trim()
    if (!v.domain && !IP_RE.test(host)) { status.textContent = 'Type the address as four numbers with dots, such as 203.0.113.7'; return }
    const url = serverUrl(host, v.domain), mine = ++looking, link = `${url}/#room=studio&key=${key}`
    enter.hidden = true
    for (let i = 0; i < 90 && mine === looking && dialog.open; i++) {
      status.textContent = `Looking for ${new URL(url).host}. A new server takes about five minutes to get ready.`
      // The answer itself is none of this page's business, but getting one means the server is up and its certificate is good.
      const up = await fetch(url, { mode: 'no-cors', cache: 'no-store', signal: AbortSignal.timeout(8000) }).then(() => true, () => false)
      if (mine !== looking) return
      if (up) { status.textContent = 'Your server is ready.'; enter.href = link; enter.hidden = false; enter.focus(); return }
      await new Promise((r) => setTimeout(r, 7000))
    }
    if (mine === looking && dialog.open) status.textContent = 'Still nothing. Check that the address is right, and that ports 80 and 443 are open in the provider’s firewall.'
  } }, 'Find my server')

  const dialog = h('dialog', { class: 'card setup' },
    h('h2', {}, 'Get your own server'),
    h('section', {}, h('h3', {}, 'For now: free, on GitHub'),
      h('p', {}, 'Needs only a GitHub account. It sleeps when nobody is using it.'),
      h('a', { class: 'primary', href: CODESPACE, target: '_blank', rel: 'noopener' }, 'Start on GitHub')),
    h('section', {}, h('h3', {}, 'For good: a small rented server'),
      h('p', {}, 'Always on, at its own address. You pay a hosting company a few dollars a month, and never need to open a terminal.'),
      h('details', { class: 'steps' }, h('summary', {}, 'Set one up'),
        h('ol', {},
          h('li', {}, h('b', {}, 'Choose your options'), ' Both can be left empty.',
            h('label', {}, 'Your own domain, pointed at the server', domain), h('label', {}, 'Claude API key, so agents can think', claude),
            h('small', {}, 'The key stays in this page and the script. Your hosting account will keep a copy of the script.'), problem),
          h('li', {}, h('b', {}, 'Create the server'), ' At any hosting company, make a new server with Ubuntu 24.04 and 2 GB of memory. Find the box called “User data”, “Cloud-init” or “Startup script”, and paste this into it before you press Create.', script, copy),
          h('li', {}, h('b', {}, 'Walk in'), ' Copy the new server’s address here. This page tells you when it is ready.', address, h('div', { class: 'row' }, find, enter), status)))),
    h('button', { type: 'button', onclick: () => dialog.close() }, 'Close'))
  dialog.addEventListener('close', () => looking++)
  for (const f of [domain, claude]) f.addEventListener('input', write)
  write()
  return dialog
}
