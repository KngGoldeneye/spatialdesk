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
  note: 'M4 4h16v10l-6 6H4zM14 20v-6h6M8 9h8',
  timer: 'M12 6a7.500 7.500 0 1 0 .01 0zM12 10v4l2.500 2M9.500 3h5M12 3v3',
  toys: 'M12 3a9 9 0 1 0 .01 0zM4 9c5 1 9 5 10 11.500M9 3.600c1 5 5 9 11.500 10',
  sun: 'M12 8a4 4 0 1 0 .01 0zM12 2v2.500M12 19.500V22M2 12h2.500M19.500 12H22M5 5l1.700 1.700M17.300 17.300 19 19M19 5l-1.700 1.700M6.700 17.300 5 19',
  moon: 'M19.500 14.500A8 8 0 1 1 9.500 4.500a6.500 6.500 0 0 0 10 10z',
  checklist: 'M5 4h14v16H5zM8 9l1.500 1.500L12 8M8 15l1.500 1.500L12 14M14 9.500h3M14 15.500h3',
  poll: 'M4 20h16M6 20v-6h3v6M10.500 20V6h3v14M15 20v-9h3v9',
  picture: 'M3 5h18v14H3zM3 16l5-5 4 4 3-3 6 6M15.500 9a1.300 1.300 0 1 0 .01 0z',
  radio: 'M3 9h18v11H3zM6 9l11-5M8 14.500a2.500 2.500 0 1 0 .01 0zM14 13h4M14 16h4',
  calculator: 'M5 3h14v18H5zM8 6h8v3H8zM8.500 13h.01M12 13h.01M15.500 13h.01M8.500 17h.01M12 17h.01M15.500 17h.01',
  board: 'M3 4h18v16H3zM9 4v16M15 4v16M5 8h2M5 11h2M11 8h2M17 8h2M17 11h2M17 14h2',
  calendar: 'M4 5h16v15H4zM4 10h16M8 3v4M16 3v4M8 14h.01M12 14h.01M16 14h.01M8 17h.01M12 17h.01',
  table: 'M3 5h18v14H3zM3 10h18M3 14.500h18M9 5v14M15 5v14',
  flashcards: 'M7 7h14v12H7zM7 15H3V4h14v3M11 13h6',
  piano: 'M3 5h18v14H3zM7.500 12v7M12 12v7M16.500 12v7M6 5v7h3V5M15 5v7h3V5M10.500 5v7h3V5',
  decorate: 'M5 11V8a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v3M3 11a2 2 0 0 1 4 0v3h10v-3a2 2 0 0 1 4 0v7H3zM6 18v2M18 18v2',
  more: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM17 14v6M14 17h6',
  room: 'M4 20V9l8-6 8 6v11zM10 20v-6h4v6',
  whiteboard: 'M3 4h18v13H3zM7 13c2-5 4 1 6-3s3 0 4 0M9 21l1-4M15 21l-1-4',
  browser: 'M3 5h18v14H3zM3 9h18M6 7h.01M9 7h.01',
  agent: 'M4 20h16L14 9h-4zM10 9 6 3M14 9l4-6M10 15h.01M14 15h.01',
  mic: 'M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM6 11a6 6 0 0 0 12 0M12 17v4',
  micoff: 'M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM6 11a6 6 0 0 0 12 0M12 17v4M4 3l16 18',
  sound: 'M4 9v6h4l5 4V5L8 9zM16 9a4 4 0 0 1 0 6M18.500 6.500a8 8 0 0 1 0 11',
  soundoff: 'M4 9v6h4l5 4V5L8 9zM16 9l5 6M21 9l-5 6',
  close: 'M6 6l12 12M18 6 6 18',
  pin: 'M8 3h8l-1.500 4 .500 5 3.500 3H5.500L9 12l.500-5zM12 15v6',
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
