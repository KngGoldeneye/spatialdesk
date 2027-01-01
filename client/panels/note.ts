import { EditorState } from '@codemirror/state'
import { EditorView, keymap } from '@codemirror/view'
import { defaultKeymap } from '@codemirror/commands'
import { yCollab, yUndoManagerKeymap } from 'y-codemirror.next'
import * as Y from 'yjs'
import { NOTE_COLORS } from '../../shared/protocol.ts'
import { h } from '../dom.ts'
import { awareness } from '../net.ts'
import type { Panel, PanelContext } from '../windows.ts'

export function notePanel({ win }: PanelContext): Panel {
  const text: Y.Text = win.get('text')
  const view = new EditorView({ state: EditorState.create({ doc: text.toString(), extensions: [
    keymap.of([...yUndoManagerKeymap, ...defaultKeymap]), EditorView.lineWrapping, EditorView.contentAttributes.of({ 'aria-label': 'Note' }),
    yCollab(text, awareness, { undoManager: new Y.UndoManager(text) }),
  ] }) })
  const body = h('div', { class: 'scribble' }, view.dom)
  const inks = Object.entries(NOTE_COLORS).map(([name, c]) => h('button', { type: 'button', class: 'pen', title: name, 'aria-label': `${name} paper`, style: `--ink:${c}`, onclick: () => win.set('color', c) }))
  const paint = () => {
    const c = Object.values(NOTE_COLORS).find((v) => v === win.get('color')) ?? NOTE_COLORS.Yellow
    body.parentElement?.style.setProperty('--note', c)
  }
  win.observe(paint)
  queueMicrotask(paint) // once it has been put in its frame
  return { body, tools: inks, title: h('span', { class: 'title', 'aria-hidden': 'true' }), focus: () => view.focus(), dispose: () => { win.unobserve(paint); view.destroy() } }
}
