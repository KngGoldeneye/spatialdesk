import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import * as Y from 'yjs'
import { MAT, MAX_TOYS, TOYS, type ToyKind } from '../shared/protocol.ts'
import type { Sound } from './audio.ts'
import { canvasTexture } from './desk.ts'
import { calm } from './dom.ts'
import { doc } from './net.ts'
import type { Stage } from './scene.ts'

/**
 * Toys roll without a physics server. A push is written once, as a place and a velocity, and every
 * browser works out the same path from it: friction is a formula, and the mat's edge is a mirror.
 */
const toys = doc.getMap<Y.Map<any>>('toys')
const DRAG = 1.1
const RADIUS: Record<ToyKind, number> = { marble: 0.3, duck: 0.42, die: 0.34, plant: 0.4 }
const WEIGHT: Record<ToyKind, number> = { marble: 1, duck: 0.45, die: 0.6, plant: 0.12 }
const num = (v: unknown, or = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : or)
/** Folds a straight path back at the edges, as a bounce does. */
const fold = (v: number, half: number) => { const p = half * 4, m = ((((v + half) % p) + p) % p); return (m > half * 2 ? p - m : m) - half }

const gloss = (color: number) => new THREE.MeshPhysicalMaterial({ color, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.1 })
const MARBLES = ['#2f55a4', '#c2371f', '#25805f', '#8a5a9e', '#e09a1c']

function build(kind: ToyKind, id: string): THREE.Object3D {
  const g = new THREE.Group(), put = (geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); g.add(o); return o }
  const r = RADIUS[kind]
  if (kind === 'marble') {
    const c = MARBLES[parseInt(id, 16) % MARBLES.length || 0]
    const map = canvasTexture(256, 128, (q) => {
      q.fillStyle = '#eef3ef'; q.fillRect(0, 0, 256, 128)
      for (let i = 0; i < 4; i++) {
        q.fillStyle = i % 2 ? '#ffffff' : c; q.beginPath(); q.moveTo(0, i * 32)
        for (let x = 0; x <= 256; x += 8) q.lineTo(x, i * 32 + Math.sin((x / 256) * Math.PI * 4 + i) * 12)
        for (let x = 256; x >= 0; x -= 8) q.lineTo(x, i * 32 + 20 + Math.sin((x / 256) * Math.PI * 4 + i + 1) * 12)
        q.fill()
      }
    })
    put(new THREE.SphereGeometry(r, 40, 28), new THREE.MeshPhysicalMaterial({ map, roughness: 0.05, clearcoat: 1 }))
  } else if (kind === 'duck') {
    const yellow = gloss(0xf7c325), beak = gloss(0xe8742a), eye = gloss(0x1c2423)
    put(new THREE.SphereGeometry(0.4, 32, 24), yellow, 0, -0.06, 0).scale.set(0.9, 0.78, 1.15)
    put(new THREE.SphereGeometry(0.26, 32, 24), yellow, 0, 0.4, 0.2)
    put(new THREE.ConeGeometry(0.2, 0.36, 20), yellow, 0, 0.12, -0.46).rotation.x = -0.9
    put(new THREE.SphereGeometry(0.12, 20, 14), beak, 0, 0.36, 0.45).scale.set(1.1, 0.42, 1.1)
    for (const s of [-1, 1]) {
      put(new THREE.SphereGeometry(0.04, 12, 10), eye, s * 0.13, 0.48, 0.39)
      put(new THREE.SphereGeometry(0.2, 20, 14), yellow, s * 0.33, 0, -0.04).scale.set(0.4, 0.7, 1.15)
    }
  } else if (kind === 'die') {
    const dots: Record<number, number[][]> = { 1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, 1], [-1, 1], [1, -1]], 5: [[-1, -1], [1, 1], [-1, 1], [1, -1], [0, 0]], 6: [[-1, -1], [1, 1], [-1, 1], [1, -1], [-1, 0], [1, 0]] }
    put(new RoundedBoxGeometry(r * 1.7, r * 1.7, r * 1.7, 5, 0.07), gloss(0xf7f5ee))
    const pip = new THREE.CircleGeometry(0.052, 20), ink = new THREE.MeshStandardMaterial({ color: 0x1c2423, roughness: 0.4 }), red = new THREE.MeshStandardMaterial({ color: 0xc2371f, roughness: 0.4 })
    for (const [n, up] of FACES) for (const [a, b] of dots[n]) {
      const o = new THREE.Mesh(pip, n === 1 ? red : ink), q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), up)
      o.quaternion.copy(q); o.position.set(a * 0.145, b * 0.145, r * 0.85 + 0.003).applyQuaternion(q)
      if (n === 1) o.scale.setScalar(1.5)
      g.add(o)
    }
  } else {
    put(new THREE.CylinderGeometry(0.34, 0.25, 0.42, 32), gloss(0xe9e4d4), 0, -0.19, 0)
    put(new THREE.CircleGeometry(0.31, 28), new THREE.MeshStandardMaterial({ color: 0x3b2a1e }), 0, 0.022, 0).rotation.x = -Math.PI / 2
    const leaf = new THREE.SphereGeometry(0.15, 16, 12), green = new THREE.MeshPhysicalMaterial({ color: 0x69b58a, roughness: 0.45, clearcoat: 0.4 })
    for (let ring = 0; ring < 3; ring++) for (let i = 0; i < 7 - ring * 2; i++) {
      const a = (i / (7 - ring * 2)) * Math.PI * 2 + ring * 0.5, d = 0.27 - ring * 0.09, o = put(leaf, green, Math.cos(a) * d, 0.1 + ring * 0.09, Math.sin(a) * d)
      o.scale.set(0.5, 0.34, 1.1); o.rotation.set(-0.5 - ring * 0.25, -a + Math.PI / 2, 0, 'YXZ')
    }
  }
  g.traverse((o) => { o.castShadow = o.receiveShadow = true; o.userData.toy = id })
  return g
}
const FACES: [number, THREE.Vector3][] = [[1, new THREE.Vector3(0, 1, 0)], [6, new THREE.Vector3(0, -1, 0)], [2, new THREE.Vector3(0, 0, 1)], [5, new THREE.Vector3(0, 0, -1)], [3, new THREE.Vector3(1, 0, 0)], [4, new THREE.Vector3(-1, 0, 0)]]
/** How to hold the die so that a number is on top. */
const showing = (n: number) => new THREE.Quaternion().setFromUnitVectors((FACES.find(([k]) => k === n) ?? FACES[0])[1], new THREE.Vector3(0, 1, 0))

interface Item { toy: Y.Map<any>; kind: ToyKind; obj: THREE.Object3D; seen: number; t: number; x: number; z: number; from: THREE.Quaternion }

export class Toys {
  items = new Map<string, Item>()
  sound: Sound | null = null
  /** Called when a die that you rolled comes to rest. */
  rolled: (n: number) => void = () => {}
  private mine = new Set<string>()
  private kicked = 0
  private held: string | null = null

  constructor(private stage: Stage) { toys.observeDeep(() => this.sync()); this.sync() }

  private sync() {
    for (const [id, toy] of toys) {
      if (!(toy instanceof Y.Map) || !TOYS.includes(toy.get('kind'))) continue
      let it = this.items.get(id)
      if (!it) {
        const obj = build(toy.get('kind'), id)
        // Whatever it was doing before we arrived is over by now.
        it = { toy, kind: toy.get('kind'), obj, seen: num(toy.get('n')), t: 99, x: 0, z: 0, from: new THREE.Quaternion() }
        this.items.set(id, it)
        this.stage.scene.add(obj)
      } else if (it.seen !== num(toy.get('n'))) {
        it.seen = num(toy.get('n')); it.t = 0; it.from.copy(it.obj.quaternion)
        if (it.kind === 'duck') this.sound?.squeak(it.x, 0.4, it.z)
        else this.sound?.knock(it.x, 0.3, it.z, it.kind === 'marble' ? 2100 : 700)
      }
    }
    for (const [id, it] of this.items) if (toys.get(id) !== it.toy) {
      this.stage.scene.remove(it.obj)
      it.obj.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); o.material.map?.dispose(); o.material.dispose() } })
      this.items.delete(id)
    }
  }

  get count() { return toys.size }
  objects() { return [...this.items.values()].map((i) => i.obj) }
  at(id: string) { return this.items.get(id) }

  add(kind: ToyKind, x: number, z: number): boolean {
    if (toys.size >= MAX_TOYS) return false
    const t = new Y.Map<any>()
    doc.transact(() => { for (const [k, v] of Object.entries({ kind, x, z, vx: 0, vz: 0, n: 0, face: 1 })) t.set(k, v); toys.set(crypto.randomUUID().slice(0, 8), t) })
    return true
  }
  remove(id: string) { toys.delete(id) }
  clear() { doc.transact(() => { for (const id of [...toys.keys()]) toys.delete(id) }) }

  /** Sends a toy rolling. Dice also choose a number. */
  push(id: string, vx: number, vz: number) {
    const it = this.items.get(id)
    if (!it) return
    const w = WEIGHT[it.kind], face = 1 + Math.floor(Math.random() * 6)
    if (it.kind === 'die') this.mine.add(id)
    doc.transact(() => { for (const [k, v] of Object.entries({ x: it.x, z: it.z, vx: vx * w, vz: vz * w, n: it.seen + 1, face })) it.toy.set(k, v) })
  }
  hold(id: string | null) { this.held = id }
  /** Carries a toy. Dropping it past the edge of the mat takes it away. */
  carry(id: string, x: number, z: number, done: boolean) {
    const it = this.items.get(id)
    if (!it) return
    it.x = x; it.z = z; it.t = 99
    it.obj.position.set(x, RADIUS[it.kind] + (done ? 0 : 0.35), z)
    if (!done) return
    this.held = null
    if (Math.abs(x) > MAT.x || Math.abs(z) > MAT.z) this.remove(id)
    else doc.transact(() => { for (const [k, v] of Object.entries({ x, z, vx: 0, vz: 0 })) it.toy.set(k, v) })
  }

  /** Walking into something kicks it along. */
  kick(x: number, z: number, vx: number, vz: number, now: number) {
    const speed = Math.hypot(vx, vz)
    if (speed < 0.8 || now - this.kicked < 220) return
    for (const [id, it] of this.items) {
      const dx = it.x - x, dz = it.z - z, d = Math.hypot(dx, dz)
      if (d > RADIUS[it.kind] + 0.34 || d < 1e-3 || dx * vx + dz * vz < 0) continue
      this.kicked = now
      const go = Math.min(speed, 9) * 1.9
      this.push(id, (dx / d) * go, (dz / d) * go)
    }
  }

  update(dt: number) {
    for (const [id, it] of this.items) {
      if (id === this.held) continue
      const { toy, kind, obj } = it, r = RADIUS[kind]
      it.t += dt
      const t = calm ? 99 : it.t, k = (1 - Math.exp(-DRAG * t)) / DRAG
      const [px, pz] = [it.x, it.z]
      it.x = fold(num(toy.get('x')) + num(toy.get('vx')) * k, MAT.x - r)
      it.z = fold(num(toy.get('z')) + num(toy.get('vz')) * k, MAT.z - r)
      const dx = it.x - px, dz = it.z - pz, moved = Math.hypot(dx, dz)
      let y = r
      if (kind === 'marble') { if (moved > 1e-5 && moved < 2) obj.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(dz / moved, 0, -dx / moved), moved / r)) }
      else if (kind === 'die') {
        y = r * 0.85
        const to = showing(num(toy.get('face'), 1)), a = Math.min(t / 1.05, 1)
        if (a < 1) {
          y += Math.abs(Math.cos(a * Math.PI * 2.5)) * (1 - a) * 1.5
          const left = (1 - a) ** 1.6
          obj.quaternion.copy(it.from).slerp(to, 1 - left).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(left * 15, left * 11, left * 7)))
        } else {
          obj.quaternion.copy(to)
          if (this.mine.delete(id)) this.rolled(num(toy.get('face'), 1))
        }
      } else if (kind === 'duck') {
        const s = t < 0.5 ? Math.sin(t * 25) * (0.5 - t) * 0.5 : 0
        obj.scale.set(1 + s * 0.5, 1 - s, 1 + s * 0.5)
        y = r * 0.9 * (1 - s)
        if (moved > 0.004 && moved < 2) obj.rotation.y = Math.atan2(dx, dz)
        obj.rotation.z = Math.sin(t * 9) * Math.exp(-t * 1.5) * 0.25
      }
      obj.position.set(it.x, y, it.z)
    }
  }
}
