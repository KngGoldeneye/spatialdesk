import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import type { ToyKind } from '../shared/protocol.ts'
import { canvasTexture } from './desk.ts'
import { Label } from './scene.ts'
import type { Trick } from './toybox.ts'

const gloss = (color: number) => new THREE.MeshPhysicalMaterial({ color, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.1 })
const metal = (color = 0xd3dada) => new THREE.MeshStandardMaterial({ color, metalness: 1, roughness: 0.18 })
const matte = (color: number) => new THREE.MeshStandardMaterial({ color, roughness: 0.75 })
const part = (g: THREE.Object3D, name: string): any => { let hit: THREE.Object3D | undefined; g.traverse((o) => { if (o.userData.part === name) hit = o }); return hit }
const named = <T extends THREE.Object3D>(o: T, name: string) => { o.userData.part = name; return o }
const at = <T extends THREE.Object3D>(to: THREE.Object3D, o: T, x = 0, y = 0, z = 0) => { o.position.set(x, y, z); to.add(o); return o }
const mesh = (g: THREE.BufferGeometry, m: THREE.Material) => new THREE.Mesh(g, m)
const ghost = <T extends THREE.Object3D>(o: T) => { o.userData.ghost = o.userData.unlit = true; return o }
const clamp = THREE.MathUtils.clamp
const chance = (n: number) => { const x = Math.sin(n * 91.7 + 47.3) * 24634.63; return x - Math.floor(x) }
const smooth = (t: number) => { const k = clamp(t, 0, 1); return k * k * (3 - 2 * k) }

/** How a bowling pin fares, from the same dice for everyone. */
const PINS = Array.from({ length: 4 }, (_, row) => Array.from({ length: row + 1 }, (_, i) => [(i - row / 2) * 0.24, -1.0 - row * 0.2])).flat()
export const pinFalls = (face: number, i: number) => { const luck = chance(face); return luck > 0.8 || chance(face * 13 + i * 7) < 0.3 + luck * 0.75 }
/** The layers a puzzle cube turns: axis, layer, direction. It scrambles itself, then solves itself. */
const turns = (face: number): [number, number, number][] => { const some = Array.from({ length: 7 }, (_, i) => [Math.floor(chance(face + i * 3) * 3), Math.floor(chance(face * 2 + i * 5) * 3) - 1, chance(face * 3 + i) < 0.5 ? 1 : -1] as [number, number, number]); return [...some, ...some.slice().reverse().map(([a, l, d]) => [a, l, -d] as [number, number, number])] }
const AXES = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)]

export const MORE_TRICKS: Partial<Record<ToyKind, Trick>> = {
  train: {
    build(g, put) {
      const R = 1.5, wood = matte(0x8a5a33)
      for (const r of [R - 0.1, R + 0.1]) put(new THREE.TorusGeometry(r, 0.022, 8, 96), metal(), 0, -0.13, 0).rotation.x = Math.PI / 2
      for (let i = 0; i < 40; i++) { const a = (i / 40) * Math.PI * 2, s = put(new THREE.BoxGeometry(0.36, 0.035, 0.09), wood, Math.cos(a) * R, -0.17, Math.sin(a) * R); s.rotation.y = -a }
      const train = named(new THREE.Group(), 'train'); g.add(train)
      const wheel = new THREE.CylinderGeometry(0.075, 0.075, 0.04, 20), wheels = (c: THREE.Group, n: number) => { for (let i = 0; i < n; i++) for (const s of [-1, 1]) at(c, mesh(wheel, matte(0x26302e)), s * 0.12, -0.05, (i - (n - 1) / 2) * 0.17).rotation.z = Math.PI / 2 }
      const car = (i: number) => { const pivot = new THREE.Group(), c = new THREE.Group(); pivot.userData.lag = i * 0.37; c.position.x = R; pivot.add(c); train.add(pivot); return c }
      const e = car(0)
      const boiler = at(e, mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.34, 28), gloss(0x25805f)), 0, 0.13, -0.08); boiler.rotation.x = Math.PI / 2
      at(e, mesh(new RoundedBoxGeometry(0.26, 0.3, 0.2, 3, 0.03), gloss(0xc2371f)), 0, 0.18, 0.17); at(e, mesh(new RoundedBoxGeometry(0.32, 0.04, 0.27, 2, 0.015), matte(0x26302e)), 0, 0.34, 0.17)
      at(e, mesh(new THREE.BoxGeometry(0.24, 0.05, 0.56), matte(0x26302e)), 0, 0.0, 0); at(e, mesh(new THREE.CylinderGeometry(0.055, 0.035, 0.14, 18), matte(0x26302e)), 0, 0.3, -0.17); at(e, mesh(new THREE.SphereGeometry(0.045, 16, 12), metal(0xe6c15a)), 0, 0.26, -0.03); wheels(e, 3)
      ;[[0xf2c230, 0x2f6fbf], [0x2f6fbf, 0xf2c230]].forEach(([c, load], i) => { const w = car(i + 1); at(w, mesh(new RoundedBoxGeometry(0.27, 0.16, 0.4, 3, 0.02), gloss(c)), 0, 0.09, 0); for (let k = 0; k < 5; k++) at(w, mesh(new THREE.SphereGeometry(0.06, 14, 10), gloss(load)), (k % 2 - 0.5) * 0.11, 0.19, (k - 2) * 0.075); wheels(w, 2) })
    },
    move({ obj, t, dt, x, z, clock, puff }) {
      const speed = Math.min(1, t / 1.5) * clamp((26 - t) / 3, 0, 1), train = part(obj, 'train') as THREE.Group
      train.userData.a = (train.userData.a ?? 0) + speed * dt * 1.5
      for (const c of train.children) c.rotation.y = train.userData.a - c.userData.lag
      if (speed > 0.15 && Math.floor((clock - dt) * 5) !== Math.floor(clock * 5)) { const a = train.userData.a + 0.12; puff('smoke', x + Math.cos(a) * 1.5, 0.62, z - Math.sin(a) * 1.5) }
      return 0.19
    },
  },
  bowling: {
    build(g, put) {
      const lane = canvasTexture(128, 512, (q) => { for (let i = 0; i < 8; i++) { q.fillStyle = i % 2 ? '#d9a566' : '#cf9856'; q.fillRect(i * 16, 0, 16, 512) } q.fillStyle = '#7a4a22'; q.fillRect(0, 396, 128, 4); for (const x of [34, 64, 94]) { q.beginPath(); q.moveTo(x, 300); q.lineTo(x - 7, 322); q.lineTo(x + 7, 322); q.fill() } })
      put(new THREE.BoxGeometry(1.15, 0.08, 3.9), [matte(0x6b4224), matte(0x6b4224), new THREE.MeshPhysicalMaterial({ map: lane, roughness: 0.25, clearcoat: 1 }), matte(0x6b4224), matte(0x6b4224), matte(0x6b4224)] as any, 0, 0, 0)
      for (const s of [-1, 1]) put(new THREE.BoxGeometry(0.09, 0.18, 3.9), gloss(0x2f6fbf), s * 0.6, 0.05, 0)
      const shape = new THREE.LatheGeometry([[0, 0], [0.05, 0], [0.085, 0.13], [0.05, 0.28], [0.036, 0.33], [0.055, 0.4], [0.035, 0.45], [0, 0.46]].map(([x, y]) => new THREE.Vector2(x, y)), 24), white = gloss(0xf7f5ee), band = gloss(0xc2371f), ring = new THREE.TorusGeometry(0.043, 0.009, 8, 20)
      PINS.forEach(([x, z], i) => { const p = named(new THREE.Group(), 'pin' + i); at(p, mesh(shape, white)); for (const y of [0.3, 0.335]) at(p, mesh(ring, band), 0, y, 0).rotation.x = Math.PI / 2; at(g, p, x, 0.04, z) })
      named(put(new THREE.SphereGeometry(0.17, 30, 22), gloss(0x26263a), 0, 0.21, 1.6), 'ball')
      const l = new Label('#26302e', '#ffffff'); l.sprite.position.set(0, 1.15, -1); l.sprite.userData = { part: 'score', label: l, unlit: true, ghost: true }; g.add(l.sprite)
    },
    move({ obj, t, face }) {
      const ball = part(obj, 'ball') as THREE.Mesh, k = clamp(t / 1.05, 0, 1), hook = Math.sin(k * Math.PI) * (chance(face * 5) - 0.5) * 0.5
      ball.position.set(hook, 0.21, t > 5 ? 1.6 : 1.6 - k ** 1.15 * 3.7); ball.visible = t < 1.25 || t > 5; ball.rotation.x = -k * 20
      let down = 0
      PINS.forEach(([x, z], i) => {
        const p = part(obj, 'pin' + i) as THREE.Group, falls = pinFalls(face, i), u = clamp((t - 0.82 - (Math.abs(z) - 1) * 0.12) / 0.5, 0, 1), back = smooth((t - 5) / 0.6), a = (chance(face + i) - 0.5) * 3, on = falls && t < 5.6 ? smooth(u) * (1 - back) : 0
        if (falls) down++
        p.rotation.set(-Math.cos(a) * on * 1.55, 0, Math.sin(a) * on * 1.55); p.position.set(x + Math.sin(-a) * on * 0.35, 0.04 + Math.sin(u * Math.PI) * 0.12 * (falls && t < 2 ? 1 : 0) + on * 0.07, z - Math.cos(a) * on * 0.3)
      })
      ;(part(obj, 'score').userData.label as Label).set(t > 1.6 && t < 5 ? (down === 10 ? 'Strike!' : down === 0 ? 'Gutter ball' : `${down} down`) : '', down === 10 ? '#c2371f' : '#26302e')
      return 0.04
    },
  },
  cradle: {
    build(g, put) {
      put(new RoundedBoxGeometry(1.5, 0.12, 0.9, 4, 0.05), gloss(0x26302e), 0, -0.6, 0)
      for (const s of [-1, 1]) { const pts = [[-0.62, -0.56], [-0.62, 0.5], [-0.55, 0.57], [0.55, 0.57], [0.62, 0.5], [0.62, -0.56]].map(([x, y]) => new THREE.Vector3(x, y, s * 0.32)); put(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.08), 90, 0.028, 12), metal()) }
      const thread = new THREE.CylinderGeometry(0.005, 0.005, 0.86, 5), ball = new THREE.SphereGeometry(0.11, 28, 20)
      for (let i = 0; i < 5; i++) {
        const p = named(new THREE.Group(), 'b' + i); at(g, p, (i - 2) * 0.221, 0.56, 0); at(p, mesh(ball, metal()), 0, -0.8, 0)
        for (const s of [-1, 1]) at(p, mesh(thread, matte(0x9aa5a5)), 0, -0.4, s * 0.16).rotation.x = s * 0.38
      }
    },
    move({ obj, t, face }) {
      const n = (face % 3) + 1, swing = t < 0.35 ? -smooth(t / 0.35) * 0.95 : -Math.cos((t - 0.35) * 4.6) * 0.95 * Math.exp(-(t - 0.35) * 0.1) * (t < 40 ? 1 : 0)
      for (let i = 0; i < 5; i++) part(obj, 'b' + i).rotation.z = swing < 0 ? (i < n ? swing : 0) : i > 4 - n ? swing : 0
      return 0.66
    },
  },
  cube: {
    build(g) {
      const black = matte(0x14181a), colors = [0xd8432f, 0xe8812e, 0xf7f5ee, 0xf2c230, 0x25a05f, 0x2f6fbf].map(gloss), block = new RoundedBoxGeometry(0.235, 0.235, 0.235, 3, 0.03), tile = new RoundedBoxGeometry(0.19, 0.19, 0.02, 2, 0.008)
      for (let x = -1; x < 2; x++) for (let y = -1; y < 2; y++) for (let z = -1; z < 2; z++) {
        const c = new THREE.Group(); c.userData.cell = [x, y, z]; c.add(mesh(block, black))
        ;[[x, 1, 0], [x, -1, 1], [y, 1, 2], [y, -1, 3], [z, 1, 4], [z, -1, 5]].forEach(([v, want, k]) => {
          if (v !== want) return
          const axis = k >> 1, o = mesh(tile, colors[k]), n = AXES[axis].clone().multiplyScalar(want); o.quaternion.setFromUnitVectors(AXES[2], n); o.position.copy(n.multiplyScalar(0.116)); c.add(o)
        })
        g.add(c)
      }
    },
    move({ obj, t, face, clock }) {
      const plan = turns(face), now = t * 2.6, rot = new THREE.Quaternion(), pos = new THREE.Vector3()
      for (const c of obj.children) {
        if (!c.userData.cell) continue
        pos.fromArray(c.userData.cell); c.quaternion.identity()
        if (now < plan.length) for (let i = 0; i <= now && i < plan.length; i++) {
          const [axis, layer, dir] = plan[i], k = smooth(now - i)
          if (Math.round(pos.getComponent(axis)) !== layer) continue
          rot.setFromAxisAngle(AXES[axis], (dir * Math.PI * k) / 2); pos.applyQuaternion(rot); c.quaternion.premultiply(rot)
          if (k === 1) pos.round()
        }
        c.position.copy(pos).multiplyScalar(0.242)
      }
      const busy = now < plan.length
      obj.rotation.y = busy ? t * 0.7 : obj.rotation.y + (Math.round(obj.rotation.y / (Math.PI / 2)) * (Math.PI / 2) - obj.rotation.y) * 0.06
      return 0.37 + (busy ? 0.35 + Math.sin(clock * 2) * 0.04 : 0)
    },
  },
  dinosaur: {
    build(g, _put, id) {
      const skin = gloss([0x57a84f, 0x8a5a9e, 0xe8812e, 0x2f9c95][parseInt(id, 16) % 4 || 0]), pale = matte(0xf0e3b0), dark = matte(0x1c2423), ball = new THREE.SphereGeometry(1, 26, 18)
      const blob = (to: THREE.Object3D, m: THREE.Material, x: number, y: number, z: number, sx: number, sy: number, sz: number) => { const o = at(to, mesh(ball, m), x, y, z); o.scale.set(sx, sy, sz); return o }
      const body = named(new THREE.Group(), 'body'); g.add(body)
      blob(body, skin, 0, 0.12, 0, 0.3, 0.36, 0.42); blob(body, pale, 0, 0.06, 0.1, 0.24, 0.3, 0.36); blob(body, skin, 0, 0.42, 0.24, 0.19, 0.28, 0.21)
      const head = named(new THREE.Group(), 'head'); at(body, head, 0, 0.66, 0.36)
      blob(head, skin, 0, 0.04, 0.02, 0.2, 0.17, 0.22); blob(head, skin, 0, 0.03, 0.22, 0.15, 0.1, 0.19)
      const jaw = named(new THREE.Group(), 'jaw'); at(head, jaw, 0, -0.05, 0.04); blob(jaw, skin, 0, -0.03, 0.17, 0.13, 0.05, 0.19); blob(jaw, matte(0xd8607a), 0, 0.0, 0.18, 0.09, 0.025, 0.14)
      for (let i = 0; i < 8; i++) at(head, mesh(new THREE.ConeGeometry(0.018, 0.05, 6), pale), (i % 2 ? 1 : -1) * 0.105, -0.055, 0.14 + (i >> 1) * 0.065).rotation.x = Math.PI
      for (const s of [-1, 1]) {
        blob(head, pale, s * 0.12, 0.13, 0.1, 0.055, 0.055, 0.045); blob(head, dark, s * 0.135, 0.135, 0.135, 0.028, 0.032, 0.02)
        const arm = blob(body, skin, s * 0.2, 0.34, 0.38, 0.045, 0.045, 0.12); arm.rotation.x = 0.5
        const leg = named(new THREE.Group(), 'leg' + s); at(g, leg, s * 0.2, 0.0, -0.02); blob(leg, skin, 0, -0.04, 0, 0.13, 0.22, 0.17); blob(leg, skin, 0, -0.24, 0.02, 0.07, 0.15, 0.08); blob(leg, skin, 0, -0.38, 0.09, 0.1, 0.05, 0.16)
      }
      let tail: THREE.Object3D = named(new THREE.Group(), 'tail0'); at(body, tail, 0, 0.1, -0.3)
      for (let i = 0; i < 6; i++) { const r = 0.2 - i * 0.03; blob(tail, skin, 0, 0, -0.06, r, r, 0.16); if (i < 5) { const n = named(new THREE.Group(), 'tail' + (i + 1)); at(tail, n, 0, 0.005, -0.17); tail = n } }
      for (let i = 0; i < 6; i++) { const s = at(body, mesh(new THREE.ConeGeometry(0.05, 0.13, 4), gloss(0xf2c230)), 0, [0.72, 0.6, 0.5, 0.42, 0.34, 0.27][i], [0.1, 0.02, -0.08, -0.18, -0.3, -0.42][i]); s.rotation.x = -0.35 - i * 0.12 }
    },
    move({ obj, t, moved, dx, dz, clock }) {
      if (moved > 0.0015 && moved < 2) obj.rotation.y = Math.atan2(dx, dz)
      const go = clamp(moved * 45, 0, 1), w = Math.sin(clock * 9) * go, roar = t < 1.5 ? Math.sin(clamp(t / 1.5, 0, 1) * Math.PI) : 0
      for (const s of [-1, 1]) part(obj, 'leg' + s).rotation.x = w * s * 0.7
      part(obj, 'jaw').rotation.x = roar * 0.7 + Math.max(0, Math.sin(clock * 0.7) - 0.93) * 4; part(obj, 'head').rotation.x = -roar * 0.55; part(obj, 'head').rotation.y = Math.sin(clock * 0.8) * 0.3 * (1 - roar)
      for (let i = 0; i < 6; i++) part(obj, 'tail' + i).rotation.y = Math.sin(clock * (2 + go * 5) - i * 0.6) * (0.09 + go * 0.12)
      part(obj, 'body').rotation.z = w * 0.06
      return 0.43 + Math.abs(w) * 0.05
    },
  },
  balloon: {
    build(g, put) {
      const stripes = canvasTexture(512, 64, (q) => ['#d8432f', '#f4f1e6', '#f2c230', '#f4f1e6', '#2f9c95', '#f4f1e6', '#2f6fbf', '#f4f1e6'].forEach((c, i) => { q.fillStyle = c; q.fillRect(i * 64, 0, 64, 64) }))
      put(new THREE.LatheGeometry([[0.14, 0.62], [0.3, 0.85], [0.62, 1.3], [0.74, 1.72], [0.66, 2.1], [0.4, 2.38], [0, 2.48]].map(([x, y]) => new THREE.Vector2(x, y)), 48), Object.assign(new THREE.MeshStandardMaterial({ map: stripes, roughness: 0.6 }), { side: THREE.DoubleSide }), 0, 0, 0)
      put(new RoundedBoxGeometry(0.34, 0.26, 0.34, 3, 0.04), matte(0xa8703f), 0, 0, 0); put(new THREE.TorusGeometry(0.19, 0.025, 8, 24), matte(0x7a4a22), 0, 0.14, 0).rotation.x = Math.PI / 2
      for (let i = 0; i < 4; i++) { const a = (i * Math.PI) / 2 + Math.PI / 4, r = put(new THREE.CylinderGeometry(0.008, 0.008, 0.52, 5), matte(0x5b4633), Math.cos(a) * 0.17, 0.39, Math.sin(a) * 0.17); r.rotation.set(0, 0, 0) }
      const f = named(ghost(put(new THREE.ConeGeometry(0.07, 0.3, 14, 1, true), new THREE.MeshBasicMaterial({ color: 0xffb13d, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), 0, 0.5, 0)), 'flame'); f.visible = false
      const head = put(new THREE.SphereGeometry(0.085, 18, 14), gloss(0xf7c325), 0, 0.22, 0); put(new THREE.ConeGeometry(0.035, 0.07, 10), gloss(0xe8742a), 0, 0.21, 0.1).rotation.x = Math.PI / 2; for (const s of [-1, 1]) put(new THREE.SphereGeometry(0.014, 8, 6), matte(0x14181a), s * 0.035, 0.25, 0.075); void head
    },
    move({ obj, t, clock }) {
      const trip = 18, u = clamp(t / trip, 0, 1), up = Math.sin(smooth(u) * Math.PI), a = smooth(u) * Math.PI * 2
      const ox = Math.sin(a) * up * 4.5, oz = (1 - Math.cos(a)) * up * -2.6
      for (const c of obj.children) { c.userData.home ??= c.position.clone(); c.position.set(c.userData.home.x + ox, c.userData.home.y, c.userData.home.z + oz) }
      const f = part(obj, 'flame'); f.visible = u < 0.42 && u > 0 && Math.sin(t * 3) > -0.3; f.scale.setScalar(0.8 + Math.random() * 0.4)
      obj.rotation.set(Math.sin(clock * 0.9) * 0.02 * (0.3 + up), 0, Math.cos(clock * 0.8) * 0.02 * (0.3 + up))
      return 0.14 + up * 8.5
    },
  },
  disco: {
    build(g, put) {
      const ball = named(new THREE.Group(), 'ball'); at(g, ball, 0, 2.1, 0)
      const core = new THREE.MeshStandardMaterial({ color: 0xe8eef2, metalness: 1, roughness: 0.1, map: canvasTexture(512, 256, (q) => { q.fillStyle = '#3c474d'; q.fillRect(0, 0, 512, 256); for (let y = 0; y < 16; y++) for (let x = 0; x < 32; x++) { q.fillStyle = ['#ffffff', '#dfe9ee', '#b9cad3', '#eef4f6'][(x * 7 + y * 5 + ((x * y) % 3)) % 4]; q.fillRect(x * 16 + 1, y * 16 + 1, 14, 14) } }) }); ball.add(mesh(new THREE.SphereGeometry(0.42, 26, 18), core))
      put(new THREE.CylinderGeometry(0.03, 0.03, 2.2, 10), metal(0x3a4246), 0.75, 1.05, 0); put(new THREE.CylinderGeometry(0.3, 0.36, 0.1, 28), matte(0x26302e), 0.75, 0, 0); put(new THREE.CylinderGeometry(0.02, 0.02, 0.8, 8), metal(0x3a4246), 0.4, 2.72, 0).rotation.z = Math.PI / 2; put(new THREE.CylinderGeometry(0.03, 0.03, 0.6, 10), metal(0x3a4246), 0.75, 2.42, 0); put(new THREE.CylinderGeometry(0.008, 0.008, 0.3, 6), metal(), 0, 2.6, 0)
      const soft = canvasTexture(64, 64, (q) => { const r = q.createRadialGradient(32, 32, 4, 32, 32, 30); r.addColorStop(0, '#fff'); r.addColorStop(0.7, 'rgba(255,255,255,.55)'); r.addColorStop(1, 'rgba(255,255,255,0)'); q.fillStyle = r; q.fillRect(0, 0, 64, 64) })
      const spots = named(new THREE.Group(), 'spots'); at(g, spots, 0, -0.035, 0)
      for (let i = 0; i < 34; i++) { const d = 1.4 + chance(i) * 7.2, a = chance(i * 7) * 7, o = ghost(mesh(new THREE.PlaneGeometry(0.75, 0.75), new THREE.MeshBasicMaterial({ map: soft, color: [0xff6b8a, 0x6fd3ff, 0xffd35e, 0x8dff9e, 0xc79bff][i % 5], transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }))); at(spots, o, Math.sin(a) * d, 0, Math.cos(a) * d); o.rotation.x = -Math.PI / 2; o.scale.setScalar(0.6 + d * 0.09) }
    },
    move({ obj, t, dt, clock, evening, beat }) {
      const on = t < 60 || beat !== null, k = on ? 1 : clamp(1 - (t - 60), 0, 1), pulse = beat === null ? 1 : 0.55 + 0.45 * (1 - (beat % 1)) ** 2
      part(obj, 'ball').rotation.y += dt * (0.3 + k * 1.1); part(obj, 'spots').rotation.y += dt * k * 0.55
      part(obj, 'spots').children.forEach((o: any, i: number) => { o.material.opacity = k * pulse * (evening ? 0.75 : 0.32) * (0.6 + 0.4 * Math.sin(clock * 2 + i * 1.9)) })
      return 0.05
    },
  },
  gumball: {
    build(g, put) {
      const red = gloss(0xc2371f); put(new THREE.CylinderGeometry(0.26, 0.38, 0.5, 32), red, 0, -0.3, 0); put(new THREE.CylinderGeometry(0.4, 0.42, 0.07, 32), red, 0, -0.56, 0); put(new THREE.CylinderGeometry(0.2, 0.3, 0.1, 32), red, 0, 0.72, 0); put(new THREE.SphereGeometry(0.06, 16, 12), metal(0xe6c15a), 0, 0.8, 0)
      const candy = [0xd8432f, 0xf2c230, 0x2f6fbf, 0x57a84f, 0xe27aa0, 0xf4f1e6].map(gloss), b = new THREE.SphereGeometry(0.072, 14, 10), jar = named(new THREE.Group(), 'jar'); g.add(jar)
      for (let i = 0; i < 52; i++) { const y = -0.02 + Math.floor(i / 11) * 0.1, a = i * 2.4, r = Math.sqrt(Math.max(0, 0.135 - (y - 0.3) ** 2)) * Math.sqrt(chance(i)) * 0.85; at(jar, mesh(b, candy[i % 6]), Math.sin(a) * r, y + chance(i * 3) * 0.05, Math.cos(a) * r) }
      const glass = put(new THREE.SphereGeometry(0.42, 36, 26), new THREE.MeshPhysicalMaterial({ color: 0xe6f6fb, roughness: 0.02, transparent: true, opacity: 0.2, clearcoat: 1, depthWrite: false }), 0, 0.32, 0); glass.renderOrder = 2; glass.userData.unlit = true
      const knob = named(new THREE.Group(), 'knob'); at(g, knob, 0, -0.18, 0.31); knob.add(mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.05, 20).rotateX(Math.PI / 2), metal())); at(knob, mesh(new THREE.BoxGeometry(0.16, 0.035, 0.04), metal()), 0, 0, 0.04)
      put(new THREE.BoxGeometry(0.17, 0.13, 0.08), matte(0x26302e), 0, -0.42, 0.35)
      for (let i = 0; i < 6; i++) { const o = named(mesh(b, candy[i]), 'out' + i); o.visible = false; at(g, o) }
    },
    move({ obj, t, face }) {
      part(obj, 'knob').rotation.z = smooth(t / 0.6) * Math.PI * 2
      part(obj, 'jar').rotation.y = Math.sin(t * 30) * Math.exp(-t * 4) * 0.12
      const u = t - 0.7
      for (let i = 0; i < 6; i++) { const o = part(obj, 'out' + i); o.visible = i === face % 6 && u > 0 && u < 9; if (o.visible) { const d = (1 - Math.exp(-u * 1.3)) * 1.7; o.position.set((face % 3 - 1) * d * 0.25, -0.525 + Math.abs(Math.cos(u * 7)) * Math.exp(-u * 2.4) * 0.3, 0.42 + d); o.scale.setScalar(clamp((9 - u) * 3, 0, 1)) } }
      return 0.6
    },
  },
}
