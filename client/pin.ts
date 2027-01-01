import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { onMat, tidyLook, type Look, type Pose } from '../shared/protocol.ts'
import { canvasTexture } from './desk.ts'
import { calm } from './dom.ts'
import { ease, Label, turn } from './scene.ts'

const M = (color: number, roughness = 0.4, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness })
const INK = M(0x1c2423, 0.3), WHITE = M(0xffffff), GOLD = M(0xf0b429, 0.25, 0.85), STEEL = M(0xcfd6d6, 0.25, 0.85), FELT = M(0x26262f, 0.9), RED = M(0xc2371f, 0.5), PINK = M(0xe88fa8, 0.7)
const lathe = (pts: number[][], n = 40) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), n)
const sphere = new THREE.SphereGeometry(1, 28, 20)

/** Where things go on each body: face height, how far forward and apart, and where a hat sits and how wide. */
interface Body { geo: THREE.BufferGeometry; face: [y: number, z: number, gap: number]; hat: [y: number, r: number] }
const star = () => {
  const s = new THREE.Shape()
  for (let i = 0; i < 10; i++) { const a = Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? 0.27 : 0.54; s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r) }
  return new THREE.ExtrudeGeometry(s, { depth: 0.16, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.06, bevelSegments: 5 }).translate(0, 0.9, -0.08)
}
const BODIES: Record<string, () => Body> = {
  classic: () => ({ geo: lathe([[0, 0.42], [0.33, 0.42], [0.36, 0.47], [0.33, 0.53], [0.17, 0.6], [0.145, 0.8], [0.16, 1.12], [0.27, 1.22], [0.31, 1.3], [0.29, 1.37], [0, 1.4]]), face: [0.98, 0.15, 0.075], hat: [1.385, 0.28] }),
  ball: () => ({ geo: new THREE.SphereGeometry(0.43, 40, 30).translate(0, 0.86, 0), face: [0.93, 0.42, 0.12], hat: [1.24, 0.26] }),
  cube: () => ({ geo: new RoundedBoxGeometry(0.74, 0.74, 0.74, 5, 0.11).translate(0, 0.82, 0), face: [0.88, 0.37, 0.14], hat: [1.185, 0.3] }),
  star: () => ({ geo: star(), face: [0.93, 0.15, 0.1], hat: [1.36, 0.17] }),
  gem: () => ({ geo: lathe([[0, 0.38], [0.44, 0.92], [0.3, 1.22], [0, 1.22]], 8).toNonIndexed(), face: [0.86, 0.39, 0.12], hat: [1.22, 0.24] }),
  mushroom: () => ({ geo: lathe([[0, 0.42], [0.2, 0.42], [0.17, 0.6], [0.16, 0.92], [0.22, 0.94], [0.52, 0.93], [0.55, 1.0], [0.46, 1.2], [0.27, 1.35], [0, 1.41]], 48), face: [0.75, 0.17, 0.075], hat: [1.38, 0.24] }),
}

/** Painted once per colour. Stripes and dots use the colour and a paler one. */
function skin(color: string, finish: string, shape: string): THREE.MeshPhysicalMaterial {
  const c = new THREE.Color(color), m = new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.08, flatShading: shape === 'gem' })
  if (finish === 'matte') { m.roughness = 0.95; m.clearcoat = 0 }
  else if (finish === 'metal') { m.metalness = 0.9; m.roughness = 0.2 }
  else if (finish === 'glitter') {
    m.emissiveMap = canvasTexture(256, 256, (g) => { g.fillStyle = '#000'; g.fillRect(0, 0, 256, 256); for (let i = 0; i < 620; i++) { g.fillStyle = ['#fff', '#ffe9a8', '#bfe6ff', '#ffc4e6'][i % 4]; g.globalAlpha = 0.35 + Math.random() * 0.65; const s = 0.8 + Math.random() * 1.9; g.fillRect(Math.random() * 256, Math.random() * 256, s, s) } })
    m.emissive.set(0xffffff); m.emissiveIntensity = 0.75
  } else if (finish === 'stripes' || finish === 'dots') {
    const pale = c.clone().lerp(new THREE.Color(0xffffff), c.getHSL({ h: 0, s: 0, l: 0 }).l > 0.72 ? -0.35 : 0.72)
    m.color.set(0xffffff)
    m.map = canvasTexture(256, 256, (g) => {
      g.fillStyle = color; g.fillRect(0, 0, 256, 256); g.fillStyle = '#' + pale.getHexString()
      if (finish === 'stripes') for (let i = 0; i < 4; i++) g.fillRect(i * 64, 0, 32, 256)
      else for (let y = 0; y < 5; y++) for (let x = 0; x < 6; x++) { g.beginPath(); g.ellipse(((x + (y % 2) / 2) * 256) / 6 + 12, y * 51 + 26, 9, 11, 0, 0, 7); g.fill() }
    })
    m.map.wrapS = m.map.wrapT = THREE.RepeatWrapping
  }
  return m
}

const put = (g: THREE.Object3D, geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, sx = 1, sy = sx, sz = sx) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.scale.set(sx, sy, sz); g.add(o); return o }

function face(kind: string, [y, z, gap]: Body['face']) {
  const g = new THREE.Group(), s = gap / 0.1
  g.position.set(0, y, z); g.scale.setScalar(s)
  const eye = (x: number, r = 0.058) => { put(g, sphere, WHITE, x, 0, 0, r, r, r * 0.8); put(g, sphere, INK, x, 0, r * 0.52, r * 0.6, r * 0.6, r * 0.5) }
  const arc = (x: number, from: number, r = 0.045, y = 0) => put(g, new THREE.TorusGeometry(r, 0.014, 8, 20, Math.PI), INK, x, y, 0.045).rotation.set(0, 0, from)
  if (kind === 'happy') { for (const x of [-0.1, 0.1]) arc(x, 0); arc(0, Math.PI, 0.04, -0.09) }
  else if (kind === 'sleepy') { for (const x of [-0.1, 0.1]) arc(x, Math.PI, 0.045, 0.02) }
  else if (kind === 'one eye') eye(0, 0.1)
  else {
    for (const x of [-0.1, 0.1]) eye(x, kind === 'surprised' ? 0.075 : 0.058)
    if (kind === 'surprised') put(g, new THREE.TorusGeometry(0.028, 0.012, 8, 20), INK, 0, -0.13, 0.03)
    if (kind === 'glasses' || kind === 'cool') {
      const lens = kind === 'cool' ? new THREE.MeshPhysicalMaterial({ color: 0x0c0f14, roughness: 0.05, clearcoat: 1 }) : null
      for (const x of [-0.1, 0.1]) {
        put(g, new THREE.TorusGeometry(0.078, 0.013, 10, 32), kind === 'cool' ? INK : GOLD, x, 0, 0.065)
        if (lens) put(g, new THREE.CylinderGeometry(0.078, 0.078, 0.02, 32), lens, x, 0, 0.065).rotation.x = Math.PI / 2
      }
      put(g, new THREE.BoxGeometry(0.05, 0.016, 0.016), kind === 'cool' ? INK : GOLD, 0, 0.02, 0.07)
    }
  }
  return g
}

function hat(kind: string, [y, r]: Body['hat'], color: THREE.Color, body: Body) {
  const g = new THREE.Group()
  g.position.y = y; g.scale.setScalar(r / 0.28)
  if (kind === 'top hat') {
    put(g, lathe([[0, 0], [0.36, 0], [0.37, 0.025], [0.22, 0.05], [0.2, 0.2], [0.235, 0.42], [0, 0.42]]), FELT); put(g, new THREE.CylinderGeometry(0.217, 0.221, 0.07, 36, 1, true), RED, 0, 0.1, 0)
    g.rotation.z = -0.1
  } else if (kind === 'party hat') {
    const m = new THREE.MeshStandardMaterial({ roughness: 0.6, map: canvasTexture(128, 128, (c) => { ['#f2c230', '#2f9c95', '#d8432f', '#f4f1e6'].forEach((k, i) => { c.fillStyle = k; c.fillRect(0, i * 32, 128, 32) }) }) })
    put(g, new THREE.ConeGeometry(0.2, 0.46, 32, 1, true), m, 0, 0.21, 0); put(g, sphere, PINK, 0, 0.46, 0, 0.06); g.rotation.z = 0.12
  } else if (kind === 'crown') {
    put(g, new THREE.CylinderGeometry(0.235, 0.215, 0.11, 32, 1, true), Object.assign(GOLD.clone(), { side: THREE.DoubleSide }), 0, 0.045, 0)
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; put(g, new THREE.ConeGeometry(0.062, 0.15, 4), GOLD, Math.sin(a) * 0.225, 0.16, Math.cos(a) * 0.225); put(g, sphere, [RED, M(0x2f6fbf, 0.2)][i % 2], Math.sin(a) * 0.235, 0.05, Math.cos(a) * 0.235, 0.026) }
  } else if (kind === 'propeller cap') {
    const cap = new THREE.SphereGeometry(0.25, 32, 14, 0, Math.PI * 2, 0, Math.PI / 2), m = new THREE.MeshStandardMaterial({ roughness: 0.7, map: canvasTexture(256, 32, (c) => { ['#d8432f', '#f2c230', '#2f6fbf', '#57a84f'].forEach((k, i) => { c.fillStyle = k; c.fillRect(i * 64, 0, 64, 32) }) }) })
    put(g, cap, m, 0, -0.04, 0, 1, 0.85, 1); put(g, new THREE.CylinderGeometry(0.012, 0.012, 0.1, 8), STEEL, 0, 0.2, 0)
    const p = new THREE.Group(); p.position.y = 0.25; p.userData.spin = true
    for (const s of [-1, 1]) put(p, sphere, s > 0 ? RED : GOLD, s * 0.13, 0, 0, 0.13, 0.014, 0.045)
    put(p, sphere, STEEL, 0, 0, 0, 0.028); g.add(p)
  } else if (kind === 'cat ears') {
    const fur = M(color.clone().multiplyScalar(0.75).getHex(), 0.8)
    for (const s of [-1, 1]) { const e = put(g, new THREE.ConeGeometry(0.1, 0.2, 4), fur, s * 0.17, 0.05, 0); e.rotation.set(0, Math.PI / 4, -s * 0.28); const i = put(g, new THREE.ConeGeometry(0.06, 0.14, 4), PINK, s * 0.168, 0.045, 0.03); i.rotation.copy(e.rotation) }
  } else if (kind === 'headphones') {
    const [fy, , ] = body.face, drop = (fy - y) / g.scale.x, w = 0.33
    put(g, new THREE.TorusGeometry(w, 0.028, 12, 40, Math.PI), FELT, 0, Math.min(drop + 0.1, -0.03), 0).scale.y = Math.max(1, (0.06 - drop) / w)
    for (const s of [-1, 1]) { put(g, new THREE.CylinderGeometry(0.11, 0.11, 0.09, 28), FELT, s * w, drop + 0.06, 0).rotation.z = Math.PI / 2; put(g, new THREE.CylinderGeometry(0.085, 0.085, 0.1, 28), M(color.getHex(), 0.4), s * w, drop + 0.06, 0).rotation.z = Math.PI / 2 }
  } else if (kind === 'halo') {
    const h = put(g, new THREE.TorusGeometry(0.22, 0.026, 12, 48), new THREE.MeshBasicMaterial({ color: 0xffe9a0, toneMapped: false }), 0, 0.2, 0); h.rotation.x = Math.PI / 2 - 0.16; h.userData.float = true
  } else if (kind === 'flower') {
    put(g, new THREE.CylinderGeometry(0.014, 0.014, 0.24, 8), M(0x3f8f58), 0, 0.1, 0)
    const f = new THREE.Group(); f.position.y = 0.26; f.rotation.x = 0.5
    for (let i = 0; i < 7; i++) { const a = (i / 7) * Math.PI * 2; put(f, sphere, WHITE, Math.sin(a) * 0.105, 0, Math.cos(a) * 0.105, 0.055, 0.022, 0.055) }
    put(f, sphere, GOLD, 0, 0.014, 0, 0.062, 0.035, 0.062); g.add(f); g.userData.sway = true
  } else if (kind === 'wizard hat') {
    const cloth = new THREE.MeshStandardMaterial({ roughness: 0.85, map: canvasTexture(256, 256, (c) => { c.fillStyle = '#35307a'; c.fillRect(0, 0, 256, 256); c.fillStyle = '#f2d060'; c.font = '38px serif'; for (let i = 0; i < 16; i++) c.fillText('★', (i % 4) * 64 + ((i >> 2) % 2) * 30, (i >> 2) * 62 + 40) }) })
    put(g, lathe([[0, 0], [0.4, -0.01], [0.41, 0.015], [0.23, 0.05], [0.17, 0.24], [0.1, 0.44], [0.0, 0.66]]), cloth); g.rotation.z = 0.1
  }
  return g
}

/** Builds a pin from its owner's choices. The same model serves the room and the preview. */
export function pinModel(color: string, raw: Partial<Look>): THREE.Group {
  const look = tidyLook(raw), g = new THREE.Group(), b = BODIES[look.shape]()
  put(g, b.geo, skin(color, look.finish, look.shape))
  put(g, new THREE.CylinderGeometry(0.022, 0.004, 0.46, 12), STEEL, 0, 0.23, 0)
  g.add(face(look.face, b.face), hat(look.hat, b.hat, new THREE.Color(color), b))
  g.userData.top = b.hat[0]
  g.traverse((o) => { o.castShadow = o instanceof THREE.Mesh })
  return g
}
export function animatePin(g: THREE.Object3D, t: number, dt: number) {
  g.traverse((o) => {
    if (o.userData.spin) o.rotation.y += dt * 9
    if (o.userData.float) o.position.y = 0.2 + Math.sin(t * 2.2) * 0.02
    if (o.userData.sway) o.rotation.z = Math.sin(t * 1.7) * 0.12
  })
}
/** Shared materials stay; what was made for this one pin goes. */
export function disposePin(g: THREE.Object3D) {
  const keep = new Set<THREE.Material>([INK, WHITE, GOLD, STEEL, FELT, RED, PINK])
  g.traverse((o) => { if (o instanceof THREE.Mesh) { if (o.geometry !== sphere) o.geometry.dispose(); if (!keep.has(o.material)) { o.material.map?.dispose(); o.material.emissiveMap?.dispose(); o.material.dispose() } } })
}
/** White or black, whichever can be read on a colour. */
export const readable = (color: string) => { const c = new THREE.Color(color); return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b > 0.34 ? '#26302e' : '#ffffff' }

const SIZE = 0.78
/** Someone in the room: a pushpin whose tip rests on the mat. */
export class Pin {
  group = new THREE.Group()
  private body = new THREE.Group()
  private model: THREE.Group | null = null
  private label = new Label('#d8432f', '#ffffff')
  private dot: THREE.Mesh
  private beam: THREE.Line
  private target: Pose | null = null
  private hop = 0
  private t = Math.random() * 9
  private made = ''
  level = 0
  name = ''
  /** Your own pin is only for looking at from above. */
  shown = true

  constructor(private scene: THREE.Scene) {
    this.group.add(this.body, this.label.sprite)
    this.body.scale.setScalar(SIZE)
    this.group.visible = false
    this.dot = new THREE.Mesh(new THREE.SphereGeometry(0.018, 16, 12), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.75 }))
    this.beam = new THREE.Line(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3)), new THREE.LineBasicMaterial({ transparent: true, opacity: 0.4 }))
    this.beam.frustumCulled = false
    this.dot.visible = this.beam.visible = false
    scene.add(this.group, this.dot, this.beam)
  }
  identify(name: string, color: string, look: Look) {
    this.name = name
    const key = color + JSON.stringify(look)
    if (key !== this.made) {
      this.made = key
      if (this.model) { this.body.remove(this.model); disposePin(this.model) }
      this.model = pinModel(color, look)
      this.body.add(this.model)
      this.label.sprite.position.y = this.model.userData.top * SIZE + (look.hat === 'none' ? 0.28 : look.hat === 'wizard hat' ? 0.72 : 0.58)
      ;(this.dot.material as THREE.MeshBasicMaterial).color.set(color)
      ;(this.beam.material as THREE.LineBasicMaterial).color.set(color)
    }
    this.label.set(name, color, readable(color))
  }
  moveTo(raw: Pose) {
    const [x, z] = onMat(raw.x, raw.z, 0.3), p = { ...raw, x, z, y: Math.min(Math.max(raw.y, 0), 3) }
    if (!this.target) { this.group.position.set(p.x, 0, p.z); this.group.rotation.y = p.yaw + Math.PI }
    this.target = p
  }
  update(dt: number, viewer: THREE.Vector3) {
    const t = this.target
    if (!t) return
    // Someone standing where you stand would fill your view.
    this.group.visible = this.shown && Math.hypot(viewer.x - this.group.position.x, viewer.y - 1.6, viewer.z - this.group.position.z) > 0.7
    const g = this.group.position
    // Chase the newest pose instead of buffering, which would add delay.
    const k = ease(18, dt), dx = (t.x - g.x) * k, dz = (t.z - g.z) * k
    g.x += dx; g.z += dz
    const lift = Math.max(0, t.y - 1.6)
    g.y += (lift - g.y) * k
    this.group.rotation.y = turn(this.group.rotation.y, t.yaw + Math.PI, k)
    const speed = Math.hypot(dx, dz) / Math.max(dt, 1e-3)
    if (!calm && speed > 0.3) this.hop += dt * 11
    else this.hop = 0
    this.body.position.y = Math.abs(Math.sin(this.hop)) * 0.12
    this.body.scale.y = SIZE * (1 + Math.min(this.level, 1) * 0.18) // people bob as they talk
    if (this.model && !calm) animatePin(this.model, (this.t += dt), dt)
    this.dot.visible = this.beam.visible = this.shown && !!t.cursor
    if (t.cursor) {
      this.dot.position.lerp(new THREE.Vector3(...t.cursor), ease(25, dt))
      const a = this.beam.geometry.getAttribute('position') as THREE.BufferAttribute
      a.setXYZ(0, g.x, g.y + 0.76, g.z); a.setXYZ(1, this.dot.position.x, this.dot.position.y, this.dot.position.z)
      a.needsUpdate = true
    }
  }
  dispose() {
    this.scene.remove(this.group, this.dot, this.beam)
    if (this.model) disposePin(this.model)
    this.label.dispose()
  }
}
