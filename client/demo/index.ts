import * as Y from 'yjs'
import { STARTER } from '../../shared/starter.ts'
import { doc, windows } from '../net.ts'
import type { Room } from '../windows.ts'
import { ask, stop } from './owl.ts'
import { Shell } from './shell.ts'

/** Runs the room with no server: it lives in this browser, and so do its programs. */
const KEY = 'spatialdesk-demo'

export function startDemo(room: Room, me: () => string, spot: () => { x: number; z: number; ry: number }) {
  try {
    const saved = localStorage.getItem(KEY)
    if (saved) Y.applyUpdate(doc, Uint8Array.from(atob(saved), (c) => c.charCodeAt(0)))
  } catch { /* unreadable or blocked: start fresh */ }
  if (!windows.size) {
    for (const { type, at, title, text } of STARTER) {
      const w = windows.get(room.spawn(type, at))!
      if (title) w.set('title', title)
      if (text) (w.get('text') as Y.Text).insert(0, text)
    }
  }
  for (const w of windows.values()) if (w.get('type') === 'agent') { w.set('status', 'idle'); w.set('at', null) }

  let timer = 0
  doc.on('update', () => {
    timer ||= window.setTimeout(() => {
      timer = 0
      try { localStorage.setItem(KEY, btoa(Array.from(Y.encodeStateAsUpdate(doc), (b) => String.fromCharCode(b)).join(''))) } catch { /* full or blocked */ }
    }, 800)
  })
  room.ask = (id, text) => void ask(id, me(), text, (type) => room.spawn(type, spot()))
  room.stop = stop
  Shell.openPage = (name, text) => {
    if ([...windows.values()].some((w) => w.get('type') === 'document' && w.get('title') === name)) return
    const w = windows.get(room.spawn('document', spot()))!
    w.set('title', name)
    ;(w.get('text') as Y.Text).insert(0, text)
    doc.getMap('files').delete(name)
  }
  return () => { clearTimeout(timer); timer = -1; localStorage.removeItem(KEY); location.reload() }
}
