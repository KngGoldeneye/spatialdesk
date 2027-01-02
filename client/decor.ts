import * as THREE from 'three'
import * as Y from 'yjs'
import { COLOR_RE, DECOR, DECOR_SIZE, MAX_DECOR, onMat, type DecorKind } from '../shared/protocol.ts'
import { buildDecor, DECOR_COLOR, glowMap, REACH, type Built } from './decorthings.ts'
import { calm } from './dom.ts'
import { doc } from './net.ts'
import { ease, turn, type Stage } from './scene.ts'

const decor = doc.getMap<Y.Map<any>>('decor')
const MINE = 'decorating'
const num = (v: unknown, or = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : or)
type Placed = [kind: DecorKind, x: number, z: number, turn?: number, size?: number, color?: string, text?: string]
/** Arrangements that arrive together. Positions are seen from where you stand: right, then away from you. */
export const SETS: Record<string, Placed[]> = {
  'Cosy corner': [['rug', 0, 0], ['sofa', 0, 1.1], ['chair', -1.9, 0.1, 1.2], ['table', 0.1, -0.1, 0, 0.7], ['lamp', 1.7, 1.2], ['bookcase', -2.2, 1.8, 0.4], ['candles', 1.5, 0, 0, 0.7]],
  Campsite: [['campfire', 0, 0], ['tent', -2.5, 1.5, 0.7], ['tree', -4, 2.9, 0, 1.4], ['tree', 2.6, 2.6, 2, 1.2], ['tree', 3.9, 1.5, 4, 0.9], ['chair', 1.5, 0.3, -1.3], ['lights', 0.6, 2.7]],
  Garden: [['fountain', 0, 0.8], ['flowers', -2.1, 0, 0.5, 1, '#e27aa0'], ['flowers', 2.1, 0, -0.5, 1, '#8a5a9e'], ['fence', -1.3, 2.9], ['fence', 1.3, 2.9], ['tree', -3.3, 2, 0, 1.2], ['tree', 3.3, 2, 2, 1.1], ['sign', 2.5, -1.3, -0.3, 0.8, undefined, 'Mind the flowers']],
  Party: [['bunting', 0, 1.9], ['balloons', -2.4, 1.3], ['balloons', 2.4, 1.3, 1, 1, '#8a5a9e'], ['table', -0.8, 0.5, 0, 1, '#e27aa0'], ['table', 0.9, 0.5, 1, 1, '#2f9c95'], ['sign', 0, 2.1, 0, 1.3, '#f2c230', 'Hooray!']],
}

interface Item { d: Y.Map<any>; kind: DecorKind; made: string; built: Built; x: number; z: number; ry: number; size: number }

/** Everything people have put about the room. It is scenery, unless you are decorating. */
export class Decor {
  on = false
  selected: string | null = null
  changed: () => void = () => {}
  private items = new Map<string, Item>()
  private held: { id: string; dx: number; dz: number } | null = null
  private ring: THREE.Mesh
  private t = 0
  private undoer = new Y.UndoManager(decor, { trackedOrigins: new Set([MINE]), captureTimeout: 400 })

  constructor(private stage: Stage) {
    this.ring = new THREE.Mesh(new THREE.RingGeometry(1, 1.07, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffd03f, transparent: true, depthWrite: false, toneMapped: false }))
    this.ring.visible = false
    stage.scene.add(this.ring)
    decor.observeDeep(() => this.sync()); this.sync()
  }

  private edit(f: () => void) { doc.transact(f, MINE) }
  private sync() {
    for (const [id, d] of decor) {
      if (!(d instanceof Y.Map) || !DECOR.includes(d.get('kind'))) continue
      const kind = d.get('kind') as DecorKind, color = COLOR_RE.test(d.get('color')) ? d.get('color') : DECOR_COLOR[kind], text = kind === 'sign' ? String(d.get('text') ?? '').slice(0, 60) : '', made = `${kind} ${color} ${text}`
      const [x, z] = onMat(num(d.get('x')), num(d.get('z')), 0.5), ry = num(d.get('ry')), size = THREE.MathUtils.clamp(num(d.get('size'), 1), ...DECOR_SIZE)
      let it = this.items.get(id)
      if (!it || it.made !== made || it.d !== d) {
        if (it) this.discard(it)
        const built = buildDecor(kind, color, text), g = built.group
        g.traverse((o) => { o.userData.decor = id })
        g.position.set(x, 0, z); g.rotation.y = ry; g.scale.setScalar(it ? size : calm ? size : size * 0.2)
        this.stage.scene.add(g)
        it = { d, kind, made, built, x, z, ry, size }
        this.items.set(id, it)
      }
      if (this.held?.id !== id) { it.x = x; it.z = z }
      it.ry = ry; it.size = size
    }
    for (const [id, it] of this.items) if (!decor.has(id)) { this.discard(it); this.items.delete(id) }
    if (this.selected && !this.items.has(this.selected)) this.selected = null
    this.changed()
  }
  private discard(it: Item) {
    this.stage.scene.remove(it.built.group)
    const gone = new Set<{ dispose(): void }>()
    it.built.group.traverse((o) => {
      if (!(o instanceof THREE.Mesh || o instanceof THREE.Sprite || o instanceof THREE.Points)) return
      if (!(o instanceof THREE.Sprite)) gone.add(o.geometry) // every sprite shares one
      for (const m of [o.material].flat() as any[]) { if (m.map && m.map !== glowMap()) gone.add(m.map); gone.add(m) }
    })
    for (const x of gone) x.dispose()
  }

  get count() { return decor.size }
  get(id: string | null) { return id ? this.items.get(id) : undefined }
  objects() { return this.on ? [...this.items.values()].map((i) => i.built.group) : [] }
  start() { this.on = true; this.changed() }
  finish() { this.on = false; this.selected = null; this.held = null; this.changed() }
  select(id: string | null) { this.selected = id && this.items.has(id) ? id : null; this.changed() }

  private place([kind, x, z, ry = 0, size = 1, color, text]: Placed) {
    ;[x, z] = onMat(x, z, 0.8)
    const id = crypto.randomUUID().slice(0, 8)
    decor.set(id, new Y.Map<any>(Object.entries({ kind, x, z, ry, size, color: color ?? DECOR_COLOR[kind], ...(kind === 'sign' && { text: text ?? 'Welcome' }) })))
    return id
  }
  /** Returns false when the room is full. */
  add(kind: DecorKind, x: number, z: number, ry: number): boolean {
    if (decor.size >= MAX_DECOR) return false
    let id = ''
    this.undoer.stopCapturing()
    this.edit(() => { id = this.place([kind, x, z, ry]) })
    this.select(id)
    return true
  }
  addSet(name: string, x: number, z: number, ry: number): boolean {
    const set = SETS[name]
    if (decor.size + set.length > MAX_DECOR) return false
    this.undoer.stopCapturing()
    // Kept clear of the edges as a whole, or a set near one would be squashed against it.
    ;[x, z] = onMat(x, z, 4.6)
    this.edit(() => { for (const [k, px, pz, a = 0, ...rest] of set) this.place([k, x + Math.cos(ry) * px - Math.sin(ry) * pz, z - Math.sin(ry) * px - Math.cos(ry) * pz, ry + a, ...rest]) })
    this.select(null)
    return true
  }
  set(key: 'color' | 'text' | 'ry' | 'size', value: string | number) {
    const it = this.get(this.selected)
    if (it) this.edit(() => it.d.set(key, value))
  }
  turn(by: number) { const it = this.get(this.selected); if (it) this.set('ry', Math.round((it.ry + by) * 1000) / 1000) }
  grow(by: number) { const it = this.get(this.selected); if (it) this.set('size', Math.round(THREE.MathUtils.clamp(it.size * by, ...DECOR_SIZE) * 100) / 100) }
  copy(): boolean {
    const it = this.get(this.selected)
    if (!it) return true
    if (decor.size >= MAX_DECOR) return false
    let id = ''
    this.undoer.stopCapturing()
    const step = REACH[it.kind] * it.size + 0.5, x = it.x + Math.cos(it.ry) * step * (it.x > 12 ? -1 : 1)
    this.edit(() => { id = this.place([it.kind, x, it.z - Math.sin(it.ry) * step, it.ry, it.size, it.d.get('color'), it.d.get('text')]) })
    this.select(id)
    return true
  }
  remove() { const id = this.selected; if (id) { this.undoer.stopCapturing(); this.edit(() => decor.delete(id)) } }
  clear() { this.undoer.stopCapturing(); this.edit(() => { for (const id of [...decor.keys()]) decor.delete(id) }) }
  undo() { this.undoer.undo() }
  get canUndo() { return this.undoer.undoStack.length > 0 }

  // ---- dragging ------------------------------------------------------------------------------------
  grab(id: string, at: [number, number] | null) { const it = this.items.get(id); if (it) { this.held = { id, dx: at ? it.x - at[0] : 0, dz: at ? it.z - at[1] : 0 }; this.undoer.stopCapturing() } }
  private sent = 0
  drag(x: number, z: number) {
    const h = this.held, it = h && this.items.get(h.id)
    if (!h || !it) return
    ;[it.x, it.z] = onMat(x + h.dx, z + h.dz, 0.5)
    if (performance.now() - this.sent > 50) this.send(it)
  }
  private send(it: Item) { this.sent = performance.now(); if (it.d.doc && (it.d.get('x') !== it.x || it.d.get('z') !== it.z)) this.edit(() => { it.d.set('x', it.x); it.d.set('z', it.z) }) }
  drop() { const it = this.held && this.items.get(this.held.id); this.held = null; if (it) this.send(it) }

  update(dt: number) {
    this.t += calm ? 0 : dt
    const k = ease(14, dt), night = this.stage.evening ? 1 : 0
    for (const [id, it] of this.items) {
      const g = it.built.group, lift = this.held?.id === id ? 0.12 : 0
      g.position.x += (it.x - g.position.x) * k; g.position.z += (it.z - g.position.z) * k; g.position.y += (lift - g.position.y) * k
      g.rotation.y = turn(g.rotation.y, it.ry, k); g.scale.setScalar(g.scale.x + (it.size - g.scale.x) * k)
      for (const f of it.built.moves) f(this.t)
      for (const l of it.built.glows) l.m.opacity = (night ? l.night : l.day) * (1 - l.flicker * 0.22 * (0.5 + 0.5 * Math.sin(this.t * 9 + it.x * 3) * Math.sin(this.t * 14)))
    }
    const s = this.get(this.selected)
    this.ring.visible = !!s
    if (s) { const g = s.built.group; this.ring.position.set(g.position.x, 0.06, g.position.z); this.ring.scale.setScalar(REACH[s.kind] * s.size + 0.15) }
  }
}
