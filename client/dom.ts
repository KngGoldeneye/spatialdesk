type Props = Record<string, any>
/** Tiny element builder: h('button', { class: 'x', onclick }, 'Label'). Strings are always text, never HTML. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...kids: (Node | string | null | false)[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag)
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === false || v === null) continue
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v)
    else if (k === 'style') el.style.cssText = v
    else if (k in el && k !== 'list' && typeof v !== 'string') (el as any)[k] = v
    else el.setAttribute(k, v === true ? '' : v)
  }
  for (const c of kids) if (c !== null && c !== false) el.append(c)
  return el
}

const PATHS: Record<string, string> = {
  terminal: 'M3 5h18v14H3zM7 9l3 3-3 3M12 15h5',
  document: 'M6 3h9l4 4v14H6zM9 11h7M9 14h7M9 17h4',
  whiteboard: 'M3 4h18v13H3zM7 13c2-5 4 1 6-3s3 0 4 0M9 21l1-4M15 21l-1-4',
  browser: 'M3 5h18v14H3zM3 9h18M6 7h.01M9 7h.01',
  agent: 'M4 20h16L14 9h-4zM10 9 6 3M14 9l4-6M10 15h.01M14 15h.01',
  mic: 'M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM6 11a6 6 0 0 0 12 0M12 17v4',
  micoff: 'M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM6 11a6 6 0 0 0 12 0M12 17v4M4 3l16 18',
  sound: 'M4 9v6h4l5 4V5L8 9zM16 9a4 4 0 0 1 0 6M18.500 6.500a8 8 0 0 1 0 11',
  soundoff: 'M4 9v6h4l5 4V5L8 9zM16 9l5 6M21 9l-5 6',
  close: 'M6 6l12 12M18 6 6 18',
  above: 'M4 16l8 4 8-4-8-4zM12 3v7M9 7l3 3 3-3',
}
export function icon(name: string) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true')
  const p = document.createElementNS(svg.namespaceURI, 'path')
  p.setAttribute('d', PATHS[name])
  svg.append(p)
  return svg
}

export function toast(text: string, action?: { label: string; run: () => void }) {
  const el = h('div', { class: 'toast' }, h('span', {}, text))
  if (action) el.append(h('button', { type: 'button', onclick: () => { action.run(); el.remove() } }, action.label))
  document.getElementById('toasts')!.append(el)
  setTimeout(() => el.remove(), action ? 9000 : 5000)
}
export const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
