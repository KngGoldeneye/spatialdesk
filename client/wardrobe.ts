import * as THREE from 'three'
import { COLOR_RE, LOOKS, tidyLook, type Look, type LookPart } from '../shared/protocol.ts'
import { calm, h } from './dom.ts'
import { animatePin, disposePin, pinModel } from './pin.ts'

const COLORS = { Red: '#d8432f', Orange: '#e8812e', Yellow: '#f2c230', Green: '#25805f', Blue: '#2f55a4', Violet: '#8a5a9e', Pink: '#e27aa0', Black: '#2b2f38', White: '#f4f1e6' }
export interface Outfit { color: string; look: Look }

const any = <T>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)]
export const randomOutfit = (): Outfit => ({ color: any(Object.values(COLORS)), look: tidyLook(Object.fromEntries(Object.entries(LOOKS).map(([k, v]) => [k, any(v as readonly string[])]))) })
const KEY = 'pin'
export function savedOutfit(): Outfit {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') ?? { color: localStorage.getItem('color') }
    if (COLOR_RE.test(s.color)) return { color: s.color, look: tidyLook(s.look) }
  } catch { /* unreadable: choose afresh */ }
  return { color: any(Object.values(COLORS).slice(0, 7)), look: tidyLook(null) }
}

/** A mirror and some drawers. Calls `change` whenever something is tried on. */
export function wardrobe(outfit: Outfit, change: (o: Outfit) => void = () => {}) {
  const now: Outfit = { color: outfit.color, look: { ...outfit.look } }
  const mirror = h('canvas', { class: 'mirror', role: 'img', 'aria-label': 'Your pin. Drag to turn it.' })
  let gl: THREE.WebGLRenderer | null = null, model: THREE.Group | null = null, spin = 0, sway = 0, grabbed = 0, t = 0, last = 0, drawing = false
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(30, 1, 0.1, 20), stand = new THREE.Group()
  const key = new THREE.DirectionalLight(0xfff2dc, 3); key.position.set(-2, 3, 4)
  const rim = new THREE.DirectionalLight(0xbfe0ff, 1.6); rim.position.set(3, 2, -2)
  scene.add(stand, key, rim, new THREE.HemisphereLight(0xffffff, 0x8fa59a, 1.6))
  cam.position.set(0, 1.25, 4.15); cam.lookAt(0, 0.93, 0)

  const draw = (ms: number) => {
    if (!mirror.isConnected || !mirror.clientWidth) { drawing = false; return } // put away; `open` starts it again
    requestAnimationFrame(draw)
    const dt = Math.min((ms - last) / 1000, 0.1)
    last = ms
    const w = mirror.clientWidth, hgt = mirror.clientHeight
    if (!gl) {
      try { gl = new THREE.WebGLRenderer({ canvas: mirror, alpha: true, antialias: true }) } catch { drawing = false; mirror.hidden = true; return }
      gl.toneMapping = THREE.ACESFilmicToneMapping; gl.setPixelRatio(Math.min(devicePixelRatio, 2))
    }
    const size = gl.getSize(new THREE.Vector2())
    if (size.x !== w || size.y !== hgt) { gl.setSize(w, hgt, false); cam.aspect = w / hgt; cam.updateProjectionMatrix() }
    if (!grabbed && !calm) sway += dt
    stand.rotation.y = spin + Math.sin(sway * 0.8) * 0.6 // side to side, so the face stays in view
    if (model && !calm) animatePin(model, (t += dt), dt)
    gl.render(scene, cam)
  }
  const open = () => { if (!drawing) { drawing = true; last = performance.now(); requestAnimationFrame(draw) } }
  mirror.addEventListener('pointerdown', (e) => { mirror.setPointerCapture(e.pointerId); grabbed = e.clientX || 1 })
  mirror.addEventListener('pointermove', (e) => { if (grabbed) { spin += (e.clientX - grabbed) * 0.012; grabbed = e.clientX || 1 } })
  for (const e of ['pointerup', 'pointercancel']) mirror.addEventListener(e, () => { grabbed = 0 })

  const custom = h('input', { type: 'color', 'aria-label': 'Any colour', title: 'Any colour' })
  const swatches = Object.entries(COLORS).map(([name, c]) => h('button', { type: 'button', class: 'swatch', title: name, 'aria-label': name, style: `--ink:${c}`, 'data-c': c, onclick: () => wear({ color: c }) }))
  custom.addEventListener('input', () => wear({ color: custom.value }))
  const shown = {} as Record<LookPart, HTMLElement>
  const rows = (Object.entries(LOOKS) as [LookPart, readonly string[]][]).map(([part, all]) => {
    const step = (d: number) => wear({ look: { ...now.look, [part]: all[(all.indexOf(now.look[part]) + d + all.length) % all.length] } })
    const label = { shape: 'Shape', hat: 'Hat', face: 'Face', finish: 'Finish' }[part]
    shown[part] = h('output', {})
    return h('div', { class: 'drawer', role: 'group', 'aria-label': label }, h('span', {}, label),
      h('button', { type: 'button', 'aria-label': `Previous ${part}`, onclick: () => step(-1) }, '‹'), shown[part], h('button', { type: 'button', 'aria-label': `Next ${part}`, onclick: () => step(1) }, '›'))
  })
  function wear(o: Partial<Outfit>, tell = true) {
    Object.assign(now, o)
    if (model) { stand.remove(model); disposePin(model) }
    model = pinModel(now.color, now.look)
    stand.add(model)
    for (const s of swatches) s.setAttribute('aria-pressed', String(s.dataset.c === now.color))
    custom.value = now.color
    for (const k of Object.keys(LOOKS) as LookPart[]) shown[k].textContent = now.look[k][0].toUpperCase() + now.look[k].slice(1)
    if (tell) change(now)
    open()
  }
  wear({}, false)
  const el = h('div', { class: 'wardrobe' }, mirror, h('div', { class: 'drawers' },
    h('div', { class: 'swatches', role: 'group', 'aria-label': 'Colour' }, ...swatches, custom), ...rows,
    h('button', { type: 'button', class: 'surprise', onclick: () => wear(randomOutfit()) }, 'Surprise me')))
  return { el, open, get outfit(): Outfit { return { color: now.color, look: { ...now.look } } }, save() { try { localStorage.setItem(KEY, JSON.stringify(now)) } catch {} } }
}
