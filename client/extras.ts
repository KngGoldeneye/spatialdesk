import * as THREE from 'three'
import { canvasTexture } from './desk.ts'

/** Living things and lights around the desk: an aquarium, a lava lamp, and planets hanging from the ceiling. */
const lambert = (color: number) => new THREE.MeshLambertMaterial({ color })
const at = <T extends THREE.Object3D>(to: THREE.Object3D, o: T, x = 0, y = 0, z = 0) => { o.position.set(x, y, z); to.add(o); return o }
const mesh = (g: THREE.BufferGeometry, m: THREE.Material) => new THREE.Mesh(g, m)
const ball = new THREE.SphereGeometry(1, 24, 16)

export class Extras {
  group = new THREE.Group()
  private t = 0
  private fish: { g: THREE.Group; tail: THREE.Object3D; a: number; r: number; y: number; s: number; d: number }[] = []
  private weeds: THREE.Object3D[] = []
  private air: THREE.Points | null = null
  private blobs: THREE.Mesh[] = []
  private orbits: THREE.Object3D[] = []
  private lit: { m: THREE.MeshBasicMaterial; day: THREE.Color; night: THREE.Color }[] = []
  private glows: THREE.Sprite[] = []
  private soft = canvasTexture(64, 64, (g) => { const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(255,255,255,.9)'); r.addColorStop(0.4, 'rgba(255,255,255,.3)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64) })

  constructor() { this.aquarium(); this.lava(); this.planets(); this.light(0) }

  private glow(to: THREE.Object3D, color: number, size: number, x = 0, y = 0, z = 0) {
    const s = at(to, new THREE.Sprite(new THREE.SpriteMaterial({ map: this.soft, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })), x, y, z)
    s.scale.setScalar(size); this.glows.push(s)
  }
  private shine(day: number, night: number, opacity = 1) {
    const m = new THREE.MeshBasicMaterial({ transparent: opacity < 1, opacity, depthWrite: opacity === 1 })
    this.lit.push({ m, day: new THREE.Color(day), night: new THREE.Color(night) })
    return m
  }
  light(evening: number) {
    for (const l of this.lit) l.m.color.lerpColors(l.day, l.night, evening)
    for (const g of this.glows) g.material.opacity = 0.05 + evening * 0.42
  }
  simplify() { for (const g of this.glows) g.visible = false; if (this.air) this.air.visible = false }

  private aquarium() {
    const g = new THREE.Group(), W = 19, H = 11.5, D = 9
    at(g, mesh(new THREE.BoxGeometry(W + 1, 1, D + 1), lambert(0x26302e)), 0, 0.5, 0); at(g, mesh(new THREE.BoxGeometry(W + 1, 0.9, D + 1), lambert(0x26302e)), 0, H + 1.3, 0)
    // Painted water at the back; fish in front of it; then glass.
    const water = canvasTexture(256, 256, (q) => { const s = q.createLinearGradient(0, 0, 0, 256); s.addColorStop(0, '#8fe3ea'); s.addColorStop(0.5, '#2f9fc0'); s.addColorStop(1, '#155a86'); q.fillStyle = s; q.fillRect(0, 0, 256, 256); q.globalAlpha = 0.16; q.fillStyle = '#fff'; for (let i = 0; i < 7; i++) { q.beginPath(); q.moveTo(20 + i * 36, 0); q.lineTo(44 + i * 36, 0); q.lineTo(20 + i * 30, 256); q.lineTo(-20 + i * 30, 256); q.fill() } })
    const back = this.shine(0xd8d8d8, 0xffffff); back.map = water
    at(g, mesh(new THREE.BoxGeometry(W, H, 0.2), back), 0, H / 2 + 1, -D / 2 + 0.1)
    for (const s of [-1, 1]) at(g, mesh(new THREE.PlaneGeometry(D, H), back), s * (W / 2 - 0.05), H / 2 + 1, 0).rotation.y = -s * Math.PI / 2
    at(g, mesh(new THREE.BoxGeometry(W - 0.2, 1, D - 0.2), lambert(0xe2c58e)), 0, 1.4, 0)
    for (const [x, z, s] of [[-5, -1, 1.5], [-3.4, 0.6, 1], [6, -1.5, 1.3]]) at(g, mesh(new THREE.DodecahedronGeometry(s), lambert(0x7b8a8c)), x, 2 + s * 0.3, z)
    // A little castle, as required by law.
    const stone = lambert(0xb7a7c4), c = at(g, new THREE.Group(), 2.2, 1.8, -1.4)
    at(c, mesh(new THREE.BoxGeometry(3, 2.2, 1.6), stone), 0, 1.1, 0); at(c, mesh(new THREE.BoxGeometry(0.8, 1.1, 1.7), lambert(0x3a3048)), 0, 0.55, 0)
    for (const s of [-1, 1]) { at(c, mesh(new THREE.CylinderGeometry(0.65, 0.7, 3.6, 16), stone), s * 1.6, 1.8, 0); at(c, mesh(new THREE.ConeGeometry(0.85, 1.3, 16), lambert(0xd8607a)), s * 1.6, 4.2, 0) }
    for (let i = 0; i < 9; i++) {
      const w = at(g, new THREE.Group(), -8.2 + (i * 7.3) % 16.5, 1.8, ((i * 3.1) % 5) - 2.9), m = lambert([0x3f9a5a, 0x2f7d6a, 0x7fb04a][i % 3])
      let p: THREE.Object3D = w
      for (let k = 0; k < 5; k++) { const s = new THREE.Group(); s.position.y = k ? 0.95 : 0; at(s, mesh(ball, m), 0, 0.5, 0).scale.set(0.24 - k * 0.03, 0.62, 0.1); p.add(s); this.weeds.push(s); p = s }
    }
    const tint = [0xff8a3d, 0xffd35e, 0xff6b8a, 0x6fd3ff, 0xc79bff, 0xff8a3d, 0xffffff]
    tint.forEach((color, i) => {
      const f = new THREE.Group(), m = this.shine(new THREE.Color(color).multiplyScalar(0.86).getHex(), color), fin = this.shine(new THREE.Color(color).multiplyScalar(0.6).getHex(), new THREE.Color(color).multiplyScalar(0.72).getHex())
      at(f, mesh(ball, m)).scale.set(0.3, 0.48, 0.8)
      const tail = at(f, new THREE.Group(), 0, 0, -0.7); const t = at(tail, mesh(new THREE.ConeGeometry(0.46, 0.7, 3), fin), 0, 0, -0.3); t.rotation.x = Math.PI / 2; t.scale.x = 0.25
      const top = at(f, mesh(new THREE.ConeGeometry(0.3, 0.5, 3), fin), 0, 0.5, -0.05); top.scale.x = 0.25
      for (const s of [-1, 1]) { at(f, mesh(ball, this.shine(0xffffff, 0xffffff)), s * 0.22, 0.12, 0.45).scale.setScalar(0.12); at(f, mesh(ball, this.shine(0x101416, 0x101416)), s * 0.3, 0.12, 0.49).scale.setScalar(0.065) }
      const s = 0.85 + (i % 3) * 0.28; f.scale.setScalar(s); g.add(f)
      this.fish.push({ g: f, tail, a: i * 1.7, r: 4 + (i % 4) * 1.1, y: 4 + (i * 1.37) % 6.4, s: 0.28 + (i % 3) * 0.1, d: i % 2 ? 1 : -1 })
    })
    const n = 26, geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3))
    this.air = new THREE.Points(geo, new THREE.PointsMaterial({ size: 0.42, map: this.soft, transparent: true, depthWrite: false })); this.air.frustumCulled = false; g.add(this.air)
    at(g, mesh(new THREE.BoxGeometry(W, H, D), new THREE.MeshPhongMaterial({ color: 0xcfeaf2, transparent: true, opacity: 0.1, shininess: 120, depthWrite: false })), 0, H / 2 + 1, 0)
    this.glow(g, 0x59d3ee, 34, 0, 7, 2)
    g.position.set(36, -0.14, 9); g.rotation.y = -1.12
    this.group.add(g)
  }

  private lava() {
    const g = new THREE.Group(), steel = new THREE.MeshPhongMaterial({ color: 0xb9c2c4, shininess: 90 })
    at(g, mesh(new THREE.CylinderGeometry(1.5, 2.5, 3.6, 40), steel), 0, 1.8, 0); at(g, mesh(new THREE.CylinderGeometry(0.9, 1.15, 1.9, 40), steel), 0, 13.2, 0)
    at(g, mesh(new THREE.LatheGeometry([[1.5, 3.6], [2.15, 6.2], [1.9, 9], [1.15, 12.3]].map(([x, y]) => new THREE.Vector2(x, y)), 40), this.shine(0xa88fd0, 0x8a4fd8, 0.42)))
    for (let i = 0; i < 8; i++) this.blobs.push(at(g, mesh(ball, this.shine(i % 2 ? 0xe86a8a : 0xf08a5a, i % 2 ? 0xff5f9a : 0xff9a4a))))
    this.glow(g, 0xff6fae, 17, 0, 8, 0)
    g.position.set(-29, -0.14, 11.5)
    this.group.add(g)
  }

  private planets() {
    const g = new THREE.Group(), thread = lambert(0xd8d2c4), hang = (to: THREE.Object3D, x: number, drop: number) => at(to, mesh(new THREE.CylinderGeometry(0.05, 0.05, drop, 4), thread), x, -drop / 2, 0)
    at(g, mesh(new THREE.CylinderGeometry(0.07, 0.07, 46, 4), thread), 0, 23, 0); const sun = this.shine(0xf5c044, 0xffc95e); at(g, mesh(ball, sun), 0, -1.5, 0).scale.setScalar(3.4); this.glow(g, 0xffb84a, 17, 0, -1.5, 0)
    ;[[6.5, 0.9, 0xb0a08a, 4, 0.5], [9.5, 1.3, 0xe6b877, 7, 0.37], [13, 1.45, 0x4a8fd0, 3.5, 0.28], [16, 1.1, 0xc8553a, 8, 0.22], [20.5, 2.7, 0xd9a878, 5, 0.14], [25, 2.2, 0xe3cf9a, 8, 0.1]].forEach(([r, s, c, drop, v], i) => {
      const arm = new THREE.Group(); arm.userData.v = v; arm.rotation.y = i * 1.9
      at(arm, mesh(new THREE.CylinderGeometry(0.09, 0.09, r, 5), thread), r / 2, 0.1 + i * 0.25, 0).rotation.z = Math.PI / 2; hang(arm, r, drop)
      const p = at(arm, mesh(ball, new THREE.MeshPhongMaterial({ color: c, shininess: 25 })), r, -drop, 0); p.scale.setScalar(s)
      if (i === 5) { const ring = at(arm, mesh(new THREE.RingGeometry(3, 4.5, 48), new THREE.MeshLambertMaterial({ color: 0xcdb98a, side: THREE.DoubleSide, transparent: true, opacity: 0.85 })), r, -drop, 0); ring.rotation.set(Math.PI / 2 - 0.4, 0.2, 0) }
      if (i === 2) at(arm, mesh(ball, lambert(0xd8dcdc)), r + 2.3, -drop + 0.6, 0).scale.setScalar(0.42)
      g.add(arm); this.orbits.push(arm)
    })
    g.position.set(-37, 37, -42)
    this.group.add(g)
  }

  update(dt: number) {
    const t = (this.t += dt)
    for (const f of this.fish) {
      const a = f.a + t * f.s * f.d, x = Math.sin(a) * f.r * 1.55, z = Math.cos(a) * 2.5, hx = Math.cos(a) * f.r * 1.55 * f.d, hz = -Math.sin(a) * 2.5 * f.d
      f.g.position.set(x, f.y + Math.sin(t * 0.7 + f.a * 3) * 0.7, z); f.g.rotation.y = Math.atan2(hx, hz)
      f.tail.rotation.y = Math.sin(t * 9 + f.a) * 0.5
    }
    this.weeds.forEach((w, i) => { w.rotation.z = Math.sin(t * 0.9 + i * 0.5) * 0.13 })
    if (this.air) { const p = this.air.geometry.getAttribute('position') as THREE.BufferAttribute; for (let i = 0; i < p.count; i++) { const k = (t * 0.16 + i / p.count) % 1; p.setXYZ(i, (i % 2 ? 7.5 : -6.6) + Math.sin(t * 2 + i * 2.3) * 0.25, 2.2 + k * 9.6, (i % 3) * 0.4 - 1.4) } p.needsUpdate = true }
    this.blobs.forEach((b, i) => {
      const k = Math.sin(t * (0.13 + i * 0.017) + i * 2.2) * 0.5 + 0.5, y = 4.7 + k * 6.6, room = 2.0 - Math.abs(y - 6.4) * 0.16, s = (0.5 + (i % 3) * 0.17) * (0.9 + Math.sin(t * 0.7 + i) * 0.14)
      b.position.set(Math.sin(t * 0.21 + i * 3) * (room - s) * 0.5, y, Math.cos(t * 0.17 + i * 2) * (room - s) * 0.5); b.scale.set(s, s * (1 + Math.sin(t * 0.5 + i * 1.7) * 0.28), s)
    })
    for (const o of this.orbits) o.rotation.y += dt * o.userData.v
  }
}
