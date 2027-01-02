import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { DecorKind } from '../shared/protocol.ts'
import { canvasTexture } from './desk.ts'

/** How each piece of furniture is made. Everything stands on y = 0, at a size that suits a pushpin. */
type Ctx = { g: THREE.Group; c: number; dark: number; pale: number; text: string; glows: Glow[]; moves: ((t: number) => void)[] }
/** Something that shines: it is brighter in the evening, and may flicker. */
export interface Glow { m: THREE.SpriteMaterial | THREE.MeshBasicMaterial; day: number; night: number; flicker: number }
export const DECOR_COLOR: Record<DecorKind, string> = { rug: '#c2371f', sofa: '#2f9c95', chair: '#e09a1c', table: '#a8703f', lamp: '#f2c230', bookcase: '#8a5a33', tree: '#4f9a4a', flowers: '#e27aa0', cactus: '#4f9a6a', fence: '#f4f1e6', campfire: '#e8812e', tent: '#e8812e', fountain: '#b9c2c4', sign: '#c98f55', bunting: '#d8432f', lights: '#ffc46b', balloons: '#d8432f', candles: '#f4efe0', rainbow: '#d8432f', snowman: '#c2371f' }
/** Kinds whose colours are fixed by nature. */
export const PLAIN: DecorKind[] = ['rainbow', 'campfire']
/** About how far each reaches from its middle. */
export const REACH: Record<DecorKind, number> = { rug: 1.9, sofa: 1.2, chair: 0.6, table: 0.8, lamp: 0.5, bookcase: 1, tree: 1, flowers: 0.8, cactus: 0.5, fence: 1.3, campfire: 0.8, tent: 1.5, fountain: 1.3, sign: 0.8, bunting: 2.1, lights: 2.1, balloons: 0.7, candles: 0.5, rainbow: 1.9, snowman: 0.6 }

/** One material for each colour and finish within a piece, so its parts can be joined. */
const mixed = new Map<string, THREE.Material>()
const mix = (key: string, make: () => THREE.Material) => { let m = mixed.get(key); if (!m) mixed.set(key, (m = make())); return m }
const matte = (color: number) => mix('m' + color, () => new THREE.MeshStandardMaterial({ color, roughness: 0.8 }))
const gloss = (color: number) => mix('g' + color, () => new THREE.MeshPhysicalMaterial({ color, roughness: 0.3, clearcoat: 0.8, clearcoatRoughness: 0.15 }))
const put = (to: THREE.Object3D, geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); to.add(o); return o }
const soft = (w: number, h: number, d: number, r = 0.06) => new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2.01, h / 2.01, d / 2.01))
/** Small things get fewer corners: nobody can tell, and a full room stays quick. */
const ball = (r: number) => (r < 0.08 ? new THREE.SphereGeometry(r, 9, 7) : r < 0.2 ? new THREE.SphereGeometry(r, 16, 12) : new THREE.SphereGeometry(r, 26, 18))
const rod = (r: number, h: number, r2 = r) => new THREE.CylinderGeometry(r, r2, h, Math.max(r, r2) < 0.06 ? 8 : Math.max(r, r2) < 0.2 ? 16 : 36)
const WOOD = 0x8a5a33, INK = 0x26302e
const ghost = <T extends THREE.Object3D>(o: T) => { o.userData.ghost = true; o.raycast = () => {}; return o }
/** Shared by every glow in the room, so it is never thrown away. */
let haze: THREE.Texture | null = null
export const glowMap = () => (haze ??= canvasTexture(128, 128, (q) => { const r = q.createRadialGradient(64, 64, 0, 64, 64, 64); r.addColorStop(0, 'rgba(255,255,255,.95)'); r.addColorStop(0.3, 'rgba(255,255,255,.32)'); r.addColorStop(1, 'rgba(255,255,255,0)'); q.fillStyle = r; q.fillRect(0, 0, 128, 128) }))

function halo({ g, glows }: Ctx, color: number, x: number, y: number, z: number, size: number, flicker = 0, strength = 0.75) {
  const m = new THREE.SpriteMaterial({ map: glowMap(), color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false })
  const s = ghost(new THREE.Sprite(m)); s.position.set(x, y, z); s.scale.setScalar(size); g.add(s)
  glows.push({ m, day: 0.14 * strength, night: strength, flicker })
}
function pool({ g, glows }: Ctx, color: number, size: number, flicker = 0) {
  const m = new THREE.MeshBasicMaterial({ map: glowMap(), color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false })
  const o = ghost(put(g, new THREE.PlaneGeometry(size, size), m, 0, 0.045, 0)); o.rotation.x = -Math.PI / 2
  glows.push({ m, day: 0.04, night: 0.5, flicker })
}
function flame({ g, moves }: Ctx, x: number, y: number, z: number, s: number) {
  const inner = new THREE.MeshBasicMaterial({ color: 0xfff0a8, toneMapped: false }), outer = new THREE.MeshBasicMaterial({ color: 0xff8a2a, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false })
  const f = ghost(new THREE.Group()); f.position.set(x, y, z); g.add(f)
  for (const [m, r, h] of [[inner, 0.45, 1.1], [outer, 1, 2.2]] as [THREE.Material, number, number][]) ghost(put(f, new THREE.ConeGeometry(r, h, 12).translate(0, h / 2, 0), m))
  f.scale.setScalar(s)
  moves.push((t) => { f.scale.y = s * (1 + Math.sin(t * 11 + x * 9) * 0.13 + Math.sin(t * 23 + z * 7) * 0.08); f.rotation.z = Math.sin(t * 5 + x * 5) * 0.09 })
}
/** Two poles with a line hung between them. `each` is called along it. */
function strung(k: Ctx, n: number, each: (x: number, y: number, i: number) => void) {
  for (const s of [-1, 1]) { put(k.g, rod(0.035, 2.6, 0.045), matte(WOOD), s * 2, 1.3, 0); put(k.g, ball(0.07), gloss(0xe6c15a), s * 2, 2.63, 0); put(k.g, rod(0.16, 0.06, 0.2), matte(WOOD), s * 2, 0.03, 0) }
  const at = (u: number) => new THREE.Vector3((u - 0.5) * 4, 2.55 - Math.sin(u * Math.PI) * 0.55, 0)
  put(k.g, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: 13 }, (_, i) => at(i / 12))), 40, 0.012, 5), matte(INK))
  for (let i = 0; i < n; i++) { const p = at((i + 0.5) / n); each(p.x, p.y, i) }
}
const MIX = [0xf2c230, 0x2f9c95, 0xf4f1e6, 0x2f6fbf]

const MAKE: Record<DecorKind, (k: Ctx) => void> = {
  rug({ g, c, dark, pale }) {
    const css = (n: number) => '#' + n.toString(16).padStart(6, '0')
    const map = canvasTexture(512, 320, (q) => {
      q.fillStyle = css(c); q.fillRect(0, 0, 512, 320); q.strokeStyle = css(pale); q.lineWidth = 9; q.strokeRect(22, 22, 468, 276); q.strokeStyle = css(dark); q.lineWidth = 5; q.strokeRect(38, 38, 436, 244)
      for (let i = 0; i < 5; i++) { const x = 96 + i * 80; for (const [s, f] of [[46, pale], [30, dark], [14, pale]]) { q.fillStyle = css(f); q.beginPath(); q.moveTo(x, 160 - s * 1.7); q.lineTo(x + s * 0.8, 160); q.lineTo(x, 160 + s * 1.7); q.lineTo(x - s * 0.8, 160); q.fill() } }
      q.globalAlpha = 0.09; for (let y = 0; y < 320; y += 4) { q.fillStyle = y % 8 ? '#000' : '#fff'; q.fillRect(0, y, 512, 2) }
    })
    const m = matte(c), top = new THREE.MeshStandardMaterial({ map, roughness: 1 })
    put(g, new THREE.BoxGeometry(3.2, 0.03, 2), [m, m, top, m, m, m] as any, 0, 0.018, 0)
    for (const s of [-1, 1]) for (let i = 0; i < 20; i++) put(g, new THREE.BoxGeometry(0.13, 0.012, 0.03), matte(pale), s * 1.66, 0.012, -0.95 + i * 0.1)
  },
  sofa({ g, c, dark, pale }) {
    const m = matte(c), d = matte(dark)
    put(g, soft(2.1, 0.34, 0.95, 0.08), m, 0, 0.34, 0); put(g, soft(2.1, 0.78, 0.28, 0.12), m, 0, 0.72, -0.38)
    for (const s of [-1, 1]) { put(g, soft(0.28, 0.62, 0.98, 0.12), m, s * 1.02, 0.47, 0); put(g, soft(0.88, 0.17, 0.68, 0.07), d, s * 0.45, 0.58, 0.08); for (const z of [-0.36, 0.36]) put(g, rod(0.04, 0.18, 0.03), matte(WOOD), s * 0.95, 0.09, z) }
    const p = put(g, soft(0.4, 0.4, 0.15, 0.07), matte(pale), -0.62, 0.84, -0.13); p.rotation.set(-0.3, 0.2, 0.15)
  },
  chair({ g, c, dark }) {
    put(g, soft(0.78, 0.14, 0.74, 0.06), matte(c), 0, 0.52, 0); const b = put(g, soft(0.78, 0.78, 0.12, 0.06), matte(c), 0, 0.96, -0.36); b.rotation.x = -0.14
    for (const x of [-1, 1]) for (const z of [-1, 1]) { const l = put(g, rod(0.035, 0.5, 0.025), matte(dark), x * 0.3, 0.24, z * 0.28); l.rotation.set(z * 0.1, 0, -x * 0.1) }
  },
  table({ g, c, dark }) {
    put(g, new THREE.CylinderGeometry(0.8, 0.77, 0.07, 48), gloss(c), 0, 0.72, 0); put(g, rod(0.06, 0.7, 0.09), matte(dark), 0, 0.36, 0); put(g, rod(0.3, 0.05, 0.38), matte(dark), 0, 0.025, 0)
    const white = gloss(0xf4f1e6)
    put(g, rod(0.15, 0.2, 0.11), white, -0.25, 0.86, 0.15); const h = put(g, new THREE.TorusGeometry(0.065, 0.018, 8, 20), white, -0.42, 0.87, 0.15); void h; put(g, rod(0.13, 0.01), matte(0x5b3a20), -0.25, 0.957, 0.15)
    put(g, rod(0.24, 0.02, 0.17), white, 0.28, 0.77, -0.1); for (const [x, z] of [[0.2, -0.14], [0.36, -0.12], [0.28, 0.02]]) put(g, new THREE.TorusGeometry(0.06, 0.032, 10, 20), matte(0xe27aa0), x, 0.81, z).rotation.x = Math.PI / 2
  },
  lamp(k) {
    const { g, c } = k
    put(g, rod(0.26, 0.05, 0.3), gloss(INK), 0, 0.025, 0); put(g, rod(0.025, 1.75), gloss(INK), 0, 0.9, 0)
    const shade = new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide, toneMapped: false })
    put(g, new THREE.CylinderGeometry(0.2, 0.4, 0.42, 36, 1, true), shade, 0, 1.86, 0); put(g, ball(0.1), new THREE.MeshBasicMaterial({ color: 0xfff3cf, toneMapped: false }), 0, 1.78, 0)
    halo(k, c, 0, 1.8, 0, 2.6); pool(k, c, 4.6)
  },
  bookcase({ g, c, dark }) {
    const m = matte(c); for (const s of [-1, 1]) put(g, new THREE.BoxGeometry(0.07, 2.3, 0.42), m, s * 0.8, 1.15, 0)
    put(g, new THREE.BoxGeometry(1.6, 2.3, 0.04), matte(dark), 0, 1.15, -0.19); for (let i = 0; i < 5; i++) put(g, new THREE.BoxGeometry(1.6, 0.06, 0.42), m, 0, 0.06 + i * 0.555, 0)
    const tint = [0xa5452f, 0x2f4a86, 0x2f6b4f, 0xd69a2a, 0xe7dcc0, 0x6b3f5e, 0x37808a].map(matte)
    for (let r = 0; r < 4; r++) for (let x = -0.7, i = 0; x < 0.5 + (r % 3) * 0.1; i++) { const w = 0.055 + ((i * 7 + r * 3) % 5) * 0.014, h = 0.3 + ((i * 5 + r) % 4) * 0.04; put(g, new THREE.BoxGeometry(w - 0.006, h, 0.28), tint[(i * 3 + r * 2) % 7], x + w / 2, 0.09 + r * 0.555 + h / 2, 0.02); x += w }
    put(g, ball(0.11), gloss(0xe27aa0), 0.62, 0.76, 0.03); put(g, rod(0.09, 0.15, 0.06), gloss(0xd8432f), 0.6, 1.83, 0.03); put(g, ball(0.13), matte(0x57a84f), 0.6, 1.97, 0.03)
  },
  tree(k) {
    const { g, c, dark, moves } = k, light = new THREE.Color(c).offsetHSL(0.02, 0.04, 0.07).getHex()
    put(g, new THREE.CylinderGeometry(0.1, 0.17, 1.3, 12), matte(0x7a5230), 0, 0.65, 0)
    const top = new THREE.Group(); g.add(top); const leaf = [c, dark, light].map((n) => new THREE.MeshStandardMaterial({ color: n, roughness: 0.9, flatShading: true }))
    for (const [x, y, z, r, i] of [[0, 1.75, 0, 0.72, 0], [0.48, 1.5, 0.12, 0.46, 1], [-0.46, 1.55, -0.1, 0.5, 1], [0.05, 2.25, -0.06, 0.48, 2], [-0.12, 1.5, 0.45, 0.42, 0]]) put(top, new THREE.IcosahedronGeometry(r, 1), leaf[i], x, y, z)
    moves.push((t) => { top.rotation.z = Math.sin(t * 0.9) * 0.018; top.rotation.x = Math.sin(t * 0.7 + 1) * 0.014 })
  },
  flowers({ g, c, pale, moves }) {
    put(g, soft(1.5, 0.22, 0.6, 0.06), matte(WOOD), 0, 0.11, 0); put(g, new THREE.BoxGeometry(1.38, 0.04, 0.48), matte(0x4a3424), 0, 0.215, 0)
    const petals = [c, pale, 0xf2c230, c].map(matte), green = matte(0x4f9a4a), beds = [0, 1, 2].map(() => { const b = new THREE.Group(); b.position.y = 0.22; g.add(b); return b })
    beds.forEach((b, i) => moves.push((t) => { b.rotation.z = Math.sin(t * 1.3 + i * 1.7) * 0.03 }))
    for (let i = 0; i < 11; i++) {
      const f = new THREE.Group(), h = 0.42 + ((i * 7) % 5) * 0.08; f.position.set(-0.6 + i * 0.12, 0, ((i * 5) % 3 - 1) * 0.14); beds[i % 3].add(f)
      put(f, rod(0.012, h), green, 0, h / 2, 0); put(f, ball(0.07), green, 0.06, h * 0.4, 0).scale.set(1, 0.25, 0.5); put(f, ball(0.045), matte(0xe8a52a), 0, h, 0.03)
      for (let p = 0; p < 6; p++) { const a = (p / 6) * Math.PI * 2; put(f, ball(0.052), petals[i % 4], Math.cos(a) * 0.075, h + Math.sin(a) * 0.075, 0.01).scale.z = 0.45 }
    }
  },
  cactus({ g, c }) {
    put(g, rod(0.34, 0.42, 0.25), gloss(0xc2623a), 0, 0.21, 0); put(g, rod(0.37, 0.09), gloss(0xc2623a), 0, 0.42, 0); put(g, rod(0.31, 0.03), matte(0x4a3424), 0, 0.46, 0)
    const m = matte(c); put(g, new THREE.CapsuleGeometry(0.2, 0.85, 8, 20), m, 0, 1.0, 0)
    for (const [s, y, h] of [[-1, 0.95, 0.3], [1, 1.12, 0.22]]) { const a = put(g, new THREE.CapsuleGeometry(0.095, 0.2, 6, 14), m, s * 0.27, y, 0); a.rotation.z = Math.PI / 2; put(g, new THREE.CapsuleGeometry(0.095, h, 6, 14), m, s * 0.41, y + h / 2 + 0.02, 0) }
    for (let i = 0; i < 5; i++) put(g, ball(0.06), matte(0xe27aa0), Math.cos(i * 1.26) * 0.06, 1.63, Math.sin(i * 1.26) * 0.06)
  },
  fence({ g, c }) {
    const m = matte(c); for (let i = 0; i < 7; i++) { put(g, new THREE.BoxGeometry(0.2, 0.66, 0.05), m, -1.05 + i * 0.35, 0.33, 0); const t = put(g, new THREE.ConeGeometry(0.141, 0.16, 4), m, -1.05 + i * 0.35, 0.74, 0); t.rotation.y = Math.PI / 4; t.scale.z = 1; t.geometry.scale(1, 1, 1); t.scale.set(1, 1, 0.25) }
    for (const y of [0.2, 0.5]) put(g, new THREE.BoxGeometry(2.45, 0.08, 0.04), m, 0, y, -0.045)
  },
  campfire(k) {
    const { g } = k
    for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; put(g, new THREE.DodecahedronGeometry(0.13 + (i % 3) * 0.02), matte([0x8a9294, 0x767f82][i % 2]), Math.cos(a) * 0.58, 0.08, Math.sin(a) * 0.58) }
    for (let i = 0; i < 4; i++) { const l = put(g, rod(0.07, 0.85), matte(0x6b4224), 0, 0.14 + i * 0.045, 0); l.rotation.set(Math.PI / 2 - 0.16, 0, i * 0.8) }
    flame(k, 0, 0.18, 0, 0.3); flame(k, 0.17, 0.16, 0.08, 0.18); flame(k, -0.15, 0.16, -0.06, 0.2)
    halo(k, 0xff8a3a, 0, 0.5, 0, 3, 1); pool(k, 0xff8a3a, 6, 1)
  },
  tent({ g, c, dark, pale }) {
    const W = 1.25, H = 1.7, D = 1.35, m = new THREE.MeshStandardMaterial({ color: c, roughness: 0.9, side: THREE.DoubleSide }), d = new THREE.MeshStandardMaterial({ color: dark, roughness: 0.9, side: THREE.DoubleSide })
    const sheet = (pts: number[][], mat: THREE.Material) => { const b = new THREE.BufferGeometry(); b.setAttribute('position', new THREE.Float32BufferAttribute(pts.flat(), 3)); b.computeVertexNormals(); put(g, b, mat) }
    for (const s of [-1, 1]) { sheet([[s * W, 0, D], [0, H, D], [0, H, -D], [s * W, 0, D], [0, H, -D], [s * W, 0, -D]], m); sheet([[s * W, 0, D], [0, H, D], [s * 0.72, 0, D + 0.25]], d) } // the sides, and a flap tied back
    sheet([[-W, 0, -D], [W, 0, -D], [0, H, -D]], d)
    put(g, rod(0.03, D * 2 + 0.3), matte(WOOD), 0, H, 0).rotation.x = Math.PI / 2; put(g, soft(0.7, 0.14, 1.7, 0.06), matte(pale), 0, 0.08, -0.25); put(g, soft(0.5, 0.15, 0.35, 0.07), matte(0xf4f1e6), 0, 0.2, -0.85)
    const flag = put(g, new THREE.ConeGeometry(0.12, 0.3, 3), matte(pale), 0.16, H + 0.32, D); flag.rotation.z = -Math.PI / 2; put(g, rod(0.015, 0.5), matte(WOOD), 0, H + 0.24, D)
  },
  fountain(k) {
    const { g, c, moves } = k, stone = matte(c), water = new THREE.MeshPhysicalMaterial({ color: 0x5fb6d6, roughness: 0.05, clearcoat: 1, transparent: true, opacity: 0.85 })
    const ring = (R: number, h: number, w: number) => new THREE.LatheGeometry([[R - w, 0], [R, 0], [R + 0.05, h], [R - w, h], [R - w, 0.02]].map(([x, y]) => new THREE.Vector2(x, y)), 48)
    put(g, ring(1.2, 0.36, 0.14), Object.assign(stone, { side: THREE.DoubleSide })); put(g, rod(1.08, 0.04), water, 0, 0.24, 0); put(g, rod(0.12, 1, 0.2), stone, 0, 0.5, 0)
    put(g, new THREE.LatheGeometry([[0.1, 0], [0.35, 0.05], [0.55, 0.2], [0.5, 0.21], [0.3, 0.1], [0, 0.08]].map(([x, y]) => new THREE.Vector2(x, y)), 40), stone, 0, 0.88, 0); put(g, rod(0.46, 0.02), water, 0, 1.05, 0); put(g, rod(0.05, 0.3, 0.08), stone, 0, 1.15, 0)
    const n = 90, geo = new THREE.BufferGeometry(), a = new THREE.BufferAttribute(new Float32Array(n * 3), 3); geo.setAttribute('position', a)
    const p = ghost(new THREE.Points(geo, new THREE.PointsMaterial({ size: 0.11, map: glowMap(), color: 0xd6f1fb, transparent: true, depthWrite: false }))); p.frustumCulled = false; g.add(p)
    moves.push((t) => { for (let i = 0; i < n; i++) { const u = (t * 0.85 + i * 0.618) % 1, b = i * 2.4, r = 0.03 + u * 0.78; a.setXYZ(i, Math.cos(b) * r, 1.3 + u * 1.15 - u * u * 2.2, Math.sin(b) * r) } a.needsUpdate = true })
  },
  sign({ g, c, text }) {
    put(g, rod(0.055, 1.1, 0.065), matte(WOOD), 0, 0.55, -0.05)
    const words = canvasTexture(640, 320, (q) => {
      q.fillStyle = '#' + c.toString(16).padStart(6, '0'); q.fillRect(0, 0, 640, 320); q.globalAlpha = 0.12; q.fillStyle = '#000'; for (let i = 1; i < 4; i++) q.fillRect(0, i * 80 - 2, 640, 4); q.globalAlpha = 1
      const col = new THREE.Color(c); q.fillStyle = col.r * 0.3 + col.g * 0.6 + col.b * 0.1 > 0.3 ? '#26302e' : '#ffffff'; q.textAlign = 'center'; q.textBaseline = 'middle'
      const all = text || 'Welcome'; let size = 110, lines: string[] = []
      for (; size > 26; size -= 6) { // the largest size that fits
        q.font = `600 ${size}px "Barlow Semi Condensed", sans-serif`; lines = ['']
        for (const w of all.split(/\s+/)) { const l = lines[lines.length - 1]; if (l && q.measureText(l + ' ' + w).width > 570) lines.push(w); else lines[lines.length - 1] = l ? l + ' ' + w : w }
        if (lines.length * size * 1.05 < 280 && lines.every((l) => q.measureText(l).width <= 590)) break
      }
      lines.forEach((l, i) => q.fillText(l, 320, 166 + (i - (lines.length - 1) / 2) * size * 1.05, 600))
    })
    const edge = matte(c), face = new THREE.MeshStandardMaterial({ map: words, roughness: 0.8 })
    put(g, new THREE.BoxGeometry(1.5, 0.75, 0.07), [edge, edge, edge, edge, face, face] as any, 0, 1.22, 0.02)
  },
  bunting(k) {
    const tri = new THREE.Shape(); tri.moveTo(-0.14, 0); tri.lineTo(0.14, 0); tri.lineTo(0, -0.34); const geo = new THREE.ShapeGeometry(tri)
    strung(k, 11, (x, y, i) => { const f = put(k.g, geo, new THREE.MeshStandardMaterial({ color: i % 2 ? MIX[(i >> 1) % 4] : k.c, roughness: 0.9, side: THREE.DoubleSide }), x, y, 0); f.userData.live = true; k.moves.push((t) => { f.rotation.x = Math.sin(t * 2.1 + i * 0.8) * 0.28 }) })
  },
  lights(k) { strung(k, 10, (x, y) => { put(k.g, ball(0.06), new THREE.MeshBasicMaterial({ color: k.c, toneMapped: false }), x, y - 0.09, 0); halo(k, k.c, x, y - 0.09, 0, 0.75, 0.3, 0.85) }); pool(k, k.c, 5) },
  balloons({ g, c, moves }) {
    put(g, rod(0.13, 0.12, 0.16), gloss(0xe6c15a), 0, 0.06, 0)
    for (let i = 0; i < 5; i++) {
      const b = new THREE.Group(), a = i * 1.26, x = i ? Math.cos(a) * 0.4 : 0, z = i ? Math.sin(a) * 0.4 : 0, y = i ? 1.75 + (i % 2) * 0.2 : 2.2; g.add(b)
      const o = put(b, ball(0.29), gloss([c, 0xf2c230, 0x2f6fbf, c, 0x57a84f][i]), x, y, z); o.scale.y = 1.18; put(b, new THREE.ConeGeometry(0.05, 0.08, 10), o.material as THREE.Material, x, y - 0.36, z)
      put(b, new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 0.1, 0), new THREE.Vector3(x * 0.2, y * 0.6, z * 0.2), new THREE.Vector3(x, y - 0.38, z)), 12, 0.007, 4), matte(0xd5d8d5))
      moves.push((t) => { b.rotation.z = Math.sin(t * 0.9 + i) * 0.045; b.rotation.x = Math.cos(t * 0.75 + i * 2) * 0.045 })
    }
  },
  candles(k) {
    put(k.g, rod(0.42, 0.04, 0.36), gloss(0xe6c15a), 0, 0.02, 0)
    for (const [x, z, h] of [[-0.15, 0.06, 0.62], [0.14, 0.12, 0.38], [0.06, -0.16, 0.5]]) { put(k.g, rod(0.1, h), new THREE.MeshStandardMaterial({ color: k.c, roughness: 0.5 }), x, h / 2 + 0.03, z); put(k.g, rod(0.008, 0.05), matte(INK), x, h + 0.05, z); flame(k, x, h + 0.06, z, 0.055); halo(k, 0xffb35a, x, h + 0.13, z, 0.9, 0.6) }
    pool(k, 0xffb35a, 3, 0.6)
  },
  rainbow({ g }) {
    ;[0xd8432f, 0xe8812e, 0xf2c230, 0x57a84f, 0x2f6fbf, 0x6a4fa8].forEach((n, i) => put(g, new THREE.TorusGeometry(1.5 - i * 0.13, 0.066, 12, 56, Math.PI), gloss(n), 0, 0.1, 0))
    for (const s of [-1, 1]) for (const [x, y, r] of [[1.2, 0.17, 0.26], [0.93, 0.13, 0.19], [1.5, 0.15, 0.21]]) put(g, ball(r), matte(0xffffff), s * x, y, 0.02)
  },
  snowman({ g, c }) {
    const snow = matte(0xf5f9fb), coal = matte(0x1c2224)
    put(g, ball(0.5), snow, 0, 0.44, 0); put(g, ball(0.36), snow, 0, 1.06, 0); put(g, ball(0.26), snow, 0, 1.54, 0)
    const n = put(g, new THREE.ConeGeometry(0.05, 0.28, 12), matte(0xe8742a), 0, 1.53, 0.36); n.rotation.x = Math.PI / 2
    for (const s of [-1, 1]) { put(g, ball(0.032), coal, s * 0.09, 1.61, 0.23); const a = put(g, rod(0.022, 0.62), matte(0x6b4224), s * 0.55, 1.18, 0); a.rotation.z = -s * 1.05 }
    for (let i = 0; i < 5; i++) put(g, ball(0.02), coal, (i - 2) * 0.05, 1.44 + Math.abs(i - 2) * 0.012, 0.235); for (const y of [0.95, 1.1]) put(g, ball(0.032), coal, 0, y, 0.35)
    const s = matte(c); put(g, new THREE.TorusGeometry(0.24, 0.07, 12, 32), s, 0, 1.33, 0).rotation.x = Math.PI / 2; const e = put(g, soft(0.13, 0.42, 0.06, 0.02), s, 0.16, 1.12, 0.31); e.rotation.set(-0.15, 0, 0.12)
    put(g, rod(0.3, 0.03), coal, 0, 1.75, 0); put(g, rod(0.19, 0.28), coal, 0, 1.9, 0); put(g, rod(0.196, 0.07), s, 0, 1.8, 0)
  },
}

/** Joins parts of the same material that move together: far fewer things to draw. Parts marked live move by themselves. */
function join(top: THREE.Group, moving: Set<THREE.Object3D>) {
  top.updateMatrixWorld(true)
  for (const root of moving) {
    const inverse = root.matrixWorld.clone().invert(), buckets = new Map<THREE.Material, THREE.Mesh[]>()
    const gather = (o: THREE.Object3D) => { for (const c of o.children) {
      if (moving.has(c)) continue
      if (c instanceof THREE.Mesh && !c.userData.ghost && !c.userData.live && !Array.isArray(c.material) && !c.material.map) buckets.set(c.material, [...(buckets.get(c.material) ?? []), c])
      if (!c.userData.ghost) gather(c)
    } }
    gather(root)
    for (const [m, parts] of buckets) {
      if (parts.length < 2) continue
      const geos = parts.map((p) => { const g = p.geometry.index ? p.geometry.toNonIndexed() : p.geometry.clone(); for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k); g.clearGroups(); return g.applyMatrix4(inverse.clone().multiply(p.matrixWorld)) })
      const one = mergeGeometries(geos)
      if (!one) continue
      for (const p of parts) { p.removeFromParent(); p.geometry.dispose() }
      for (const g of geos) g.dispose()
      root.add(new THREE.Mesh(one, m))
    }
  }
}

export interface Built { group: THREE.Group; glows: Glow[]; moves: ((t: number) => void)[] }
export function buildDecor(kind: DecorKind, color: string, text: string): Built {
  const c = new THREE.Color(color), group = new THREE.Group(), glows: Glow[] = [], moves: ((t: number) => void)[] = []
  const shade = (k: number, l: THREE.Color) => c.clone().lerp(l, k).getHex()
  mixed.clear()
  MAKE[kind]({ g: group, c: c.getHex(), dark: shade(0.35, new THREE.Color(0x10181a)), pale: shade(0.55, new THREE.Color(0xffffff)), text, glows, moves })
  // Every group straight inside the piece may sway by itself; everything in it goes along.
  join(group, new Set([group, ...group.children.filter((o) => o instanceof THREE.Group && !o.userData.ghost)]))
  group.traverse((o) => { if (o instanceof THREE.Mesh && !o.userData.ghost) o.castShadow = o.receiveShadow = true })
  return { group, glows, moves }
}
