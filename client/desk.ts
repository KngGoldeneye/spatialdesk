import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { MAT, MATS } from '../shared/protocol.ts'

/** The desk you are standing on, at the size it would be if you were as tall as a pushpin. */

const LINE = '#b9dccb'
type V3 = [number, number, number]
const v2 = (pts: number[][]) => pts.map(([x, y]) => new THREE.Vector2(x, y))
const v3 = (pts: V3[]) => pts.map((p) => new THREE.Vector3(...p))
const std = (color: number, roughness = 0.6, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness })
const gloss = (color: number) => new THREE.MeshPhysicalMaterial({ color, roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.12 })
const steel = new THREE.MeshStandardMaterial({ color: 0xcfd6d6, roughness: 0.22, metalness: 1 })

function add<T extends THREE.Object3D>(to: THREE.Object3D, o: T, at: V3 = [0, 0, 0], turn: V3 = [0, 0, 0]): T {
  o.position.set(...at); o.rotation.set(...turn); to.add(o)
  return o
}
const mesh = (g: THREE.BufferGeometry, m: THREE.Material) => new THREE.Mesh(g, m)
const tube = (pts: V3[], r: number, n = 120, tension = 0.5) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(v3(pts), false, 'catmullrom', tension), n, r, 14)

export function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas')
  c.width = w; c.height = h
  draw(c.getContext('2d')!)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 16
  return t
}
/** A soft round glow, for light, steam and dust. */
const puff = () => canvasTexture(128, 128, (g) => {
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64)
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.35, 'rgba(255,255,255,.45)'); r.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = r; g.fillRect(0, 0, 128, 128)
})

interface Solid { x: number; z: number; r: number }

export class Desk {
  group = new THREE.Group()
  /** Round footprints of things you walk around rather than through. */
  solids: Solid[] = []
  private loose: { things: THREE.Object3D[]; solids: Solid[] } | null = null
  private stuff = { things: [] as THREE.Object3D[], solids: [] as Solid[] }
  /** Takes the paperclips, notes and other small things off the mat, to make room, or puts them back. */
  tidy(away: boolean) {
    for (const o of this.stuff.things) o.visible = !away
    this.solids = [...this.solids.filter((s) => !this.stuff.solids.includes(s)), ...(away ? [] : this.stuff.solids)]
  }
  private t = 0
  private soft = puff()
  private bulb = new THREE.MeshStandardMaterial({ color: 0xfff3d6, emissive: 0xffd9a0, emissiveIntensity: 0 })
  private glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.soft, color: 0xffcf8a, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0, fog: false }))
  lamp = new THREE.SpotLight(0xffc98a, 0, 0, 0.82, 0.75, 1.1)
  private steam: THREE.Sprite[] = []
  plane = new THREE.Group()
  private dust: THREE.Points
  private leaves: THREE.Object3D[] = []

  constructor() {
    this.group.add(wood(), ...mat(this.ripple, this.paint), ...this.windowFrame())
    this.pencil(); this.mug(); this.lampStand(); this.books(); this.plant()
    this.loose = this.stuff; this.tape(); this.scissors(); this.smallThings(); this.loose = null
    this.paperPlane()
    this.dust = this.specks(260, 0.06, 0.32, () => [(Math.random() - 0.5) * 44, Math.random() * 11 + 0.3, (Math.random() - 0.5) * 32], () => 0xfff4d8)
  }

  /** Rings of light that run through the mat's printed lines: x, z, age and size of each. */
  ripple = { rings: { value: Array.from({ length: 6 }, () => new THREE.Vector4(0, 0, 99, 0)) }, strength: { value: 0.35 } }
  /** Filled in by the mat, which knows how to repaint itself. */
  paint: { mat: (color: string) => void } = { mat: () => {} }
  private next = 0
  splash(x: number, z: number, size = 1) { this.ripple.rings.value[this.next++ % 6].set(x, z, 0, size) }
  fadeRipples(dt: number) { for (const r of this.ripple.rings.value) r.z += dt }

  /** From 0, a dark lamp in daylight, to 1, the only real light in the room. */
  setLamp(on: number) {
    this.lamp.intensity = on * 310
    this.lamp.visible = on > 0.01
    this.bulb.emissiveIntensity = on * 7
    this.glow.material.opacity = on * 0.5
  }

  /** Plainer surfaces and no extras, for slow graphics. */
  simplify() {
    this.group.traverse((o) => { if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshPhysicalMaterial) { o.material.clearcoat = 0; o.material.needsUpdate = true } })
    this.dust.visible = false
    this.splash = () => {} // no rings, so the mat skips that work
  }

  update(dt: number) {
    const t = (this.t += dt)
    this.steam.forEach((s, i) => {
      const k = (t * 0.11 + i / this.steam.length) % 1
      s.position.set(Math.sin(t * 0.5 + i * 1.9) * 0.55 * k, 5.4 + k * 6.5, Math.cos(t * 0.4 + i * 2.3) * 0.5 * k)
      s.scale.setScalar(1.6 + k * 3.4)
      s.material.opacity = Math.sin(k * Math.PI) * 0.2
    })
    const at = (u: number) => new THREE.Vector3(Math.sin(u) * 17, 7.5 + Math.sin(u * 1.7) * 1.8, Math.sin(u * 2) * 9 - 3)
    const u = t * 0.16, here = at(u), next = at(u + 0.02), after = at(u + 0.04)
    this.plane.position.copy(here)
    this.plane.lookAt(next)
    const bend = (next.x - here.x) * (after.z - next.z) - (next.z - here.z) * (after.x - next.x)
    this.plane.rotateZ(THREE.MathUtils.clamp(-bend * 24, -0.7, 0.7))
    this.dust.rotation.y = Math.sin(t * 0.03) * 0.12
    this.dust.position.y = Math.sin(t * 0.13) * 0.5
    this.leaves.forEach((l, i) => { l.rotation.z = l.userData.z + Math.sin(t * 0.8 + i * 1.3) * 0.02 })
  }

  private place(g: THREE.Object3D, x: number, z: number, ry: number, ...solids: [number, number, number][]) {
    g.traverse((c) => { if (c instanceof THREE.Mesh) c.castShadow = c.receiveShadow = true })
    g.position.x = x; g.position.z = z; g.rotation.y = ry
    for (const [sx, sz, r] of solids) { const s = { x: x + Math.cos(ry) * sx + Math.sin(ry) * sz, z: z - Math.sin(ry) * sx + Math.cos(ry) * sz, r }; this.solids.push(s); this.loose?.solids.push(s) }
    this.loose?.things.push(g)
    this.group.add(g)
  }

  private specks(n: number, size: number, opacity: number, where: () => V3, color: () => number) {
    const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), c = new THREE.Color()
    for (let i = 0; i < n; i++) { pos.set(where(), i * 3); c.set(color()); col.set([c.r, c.g, c.b], i * 3) }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3))
    const p = new THREE.Points(g, new THREE.PointsMaterial({ size, map: this.soft, vertexColors: true, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }))
    p.frustumCulled = false
    this.group.add(p)
    return p
  }

  /** Never seen, only its shadow: the bars of a tall window, falling across the desk. */
  private windowFrame() {
    const g = new THREE.Group(), unseen = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false })
    for (const x of [-15, -5, 5, 15]) add(g, mesh(new THREE.BoxGeometry(0.9, 44, 0.3), unseen), [x, 0, 0])
    for (const y of [-9, 3, 15]) add(g, mesh(new THREE.BoxGeometry(50, 0.9, 0.3), unseen), [0, y, 0])
    g.position.set(-11.5, 27, 16.2)
    g.lookAt(0, 0, 0)
    g.traverse((o) => { o.castShadow = true })
    return [g]
  }

  private pencil() {
    const g = new THREE.Group()
    const lie: V3 = [0, 0, Math.PI / 2]
    add(g, mesh(new THREE.CylinderGeometry(0.6, 0.6, 13, 6), gloss(0xf0a91c)), [0, 0, 0], lie)
    add(g, mesh(new THREE.CylinderGeometry(0.16, 0.6, 1.7, 24), std(0xe2bd8d, 0.9)), [-7.35, 0, 0], lie)
    add(g, mesh(new THREE.CylinderGeometry(0.015, 0.16, 0.5, 24), std(0x2b3032, 0.4)), [-8.45, 0, 0], lie)
    add(g, mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.9, 32), steel), [6.9, 0, 0], lie)
    add(g, mesh(new THREE.CylinderGeometry(0.57, 0.57, 0.9, 32), std(0xe58c86, 0.9)), [7.7, 0, 0], lie)
    g.position.y = 0.52
    this.place(g, -2, -10.6, 0.12, ...Array.from({ length: 15 }, (_, i): [number, number, number] => [i * 1.15 - 8.2, 0, 0.85]))
  }

  private mug() {
    const g = new THREE.Group(), glaze = gloss(0xf4f1e6), blue = gloss(0x2f55a4)
    add(g, mesh(new THREE.LatheGeometry(v2([[0, 0], [2.3, 0], [2.6, 0.3], [2.7, 6], [2.55, 6.1], [2.42, 5.9], [2.35, 0.6], [0, 0.5]]), 72), glaze))
    add(g, mesh(new THREE.CylinderGeometry(2.725, 2.705, 0.55, 72, 1, true), blue), [0, 4.9, 0])
    add(g, mesh(new THREE.CircleGeometry(2.4, 48), new THREE.MeshPhysicalMaterial({ color: 0x3a1f10, roughness: 0.08, clearcoat: 1 })), [0, 5.1, 0], [-Math.PI / 2, 0, 0])
    add(g, mesh(new THREE.TorusGeometry(1.5, 0.32, 20, 48, Math.PI), glaze), [2.6, 3.1, 0], [0, 0, -Math.PI / 2])
    for (let i = 0; i < 7; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.soft, transparent: true, opacity: 0, depthWrite: false }))
      s.position.y = 6; this.steam.push(s); g.add(s)
    }
    // A cork coaster, slightly too small.
    add(g, mesh(new THREE.CylinderGeometry(3.3, 3.3, 0.25, 64), std(0xb98752, 0.95)), [0, -0.12, 0])
    g.position.y = 0.25
    this.place(g, 15.2, -9.3, 0.6, [0, 0, 3.6])
  }

  private lampStand() {
    const g = new THREE.Group(), paint = gloss(0xc2371f), dark = std(0x26302e, 0.5)
    add(g, mesh(new THREE.CylinderGeometry(3.4, 3.7, 0.7, 64), paint), [0, 0.35, 0])
    add(g, mesh(new THREE.CylinderGeometry(0.24, 0.24, 13, 20), steel), [-1.2, 6.9, 0], [0, 0, 0.19])
    add(g, mesh(new THREE.SphereGeometry(0.62, 24, 16), dark), [-2.45, 13.3, 0])
    add(g, mesh(new THREE.CylinderGeometry(0.24, 0.24, 13, 20), steel), [3.3, 16.0, 0], [0, 0, -1.13])
    const head = new THREE.Group()
    const shade = paint.clone(); shade.side = THREE.DoubleSide
    add(head, mesh(new THREE.LatheGeometry(v2([[0.5, 1.9], [0.75, 1.9], [1.1, 1.1], [2.7, -1.2], [2.75, -1.35]]), 56), shade))
    add(head, mesh(new THREE.CylinderGeometry(0.72, 0.72, 0.7, 24), dark), [0, 2.1, 0])
    add(head, mesh(new THREE.SphereGeometry(0.85, 32, 20), this.bulb), [0, -0.35, 0])
    add(g, head, [9.6, 18.0, 0], [0, 0, 0.42])
    this.glow.scale.setScalar(7); add(head, this.glow, [0, -0.8, 0])
    this.place(g, -17, -19.5, -0.62)
    for (const o of head.children) o.castShadow = false // or the lamp would shade itself
    this.lamp.position.set(-9.2, 17.2, -13.6)
    this.lamp.target.position.set(-1, 0, -1)
    this.lamp.castShadow = true
    this.lamp.shadow.mapSize.set(2048, 2048); this.lamp.shadow.radius = 5; this.lamp.shadow.bias = -0.0015; this.lamp.shadow.normalBias = 0.16
    this.lamp.shadow.camera.near = 4; this.lamp.shadow.camera.far = 60
    this.group.add(this.lamp, this.lamp.target)
  }

  private books() {
    const g = new THREE.Group()
    let y = 0
    for (const [w, h, d, color, turn] of [[13, 1.7, 9.5, 0x2f4d3f, 0], [12, 1.3, 9, 0xa5452f, 0.09], [11.4, 2, 8.6, 0x2f4a86, -0.07], [9.5, 1.1, 7.4, 0xd69a2a, 0.16]] as const) {
      const b = new THREE.Group()
      const cover = std(color, 0.7)
      add(b, mesh(new RoundedBoxGeometry(w, 0.16, d, 2, 0.06), cover), [0, h / 2 - 0.08, 0])
      add(b, mesh(new RoundedBoxGeometry(w, 0.16, d, 2, 0.06), cover), [0, 0.08 - h / 2, 0])
      add(b, mesh(new RoundedBoxGeometry(0.22, h, d, 3, 0.1), cover), [-w / 2, 0, 0])
      add(b, mesh(new THREE.BoxGeometry(w - 0.5, h - 0.3, d - 0.5), std(0xf1ead8, 0.95)), [0.05, 0, 0])
      add(b, mesh(new THREE.BoxGeometry(0.26, h * 0.5, d * 0.45), std(0xe9d9a8, 0.5)), [-w / 2 - 0.01, 0, 0])
      add(g, b, [0, y + h / 2, 0], [0, turn, 0])
      y += h
    }
    g.position.y = -0.14
    this.place(g, -30, -5, 0.5)
  }

  private plant() {
    const g = new THREE.Group()
    add(g, mesh(new THREE.LatheGeometry(v2([[0, 0], [2.6, 0], [3.5, 5.4], [3.9, 5.4], [3.95, 6.5], [3.4, 6.5], [3.3, 5.6], [0, 5.6]]), 56), std(0xc4683f, 0.85)))
    add(g, mesh(new THREE.CircleGeometry(3.35, 40), std(0x3b2a1e, 1)), [0, 5.7, 0], [-Math.PI / 2, 0, 0])
    const leaf = new THREE.Shape()
    leaf.moveTo(0, 0); leaf.bezierCurveTo(1.7, 1.8, 1.5, 5, 0, 7.6); leaf.bezierCurveTo(-1.5, 5, -1.7, 1.8, 0, 0)
    const shape = new THREE.ShapeGeometry(leaf, 16), p = shape.getAttribute('position')
    for (let i = 0; i < p.count; i++) p.setZ(i, Math.abs(p.getX(i)) * 0.35 - (p.getY(i) / 7.6) ** 2 * 2.6)
    shape.computeVertexNormals()
    for (let i = 0; i < 15; i++) {
      const m = new THREE.MeshStandardMaterial({ color: [0x3f8f58, 0x2f7a4c, 0x5aa864][i % 3], roughness: 0.55, side: THREE.DoubleSide })
      const arm = new THREE.Group(), tilt = 0.18 + (i % 5) * 0.16, s = 1.15 - (i % 5) * 0.07
      add(arm, mesh(shape, m), [0, 0, 0], [-tilt, 0, 0]).scale.setScalar(s)
      arm.userData.z = 0
      add(g, arm, [Math.sin(i * 2.4) * 0.6, 5.6, Math.cos(i * 2.4) * 0.6], [0, i * 2.4 + Math.PI, 0])
      this.leaves.push(arm)
    }
    g.position.y = -0.14
    this.place(g, 28, -12, 0)
  }

  private tape() {
    const g = new THREE.Group()
    const ring = new THREE.Shape(); ring.absarc(0, 0, 2.5, 0, Math.PI * 2, false)
    const hole = new THREE.Path(); hole.absarc(0, 0, 1.7, 0, Math.PI * 2, true); ring.holes.push(hole)
    add(g, mesh(new THREE.ExtrudeGeometry(ring, { depth: 1.6, bevelEnabled: false, curveSegments: 64 }), new THREE.MeshPhysicalMaterial({ color: 0xe9c46a, roughness: 0.25, clearcoat: 1, transparent: true, opacity: 0.93 })), [0, 0, 0], [-Math.PI / 2, 0, 0])
    add(g, mesh(new THREE.CylinderGeometry(1.72, 1.72, 1.62, 48, 1, true), new THREE.MeshStandardMaterial({ color: 0xf5f2ea, side: THREE.DoubleSide, roughness: 0.9 })), [0, 0.8, 0])
    this.place(g, 15.5, 8.2, 0, [0, 0, 2.9])
  }

  private scissors() {
    const g = new THREE.Group(), red = gloss(0x2f7f86)
    const blade = new THREE.Shape(); blade.moveTo(-0.45, 0); blade.lineTo(0.5, 0); blade.lineTo(0.28, 6); blade.quadraticCurveTo(0.1, 7.6, -0.3, 8); blade.lineTo(-0.45, 0)
    const geo = new THREE.ExtrudeGeometry(blade, { depth: 0.12, bevelEnabled: true, bevelSize: 0.04, bevelThickness: 0.04, bevelSegments: 2 })
    for (const s of [-1, 1]) {
      const half = new THREE.Group()
      const b = add(half, mesh(geo, steel), [0, s > 0 ? 0.3 : 0.12, 0], [-Math.PI / 2, 0, 0])
      b.scale.x = s
      add(half, mesh(tube([[s * 0.1, 0.25, -0.3], [-s * 0.2, 0.25, 1.4], [-s * 1.2, 0.25, 2.2], [-s * 2.1, 0.25, 3.3], [-s * 1.9, 0.25, 4.7], [-s * 0.9, 0.25, 5.1], [-s * 0.25, 0.25, 4.2], [-s * 0.25, 0.25, 2.6]], 0.3), red))
      half.rotation.y = s * 0.2
      g.add(half)
    }
    add(g, mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.6, 24), steel), [0, 0.35, -0.3])
    this.place(g, -15.6, 7.6, 0.75)
  }

  private smallThings() {
    const eraser = new THREE.Group()
    add(eraser, mesh(new RoundedBoxGeometry(4.2, 1.1, 1.9, 5, 0.22), std(0xf4f3ee, 0.95)))
    add(eraser, mesh(new RoundedBoxGeometry(2.7, 1.16, 1.96, 3, 0.1), std(0x2f55a4, 0.6)), [0.75, 0, 0])
    eraser.position.y = 0.58
    this.place(eraser, -12.5, -5.2, 0.9, [-1.3, 0, 1.15], [0, 0, 1.15], [1.3, 0, 1.15])

    const notes = new THREE.Group()
    ;[0xf3cf57, 0xf3cf57, 0xef9a8f, 0x9cc9e8].forEach((c, i) => add(notes, mesh(new THREE.BoxGeometry(3, 0.28, 3), std(c, 0.95)), [0, 0.14 + i * 0.28, 0], [0, i * 0.07 - 0.1, 0]))
    this.place(notes, 8.2, 9.6, 0.3, [0, 0, 2])

    const clip = (color: number, x: number, z: number, ry: number, s = 1) => {
      const g = new THREE.Group()
      const m = color ? gloss(color) : steel
      g.add(mesh(tube([[0, 0.09, 0], [0, 0.09, 3.4], [0.35, 0.09, 3.9], [0.95, 0.09, 3.9], [1.3, 0.09, 3.4], [1.3, 0.09, -0.6], [0.9, 0.09, -1.1], [0.1, 0.09, -1.1], [-0.35, 0.09, -0.6], [-0.35, 0.09, 3.9], [0.1, 0.09, 4.5], [1.2, 0.09, 4.5], [1.7, 0.09, 3.9], [1.7, 0.09, 0]], 0.085, 220, 0.35), m))
      g.scale.setScalar(s)
      this.place(g, x, z, ry)
    }
    clip(0, -6.5, 8.2, 0.8); clip(0xc2371f, -8.6, 10.4, 2.1, 0.85); clip(0x2f55a4, 2.5, 11.2, -0.9, 0.9)

    const coins = new THREE.Group()
    ;[[0, 0, 0xd8a13a], [0.1, 0.05, 0xd8a13a], [-0.06, 0.12, 0xc9d0d0], [0.05, -0.05, 0xb9683f]].forEach(([x, z, c], i) => {
      const coin = mesh(new THREE.CylinderGeometry(1.1, 1.1, 0.2, 56), new THREE.MeshStandardMaterial({ color: c, metalness: 1, roughness: 0.3 }))
      add(coins, coin, [x, 0.1 + i * 0.2, z])
      add(coins, mesh(new THREE.TorusGeometry(0.98, 0.05, 8, 56), coin.material), [x, 0.2 + i * 0.2, z], [Math.PI / 2, 0, 0])
    })
    this.place(coins, 17.6, 1.2, 0, [0, 0, 1.45])

    // Pushpins nobody is using, stuck in the corner.
    const pin = new THREE.LatheGeometry(v2([[0, 0.42], [0.33, 0.42], [0.36, 0.47], [0.33, 0.53], [0.17, 0.6], [0.145, 0.8], [0.16, 1.12], [0.27, 1.22], [0.31, 1.3], [0.29, 1.37], [0, 1.4]]), 32)
    ;[[17.6, 12, 0xd8432f, 0.2], [18.4, 11.2, 0x25805f, -0.25], [-18.2, -12.2, 0x2f55a4, 0.18], [-17.3, -11.6, 0xefb02e, -0.14]].forEach(([x, z, c, lean]) => {
      const g = new THREE.Group()
      add(g, mesh(pin, gloss(c))); add(g, mesh(new THREE.CylinderGeometry(0.022, 0.004, 0.44, 10), steel), [0, 0.22, 0])
      g.rotation.z = lean
      this.place(g, x, z, 0, [0, 0, 0.5])
    })
  }

  private paperPlane() {
    const g = new THREE.BufferGeometry()
    // Nose along +z. Two wings and a keel.
    const P: V3[] = [[0, 0, 1.5], [-1, 0.16, -1], [-0.1, 0.1, -1], [0, 0, 1.5], [0.1, 0.1, -1], [1, 0.16, -1], [0, 0, 1.5], [-0.1, 0.1, -1], [0, -0.42, -0.9], [0, 0, 1.5], [0, -0.42, -0.9], [0.1, 0.1, -1]]
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P.flat()), 3))
    g.computeVertexNormals()
    const m = mesh(g, new THREE.MeshStandardMaterial({ color: 0xffffff, side: THREE.DoubleSide, roughness: 0.9 }))
    m.castShadow = true
    this.plane.add(m)
    this.plane.position.set(9, 7, -7); this.plane.rotation.y = -1
    this.group.add(this.plane)
  }
}

// The ground fills most of the screen, so it gets the cheapest material that looks right.
function wood() {
  const t = canvasTexture(1024, 1024, (g) => {
    for (let plank = 0; plank < 4; plank++) {
      const y0 = plank * 256
      g.save(); g.beginPath(); g.rect(0, y0, 1024, 256); g.clip()
      g.fillStyle = ['#a8703f', '#9c6637', '#b17a48', '#a26b3b'][plank]; g.fillRect(0, y0, 1024, 256)
      for (let i = 0; i < 90; i++) {
        // Whole waves only, so the grain meets itself where the picture repeats.
        const y = y0 + Math.random() * 256, a = Math.random() * 9, n = 1 + Math.floor(Math.random() * 2), p = Math.random() * 7
        g.strokeStyle = Math.random() < 0.6 ? '#5f3a1c' : '#d3a06a'
        g.globalAlpha = 0.05 + Math.random() * 0.16; g.lineWidth = 0.6 + Math.random() * 2.4
        g.beginPath()
        for (let x = 0; x <= 1024; x += 16) g.lineTo(x, y + Math.sin((x / 1024) * Math.PI * 2 * n + p) * a)
        g.stroke()
      }
      g.globalAlpha = 0.55; g.fillStyle = '#4a2c14'; g.fillRect(0, y0, 1024, 2)
      g.restore()
    }
  })
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.repeat.set(4.2, 4.4)
  const m = mesh(new THREE.PlaneGeometry(150, 118), new THREE.MeshLambertMaterial({ map: t }))
  m.rotation.x = -Math.PI / 2; m.position.set(0, -0.14, 4)
  m.receiveShadow = true
  return m
}

/** A cutting mat with printed edges. Its top is the ground. */
function mat(ripple: Desk['ripple'], paint: Desk['paint']) {
  const { x: X, z: Z } = MAT, R = 1.1
  const draw = (g: CanvasRenderingContext2D, color: string) => {
    g.globalAlpha = 1; g.fillStyle = color; g.fillRect(0, 0, 1024, 1024)
    const image = g.getImageData(0, 0, 1024, 1024)
    for (let i = 0; i < image.data.length; i += 4) { const n = (Math.random() - 0.5) * 10; for (let k = 0; k < 3; k++) image.data[i + k] += n }
    g.putImageData(image, 0, 0)
    g.strokeStyle = '#00000088'; g.lineCap = 'round' // old cuts
    for (let i = 0; i < 16; i++) {
      const x = 80 + Math.random() * 800, y = 80 + Math.random() * 800, a = Math.random() * 6.3, l = 20 + Math.random() * 110
      g.globalAlpha = 0.15 + Math.random() * 0.25; g.lineWidth = 1 + Math.random()
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke()
    }
    g.strokeStyle = color === MATS.Green ? LINE : '#dfe6ea'
    for (let i = 0; i <= 10; i++) {
      const p = (i / 10) * 1024
      g.globalAlpha = i % 2 ? 0.17 : 0.46; g.lineWidth = i % 2 ? 2 : 3
      g.beginPath(); g.moveTo(p, 0); g.lineTo(p, 1024); g.moveTo(0, p); g.lineTo(1024, p); g.stroke()
    }
  }
  const tile = canvasTexture(1024, 1024, (g) => draw(g, MATS.Green))
  const cut = { value: 0.06 }
  let now: string = MATS.Green
  paint.mat = (color) => { if (color === now) return; now = color; draw((tile.image as HTMLCanvasElement).getContext('2d')!, color); tile.needsUpdate = true; cut.value = new THREE.Color(color).r + 0.03 }
  tile.wrapS = tile.wrapT = THREE.RepeatWrapping
  tile.repeat.set(1 / 5, 1 / 5)

  const s = new THREE.Shape()
  s.moveTo(-X + R, -Z); s.lineTo(X - R, -Z); s.quadraticCurveTo(X, -Z, X, -Z + R); s.lineTo(X, Z - R); s.quadraticCurveTo(X, Z, X - R, Z)
  s.lineTo(-X + R, Z); s.quadraticCurveTo(-X, Z, -X, Z - R); s.lineTo(-X, -Z + R); s.quadraticCurveTo(-X, -Z, -X + R, -Z)
  const slab = mesh(new THREE.ExtrudeGeometry(s, { depth: 0.14, bevelEnabled: false, curveSegments: 16 }), new THREE.MeshLambertMaterial({ map: tile }))
  ;(slab.material as THREE.MeshLambertMaterial).onBeforeCompile = (s) => {
    s.uniforms.rings = ripple.rings; s.uniforms.ringGain = ripple.strength; s.uniforms.cut = cut
    s.fragmentShader = 'uniform vec4 rings[6]; uniform float ringGain, cut;\n' + s.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      { vec2 at = vMapUv * vec2(5., -5.); float glow = 0.;
        for (int i = 0; i < 6; i++) { float age = rings[i].z; if (age < 1.6) { float d = distance(at, rings[i].xy) - age * 2.6 * rings[i].w; glow += exp(-d * d * 24. / rings[i].w) * (1. - age / 1.6) * rings[i].w; } }
        float line = smoothstep(cut, cut + .11, diffuseColor.r); // only the printed lines light up fully
        if (glow > .003) totalEmissiveRadiance += vec3(.35, 1., .78) * glow * ringGain * (.07 + line); }`)
  }
  slab.rotation.x = -Math.PI / 2; slab.position.y = -0.14
  slab.receiveShadow = slab.castShadow = true
  slab.name = 'floor'

  // The printed border: a ruler along each side, and a title in the corner.
  const ruler = (len: number, upright = false) => {
    const t = canvasTexture(4096, 128, (g) => {
      const px = 4096 / len
      // Ticks touch the outer edge. Along the front that is the bottom of the picture.
      const tick = (x: number, h: number) => g.fillRect(x - 1, upright ? 128 - h : 0, 2.2, h)
      g.fillStyle = LINE; g.font = `600 ${Math.round(px * 0.5)}px "Barlow Semi Condensed", sans-serif`
      for (let i = 0; i <= len * 10; i++) {
        const big = i % 10 === 0, mid = i % 5 === 0
        g.globalAlpha = 0.9
        tick((i * px) / 10, px * (big ? 0.42 : mid ? 0.28 : 0.16))
        if (big && i && i < len * 10) g.fillText(String(i / 10), (i * px) / 10 + 6, upright ? 128 - px * 0.46 : px * 0.82)
      }
    })
    const m = mesh(new THREE.PlaneGeometry(len, (128 / 4096) * len), new THREE.MeshLambertMaterial({ map: t, transparent: true, polygonOffset: true, polygonOffsetFactor: -2 }))
    m.receiveShadow = true
    return m
  }
  const lw = X * 2 - 3, lh = Z * 2 - 3, border = new THREE.Group()
  const [front, back, left, right] = [ruler(lw, true), ruler(lw), ruler(lh), ruler(lh)]
  const inset = (len: number) => 0.45 + (128 / 4096) * len / 2
  for (const [m, x, z, r] of [[front, 0, Z - inset(lw), 0], [back, 0, -Z + inset(lw), 0], [left, -X + inset(lh), 0, Math.PI / 2], [right, X - inset(lh), 0, -Math.PI / 2]] as const) {
    m.rotation.set(-Math.PI / 2, 0, r); m.position.set(x, 0.004, z); border.add(m)
  }
  const title = mesh(new THREE.PlaneGeometry(7, 1.3), new THREE.MeshLambertMaterial({
    transparent: true, polygonOffset: true, polygonOffsetFactor: -2,
    map: canvasTexture(1120, 208, (g) => { g.fillStyle = LINE; g.globalAlpha = 0.85; g.font = '600 150px "Barlow Semi Condensed", sans-serif'; g.textBaseline = 'middle'; g.fillText('SpatialDesk', 10, 108) }),
  }))
  title.rotation.x = -Math.PI / 2; title.position.set(X - 6.2, 0.004, Z - 2.6); title.receiveShadow = true
  return [slab, border, title]
}
