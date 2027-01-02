import * as THREE from 'three'
import { FACE, MAT, onMat, PX_PER_M } from '../shared/protocol.ts'
import { ease, turn, type Stage } from './scene.ts'
import type { Decor } from './decor.ts'
import type { Toys } from './toys.ts'
import type { Room } from './windows.ts'

const EYE = 1.6
type Mode = 'walk' | 'window' | 'above'
export const typing = () => {
  const a = document.activeElement
  return !!a && (a.matches('input, textarea, select') || (a as HTMLElement).isContentEditable)
}

/** How you move. Walk freely, stand in front of a window to use it, or look down on the whole desk. */
export class Controls {
  mode: Mode = 'walk'
  window: string | null = null
  pointer = new THREE.Vector2(9, 9)
  cursor: THREE.Vector3 | null = null
  enabled = false
  private pos = new THREE.Vector3(0, EYE, 3.4)
  private yaw = 0
  private pitch = -0.06
  private orbit = { yaw: 0.35, pitch: 0.72, dist: 21, x: 0, z: -1 }
  private walkTo: THREE.Vector3 | null = null
  private keys = new Set<string>()
  private ray = new THREE.Raycaster()
  private grab: { id: string; dist: number; from: { x: number; z: number; ry: number } } | null = null
  private toy: { bar?: number; id: string; x: number; y: number; moved: boolean; over: boolean } | null = null
  decor: Decor | null = null
  private piece: { id: string; x: number; y: number; moved: boolean } | null = null
  pet: () => void = () => {}
  /** Called once each time you walk into the edge of the mat. */
  edge: () => void = () => {}
  private atEdge = false
  private pan: { x: number; y: number; moved: boolean; id: number } | null = null

  constructor(private stage: Stage, private root: HTMLElement, private room: Room, private toys: Toys, private changed: () => void) {
    addEventListener('keydown', (e) => {
      if (!this.enabled || e.ctrlKey || e.metaKey || e.altKey) return
      // Escape belongs to the shell while you are in one: vim needs it.
      if (e.key === 'Escape' && this.mode !== 'walk' && !(document.activeElement?.closest('.terminal'))) { this.leave(); return }
      if (typing() || document.activeElement?.closest('dialog, .popover')) return
      this.keys.add(e.code)
      if (/^(Key[WASDQE]|Arrow)/.test(e.code)) {
        if (this.mode === 'window') this.leave()
        this.walkTo = null
        if (e.code.startsWith('Arrow')) e.preventDefault()
      }
    })
    addEventListener('keyup', (e) => this.keys.delete(e.code))
    addEventListener('blur', () => this.keys.clear())
    addEventListener('pointermove', (e) => { this.aim(e); this.drag(e) }, true)
    root.addEventListener('pointerdown', (e) => this.down(e))
    addEventListener('pointerup', (e) => this.up(e))
    addEventListener('pointercancel', () => { this.pan = null; this.dropPiece(); this.dropToy(false); this.drop(false) })
    root.addEventListener('wheel', (e) => {
      if (this.piece?.moved) { e.preventDefault(); this.decor?.turn(Math.sign(e.deltaY) * -Math.PI / 24); return }
      if (this.grab) { e.preventDefault(); this.grab.dist = THREE.MathUtils.clamp(this.grab.dist * (1 - e.deltaY * 0.001), 1.2, 25); return }
      if (this.inFace(e)) return // let the window scroll
      e.preventDefault()
      if (this.mode === 'above') this.orbit.dist = THREE.MathUtils.clamp(this.orbit.dist * (1 + e.deltaY * 0.001), 4, 40)
      else if (this.mode === 'walk') this.step(0, e.deltaY * 0.004)
    }, { passive: false })
  }

  private inFace(e: Event) { return (e.target as Element).closest?.('.face') }
  private aim(e: PointerEvent) { this.pointer.set((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2) }
  private cast(objects: THREE.Object3D[]) {
    this.ray.setFromCamera(this.pointer, this.stage.camera)
    return this.ray.intersectObjects(objects, true)[0]
  }

  private down(e: PointerEvent) {
    if (!this.enabled || e.button !== 0) return
    this.aim(e)
    const face = this.inFace(e)
    if (face) { this.goTo((face as HTMLElement).dataset.id!); return }
    ;(document.activeElement as HTMLElement | null)?.blur()
    const hit = this.cast([...this.room.touchable(), ...this.toys.objects(), ...(this.decor?.objects() ?? [])])
    const piece = hit?.object.userData.decor as string | undefined
    if (piece) { this.piece = { id: piece, x: e.clientX, y: e.clientY, moved: false }; return }
    const id = hit?.object.userData.handle as string | undefined
    const toy = hit?.object.userData.toy as string | undefined
    if (toy) { this.toy = { bar: hit!.object.userData.bar, id: toy, x: e.clientX, y: e.clientY, moved: false, over: false }; return }
    if (id) {
      const w = this.room.get(id)!
      this.leave()
      this.grab = { id, dist: this.stage.camera.position.distanceTo(hit!.point), from: { x: w.get('x'), z: w.get('z'), ry: w.get('ry') } }
      this.room.dragging = id
      document.body.classList.add('dragging')
    } else this.pan = { x: e.clientX, y: e.clientY, moved: false, id: e.pointerId }
  }

  private drag(e: PointerEvent) {
    if (this.grab) return this.carry()
    if (this.toy) return this.dragToy(e)
    if (this.piece) return this.dragPiece(e)
    const p = this.pan
    if (!p || p.id !== e.pointerId) return
    const dx = e.clientX - p.x, dy = e.clientY - p.y
    if (!p.moved && Math.hypot(dx, dy) < 5) return
    p.moved = true; p.x = e.clientX; p.y = e.clientY
    if (this.mode === 'window') this.leave()
    if (this.mode === 'above') {
      this.orbit.yaw -= dx * 0.005
      this.orbit.pitch = THREE.MathUtils.clamp(this.orbit.pitch + dy * 0.004, 0.2, 1.5)
    } else {
      this.yaw += dx * 0.0032
      this.pitch = THREE.MathUtils.clamp(this.pitch + dy * 0.0028, -1.2, 1.1)
    }
  }

  private underPointer(y: number): [number, number] | null {
    this.ray.setFromCamera(this.pointer, this.stage.camera)
    const { origin: o, direction: d } = this.ray.ray, t = (y - o.y) / d.y
    return d.y < -0.02 && t < 60 ? [o.x + d.x * t, o.z + d.z * t] : null
  }
  private dragToy(e: PointerEvent) {
    const t = this.toy!
    if (!t.moved && Math.hypot(e.clientX - t.x, e.clientY - t.y) < 6) return
    if (!t.moved) { t.moved = true; this.toys.hold(t.id); document.body.classList.add('dragging') }
    const at = this.underPointer(0.4)
    if (at) { t.over = Math.abs(at[0]) > MAT.x || Math.abs(at[1]) > MAT.z; this.toys.carry(t.id, at[0], at[1], false) }
  }
  private dragPiece(e: PointerEvent) {
    const p = this.piece!, at = this.underPointer(0)
    if (!p.moved) {
      if (Math.hypot(e.clientX - p.x, e.clientY - p.y) < 6) return
      p.moved = true; this.decor!.select(p.id); this.decor!.grab(p.id, at); document.body.classList.add('dragging')
    }
    if (at) this.decor!.drag(at[0], at[1])
  }
  private dropPiece() {
    const p = this.piece
    if (!p) return
    this.piece = null
    document.body.classList.remove('dragging')
    if (p.moved) this.decor!.drop(); else this.decor!.select(p.id)
  }
  private dropToy(ok: boolean) {
    const t = this.toy
    if (!t) return
    this.toy = null
    document.body.classList.remove('dragging')
    const it = this.toys.at(t.id)
    if (!it) return this.toys.hold(null)
    if (t.moved) return this.toys.carry(t.id, it.x, it.z, true)
    if (!ok) return
    // A tap sends it rolling away from you.
    const c = this.stage.camera.position, a = Math.atan2(it.x - c.x, it.z - c.z) + (Math.random() - 0.5) * 0.7
    this.toys.push(t.id, Math.sin(a) * 5, Math.cos(a) * 5, t.bar)
  }

  private carry() {
    const g = this.grab!
    this.ray.setFromCamera(this.pointer, this.stage.camera)
    const d = this.ray.ray.direction, flat = Math.max(Math.hypot(d.x, d.z), 0.25), c = this.stage.camera.position
    // From above, slide along the mat. On foot, hold it at arm's length.
    let x = c.x + (d.x / flat) * g.dist, z = c.z + (d.z / flat) * g.dist
    if (this.mode === 'above' && d.y < -0.05) { const t = (0.5 - c.y) / d.y; x = c.x + d.x * t; z = c.z + d.z * t }
    const ry = this.mode === 'above' ? g.from.ry : Math.atan2(c.x - x, c.z - z)
    this.room.move(g.id, x, z, ry)
    this.room.offerTo(this.agentUnderPointer())
  }
  private agentUnderPointer(): string | null {
    const g = this.grab
    if (!g || this.room.get(g.id)?.get('type') === 'agent') return null
    this.ray.setFromCamera(this.pointer, this.stage.camera)
    return this.room.agentAt(this.ray.ray)
  }
  private drop(ok: boolean) {
    const g = this.grab
    if (!g) return
    const agent = ok ? this.agentUnderPointer() : null
    this.grab = null
    this.room.dragging = null
    this.room.offerTo(null)
    document.body.classList.remove('dragging')
    // Handing something over lends it: the window goes back where it was.
    if (agent) { this.room.move(g.id, g.from.x, g.from.z, g.from.ry); this.room.hand(agent, g.id) }
    this.room.settle(g.id)
  }

  private up(e: PointerEvent) {
    this.dropPiece()
    this.dropToy(true)
    this.drop(true)
    const p = this.pan
    if (!p || p.id !== e.pointerId) return
    this.pan = null
    if (p.moved) return
    this.aim(e)
    const hit = this.cast([...this.room.touchable(), this.stage.around.catBody])
    if (this.decor?.selected) return this.decor.select(null)
    if (hit?.object.userData.cat) return this.pet()
    if (hit?.object.userData.agent) return this.goTo(hit.object.userData.agent)
    if (this.mode === 'window') return this.leave()
    const floor = this.cast([this.stage.scene.getObjectByName('floor')!])
    if (!floor || floor.distance > 60) return
    if (this.mode === 'above') { this.pos.set(floor.point.x, EYE, floor.point.z); this.leave() }
    else this.walkTo = new THREE.Vector3(...this.allowed(floor.point.x, floor.point.z))
  }

  /** Walk up to a window and look at it squarely. */
  goTo(id: string) {
    if (!this.room.get(id) || (this.mode === 'window' && this.window === id)) return
    this.mode = 'window'; this.window = id; this.walkTo = null
    this.room.focus(id)
    this.changed()
  }
  leave() {
    if (this.mode === 'walk') return
    if (this.mode === 'window') {
      const c = this.stage.camera
      this.pos.set(c.position.x, EYE, c.position.z)
      this.pitch = 0
      const w = this.window && this.room.get(this.window)
      if (w) { // a step back, so the window's handle comes into view
        this.yaw = w.get('ry')
        this.pos.x += Math.sin(this.yaw) * 0.9; this.pos.z += Math.cos(this.yaw) * 0.9
      }
      if (document.activeElement?.closest('.face')) (document.activeElement as HTMLElement).blur()
    }
    this.mode = 'walk'; this.window = null
    this.room.focus(null)
    this.changed()
  }
  above() {
    if (this.mode === 'above') return this.leave()
    this.leave()
    Object.assign(this.orbit, { x: this.pos.x - Math.sin(this.yaw) * 3, z: this.pos.z - Math.cos(this.yaw) * 3, yaw: this.yaw + 0.3 })
    this.mode = 'above'
    this.changed()
  }

  private step(right: number, back: number) {
    this.pos.x += Math.cos(this.yaw) * right + Math.sin(this.yaw) * back
    this.pos.z += -Math.sin(this.yaw) * right + Math.cos(this.yaw) * back
    this.stay()
  }
  /** The nearest spot you may stand on: on the mat, and not inside the mug. */
  private allowed(x: number, z: number): [number, number, number] {
    for (const s of this.stage.desk.solids) {
      const dx = x - s.x, dz = z - s.z, d = Math.hypot(dx, dz), r = s.r + 0.35
      if (d < r) { const k = d > 1e-3 ? r / d : 0; x = s.x + (k ? dx * k : r); z = s.z + dz * k }
    }
    const [fx, fz] = onMat(x, z, 0.6)
    return [fx, 0, fz]
  }
  private stay() {
    const [x, , z] = this.allowed(this.pos.x, this.pos.z)
    const [ex, ez] = onMat(this.pos.x, this.pos.z, 0.6), out = ex !== this.pos.x || ez !== this.pos.z
    if (out && !this.atEdge) this.edge()
    if (out) this.atEdge = true
    else if (Math.abs(x) < MAT.x - 1.6 && Math.abs(z) < MAT.z - 1.6) this.atEdge = false
    this.pos.x = x; this.pos.z = z
  }

  /** A spot at your feet, for something small. */
  nearby(): [number, number] {
    const a = this.yaw + (Math.random() - 0.5) * 0.8, [x, , z] = this.allowed(this.pos.x - Math.sin(a) * 2.3, this.pos.z - Math.cos(a) * 2.3)
    return [x, z]
  }

  /** A place straight ahead, and the way to face to look back at you. From above, that is the middle of the view. */
  ahead(d: number): [number, number, number] {
    if (this.mode === 'above') return [this.orbit.x, this.orbit.z, this.orbit.yaw]
    return [this.pos.x - Math.sin(this.yaw) * d, this.pos.z - Math.cos(this.yaw) * d, this.yaw]
  }

  /** Where a new window should appear: in front of you, clear of the others. */
  spot() {
    for (let i = 0; i < 77; i++) {
      const k = i % 11, a = this.yaw + Math.ceil(k / 2) * (k % 2 ? 0.55 : -0.55), r = 3.4 + Math.floor(i / 11) * 2.4
      const x = this.pos.x - Math.sin(a) * r, z = this.pos.z - Math.cos(a) * r
      if (this.room.clear(x, z)) return { x, z, ry: Math.atan2(this.pos.x - x, this.pos.z - z) }
    }
    const [x, z] = onMat(this.pos.x - Math.sin(this.yaw) * 6, this.pos.z - Math.cos(this.yaw) * 6)
    return { x, z, ry: this.yaw }
  }

  get pose() {
    const t = this.stage.camera.rotation
    // Looking down from above, you are still standing where you were.
    if (this.mode === 'above') return { x: this.pos.x, y: EYE, z: this.pos.z, yaw: this.yaw, pitch: 0 }
    return { x: this.stage.camera.position.x, y: this.stage.camera.position.y, z: this.stage.camera.position.z, yaw: t.y, pitch: t.x }
  }

  update(dt: number) {
    const cam = this.stage.camera, was = this.pos.clone()
    const k = (...c: string[]) => c.some((x) => this.keys.has(x))
    if (this.mode === 'walk') {
      const fast = k('ShiftLeft', 'ShiftRight') ? 2.2 : 1
      const f = Number(k('KeyS', 'ArrowDown')) - Number(k('KeyW', 'ArrowUp')), r = Number(k('KeyD')) - Number(k('KeyA'))
      this.yaw += (Number(k('KeyQ', 'ArrowLeft')) - Number(k('KeyE', 'ArrowRight'))) * dt * 1.7
      const n = Math.hypot(f, r) || 1
      this.step((r / n) * dt * 4 * fast, (f / n) * dt * 4 * fast)
      if (this.walkTo) {
        const dx = this.walkTo.x - this.pos.x, dz = this.walkTo.z - this.pos.z, d = Math.hypot(dx, dz)
        const s = Math.min(d, dt * Math.max(3, d * 2.2))
        if (d < 0.05) this.walkTo = null
        else { this.pos.x += (dx / d) * s; this.pos.z += (dz / d) * s }
        // Something in the way: slide round it, or stop if that leads nowhere.
        const wanted = s
        this.stay()
        if (d >= 0.05 && Math.hypot(this.pos.x - was.x, this.pos.z - was.z) < wanted * 0.15) this.walkTo = null
      }
      if (dt > 0) this.toys.kick(this.pos.x, this.pos.z, (this.pos.x - was.x) / dt, (this.pos.z - was.z) / dt, performance.now())
      this.approach(cam, this.pos, this.yaw, this.pitch, ease(12, dt))
    } else if (this.mode === 'above') {
      const o = this.orbit, mv = dt * o.dist * 0.7
      const f = Number(k('KeyS', 'ArrowDown')) - Number(k('KeyW', 'ArrowUp')), r = Number(k('KeyD', 'ArrowRight')) - Number(k('KeyA', 'ArrowLeft'))
      o.x += (Math.cos(o.yaw) * r + Math.sin(o.yaw) * f) * mv; o.z += (-Math.sin(o.yaw) * r + Math.cos(o.yaw) * f) * mv
      ;[o.x, o.z] = onMat(o.x, o.z, 0)
      const c = Math.cos(o.pitch) * o.dist
      this.approach(cam, new THREE.Vector3(o.x + Math.sin(o.yaw) * c, Math.sin(o.pitch) * o.dist, o.z + Math.cos(o.yaw) * c), o.yaw, -o.pitch, ease(7, dt))
    } else {
      const w = this.room.get(this.window!)
      if (!w) { this.mode = 'walk'; this.window = null; this.changed(); return }
      // Stand exactly where one CSS pixel covers one screen pixel (or further back if it would not fit):
      // text is sharp, and widgets that measure the mouse in pixels stay accurate.
      const [fw, fh] = FACE[w.get('type') as keyof typeof FACE]
      const top = 56, bottom = 104
      const s = Math.min(1, (innerHeight - top - bottom) / fh, (innerWidth - 24) / fw)
      const half = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2))
      const d = innerHeight / (2 * half * PX_PER_M * s), ry = w.get('ry')
      const y = w.get('y') - (bottom - top) / 2 / (PX_PER_M * s)
      this.approach(cam, new THREE.Vector3(w.get('x') + Math.sin(ry) * d, y, w.get('z') + Math.cos(ry) * d), ry, 0, ease(9, dt))
    }
    if (this.grab) this.carry()
    const hit = this.cast([...this.room.touchable(), ...this.toys.objects(), ...(this.decor?.objects() ?? []), this.stage.around.catBody, this.stage.scene.getObjectByName('floor')!])
    this.cursor = hit && hit.distance < 30 && Math.abs(this.pointer.x) <= 1 ? hit.point : null
    this.root.style.cursor = this.grab || this.piece?.moved ? 'grabbing' : hit?.object.userData.decor ? 'grab' : hit?.object.userData.handle ? 'grab' : hit?.object.userData.agent || hit?.object.userData.toy || hit?.object.userData.cat ? 'pointer' : ''
  }

  private approach(cam: THREE.PerspectiveCamera, p: THREE.Vector3, yaw: number, pitch: number, k: number) {
    cam.position.lerp(p, k)
    if (cam.position.distanceToSquared(p) < 1e-7) cam.position.copy(p)
    cam.rotation.set(cam.rotation.x + (pitch - cam.rotation.x) * k, turn(cam.rotation.y, yaw, k), 0, 'YXZ')
    if (Math.abs(cam.rotation.x - pitch) < 1e-5) cam.rotation.x = pitch
    cam.updateMatrixWorld()
  }
}
