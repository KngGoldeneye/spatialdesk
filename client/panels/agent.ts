import type * as Y from 'yjs'
import { h, icon } from '../dom.ts'
import { windows } from '../net.ts'
import type { Panel, PanelContext } from '../windows.ts'

export function agentPanel({ id, win, room }: PanelContext): Panel {
  const messages: Y.Array<Y.Map<any>> = win.get('messages')
  const holding: Y.Map<true> = win.get('holding')
  const name = () => win.get('title')
  const log = h('ol', { class: 'log', 'aria-live': 'polite' })
  const held = h('div', { class: 'held' })
  const brain = h('p', { class: 'brain' })
  const input = h('textarea', { rows: 2, 'aria-label': 'Message', placeholder: 'Ask for something' })
  const go = h('button', { type: 'submit', class: 'primary' }, 'Send')
  const form = h('form', { onsubmit: (e: Event) => {
    e.preventDefault()
    if (win.get('status') !== 'idle') return room.stop(id)
    if (!input.value.trim()) return
    room.ask(id, input.value)
    input.value = ''
  } }, input, go)
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (win.get('status') === 'idle') form.requestSubmit() } })

  const drawLog = () => {
    const pinned = log.scrollHeight - log.scrollTop - log.clientHeight < 60
    log.replaceChildren(...(messages.length ? messages.map((m) => h('li', { class: m.get('role') },
      m.get('role') === 'user' ? h('b', {}, m.get('by')) : null, m.get('text').toString()))
      : [h('li', { class: 'empty' }, `Drag a page or a terminal by its yellow handle and drop it on ${name()}, then say what you need. For example: fix this. Or just ask: draw an owl.`)]))
    if (pinned) log.scrollTop = log.scrollHeight
  }
  const drawHeld = () => {
    const rest = [...windows.entries()].filter(([k, w]) => w.get('type') !== 'agent' && !holding.has(k))
    const pick = h('select', { 'aria-label': `Hand something to ${name()}`, onchange: () => { if (pick.value) room.hand(id, pick.value) } },
      h('option', { value: '' }, 'Hand over…'), ...rest.map(([k, w]) => h('option', { value: k }, w.get('title'))))
    held.replaceChildren(
      ...[...holding.keys()].filter((k) => windows.has(k)).map((k) => h('span', { class: 'chip' }, icon(windows.get(k)!.get('type')), windows.get(k)!.get('title'),
        h('button', { type: 'button', 'aria-label': `Take back ${windows.get(k)!.get('title')}`, onclick: () => holding.delete(k) }, icon('close')))),
      ...(rest.length ? [pick] : []))
  }
  const drawState = () => {
    const busy = win.get('status') !== 'idle'
    go.textContent = busy ? 'Stop' : 'Send'
    go.classList.toggle('stop', busy)
    brain.textContent = room.brain === 'demo' ? 'No model here. Can fix simple Python, run commands and draw an owl.' : room.brain === 'no model' ? 'No model connected. Can fix simple Python, run commands and draw an owl.'
      : room.brain === 'off' ? 'The agent process is not running.' : room.brain ? `Thinks with ${room.brain}` : ''
  }
  messages.observeDeep(drawLog); holding.observe(drawHeld); windows.observeDeep(onRoom); win.observe(drawState); room.onBrain.add(drawState)
  function onRoom(events: Y.YEvent<any>[]) { if (events.some((e) => e.path.length === 0 || (e.path.length === 1 && e.changes.keys.has('title')))) drawHeld() }
  drawLog(); drawHeld(); drawState()
  return {
    body: h('div', { class: 'chat' }, brain, log, held, form), focus: () => input.focus(),
    dispose: () => { messages.unobserveDeep(drawLog); holding.unobserve(drawHeld); windows.unobserveDeep(onRoom); win.unobserve(drawState); room.onBrain.delete(drawState) },
  }
}
