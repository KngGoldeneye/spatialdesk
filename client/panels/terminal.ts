import { Terminal } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import { TERM_COLS, TERM_ROWS } from '../../shared/protocol.ts'
import { h, toast } from '../dom.ts'
import { DEMO, openTerminal } from '../net.ts'
import type { Panel, PanelContext } from '../windows.ts'

export function terminalPanel({ id }: PanelContext): Panel {
  const body = h('div', { class: 'screen' })
  const term = new Terminal({
    cols: TERM_COLS, rows: TERM_ROWS, fontFamily: '"Red Hat Mono", monospace', fontSize: 14, lineHeight: 1.0, cursorBlink: true, scrollback: 4000,
    theme: {
      background: '#26302e', foreground: '#e3ece7', cursor: '#efb02e', cursorAccent: '#26302e', selectionBackground: '#4d655f',
      black: '#26302e', red: '#ff8a78', green: '#8fd6a8', yellow: '#f6cf5a', blue: '#93b8f2', magenta: '#d9a9e0', cyan: '#83d3cf', white: '#e3ece7',
      brightBlack: '#8a9c96', brightRed: '#ffa597', brightGreen: '#aee6c1', brightYellow: '#ffe08a', brightBlue: '#b3cef8', brightMagenta: '#e8c4ed', brightCyan: '#a6e4e1', brightWhite: '#ffffff',
    },
  })
  // The server's copy of the screen answers programs' queries. If each viewer did too, the answers would be typed twice.
  const quiet = () => true
  for (const q of [{ final: 'c' }, { prefix: '>', final: 'c' }, { prefix: '=', final: 'c' }, { final: 'n' }, { prefix: '?', final: 'n' }, { intermediates: '$', final: 'p' }, { prefix: '?', intermediates: '$', final: 'p' }]) term.parser.registerCsiHandler(q, quiet)
  term.parser.registerDcsHandler({ intermediates: '$', final: 'q' }, quiet)
  for (const n of [10, 11, 12]) term.parser.registerOscHandler(n, (d) => d === '?')

  let ws: WebSocket, timer = 0, gone = false
  const connect = () => {
    if (DEMO) {
      term.options.cursorBlink = false
      term.write('\x1b[?25l\x1b[1;33mThis demo has no server, so there is no shell here.\x1b[0m\r\n\r\nRun SpatialDesk yourself and this window becomes a real\r\nLinux shell in its own Docker container.\r\n\r\ngithub.com/KngGoldeneye/spatialdesk')
      return
    }
    ws = openTerminal(id)
    ws.onopen = () => term.reset()
    ws.onmessage = (e) => term.write(e.data)
    ws.onclose = (e) => { if (!gone && e.code < 4000) timer = window.setTimeout(connect, 1500) }
  }
  const send = (s: string) => {
    if (DEMO) { toast('Running things needs the server. This demo does not have one.'); return true }
    if (ws.readyState !== 1) return false; ws.send(s); return true }
  if (!DEMO) term.onData(send)
  // Measure the font only once it has loaded, or every column is the wrong width.
  void document.fonts.load('14px "Red Hat Mono"').finally(() => { if (!gone) { term.open(body); connect() } })
  return { body, focus: () => term.focus(), type: (s) => send(s), dispose: () => { gone = true; clearTimeout(timer); ws?.close(); term.dispose() } }
}
