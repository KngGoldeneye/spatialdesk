import { basicSetup } from 'codemirror'
import { javascript } from '@codemirror/lang-javascript'
import { markdown } from '@codemirror/lang-markdown'
import { python } from '@codemirror/lang-python'
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { Compartment, EditorState } from '@codemirror/state'
import { EditorView, keymap } from '@codemirror/view'
import { tags as t } from '@lezer/highlight'
import { yCollab, yUndoManagerKeymap } from 'y-codemirror.next'
import * as Y from 'yjs'
import { FILE_RE } from '../../shared/protocol.ts'
import { h, toast } from '../dom.ts'
import { awareness } from '../net.ts'
import type { Panel, PanelContext } from '../windows.ts'

const ink = HighlightStyle.define([
  { tag: [t.keyword, t.modifier, t.operatorKeyword], color: '#2f55a4', fontWeight: '600' },
  { tag: [t.string, t.special(t.string)], color: '#a8371f' },
  { tag: [t.comment, t.meta], color: '#5d7a70' },
  { tag: [t.number, t.bool, t.null], color: '#8a4a9a' },
  { tag: [t.function(t.variableName), t.definition(t.variableName)], color: '#17695a' },
  { tag: t.heading, color: '#26302e', fontWeight: '700', fontSize: '1.2em' },
  { tag: t.emphasis, fontStyle: 'italic' }, { tag: t.strong, fontWeight: '700' }, { tag: t.link, color: '#2f55a4', textDecoration: 'underline' },
])
const language = (name: string) => (/\.py$/.test(name) ? python() : /\.[cm]?[jt]sx?$/.test(name) ? javascript({ typescript: true }) : /\.(md|txt)$/.test(name) ? markdown() : [])
const RUNNERS: [RegExp, string][] = [[/\.py$/, 'python3'], [/\.[cm]?js$/, 'node'], [/\.sh$/, 'bash']]
const runner = (name: string) => RUNNERS.find(([re]) => re.test(name))?.[1]

export function documentPanel({ id, win, room }: PanelContext): Panel {
  const text: Y.Text = win.get('text')
  const lang = new Compartment()
  const view = new EditorView({
    state: EditorState.create({
      doc: text.toString(),
      extensions: [
        keymap.of(yUndoManagerKeymap), basicSetup, syntaxHighlighting(ink), lang.of(language(win.get('title'))), EditorView.lineWrapping,
        EditorView.contentAttributes.of({ 'aria-label': 'Document text' }),
        yCollab(text, awareness, { undoManager: new Y.UndoManager(text) }),
      ],
    }),
  })
  const title = h('input', { class: 'filename', value: win.get('title'), 'aria-label': 'File name', spellcheck: 'false' })
  title.addEventListener('change', () => {
    const next = title.value.trim()
    if (FILE_RE.test(next)) win.set('title', next)
    else { title.value = win.get('title'); toast('File names can use letters, numbers, dots, dashes and underscores.') }
  })
  title.addEventListener('keydown', (e) => { if (e.key === 'Enter') { title.blur(); view.focus() } })
  const run = h('button', { type: 'button', class: 'run', onclick: () => {
    const name = win.get('title')
    if (!room.typeInNearest(id, `\x05\x15${runner(name)} ${name}\r`)) toast('Open a terminal first, then run this page in it.')
  } }, 'Run')
  const refresh = () => {
    const name = win.get('title')
    if (document.activeElement !== title) title.value = name
    run.hidden = !runner(name)
  }
  let shown = win.get('title')
  const onMeta = () => { refresh(); if (win.get('title') !== shown) { shown = win.get('title'); view.dispatch({ effects: lang.reconfigure(language(shown)) }) } }
  win.observe(onMeta)
  refresh()
  return { body: h('div', { class: 'editor' }, view.dom), title, tools: [run], focus: () => view.focus(), dispose: () => { win.unobserve(onMeta); view.destroy() } }
}
