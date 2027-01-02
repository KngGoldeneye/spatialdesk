import * as THREE from 'three'
import { CSS3DObject } from 'three/addons/renderers/CSS3DRenderer.js'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import * as Y from 'yjs'
import { FACE, NOTE_COLORS, onMat, PX_PER_M, windowY, type WindowType } from '../shared/protocol.ts'
import { Clip } from './characters.ts'
import { calm, h, icon, toast } from './dom.ts'
import { awareness, doc, windows, type Win } from './net.ts'
import { freshParts } from '../shared/windows.ts'
import { calculatorPanel } from './panels/calculator.ts'
import { checklistPanel } from './panels/checklist.ts'
import { picturePanel } from './panels/picture.ts'
import { pollPanel } from './panels/poll.ts'
import { radioPanel } from './panels/radio.ts'
import { Tuner } from './radio.ts'
import { boardPanel } from './panels/board.ts'
import { calendarPanel } from './panels/calendar.ts'
import { flashcardsPanel } from './panels/flashcards.ts'
import { pianoPanel } from './panels/piano.ts'
import { tablePanel } from './panels/table.ts'
import { notePanel } from './panels/note.ts'
import { timerPanel } from './panels/timer.ts'
import { ease, holeMaterial, turn, type Stage } from './scene.ts'
import type { Sound } from './audio.ts'
import { agentPanel } from './panels/agent.ts'
import { browserPanel } from './panels/browser.ts'
import { documentPanel } from './panels/document.ts'
import { terminalPanel } from './panels/terminal.ts'
import { whiteboardPanel } from './panels/whiteboard.ts'

export interface Panel { body: HTMLElement; tools?: (HTMLElement | null)[]; title?: HTMLElement; focus?: () => void; dispose?: () => void; type?: (s: string) => boolean }
export interface PanelContext { id: string; win: Win; room: Room }

const PANELS: Record<WindowType, (c: PanelContext) => Panel> = { terminal: terminalPanel, document: documentPanel, whiteboard: whiteboardPanel, browser: browserPanel, note: notePanel, timer: timerPanel, checklist: checklistPanel, poll: pollPanel, picture: picturePanel, radio: radioPanel, calculator: calculatorPanel, board: boardPanel, calendar: calendarPanel, table: tablePanel, flashcards: flashcardsPanel, piano: pianoPanel, agent: agentPanel }
const CASE: Record<WindowType, number> = { terminal: 0x26302e, document: 0xf3f4ef, whiteboard: 0xb4bfbf, browser: 0x2f55a4, note: 0xf3e3a0, timer: 0xc2371f, checklist: 0xf3f4ef, poll: 0x8a5a9e, picture: 0x7a4f2c, radio: 0x2f9c95, calculator: 0x32383c, board: 0x2f6fbf, calendar: 0xd8432f, table: 0x25805f, flashcards: 0xe8812e, piano: 0x1c2224, agent: 0xf3cf57 }
const screen = holeMaterial(false), paper = holeMaterial(true)
const handleGeo = new THREE.CapsuleGeometry(0.035, 0.5, 6, 16).rotateZ(Math.PI / 2)

interface Item { grown: number; shake: number; win: Win; group: THREE.Group; css: CSS3DObject; panel: Panel; handle: THREE.Mesh; off: () => void }

/** Every window in the room, kept in step with the shared document. */
export class Room {
  items = new Map<string, Item>()
  clips = new Map<string, Clip>()
  dragging: string | null = null
  brain = ''
  onBrain = new Set<() => void>()
  sound: Sound | null = null
  /** Photographs the room from where you stand, and hangs the result in a picture. */
  takePhoto: (id: string) => void = () => {}
  /** The station someone is playing, if any, for lights that keep time. */
  playing: number | null = null
  private tuners = new Map<string, Tuner>()
  ask: (id: string, text: string) => void = () => {}
  stop: (id: string) => void = () => {}
  changed: () => void = () => {}
  private offered: string | null = null
  private undo = new Y.UndoManager(windows, { trackedOrigins: new Set(['close']), captureTimeout: 0 })

  /** Windows already in the room are simply there. Later ones pop up. */
  private settled = false
  constructor(private stage: Stage) {
    windows.observe(() => this.sync())
    this.sync()
    setTimeout(() => { this.settled = true }, 2500)
  }
  /** A timer has run out. */
  ring(id: string) {
    const it = this.items.get(id)
    if (!it) return
    it.shake = 1.4
    const p = it.group.position
    this.sound?.bell(p.x, p.y, p.z)
  }

  get(id: string) { return windows.get(id) }
  clear(x: number, z: number) {
    const [fx, fz] = onMat(x, z)
    return fx === x && fz === z && this.stage.desk.solids.every((s) => Math.hypot(s.x - x, s.z - z) > s.r + 1) && [...windows.values()].every((w) => Math.hypot(w.get('x') - x, w.get('z') - z) > 1.9)
  }

  private sync() {
    for (const [id, win] of windows) {
      // A window restored by Undo has the same id but is a new object, so rebuild it.
      if (this.items.has(id) && this.items.get(id)!.win !== win) this.remove(id)
      if (this.items.has(id) || !(win instanceof Y.Map) || !Object.hasOwn(PANELS, win.get('type'))) continue
      try { this.add(id, win) } catch (e) { console.warn('Skipped a window that could not be shown', id, e) }
    }
    for (const id of [...this.items.keys()]) if (!windows.has(id)) this.remove(id)
    this.changed()
  }

  private add(id: string, win: Win) {
    const type = win.get('type') as WindowType
    const [w, hgt] = FACE[type]
    const panel = PANELS[type]({ id, win, room: this })
    const title = panel.title ?? h('span', { class: 'title' }, win.get('title'))
    const face = h('section', { class: `face ${type}`, 'data-id': id, 'aria-label': `${type}: ${win.get('title')}`, style: `width:${w}px;height:${hgt}px` },
      h('header', {}, icon(type), title, h('span', { class: 'tools' }, ...(panel.tools ?? [])),
        h('button', { type: 'button', class: 'icon', title: 'Close', 'aria-label': `Close ${win.get('title')}`, onclick: () => this.close(id) }, icon('close'))),
      panel.body)
    const css = new CSS3DObject(face)

    const [mw, mh] = [w / PX_PER_M, hgt / PX_PER_M]
    const group = new THREE.Group()
    const cover = new THREE.Mesh(new THREE.PlaneGeometry(mw, mh), ['terminal', 'browser', 'picture', 'radio', 'calculator', 'piano'].includes(type) ? screen : paper)
    cover.userData.face = id
    const thick = type === 'document' || type === 'agent' || type === 'note' ? 0.03 : 0.07
    const slab = new THREE.Mesh(new RoundedBoxGeometry(mw + 0.05, mh + 0.05, thick, 4, 0.014), new THREE.MeshPhysicalMaterial({ color: CASE[type], roughness: 0.4, clearcoat: type === 'document' || type === 'note' ? 0 : 0.8, clearcoatRoughness: 0.2 }))
    slab.position.z = -thick / 2 - 0.002
    slab.castShadow = true
    const handle = new THREE.Mesh(handleGeo, new THREE.MeshPhysicalMaterial({ color: 0xefa91e, roughness: 0.3, clearcoat: 1 }))
    handle.position.y = -mh / 2 - 0.12
    handle.castShadow = true
    handle.userData.handle = id
    // The part you can see is slim; the part you can grab is generous.
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.2, 0.12), new THREE.MeshBasicMaterial({ visible: false }))
    grip.userData.handle = id
    handle.add(grip)
    group.add(cover, slab, handle)
    group.position.set(win.get('x'), win.get('y'), win.get('z'))
    group.rotation.y = win.get('ry')
    this.stage.scene.add(group)
    this.stage.cssScene.add(css)

    const onChange = (events: Y.YEvent<any>[], tx: Y.Transaction) => {
      if (title.classList.contains('title') && title.textContent !== win.get('title')) title.textContent = win.get('title')
      // Hear other people, and agents, at work.
      if (!tx.local && events.some((e) => e.path.length)) this.sound?.tap(group.position.x, group.position.y, group.position.z)
      this.changed()
    }
    win.observeDeep(onChange as any)
    this.items.set(id, { grown: this.settled ? 0 : 1, shake: 0, win, group, css, panel, handle, off: () => win.unobserveDeep(onChange as any) })
    if (type === 'agent') this.clips.set(id, new Clip(this.stage.scene, id))
  }

  private remove(id: string) {
    const it = this.items.get(id)!
    it.off()
    it.panel.dispose?.()
    this.stage.scene.remove(it.group)
    this.stage.cssScene.remove(it.css)
    it.css.element.remove()
    it.group.traverse((o) => { if (o instanceof THREE.Mesh) { if (o.geometry !== handleGeo) o.geometry.dispose(); if (o.material !== screen && o.material !== paper) o.material.dispose() } })
    this.items.delete(id)
    this.tuners.get(id)?.stop(); this.tuners.delete(id)
    this.clips.get(id)?.dispose()
    this.clips.delete(id)
  }

  spawn(type: WindowType, at: { x: number; z: number; ry: number }): string {
    const id = crypto.randomUUID().slice(0, 8)
    const used = new Set([...windows.values()].map((w) => w.get('title')))
    const names = ['Owl', 'Gem', 'Regal', 'Banjo', 'Eureka', 'Ideal', 'Niagara', 'Rinklip']
    const title = { terminal: 'Terminal', document: 'untitled.md', whiteboard: 'Whiteboard', note: 'Note', timer: 'Timer', checklist: 'To do', poll: 'Poll', picture: 'Picture', radio: 'Radio', calculator: 'Calculator', board: 'Board', calendar: 'Calendar', table: 'Table', flashcards: 'Flashcards', piano: 'Piano', browser: 'Web page', agent: names.find((n) => !used.has(n)) ?? 'Clip' }[type]
    const w: Win = new Y.Map()
    const fields: Record<string, unknown> = { type, title, ...at, y: windowY(type), createdAt: Date.now(), by: awareness.getLocalState()?.user?.name ?? '' }
    Object.assign(fields, freshParts(type))
    if (type === 'note') fields.color = Object.values(NOTE_COLORS)[windows.size % 4]
    doc.transact(() => { for (const [k, v] of Object.entries(fields)) w.set(k, v); windows.set(id, w) })
    return id
  }
  close(id: string) {
    const title = this.get(id)?.get('title')
    doc.transact(() => {
      windows.delete(id)
      for (const w of windows.values()) if (w.get('type') === 'agent') (w.get('holding') as Y.Map<true>).delete(id)
    }, 'close')
    toast(`Closed ${title}`, { label: 'Undo', run: () => this.undo.undo() })
  }

  // ---- moving things ---------------------------------------------------------------------------
  private lastMove = 0
  private waiting: [string, number, number, number] | null = null
  move(id: string, x: number, z: number, ry: number) {
    const it = this.items.get(id)
    if (!it) return
    ;[x, z] = onMat(x, z)
    it.group.position.x = x; it.group.position.z = z; it.group.rotation.y = ry
    this.waiting = [id, x, z, ry]
    if (performance.now() - this.lastMove > 33) this.settle(id)
  }
  settle(id: string) {
    if (this.waiting?.[0] !== id) return
    const [, x, z, ry] = this.waiting, w = this.get(id)
    this.waiting = null
    this.lastMove = performance.now()
    if (w && (w.get('x') !== x || w.get('z') !== z || w.get('ry') !== ry)) doc.transact(() => { w.set('x', x); w.set('z', z); w.set('ry', ry) })
  }

  touchable() { return [...[...this.items.values()].map((i) => i.group), ...[...this.clips.values()].map((c) => c.group)].filter((g) => g.visible) }
  agentAt(ray: THREE.Ray): string | null {
    for (const [id, c] of this.clips) if (ray.distanceToPoint(c.group.position.clone().setY(0.5)) < 0.65) return id
    for (const id of this.clips.keys()) {
      const it = this.items.get(id)!
      const hit = new THREE.Raycaster(ray.origin, ray.direction).intersectObject(it.group.children[0])
      if (hit.length) return id
    }
    return null
  }
  offerTo(id: string | null) { this.offered = id; document.body.classList.toggle('handing', !!id) }
  hand(agent: string, id: string) {
    const a = this.get(agent), w = this.get(id)
    if (!a || !w) return
    ;(a.get('holding') as Y.Map<true>).set(id, true)
    const p = this.clips.get(agent)?.group.position
    if (p) this.sound?.snap(p.x, 0.7, p.z)
    toast(`${a.get('title')} is holding ${w.get('title')}`)
  }

  focus(id: string | null) {
    for (const [k, it] of this.items) it.css.element.classList.toggle('focused', k === id)
    if (id) {
      const p = this.items.get(id)?.panel
      // After the click that brought us here, which would otherwise take focus back.
      requestAnimationFrame(() => { if (!document.activeElement?.closest(`[data-id="${id}"]`)) p?.focus?.() })
    }
  }

  /** Types into the terminal nearest to a window. */
  typeInNearest(from: string, text: string): string | null {
    const o = this.items.get(from)!.group.position
    const near = [...this.items].filter(([, i]) => i.win.get('type') === 'terminal').sort((a, b) => a[1].group.position.distanceTo(o) - b[1].group.position.distanceTo(o))[0]
    return near && near[1].panel.type?.(text) ? near[0] : null
  }

  update(dt: number) {
    const k = ease(14, dt)
    for (const [id, it] of this.items) {
      const { win, group, css } = it
      if (id !== this.dragging) {
        group.position.x += (win.get('x') - group.position.x) * k
        group.position.y += (win.get('y') - group.position.y) * k
        group.position.z += (win.get('z') - group.position.z) * k
        group.rotation.y = turn(group.rotation.y, win.get('ry'), k)
      }
      if (it.grown < 1) it.grown = calm ? 1 : Math.min(1, it.grown + dt * 2.6)
      it.shake = Math.max(0, it.shake - dt)
      const u = it.grown - 1, pop = it.grown === 1 ? 1 : Math.max(0.01, 1 + 2.7 * u ** 3 + 1.7 * u ** 2) // a little overshoot
      group.scale.setScalar(pop); css.scale.setScalar(pop)
      group.rotation.z = calm ? 0 : Math.sin(it.shake * 46) * Math.min(it.shake, 1) * 0.045
      css.position.copy(group.position).multiplyScalar(PX_PER_M); css.rotation.copy(group.rotation)
    }
    this.playing = null
    for (const [id, it] of this.items) if (it.win.get('type') === 'radio') {
      const n = Number(it.win.get('station')), station = it.win.get('on') === true && Number.isInteger(n) && n >= 0 ? n % 3 : null, was = this.tuners.get(id), { x, y, z } = it.group.position
      if (station !== null) this.playing = station
      if (was && was.station !== station) { was.stop(); this.tuners.delete(id) }
      if (station !== null && this.sound && !this.tuners.has(id)) this.tuners.set(id, new Tuner(this.sound, station, x, y, z))
      this.tuners.get(id)?.move(x, y, z)
    }
    for (const [id, clip] of this.clips) {
      const win = this.get(id)
      if (!win) continue
      const target = win.get('at') && this.items.get(win.get('at'))
      const it = target || this.items.get(id)!
      const half = FACE[it.win.get('type') as WindowType][0] / PX_PER_M / 2
      const { x, z } = it.group.position, ry = it.group.rotation.y
      const lx = half + 0.45, lz = target ? 0.55 : 0.2
      const status = win.get('status')
      clip.hold((win.get('holding') as Y.Map<true>).size)
      clip.update(dt, { x: x + Math.cos(ry) * lx + Math.sin(ry) * lz, z: z - Math.sin(ry) * lx + Math.cos(ry) * lz, ry: target ? ry - 2.3 : ry }, win.get('title'), status, this.offered === id)
      this.sound?.hum(id, status !== 'idle', clip.group.position.x, clip.group.position.z)
    }
  }
}
