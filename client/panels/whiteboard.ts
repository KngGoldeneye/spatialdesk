import * as Y from 'yjs'
import { FACE } from '../../shared/protocol.ts'
import { h } from '../dom.ts'
import { doc } from '../net.ts'
import type { Panel, PanelContext } from '../windows.ts'

const INKS = { Black: '#26302e', Red: '#d8432f', Blue: '#2f55a4', Green: '#25805f' }
const HEADER = 44

/** Strokes are shared lists of points, so several people can draw at once and nothing is lost. */
export function whiteboardPanel({ win }: PanelContext): Panel {
  const strokes: Y.Array<Y.Map<any>> = win.get('strokes')
  const [W, H] = [FACE.whiteboard[0], FACE.whiteboard[1] - HEADER]
  const canvas = h('canvas', { width: W * 2, height: H * 2, style: `width:${W}px;height:${H}px`, 'aria-label': 'Whiteboard. Draw with a mouse, pen or finger.' })
  const g = canvas.getContext('2d')!
  const mine = {} // origin marker: Undo only takes back your own marks
  const undo = new Y.UndoManager(strokes, { trackedOrigins: new Set([mine]), captureTimeout: 0 })
  let tool = INKS.Black
  let live: Y.Map<any> | null = null
  let batch: number[] = []
  let queued = 0

  const draw = () => {
    queued = 0
    g.setTransform(2, 0, 0, 2, 0, 0)
    g.fillStyle = '#fdfefc'; g.fillRect(0, 0, W, H)
    g.lineCap = g.lineJoin = 'round'; g.lineWidth = 4
    for (const s of strokes) {
      const p: number[] = (s.get('points') as Y.Array<number>)?.toArray() ?? []
      if (p.length < 2) continue
      g.strokeStyle = s.get('color'); g.beginPath(); g.moveTo(p[0], p[1])
      if (p.length < 6) g.lineTo(p.at(-2)! + 0.1, p.at(-1)!)
      else { // curve through midpoints, so quick marks look smooth
        for (let i = 2; i < p.length - 3; i += 2) g.quadraticCurveTo(p[i], p[i + 1], (p[i] + p[i + 2]) / 2, (p[i + 1] + p[i + 3]) / 2)
        g.lineTo(p.at(-2)!, p.at(-1)!)
      }
      g.stroke()
    }
  }
  const redraw = () => { queued ||= requestAnimationFrame(draw) }
  strokes.observeDeep(redraw)
  draw()

  const flush = () => {
    if (!live || !batch.length) return
    const pts = batch
    batch = []
    doc.transact(() => (live!.get('points') as Y.Array<number>).push(pts), mine)
  }
  const erase = (x: number, y: number) => {
    strokes.toArray().forEach((s, i) => {
      const p: number[] = s.get('points').toArray()
      for (let j = 0; j < p.length; j += 2) if (Math.hypot(p[j] - x, p[j + 1] - y) < 14) { doc.transact(() => strokes.delete(i), mine); return }
    })
  }
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button || !canvas.closest('.focused')) return // the first click walks you over
    canvas.setPointerCapture(e.pointerId)
    undo.stopCapturing()
    if (tool === 'erase') { erase(e.offsetX, e.offsetY); return }
    undo.captureTimeout = 1e9 // one mark, one undo step
    live = new Y.Map()
    doc.transact(() => { live!.set('color', tool); live!.set('points', Y.Array.from([e.offsetX, e.offsetY])); strokes.push([live!]) }, mine)
  })
  canvas.addEventListener('pointermove', (e) => {
    if (tool === 'erase') { if (e.buttons & 1 && canvas.closest('.focused')) erase(e.offsetX, e.offsetY); return }
    if (!live) return
    batch.push(Math.round(e.offsetX * 10) / 10, Math.round(e.offsetY * 10) / 10)
    if (batch.length >= 6) flush()
  })
  const end = () => { flush(); live = null; undo.stopCapturing() }
  canvas.addEventListener('pointerup', end)
  canvas.addEventListener('pointercancel', end)

  const pens = h('span', { class: 'pens', role: 'radiogroup', 'aria-label': 'Pen' })
  const pick = (value: string) => { tool = value; for (const b of pens.children) b.setAttribute('aria-checked', String((b as HTMLElement).dataset.v === value)) }
  for (const [name, c] of Object.entries(INKS)) pens.append(h('button', { type: 'button', role: 'radio', class: 'pen', 'data-v': c, title: name, 'aria-label': name, style: `--ink:${c}`, onclick: () => pick(c) }))
  pens.append(h('button', { type: 'button', role: 'radio', 'data-v': 'erase', onclick: () => pick('erase') }, 'Eraser'))
  pick(tool)
  const tools = [pens,
    h('button', { type: 'button', onclick: () => undo.undo() }, 'Undo'),
    h('button', { type: 'button', onclick: () => { undo.stopCapturing(); doc.transact(() => strokes.delete(0, strokes.length), mine); undo.stopCapturing() } }, 'Clear')]
  return { body: canvas, tools, dispose: () => { strokes.unobserveDeep(redraw); undo.destroy() } }
}
