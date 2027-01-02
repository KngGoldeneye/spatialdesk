import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import type { ToyKind } from '../shared/protocol.ts'
import { canvasTexture } from './desk.ts'
import { Label } from './scene.ts'
import { MORE_TRICKS } from './toybox2.ts'

/** The toys that do a trick when tapped, rather than just roll. Each has a way to be built and a way to move. */
export interface Act {
  obj: THREE.Object3D
  /** Seconds since it was last set off, and since the last frame. */
  t: number; dt: number
  /** What the tapper's browser picked at random, so everyone sees the same outcome. */
  face: number
  /** How far it rolled this frame. */
  moved: number; dx: number; dz: number
  x: number; z: number
  clock: number
  evening: boolean
  /** Counts beats while a radio plays, else null. */
  beat: number | null
  puff(kind: 'bubble' | 'spark' | 'smoke', x: number, y: number, z: number): void
  burst(x: number, y: number, z: number, hue: number, seed: number): void
  boom(x: number, y: number, z: number): void
}
type Put = (geo: THREE.BufferGeometry, m: THREE.Material, x?: number, y?: number, z?: number) => THREE.Mesh
export interface Trick { build(g: THREE.Group, put: Put, id: string): void; move(a: Act): number }

const gloss = (color: number) => new THREE.MeshPhysicalMaterial({ color, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.1 })
const metal = (color = 0xcfd6d6) => new THREE.MeshStandardMaterial({ color, metalness: 1, roughness: 0.25 })
const matte = (color: number) => new THREE.MeshStandardMaterial({ color, roughness: 0.7 })
const lamp = (color: number) => new THREE.MeshBasicMaterial({ color, toneMapped: false })
const V = (x: number, y: number) => new THREE.Vector2(x, y)
const part = (g: THREE.Object3D, name: string): any => { let hit: THREE.Object3D | undefined; g.traverse((o) => { if (o.userData.part === name) hit = o }); return hit }
const named = <T extends THREE.Object3D>(o: T, name: string) => { o.userData.part = name; return o }
const clamp = THREE.MathUtils.clamp

export const ANSWERS = ['Yes, definitely', 'Ask again later', 'No way', 'Very likely', 'Ask the cat', 'Not today', 'Absolutely!', 'Better not say', 'Owl says yes', 'Doubtful', 'Of course', 'Try a snack first']
export const PICKS: Partial<Record<ToyKind, number>> = { magicball: ANSWERS.length, drum: 2, fireworks: 1000, ufo: 2, bowling: 1000, cube: 1000, cradle: 3, gumball: 18 }
const SHOW = 7 // seconds of fireworks

export const TRICKS: Partial<Record<ToyKind, Trick>> = {
  ...MORE_TRICKS,
  drum: {
    build(g, put) {
      put(new THREE.CylinderGeometry(0.5, 0.5, 0.52, 40, 1, true), gloss(0xc2371f))
      for (const y of [-0.27, 0.27]) { put(new THREE.TorusGeometry(0.505, 0.035, 12, 48), metal(0xe6c15a), 0, y, 0).rotation.x = Math.PI / 2 }
      named(put(new THREE.CylinderGeometry(0.49, 0.49, 0.02, 40), matte(0xf4efe0), 0, 0.27, 0), 'skin')
      for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2, r = put(new THREE.CylinderGeometry(0.012, 0.012, 0.56, 6), matte(0xf4efe0), Math.sin(a) * 0.512, 0, Math.cos(a) * 0.512); r.rotation.set(0, a, i % 2 ? 0.34 : -0.34) }
      for (const s of [-1, 1]) {
        const stick = named(new THREE.Group(), s < 0 ? 'left' : 'right'); stick.position.set(s * 0.52, 0.42, 0.3); stick.rotation.y = s * 0.75
        const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.03, 0.8, 10), matte(0xd9ab6c)); rod.rotation.x = -Math.PI / 2; rod.position.z = -0.3
        const tip = new THREE.Mesh(new THREE.SphereGeometry(0.05, 14, 10), matte(0xd9ab6c)); tip.position.z = -0.7; stick.add(rod, tip); g.add(stick)
      }
    },
    move({ obj, t }) {
      const hit = (delay: number) => { const u = t - delay; return u < 0 || u > 0.3 ? 0 : Math.sin((u / 0.3) * Math.PI) }
      part(obj, 'left').rotation.x = 0.12 - hit(0) * 0.5 + Math.max(0, 0.06 - t) * 4; part(obj, 'right').rotation.x = 0.12 - hit(0.16) * 0.5
      part(obj, 'skin').scale.y = 1 + Math.sin(t * 60) * Math.exp(-t * 8) * 2
      return 0.31
    },
  },
  robot: {
    build(g, put, id) {
      const c = [0x3b9a9c, 0xe8812e, 0x8a5a9e, 0xd0b04a][parseInt(id, 16) % 4 || 0], shell = gloss(c)
      put(new RoundedBoxGeometry(0.62, 0.62, 0.44, 5, 0.07), shell, 0, 0.02, 0)
      put(new RoundedBoxGeometry(0.36, 0.22, 0.03, 3, 0.02), matte(0x26302e), 0, 0.06, 0.225)
      for (let i = 0; i < 3; i++) named(put(new THREE.SphereGeometry(0.035, 12, 8), lamp([0xff6b5e, 0xffd35e, 0x7dff9a][i]), (i - 1) * 0.1, 0.06, 0.245), 'light' + i)
      const head = named(new THREE.Group(), 'head'); head.position.y = 0.53; g.add(head)
      head.add(new THREE.Mesh(new RoundedBoxGeometry(0.48, 0.34, 0.38, 5, 0.07), shell))
      for (const s of [-1, 1]) { const e = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.04, 20), lamp(0xbff6ff)); e.rotation.x = Math.PI / 2; e.position.set(s * 0.11, 0.02, 0.2); head.add(e); const ear = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.06, 14), metal()); ear.rotation.z = Math.PI / 2; ear.position.x = s * 0.26; head.add(ear) }
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.16, 6), metal()); rod.position.y = 0.24; const tip = named(new THREE.Mesh(new THREE.SphereGeometry(0.04, 14, 10), lamp(0xff6b5e)), 'antenna'); tip.position.y = 0.33; head.add(rod, tip)
      for (const s of [-1, 1]) {
        const arm = named(new THREE.Group(), 'arm' + s); arm.position.set(s * 0.38, 0.2, 0); const a = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.3, 6, 12), metal()); a.position.y = -0.2; arm.add(a); g.add(arm)
        const leg = named(new THREE.Group(), 'leg' + s); leg.position.set(s * 0.15, -0.28, 0); const l = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.2, 12), metal()), f = new THREE.Mesh(new RoundedBoxGeometry(0.2, 0.1, 0.3, 3, 0.04), shell); l.position.y = -0.1; f.position.set(0, -0.22, 0.04); leg.add(l, f); g.add(leg)
      }
    },
    move({ obj, t, moved, dx, dz, clock }) {
      if (moved > 0.0015 && moved < 2) obj.rotation.y = Math.atan2(dx, dz)
      const go = clamp(moved * 40, 0, 1), w = Math.sin(clock * 11) * go
      for (const s of [-1, 1]) { part(obj, 'arm' + s).rotation.x = -w * s * 0.9 - (t < 1.2 ? Math.sin(Math.min(t, 0.6) * 2.6) * 2.2 * (1.2 - t) : 0); part(obj, 'leg' + s).rotation.x = w * s * 0.6 }
      part(obj, 'head').rotation.y = Math.sin(clock * 0.9) * 0.35
      obj.rotation.z = w * 0.05
      for (let i = 0; i < 3; i++) part(obj, 'light' + i).scale.setScalar(Math.floor(clock * 3) % 3 === i ? 1.3 : 0.75)
      return 0.56 + Math.abs(w) * 0.04
    },
  },
  ufo: {
    build(g, put) {
      put(new THREE.LatheGeometry([V(0, -0.14), V(0.25, -0.13), V(0.7, 0), V(0.72, 0.03), V(0.35, 0.14), V(0, 0.15)], 48), metal(0xb9c6cc))
      put(new THREE.SphereGeometry(0.3, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshPhysicalMaterial({ color: 0x9ff0d0, roughness: 0.05, transparent: true, opacity: 0.45, clearcoat: 1 }), 0, 0.12, 0)
      const green = matte(0x7dcf6a); put(new THREE.SphereGeometry(0.13, 20, 14), green, 0, 0.22, 0)
      for (const s of [-1, 1]) put(new THREE.SphereGeometry(0.035, 12, 8), matte(0x101416), s * 0.055, 0.24, 0.11)
      const ring = named(new THREE.Group(), 'ring'); g.add(ring)
      for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2, l = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 8), lamp([0xff6b8a, 0x6fd3ff, 0xffd35e][i % 3])); l.position.set(Math.sin(a) * 0.62, 0.0, Math.cos(a) * 0.62); ring.add(l) }
      const beam = named(put(new THREE.CylinderGeometry(0.2, 0.62, 1.1, 32, 1, true), new THREE.MeshBasicMaterial({ color: 0x8dffca, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }), 0, -0.65, 0), 'beam'); beam.userData.unlit = true
    },
    move({ obj, t, clock, dt, face, evening }) {
      // A lap of honour, then back to hovering.
      const u = clamp(t / 4.2, 0, 1), s = Math.sin(u * Math.PI), a = u * Math.PI * 4 * (face % 2 ? 1 : -1), body = obj.children
      const ox = Math.sin(a) * s * 2.6, oz = (1 - Math.cos(a)) * s * 1.5
      for (const c of body) { c.userData.home ??= c.position.clone(); c.position.set(c.userData.home.x + ox, c.userData.home.y + s * 2.4, c.userData.home.z + oz) }
      part(obj, 'ring').rotation.y += dt * (1.2 + s * 9)
      const beam = part(obj, 'beam'); beam.visible = s < 0.05; beam.material.opacity = (evening ? 0.24 : 0.12) + Math.sin(clock * 5) * 0.03
      obj.rotation.set(Math.sin(a) * s * 0.3, 0, Math.cos(a) * s * 0.3)
      return 1.2 + Math.sin(clock * 1.8) * 0.07
    },
  },
  fireworks: {
    build(g, put) {
      put(new RoundedBoxGeometry(1, 0.5, 0.7, 4, 0.04), new THREE.MeshStandardMaterial({ roughness: 0.6, map: canvasTexture(256, 128, (q) => { q.fillStyle = '#b5281c'; q.fillRect(0, 0, 256, 128); q.fillStyle = '#f5c542'; q.textAlign = 'center'; q.font = '600 52px "Barlow Semi Condensed", sans-serif'; q.fillText('BOOM', 128, 82); q.font = '26px serif'; for (let i = 0; i < 6; i++) q.fillText('★', 22 + i * 42, i % 2 ? 28 : 118) }) }), 0, 0, 0)
      for (let i = 0; i < 6; i++) { const t = put(new THREE.CylinderGeometry(0.09, 0.09, 0.34, 18), gloss([0x2f6fbf, 0xf2c230, 0x25805f][i % 3]), ((i % 3) - 1) * 0.3, 0.34, i < 3 ? -0.16 : 0.16); t.rotation.z = -((i % 3) - 1) * 0.14; put(new THREE.CircleGeometry(0.07, 16), matte(0x14181a), t.position.x + ((i % 3) - 1) * 0.024, 0.515, t.position.z).rotation.x = -Math.PI / 2 }
    },
    move({ obj, t, dt, face, x, z, burst, boom, puff }) {
      for (let i = 0; i < 9; i++) {
        const at = 0.3 + i * 0.62, a = Math.sin(face * 1.3 + i * 2.4) * 2.8, r = 1.5 + ((face + i * 7) % 5), bx = x + Math.cos(a) * r, bz = z + Math.sin(a) * r, by = 8 + ((face * 3 + i * 5) % 6)
        if (t >= at && t - dt < at) puff('spark', x, 0.8, z)
        if (t >= at + 0.7 && t - dt < at + 0.7) { burst(bx, by, bz, (face * 37 + i * 67) % 360, face + i); boom(bx, by, bz) }
        const up = (t - at) / 0.7
        if (up > 0 && up < 1) puff('spark', x + (bx - x) * up, 0.8 + (by - 0.8) * up ** 0.7, z + (bz - z) * up)
      }
      obj.rotation.z = t < SHOW - 1 ? Math.sin(t * 45) * 0.012 : 0
      return 0.25
    },
  },
  bubbles: {
    build(g, put) {
      put(new RoundedBoxGeometry(0.76, 0.5, 0.56, 6, 0.14), gloss(0x6fc3e8), 0, 0, 0); put(new THREE.CylinderGeometry(0.16, 0.22, 0.14, 28), gloss(0xf27fa6), 0, 0.3, 0)
      const wheel = named(new THREE.Group(), 'wheel'); wheel.position.set(0, 0.46, 0); g.add(wheel)
      for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2, o = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.016, 8, 20), gloss(0xf7e04a)); o.position.set(Math.sin(a) * 0.19, Math.cos(a) * 0.19, 0); wheel.add(o) }
      for (const s of [-1, 1]) put(new THREE.SphereGeometry(0.05, 14, 10), gloss(0xf4f1e6), s * 0.16, 0.04, 0.28)
    },
    move({ obj, t, dt, clock, x, z, puff }) {
      const on = t < 9
      part(obj, 'wheel').rotation.z += dt * (on ? 7 : 0.0)
      if (on && Math.floor((clock - dt) * 7) !== Math.floor(clock * 7)) puff('bubble', x, 0.85, z)
      return 0.25 + (on ? Math.abs(Math.sin(t * 22)) * 0.012 : 0)
    },
  },
  jackbox: {
    build(g, put) {
      const sides = canvasTexture(128, 128, (q) => { q.fillStyle = '#2f6fbf'; q.fillRect(0, 0, 128, 128); q.fillStyle = '#f2c230'; q.beginPath(); q.moveTo(64, 14); q.lineTo(114, 64); q.lineTo(64, 114); q.lineTo(14, 64); q.fill(); q.fillStyle = '#d8432f'; q.beginPath(); q.arc(64, 64, 20, 0, 7); q.fill() })
      for (const [x, z, r] of [[0, 0.33, 0], [0.33, 0, Math.PI / 2], [0, -0.33, 0], [-0.33, 0, Math.PI / 2]]) put(new THREE.BoxGeometry(0.7, 0.66, 0.04), new THREE.MeshStandardMaterial({ map: sides, roughness: 0.5 }), x, 0, z).rotation.y = r
      put(new THREE.BoxGeometry(0.66, 0.04, 0.66), matte(0x26302e), 0, -0.31, 0)
      const lid = named(new THREE.Group(), 'lid'); lid.position.set(0, 0.34, -0.34); const l = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.05, 0.72), gloss(0xd8432f)); l.position.z = 0.34; lid.add(l); g.add(lid)
      const crank = named(new THREE.Group(), 'crank'); crank.position.set(0.37, 0, 0); const c = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.2, 0.03), metal()), k = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 10), gloss(0xd8432f)); c.position.y = 0.09; k.position.set(0.05, 0.19, 0); crank.add(c, k); g.add(crank)
      const jack = named(new THREE.Group(), 'jack'); g.add(jack)
      const coil = Array.from({ length: 80 }, (_, i) => new THREE.Vector3(Math.cos(i * 0.5) * 0.13, i / 80, Math.sin(i * 0.5) * 0.13))
      const spring = named(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(coil), 200, 0.018, 6), metal()), 'spring'); jack.add(spring)
      const head = named(new THREE.Group(), 'head'); jack.add(head)
      const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); head.add(o); return o }
      add(new THREE.SphereGeometry(0.2, 28, 20), matte(0xf6dcc4), 0, 0.14, 0); add(new THREE.SphereGeometry(0.055, 16, 12), gloss(0xd8432f), 0, 0.13, 0.2)
      for (const s of [-1, 1]) { add(new THREE.SphereGeometry(0.032, 12, 8), matte(0x1c2423), s * 0.075, 0.2, 0.17); add(new THREE.SphereGeometry(0.09, 16, 12), matte(0xf2a52e), s * 0.19, 0.2, -0.02) }
      add(new THREE.TorusGeometry(0.075, 0.014, 8, 20, Math.PI), matte(0xb5281c), 0, 0.09, 0.175).rotation.z = Math.PI; add(new THREE.ConeGeometry(0.13, 0.28, 24), gloss(0x57a84f), 0, 0.44, 0); add(new THREE.SphereGeometry(0.04, 12, 10), gloss(0xf2c230), 0, 0.59, 0)
    },
    move({ obj, t }) {
      const wind = clamp(t / 1.3, 0, 1), u = t - 1.3, out = t > 7 ? clamp(1 - (t - 7) / 0.7, 0, 1) : u > 0 ? clamp(u * 9, 0, 1) : 0, wob = u > 0 && t < 7 ? Math.exp(-u * 1.3) : 0
      part(obj, 'crank').rotation.x = wind * Math.PI * 6
      part(obj, 'lid').rotation.x = -out * 1.9
      const h = 0.02 + out * (0.95 + Math.sin(u * 15) * wob * 0.35), lean = Math.sin(u * 9) * wob * 0.5
      const jack = part(obj, 'jack'); jack.position.y = -0.28; jack.rotation.z = lean; jack.visible = out > 0.02
      part(obj, 'spring').scale.y = h; part(obj, 'head').position.y = h; part(obj, 'head').rotation.z = lean * 0.7
      obj.rotation.z = t < 1.3 ? Math.sin(t * 34) * 0.015 : 0
      return 0.33
    },
  },
  magicball: {
    build(g, put) {
      put(new THREE.SphereGeometry(0.46, 44, 32), new THREE.MeshPhysicalMaterial({ color: 0x12131a, roughness: 0.08, clearcoat: 1 }))
      const d = put(new THREE.CircleGeometry(0.2, 36), new THREE.MeshStandardMaterial({ roughness: 0.3, map: canvasTexture(128, 128, (q) => { q.fillStyle = '#f4f1e6'; q.fillRect(0, 0, 128, 128); q.fillStyle = '#12131a'; q.font = '600 96px "Barlow Semi Condensed", sans-serif'; q.textAlign = 'center'; q.fillText('8', 64, 98) }) }), 0, 0.12, 0.447)
      d.rotation.x = -0.26
      const l = new Label('#2b2a6b', '#ffffff'); l.sprite.position.y = 0.95; l.sprite.userData = { part: 'answer', label: l, unlit: true }; g.add(l.sprite)
    },
    move({ obj, t, face }) {
      const shake = t < 1.1 ? Math.sin(t * 36) * (1.1 - t) : 0, s = part(obj, 'answer') as THREE.Sprite, label = s.userData.label as Label
      obj.rotation.set(shake * 0.35, 0, shake * 0.5)
      const on = t > 1.1 && t < 6
      label.set(on ? ANSWERS[face % ANSWERS.length] : '')
      if (on) s.material.opacity = clamp((t - 1.1) * 4, 0, 1) * clamp((6 - t) * 3, 0, 1)
      return 0.46 + Math.abs(shake) * 0.25
    },
  },
  snowglobe: {
    build(g, put) {
      put(new THREE.CylinderGeometry(0.44, 0.52, 0.24, 40), gloss(0x7a4f2c), 0, -0.36, 0); put(new THREE.CylinderGeometry(0.4, 0.42, 0.06, 40), matte(0xf4f7f8), 0, -0.22, 0)
      for (const [x, z, h] of [[-0.14, -0.06, 0.42], [0.15, -0.12, 0.3], [0.02, 0.15, 0.22]]) { for (let i = 0; i < 3; i++) put(new THREE.ConeGeometry(0.13 * (1 - i * 0.22) * (h / 0.35), h * 0.5, 14), matte([0x2f6b4f, 0x3a7d5c, 0xe8f2f0][i]), x, -0.14 + i * h * 0.27, z) }
      put(new THREE.BoxGeometry(0.15, 0.1, 0.12), matte(0xb5482f), 0.2, -0.14, 0.14); const roof = put(new THREE.ConeGeometry(0.13, 0.1, 4), matte(0xf4f7f8), 0.2, -0.04, 0.14); roof.rotation.y = Math.PI / 4
      put(new THREE.PlaneGeometry(0.035, 0.045), lamp(0xffd27a), 0.2, -0.14, 0.202)
      const n = 150, p = new Float32Array(n * 3), s = new Float32Array(n * 3)
      for (let i = 0; i < n; i++) { const a = Math.random() * 7, r = Math.sqrt(Math.random()) * 0.36; s.set([Math.sin(a) * r, Math.random(), Math.cos(a) * r], i * 3) }
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(p, 3))
      const snow = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xffffff, size: 0.028, transparent: true })); snow.userData = { part: 'snow', seeds: s, unlit: true }; snow.frustumCulled = false; g.add(snow)
      const glass = put(new THREE.SphereGeometry(0.47, 40, 30), new THREE.MeshPhysicalMaterial({ color: 0xdff2fa, roughness: 0.02, transparent: true, opacity: 0.2, clearcoat: 1, depthWrite: false }), 0, 0.1, 0); glass.renderOrder = 2; glass.userData.unlit = true
    },
    move({ obj, t, clock }) {
      const snow = part(obj, 'snow') as THREE.Points, p = snow.geometry.getAttribute('position') as THREE.BufferAttribute, s = snow.userData.seeds as Float32Array, wild = Math.exp(-t * 0.35)
      for (let i = 0; i < p.count; i++) {
        const fall = (s[i * 3 + 1] + clock * (0.05 + wild * 0.25) * (0.6 + (i % 5) * 0.16)) % 1, sw = clock * (1 + wild * 6) + i, y = 0.48 - fall * 0.66, wide = Math.min(1, Math.sqrt(Math.max(0, 0.19 - (y - 0.1) ** 2)) / 0.38)
        p.setXYZ(i, s[i * 3] * wide + Math.sin(sw) * 0.02, y, s[i * 3 + 2] * wide + Math.cos(sw) * 0.02)
      }
      p.needsUpdate = true
      const shake = t < 0.9 ? Math.sin(t * 30) * (0.9 - t) : 0
      obj.rotation.set(0, 0, shake * 0.5)
      return 0.48 + Math.abs(shake) * 0.3
    },
  },
}
