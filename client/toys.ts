import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import * as Y from 'yjs'
import { MAT, MAX_TOYS, TOYS, type ToyKind } from '../shared/protocol.ts'
import type { Sound } from './audio.ts'
import { canvasTexture } from './desk.ts'
import { calm } from './dom.ts'
import { doc } from './net.ts'
import type { Stage } from './scene.ts'
import { PICKS, TRICKS } from './toybox.ts'

/**
 * Toys roll without a physics server. A push is written once, as a place and a velocity, and every
 * browser works out the same path from it: friction is a formula, and the mat's edge is a mirror.
 */
const toys = doc.getMap<Y.Map<any>>('toys')
/** Size, how far a push sends it, and how quickly it slows. */
const KIND: Record<ToyKind, { r: number; go: number; drag: number }> = {
  marble: { r: 0.3, go: 1, drag: 1.1 }, ball: { r: 0.85, go: 1.35, drag: 0.8 }, duck: { r: 0.42, go: 0.45, drag: 1.1 }, car: { r: 0.3, go: 2.2, drag: 0.7 },
  rocket: { r: 0.3, go: 0.5, drag: 0.5 }, top: { r: 0.42, go: 0.25, drag: 0.4 }, die: { r: 0.34, go: 0.6, drag: 1.1 }, xylophone: { r: 0.5, go: 0, drag: 1 }, lantern: { r: 0.42, go: 0, drag: 1 }, plant: { r: 0.4, go: 0.12, drag: 1.1 },
  drum: { r: 0.5, go: 0, drag: 1 }, robot: { r: 0.45, go: 0.75, drag: 0.5 }, ufo: { r: 0.6, go: 0, drag: 1 }, fireworks: { r: 0.5, go: 0, drag: 1 }, bubbles: { r: 0.4, go: 0, drag: 1 },
  jackbox: { r: 0.45, go: 0, drag: 1 }, train: { r: 1.5, go: 0, drag: 1 }, bowling: { r: 1, go: 0, drag: 1 }, cradle: { r: 0.6, go: 0, drag: 1 }, cube: { r: 0.4, go: 0, drag: 1 }, dinosaur: { r: 0.5, go: 0.7, drag: 0.5 }, balloon: { r: 0.3, go: 0, drag: 1 },
  disco: { r: 0.4, go: 0, drag: 1 }, gumball: { r: 0.4, go: 0, drag: 1 }, magicball: { r: 0.46, go: 0.3, drag: 1.2 }, snowglobe: { r: 0.5, go: 0, drag: 1 },
}
const FLIGHT = 6.5 // seconds from lift-off to landing
const BARS = [523.25, 587.33, 659.25, 698.46, 783.99, 880, 987.77, 1046.5]
const RAINBOW = [0xd8432f, 0xe8812e, 0xf2c230, 0x57a84f, 0x2f9c95, 0x2f6fbf, 0x5a4fa8, 0xa84f96]
const GLOWS = [0xffb45e, 0xff6b8a, 0x6fd3ff, 0x8dff9e, 0xc79bff]
const num = (v: unknown, or = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : or)
/** Folds a straight path back at the edges, as a bounce does. */
const fold = (v: number, half: number) => { const p = half * 4, m = ((((v + half) % p) + p) % p); return (m > half * 2 ? p - m : m) - half }

let glowMap: THREE.Texture | null = null
const GLOW = () => (glowMap ??= canvasTexture(128, 128, (g) => { const r = g.createRadialGradient(64, 64, 0, 64, 64, 64); r.addColorStop(0, 'rgba(255,255,255,.9)'); r.addColorStop(0.3, 'rgba(255,255,255,.32)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 128, 128) }))
const gloss = (color: number) => new THREE.MeshPhysicalMaterial({ color, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.1 })
const MARBLES = ['#2f55a4', '#c2371f', '#25805f', '#8a5a9e', '#e09a1c']

function build(kind: ToyKind, id: string): THREE.Object3D {
  const g = new THREE.Group(), put = (geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); g.add(o); return o }
  const r = KIND[kind].r
  if (TRICKS[kind]) TRICKS[kind].build(g, put, id)
  else if (kind === 'marble') {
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
  } else if (kind === 'ball') {
    const map = canvasTexture(512, 64, (q) => { ['#f4f1e6', '#d8432f', '#f4f1e6', '#f2c230', '#f4f1e6', '#2f6fbf'].forEach((c, i) => { q.fillStyle = c; q.fillRect((i * 512) / 6, 0, 86, 64) }) })
    put(new THREE.SphereGeometry(r, 48, 32), new THREE.MeshPhysicalMaterial({ map, roughness: 0.35, clearcoat: 0.6 }))
    for (const s of [-1, 1]) put(new THREE.CylinderGeometry(0.16, 0.16, 0.03, 24), gloss(0xf4f1e6), 0, s * r * 0.985, 0)
  } else if (kind === 'car') {
    const red = gloss([0xc2371f, 0x2f6fbf, 0xe8a51e, 0x25805f][parseInt(id, 16) % 4 || 0]), dark = new THREE.MeshStandardMaterial({ color: 0x1c2423, roughness: 0.7 }), chrome = new THREE.MeshStandardMaterial({ color: 0xd6dcdc, metalness: 1, roughness: 0.2 })
    put(new RoundedBoxGeometry(0.72, 0.28, 1.36, 5, 0.11), red, 0, 0.03, 0)
    put(new RoundedBoxGeometry(0.6, 0.3, 0.66, 5, 0.13), new THREE.MeshPhysicalMaterial({ color: 0x9fd0e0, roughness: 0.05, clearcoat: 1 }), 0, 0.26, -0.06)
    put(new RoundedBoxGeometry(0.54, 0.07, 0.56, 4, 0.03), red, 0, 0.42, -0.06)
    for (const z of [0.43, -0.43]) for (const x of [-0.37, 0.37]) {
      const w = put(new THREE.CylinderGeometry(0.19, 0.19, 0.14, 28), dark, x, -0.11, z); w.rotation.z = Math.PI / 2; w.userData.wheel = true
      const hub = put(new THREE.CylinderGeometry(0.09, 0.09, 0.15, 6), chrome, x, -0.11, z); hub.rotation.z = Math.PI / 2; hub.userData.wheel = true
    }
    for (const x of [-0.22, 0.22]) put(new THREE.SphereGeometry(0.07, 16, 12), new THREE.MeshStandardMaterial({ color: 0xfff6d8, emissive: 0xffe2a0, emissiveIntensity: 1.4 }), x, 0.06, 0.67)
    const key = new THREE.Group(); key.position.set(0, 0.14, -0.76); key.userData.key = true
    for (const x of [-0.11, 0.11]) { const o = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.03, 10, 24), chrome); o.position.set(x, 0, -0.06); key.add(o) }
    g.add(key)
  } else if (kind === 'rocket') {
    const white = gloss(0xf4f1e6), red = gloss(0xc2371f)
    put(new THREE.LatheGeometry([[0, 1.55], [0.1, 1.38], [0.22, 1.08], [0.29, 0.7], [0.29, 0.25], [0.2, -0.1], [0, -0.1]].reverse().map(([x, y]) => new THREE.Vector2(x, y)), 40), white)
    put(new THREE.LatheGeometry([[0, 1.57], [0.1, 1.4], [0.215, 1.1], [0.225, 1.1], [0, 1.1]].reverse().map(([x, y]) => new THREE.Vector2(x * 1.03, y)), 40), red)
    put(new THREE.TorusGeometry(0.13, 0.035, 12, 32), red, 0, 0.72, 0.28); put(new THREE.CircleGeometry(0.12, 28), new THREE.MeshPhysicalMaterial({ color: 0x3f86b8, roughness: 0.05, clearcoat: 1 }), 0, 0.72, 0.29)
    const fin = new THREE.Shape(); fin.moveTo(0, 0.42); fin.quadraticCurveTo(0.34, 0.2, 0.36, -0.28); fin.lineTo(0.2, -0.18); fin.lineTo(0, -0.02)
    for (let i = 0; i < 4; i++) { const a = (i * Math.PI) / 2 + Math.PI / 4, o = put(new THREE.ExtrudeGeometry(fin, { depth: 0.05, bevelEnabled: false }), red, Math.cos(a) * 0.2, 0, -Math.sin(a) * 0.2); o.rotation.y = a }
    const flame = put(new THREE.ConeGeometry(0.17, 0.95, 20, 1, true), new THREE.MeshBasicMaterial({ color: 0xffb13d, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }), 0, -0.55, 0)
    flame.rotation.x = Math.PI; flame.visible = false; flame.userData.flame = true
  } else if (kind === 'top') {
    const spin = new THREE.Group(); spin.userData.spin = true
    const map = canvasTexture(256, 64, (q) => { for (let i = 0; i < 8; i++) { q.fillStyle = '#' + RAINBOW[i].toString(16).padStart(6, '0'); q.fillRect(i * 32, 0, 33, 64) } })
    const body = new THREE.Mesh(new THREE.LatheGeometry([[0, -0.42], [0.05, -0.38], [0.2, -0.16], [0.44, 0.04], [0.45, 0.12], [0.2, 0.2], [0.07, 0.24], [0.055, 0.5], [0.09, 0.54], [0, 0.56]].map(([x, y]) => new THREE.Vector2(x, y)), 48), new THREE.MeshPhysicalMaterial({ map, roughness: 0.25, clearcoat: 1 }))
    spin.add(body); g.add(spin)
  } else if (kind === 'xylophone') {
    const wood = new THREE.MeshStandardMaterial({ color: 0xa8703f, roughness: 0.6 })
    for (const s of [-1, 1]) { const rail = put(new RoundedBoxGeometry(2.5, 0.12, 0.12, 3, 0.03), wood, 0, -0.42, s * 0.34); rail.rotation.y = s * 0.085 }
    RAINBOW.forEach((c, i) => {
      const bar = put(new RoundedBoxGeometry(0.25, 0.07, 1.25 - i * 0.075, 3, 0.03), gloss(c), (i - 3.5) * 0.3, -0.31, 0); bar.userData.bar = i
      for (const s of [-1, 1]) { const pin = new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 8), new THREE.MeshStandardMaterial({ color: 0xe8ecec, metalness: 1, roughness: 0.25 })); pin.position.set(0, 0.04, s * (0.5 - i * 0.028)); pin.userData.bar = i; bar.add(pin) }
    })
  } else if (kind === 'lantern') {
    const metal = new THREE.MeshStandardMaterial({ color: 0x2b3032, metalness: 0.8, roughness: 0.4 })
    for (const y of [-0.38, 0.36]) put(new THREE.CylinderGeometry(0.33, 0.36, 0.08, 6), metal, 0, y, 0)
    put(new THREE.ConeGeometry(0.34, 0.24, 6), metal, 0, 0.51, 0); put(new THREE.TorusGeometry(0.12, 0.022, 8, 24), metal, 0, 0.72, 0)
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; put(new THREE.CylinderGeometry(0.02, 0.02, 0.72, 6), metal, Math.sin(a) * 0.3, 0, Math.cos(a) * 0.3) }
    const core = put(new THREE.CapsuleGeometry(0.15, 0.22, 8, 20), new THREE.MeshBasicMaterial({ toneMapped: false }), 0, -0.02, 0); core.userData.glow = true
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOW(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })); halo.userData.glow = halo.userData.halo = true; halo.scale.setScalar(2.6); g.add(halo)
    const pool = put(new THREE.PlaneGeometry(7, 7), new THREE.MeshBasicMaterial({ map: GLOW(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), 0, -0.405, 0); pool.rotation.x = -Math.PI / 2; pool.userData.glow = pool.userData.pool = true
  } else {
    put(new THREE.CylinderGeometry(0.34, 0.25, 0.42, 32), gloss(0xe9e4d4), 0, -0.19, 0)
    put(new THREE.CircleGeometry(0.31, 28), new THREE.MeshStandardMaterial({ color: 0x3b2a1e }), 0, 0.022, 0).rotation.x = -Math.PI / 2
    const leaf = new THREE.SphereGeometry(0.15, 16, 12), green = new THREE.MeshPhysicalMaterial({ color: 0x69b58a, roughness: 0.45, clearcoat: 0.4 })
    for (let ring = 0; ring < 3; ring++) for (let i = 0; i < 7 - ring * 2; i++) {
      const a = (i / (7 - ring * 2)) * Math.PI * 2 + ring * 0.5, d = 0.27 - ring * 0.09, o = put(leaf, green, Math.cos(a) * d, 0.1 + ring * 0.09, Math.sin(a) * d)
      o.scale.set(0.5, 0.34, 1.1); o.rotation.set(-0.5 - ring * 0.25, -a + Math.PI / 2, 0, 'YXZ')
    }
  }
  g.traverse((o) => { o.castShadow = o.receiveShadow = !o.userData.glow && !o.userData.flame && !o.userData.unlit; o.userData.toy = id; if (o.userData.ghost || o.userData.pool || o.userData.halo || o.userData.part === 'beam' || o.userData.part === 'answer' || o.userData.part === 'snow') o.raycast = () => {} }) // light cannot be touched
  return g
}
const FACES: [number, THREE.Vector3][] = [[1, new THREE.Vector3(0, 1, 0)], [6, new THREE.Vector3(0, -1, 0)], [2, new THREE.Vector3(0, 0, 1)], [5, new THREE.Vector3(0, 0, -1)], [3, new THREE.Vector3(1, 0, 0)], [4, new THREE.Vector3(-1, 0, 0)]]
/** How to hold the die so that a number is on top. */
const showing = (n: number) => new THREE.Quaternion().setFromUnitVectors((FACES.find(([k]) => k === n) ?? FACES[0])[1], new THREE.Vector3(0, 1, 0))

interface Item { toy: Y.Map<any>; kind: ToyKind; obj: THREE.Object3D; seen: number; t: number; x: number; z: number; from: THREE.Quaternion }

export class Toys {
  items = new Map<string, Item>()
  sound: Sound | null = null
  beat: () => number | null = () => null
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
        this.noise(it)
        this.stage.desk.splash(it.x, it.z, it.kind === 'rocket' ? 2.2 : 1.2)
      }
    }
    for (const [id, it] of this.items) if (toys.get(id) !== it.toy) {
      this.stage.scene.remove(it.obj)
      it.obj.traverse((o) => { o.userData.label?.dispose(); if (o instanceof THREE.Mesh) { o.geometry.dispose(); for (const m of [o.material].flat()) { if (m.map !== glowMap) m.map?.dispose(); m.dispose() } } })
      this.items.delete(id)
    }
  }

  private noise({ kind, x, z, toy }: Item) {
    const s = this.sound
    if (kind === 'duck') s?.squeak(x, 0.4, z)
    else if (kind === 'xylophone') s?.chime(x, 0.3, z, BARS[num(toy.get('face')) % 8])
    else if (kind === 'rocket') s?.roar(x, 0.5, z)
    else if (kind === 'car') s?.ratchet(x, 0.3, z)
    else if (kind === 'lantern') s?.chime(x, 0.5, z, 1318)
    else if (kind === 'drum') s?.drum(x, 0.4, z)
    else if (kind === 'robot') s?.beeps(x, 0.6, z)
    else if (kind === 'ufo') s?.warble(x, 1.2, z)
    else if (kind === 'jackbox') s?.jingle(x, 0.4, z)
    else if (kind === 'magicball' || kind === 'snowglobe') s?.chime(x, 0.5, z, kind === 'snowglobe' ? 1568 : 392)
    else if (kind === 'train') s?.whistle(x, 0.5, z)
    else if (kind === 'bowling') s?.strike(x, 0.3, z)
    else if (kind === 'cradle') s?.clacks(x, 0.5, z)
    else if (kind === 'cube') s?.clicks(x, 0.5, z)
    else if (kind === 'dinosaur') s?.growl(x, 0.8, z)
    else if (kind === 'balloon') s?.roar(x, 1, z)
    else if (kind === 'disco') s?.chime(x, 2, z, 1046)
    else if (kind === 'gumball' || kind === 'bubbles') s?.ratchet(x, 0.4, z)
    else s?.knock(x, 0.3, z, { marble: 2100, ball: 260, top: 1500 }[kind as string] ?? 700)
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
  push(id: string, vx: number, vz: number, bar?: number) {
    const it = this.items.get(id)
    if (!it) return
    if ((it.kind === 'fireworks' && it.t < 6.5) || (it.kind === 'bowling' && it.t < 5.6) || (it.kind === 'balloon' && it.t < 18) || (it.kind === 'cube' && it.t < 5.5)) return // one show at a time
    const w = KIND[it.kind].go, face = it.kind === 'xylophone' ? bar ?? Math.floor(Math.random() * 8) : it.kind === 'lantern' ? (num(it.toy.get('face')) + 1) % GLOWS.length : PICKS[it.kind] ? Math.floor(Math.random() * PICKS[it.kind]!) : 1 + Math.floor(Math.random() * 6)
    if (it.kind === 'rocket' && it.t < FLIGHT) return // already in the air
    if (it.kind === 'die') this.mine.add(id)
    doc.transact(() => { for (const [k, v] of Object.entries({ x: it.x, z: it.z, vx: vx * w, vz: vz * w, n: it.seen + 1, face })) it.toy.set(k, v) })
  }
  hold(id: string | null) { this.held = id }
  /** Carries a toy. Dropping it past the edge of the mat takes it away. */
  carry(id: string, x: number, z: number, done: boolean) {
    const it = this.items.get(id)
    if (!it) return
    it.x = x; it.z = z; it.t = 99
    it.obj.position.set(x, Math.max(KIND[it.kind].r, 0.42) + (done ? 0 : 0.35), z)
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
      if (it.kind === 'lantern' || (it.kind === 'rocket' && it.t < FLIGHT)) continue
      if (d > KIND[it.kind].r + 0.34 || d < 1e-3 || dx * vx + dz * vz < 0) continue
      this.kicked = now
      const go = Math.min(speed, 9) * 1.9
      this.push(id, (dx / d) * go, (dz / d) * go)
    }
  }

  private clock = 0
  private smoke: { s: THREE.Sprite; age: number; life: number; float?: boolean }[] = []
  private bursts: { p: THREE.Points; v: Float32Array; age: number }[] = []
  private soap: THREE.Texture | null = null
  private puff = (kind: 'bubble' | 'spark' | 'smoke', x: number, y: number, z: number) => {
    if (this.smoke.length > 160) return
    const r = Math.random
    if (kind === 'spark') {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOW(), color: 0xffcf7a, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }))
      s.position.set(x, y, z); s.userData = { v: [0, -0.6, 0], size: [0.5, 0], glow: 0.9 }
      this.smoke.push({ s, age: 0, life: 0.6 }); this.stage.scene.add(s)
      return
    }
    if (kind === 'smoke') {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOW(), color: 0xe8eced, transparent: true, depthWrite: false }))
      s.position.set(x, y, z); s.userData = { v: [(r() - 0.5) * 0.3, 0.7, (r() - 0.5) * 0.3], size: [0.16, 0.7], glow: 0.5 }
      this.smoke.push({ s, age: 0, life: 1.4 }); this.stage.scene.add(s)
      return
    }
    this.soap ??= canvasTexture(128, 128, (g) => {
      const c = g.createRadialGradient(64, 64, 40, 64, 64, 62); c.addColorStop(0, 'rgba(255,255,255,0)'); c.addColorStop(0.7, 'rgba(190,225,255,.28)'); c.addColorStop(0.9, 'rgba(255,190,235,.75)'); c.addColorStop(1, 'rgba(190,255,235,0)')
      g.fillStyle = c; g.fillRect(0, 0, 128, 128); g.fillStyle = 'rgba(255,255,255,.9)'; g.beginPath(); g.ellipse(42, 38, 11, 6, -0.7, 0, 7); g.fill()
    })
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.soap, transparent: true, depthWrite: false })), size = 0.16 + r() * 0.42
    s.position.set(x + (r() - 0.5) * 0.3, y, z + (r() - 0.5) * 0.3); s.userData = { v: [(r() - 0.5) * 1.1, 0.7 + r() * 0.6, (r() - 0.5) * 1.1], size: [size, size], glow: 1, sway: r() * 7 }
    this.smoke.push({ s, age: 0, life: 4 + r() * 4, float: true }); this.stage.scene.add(s)
  }
  /** A shell going off. The same seed makes the same shape for everyone. */
  private burst = (x: number, y: number, z: number, hue: number, seed: number) => {
    const n = 130, v = new Float32Array(n * 3), g = new THREE.BufferGeometry()
    let k = seed * 7919 + 13
    const r = () => { k = (k * 16807) % 2147483647; return Math.abs(k) / 2147483647 }
    for (let i = 0; i < n; i++) { const a = r() * Math.PI * 2, c = r() * 2 - 1, q = Math.sqrt(1 - c * c), sp = (seed % 3 ? 5.2 : 3 + (i % 2) * 3.4) * (0.9 + r() * 0.2); v.set([Math.cos(a) * q * sp, c * sp, Math.sin(a) * q * sp], i * 3) }
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3))
    const p = new THREE.Points(g, new THREE.PointsMaterial({ map: GLOW(), color: new THREE.Color().setHSL(hue / 360, 0.9, 0.62), size: 0.55, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }))
    p.position.set(x, y, z); p.frustumCulled = false
    this.bursts.push({ p, v, age: 0 }); this.stage.scene.add(p)
    this.stage.desk.splash(x, z, 1.6)
  }
  /** Rumble, climb, turn over at the top, and come down on a tail of fire. Returns the height. */
  private fly(it: Item, t: number, dt: number, rest: number): number {
    const flame = it.obj.children.find((o) => o.userData.flame)!
    const up = THREE.MathUtils.clamp((t - 0.7) / (FLIGHT - 0.7), 0, 1), h = Math.sin(up * Math.PI) ** 1.3 * 15
    const burning = t < FLIGHT && (up < 0.42 || up > 0.72)
    flame.visible = burning
    if (burning) { const f = 0.75 + Math.random() * 0.5; flame.scale.set(f, f * (t < 0.7 ? 0.5 : 1.2), f) }
    it.obj.rotation.set(Math.sin(t * 31) * (t < 0.7 ? 0.05 : 0.012), up * Math.PI * 4, Math.sin(up * Math.PI * 2) * 0.16)
    if (burning && dt > 0 && this.smoke.length < 70) for (let i = 0; i < 2; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOW(), color: h < 1.5 ? 0xffd9a8 : 0xdfe4e6, transparent: true, depthWrite: false }))
      s.position.set(it.x + (Math.random() - 0.5) * 0.4, Math.max(0.15, h - 0.5), it.z + (Math.random() - 0.5) * 0.4)
      s.userData.v = h < 1.5 ? [(Math.random() - 0.5) * 3, 0.3, (Math.random() - 0.5) * 3] : [(Math.random() - 0.5) * 0.5, -0.5, (Math.random() - 0.5) * 0.5]
      this.smoke.push({ s, age: 0, life: 1.7 }); this.stage.scene.add(s)
    }
    return rest + h
  }
  private drift(dt: number) {
    this.smoke = this.smoke.filter((p) => {
      p.age += dt
      const k = p.age / p.life, { v: [x, y, z], size, glow, sway } = p.s.userData
      if (k >= 1) { this.stage.scene.remove(p.s); p.s.material.dispose(); return false }
      p.s.position.x += x * dt; p.s.position.y += y * dt; p.s.position.z += z * dt
      if (p.float) { p.s.position.x += Math.sin(p.age * 1.6 + sway) * dt * 0.35; p.s.scale.setScalar(size[0] * Math.min(1, p.age * 4) * (k > 0.97 ? 1.35 : 1)); p.s.material.opacity = k > 0.97 ? 0.4 : 1 }
      else if (size) { p.s.scale.setScalar(size[0] + (size[1] - size[0]) * k); p.s.material.opacity = glow * (1 - k) }
      else { p.s.scale.setScalar(0.5 + k * 1.9); p.s.material.opacity = (1 - k) * 0.5 }
      return true
    })
    this.bursts = this.bursts.filter((b) => {
      b.age += dt
      if (b.age > 2.1) { this.stage.scene.remove(b.p); b.p.geometry.dispose(); (b.p.material as THREE.Material).dispose(); return false }
      const pos = b.p.geometry.getAttribute('position') as THREE.BufferAttribute, k = (1 - Math.exp(-2.1 * b.age)) / 2.1, drop = b.age * b.age * 0.9
      for (let i = 0; i < pos.count; i++) pos.setXYZ(i, b.v[i * 3] * k, b.v[i * 3 + 1] * k - drop, b.v[i * 3 + 2] * k)
      pos.needsUpdate = true
      const m = b.p.material as THREE.PointsMaterial, f = b.age / 2.1
      m.opacity = f > 0.55 ? (1 - f) / 0.45 * (0.65 + Math.random() * 0.35) : 1
      return true
    })
  }

  update(dt: number) {
    this.clock += dt
    this.drift(dt)
    for (const [id, it] of this.items) {
      if (id === this.held) continue
      const { toy, kind, obj } = it, { r, drag: DRAG } = KIND[kind]
      it.t += dt
      const t = calm ? 99 : it.t, k = (1 - Math.exp(-DRAG * t)) / DRAG
      const [px, pz] = [it.x, it.z]
      it.x = fold(num(toy.get('x')) + num(toy.get('vx')) * k, MAT.x - r)
      it.z = fold(num(toy.get('z')) + num(toy.get('vz')) * k, MAT.z - r)
      const dx = it.x - px, dz = it.z - pz, moved = Math.hypot(dx, dz)
      let y = r
      const trick = TRICKS[kind]
      if (trick) {
        y = trick.move({ obj, t, dt, face: num(toy.get('face')), moved, dx, dz, x: it.x, z: it.z, clock: this.clock, evening: this.stage.evening, beat: this.beat(), puff: this.puff, burst: this.burst, boom: (bx, by, bz) => this.sound?.boom(bx, by, bz) })
        obj.position.set(it.x, y, it.z)
        continue
      }
      if (kind === 'marble' || kind === 'ball') { if (moved > 1e-5 && moved < 2) obj.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(dz / moved, 0, -dx / moved), moved / r)) }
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
      } else if (kind === 'car') {
        if (moved > 0.002 && moved < 2) {
          obj.rotation.y = Math.atan2(dx, dz)
          obj.traverse((o) => { if (o.userData.wheel) o.rotation.x += moved / 0.19; if (o.userData.key) o.rotation.z -= moved * 2.5 })
        }
      } else if (kind === 'rocket') y = this.fly(it, t, dt, 0.28)
      else if (kind === 'top') {
        const whirl = Math.max(0, 1 - t / 9), lean = whirl > 0.35 ? 0.05 : 0.05 + (0.35 - whirl) * 2.75
        obj.children[0].rotation.y += whirl * 34 * dt
        const a = t * (3 + (1 - whirl) * 5) * Math.min(1, whirl * 8 + 0.0001)
        obj.rotation.set(Math.cos(a) * lean, 0, Math.sin(a) * lean)
        y = 0.43 - Math.max(0, lean - 0.05) * 0.06
      } else if (kind === 'xylophone') {
        const hit = num(toy.get('face')) % 8
        for (const o of obj.children) if (o.userData.bar !== undefined) o.position.y = -0.31 - (o.userData.bar === hit && t < 0.5 ? Math.sin(t * 40) * Math.exp(-t * 9) * 0.06 : 0)
        y = 0.48
      } else if (kind === 'lantern') {
        const c = GLOWS[num(toy.get('face')) % GLOWS.length], night = this.stage.evening ? 1 : 0.3, flicker = 0.9 + Math.sin(this.clock * 7 + it.x * 9) * 0.04 + Math.sin(this.clock * 17) * 0.03
        for (const o of obj.children) if (o.userData.glow) {
          const m = (o as THREE.Mesh).material as THREE.MeshBasicMaterial
          m.color.set(c)
          if (o.userData.halo) m.opacity = night * 0.75 * flicker
          else if (o.userData.pool) m.opacity = night * 0.5 * flicker
        }
      }
      obj.position.set(it.x, y, it.z)
    }
  }
}
