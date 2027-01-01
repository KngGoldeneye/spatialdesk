import * as THREE from 'three'
import { calm } from './dom.ts'
import { ease, Label, turn } from './scene.ts'

export const steel = new THREE.MeshStandardMaterial({ color: 0xc4cdcd, roughness: 0.25, metalness: 0.9 })
const ink = new THREE.MeshStandardMaterial({ color: 0x1c2423, roughness: 0.35 })
const white = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 })
const EYE = new THREE.SphereGeometry(0.045, 16, 12)

function eyes(gap: number, scale = 1) {
  const g = new THREE.Group()
  for (const s of [-1, 1]) {
    const e = new THREE.Mesh(EYE, white), p = new THREE.Mesh(EYE, ink)
    e.position.x = p.position.x = s * gap
    e.scale.setScalar(1.35 * scale); p.scale.setScalar(0.8 * scale); p.position.z = 0.035 * scale
    g.add(e, p)
  }
  return g
}
const shadows = (o: THREE.Object3D) => o.traverse((c) => { if (c instanceof THREE.Mesh) c.castShadow = true })

const CLIP_BODY = (() => {
  const s = new THREE.Shape()
  s.moveTo(-0.34, 0); s.lineTo(0.34, 0); s.quadraticCurveTo(0.4, 0.02, 0.37, 0.1); s.lineTo(0.05, 0.66); s.lineTo(-0.05, 0.66); s.lineTo(-0.37, 0.1); s.quadraticCurveTo(-0.4, 0.02, -0.34, 0)
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.9, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 2 })
  g.translate(0, 0, -0.45); g.rotateY(Math.PI / 2)
  return g
})()
const HANDLE = (() => {
  const pts = [[-0.17, 0, 0], [-0.13, 0.3, 0], [-0.2, 0.5, 0], [-0.13, 0.64, 0], [0.13, 0.64, 0], [0.2, 0.5, 0], [0.13, 0.3, 0], [0.17, 0, 0]].map((p) => new THREE.Vector3(...(p as [number, number, number])))
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.6), 60, 0.022, 10)
})()
const SHEET = new THREE.BoxGeometry(0.42, 0.56, 0.008)
const COLORS = [0x26302e, 0x2f55a4, 0xb8362a, 0x8a5a9e, 0xc98a17]

/** An agent: a binder clip that holds, in its jaw, whatever it has been handed. */
export class Clip {
  group = new THREE.Group()
  private body = new THREE.Group()
  private arms: THREE.Object3D[] = []
  private sheets = new THREE.Group()
  private label = new Label('#ffffff', '#26302e')
  private t = Math.random() * 9
  private count = -1
  private placed = false
  walking = false

  constructor(private scene: THREE.Scene, id: string) {
    const paint = new THREE.MeshPhysicalMaterial({ color: COLORS[parseInt(id, 16) % COLORS.length || 0], roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.1 })
    this.body.add(new THREE.Mesh(CLIP_BODY, paint))
    for (const s of [-1, 1]) {
      const pivot = new THREE.Group()
      pivot.position.set(0, 0.62, s * 0.05)
      pivot.add(new THREE.Mesh(HANDLE, steel))
      this.arms.push(pivot)
      this.body.add(pivot)
    }
    const face = eyes(0.13, 1.5)
    face.position.set(0, 0.34, 0.255); face.rotation.x = -0.52
    this.sheets.position.y = 0.88
    this.body.add(face, this.sheets)
    shadows(this.body)
    this.label.sprite.position.y = 1.5
    this.group.add(this.body, this.label.sprite)
    this.group.traverse((o) => { o.userData.agent = id })
    scene.add(this.group)
  }
  hold(n: number) {
    if (n === this.count) return
    this.count = n
    this.sheets.clear()
    for (let i = 0; i < Math.min(n, 6); i++) {
      const s = new THREE.Mesh(SHEET, white)
      s.position.set((i - (n - 1) / 2) * 0.07, 0, i * 0.012 - 0.03); s.rotation.z = -(i - (n - 1) / 2) * 0.12
      s.castShadow = true
      this.sheets.add(s)
    }
  }
  update(dt: number, to: { x: number; z: number; ry: number }, name: string, status: string, eager: boolean) {
    this.t += dt
    const g = this.group.position
    if (!this.placed) { g.set(to.x, 0, to.z); this.group.rotation.y = to.ry; this.placed = true }
    const dx = to.x - g.x, dz = to.z - g.z, dist = Math.hypot(dx, dz)
    this.walking = dist > 0.04
    if (calm) { g.x = to.x; g.z = to.z }
    else if (this.walking) {
      const step = Math.min(dist, dt * Math.max(2.6, dist * 2.4))
      g.x += (dx / dist) * step; g.z += (dz / dist) * step
    }
    const heading = dist > 0.25 ? Math.atan2(dx, dz) : to.ry
    this.group.rotation.y = turn(this.group.rotation.y, heading, ease(9, dt))
    const busy = status !== 'idle'
    const beat = calm ? 0 : this.t
    this.body.position.y = this.walking && !calm ? Math.abs(Math.sin(beat * 12)) * 0.16 : 0
    this.body.scale.y = eager ? 1.1 : 1 + Math.sin(beat * 1.8) * 0.012
    // Handles rest folded back, lift to receive something, and tap away while working.
    this.arms.forEach((a, i) => {
      const s = i ? 1 : -1
      const rest = eager ? 0.7 : 1.15
      a.rotation.x = s * (rest + (busy ? Math.sin(beat * 16 + i * 2) * 0.22 : 0))
    })
    this.label.set(busy ? `${name} is ${status}` : name, busy ? '#f6cf5a' : '#ffffff')
  }
  dispose() { this.scene.remove(this.group); this.label.dispose() }
}
