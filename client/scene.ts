import * as THREE from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { CSS3DRenderer } from 'three/addons/renderers/CSS3DRenderer.js'
import { PX_PER_M, type WEATHERS } from '../shared/protocol.ts'
import { Desk } from './desk.ts'
import { calm } from './dom.ts'
import { Extras } from './extras.ts'
import { Surroundings } from './surroundings.ts'

const FOG_NEAR = 60, FOG_FAR = 420
const srgb = (hex: number) => new THREE.Color(hex).convertLinearToSRGB()
/** Two times of day. Everything that changes between them is here. */
const DAY = { horizon: srgb(0xdfe7dd), top: srgb(0x9cc4cc), dim: 0, sun: 2.7, sky: 0.55, env: 0.24, lamp: 0 }
const EVENING = { horizon: srgb(0x2c3350), top: srgb(0x12162c), dim: 0.3, sun: 0.3, sky: 0.62, env: 0.13, lamp: 1 }
/** Shared by the sky and by every window's face, so they always match the fog. */
const air = { horizon: { value: DAY.horizon.clone() }, top: { value: DAY.top.clone() }, dim: { value: 0 } }

/**
 * Two layers make one picture. Live HTML sits below, placed in 3D by CSS. The WebGL canvas sits on
 * top and cuts a transparent hole wherever a window's face is, writing depth as it does. So a pushpin
 * walking in front of a terminal really does cover it, and clicks still land on real HTML.
 */
export class Stage {
  scene = new THREE.Scene()
  cssScene = new THREE.Scene()
  camera = new THREE.PerspectiveCamera(58, 1, 0.05, 320)
  gl: THREE.WebGLRenderer
  css = new CSS3DRenderer()
  desk = new Desk()
  around = new Surroundings()
  extras = new Extras()
  weather: (typeof WEATHERS)[number] = 'clear'
  /** Called when lightning strikes, for the thunder. */
  thunder: () => void = () => {}
  private struck = 0
  evening = false
  private mix = 0
  private cssCamera = new THREE.PerspectiveCamera()
  private sun = new THREE.DirectionalLight(0xfff0d2, DAY.sun)
  private sky = new THREE.HemisphereLight(0xf2fbff, 0x6b5b45, DAY.sky)

  constructor(root: HTMLElement) {
    this.gl = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    this.gl.setPixelRatio(Math.min(devicePixelRatio, 2))
    this.gl.toneMapping = THREE.ACESFilmicToneMapping
    this.gl.shadowMap.enabled = true
    this.gl.shadowMap.type = THREE.PCFShadowMap
    this.gl.domElement.className = 'gl'
    this.css.domElement.className = 'css'
    root.append(this.css.domElement, this.gl.domElement)

    this.cssScene.matrixAutoUpdate = false
    this.scene.fog = new THREE.Fog(0xffffff, FOG_NEAR, FOG_FAR)
    // The mat has edges, so one still light covers all of it, and shadows never shimmer as you walk.
    this.sun.position.set(-17, 40, 24)
    this.sun.castShadow = true
    this.sun.shadow.autoUpdate = this.desk.lamp.shadow.autoUpdate = false
    const fine = Math.min(this.gl.capabilities.maxTextureSize, innerWidth < 800 ? 2048 : 4096)
    this.sun.shadow.mapSize.set(fine, fine)
    this.sun.shadow.radius = 4
    this.sun.shadow.bias = -0.0004
    this.sun.shadow.normalBias = 0.04
    const c = this.sun.shadow.camera
    c.left = -32; c.right = 32; c.top = 26; c.bottom = -26; c.near = 1; c.far = 95
    this.scene.add(this.sun, this.sky, skyDome(), this.desk.group, this.around.group, this.extras.group)
    const fit = () => {
      this.camera.aspect = innerWidth / innerHeight
      this.camera.updateProjectionMatrix()
      this.gl.setSize(innerWidth, innerHeight)
      this.css.setSize(innerWidth, innerHeight)
    }
    addEventListener('resize', fit)
    fit()
    // A hidden tab draws nothing, which says nothing about the computer.
    document.addEventListener('visibilitychange', () => { this.frames = -3; this.spent = 0 })
    if (new URLSearchParams(location.search).has('simple')) this.simplify()
    this.light(0)
  }

  private light(m: number) {
    const mid = (a: number, b: number) => a + (b - a) * m
    air.horizon.value.lerpColors(DAY.horizon, EVENING.horizon, m)
    air.top.value.lerpColors(DAY.top, EVENING.top, m)
    air.dim.value = mid(DAY.dim, EVENING.dim)
    this.scene.fog!.color.copy(air.horizon.value).convertSRGBToLinear()
    const dull = 1 - 0.55 * Math.max(this.around.weather.rain, this.around.weather.snow * 0.6)
    this.sun.intensity = mid(DAY.sun * dull, EVENING.sun)
    this.sun.color.set(0xfff0d2).lerp(new THREE.Color(0x8ea6ff), m)
    this.sky.intensity = mid(DAY.sky, EVENING.sky)
    this.sky.color.set(0xf2fbff).lerp(new THREE.Color(0xffae7a), m) // string lights and lamplight, off the walls
    this.scene.environmentIntensity = mid(DAY.env, EVENING.env)
    this.desk.setLamp(mid(DAY.lamp, EVENING.lamp))
    this.around.light(m); this.extras.light(m)
    this.desk.ripple.strength.value = mid(0.35, 1.5)
  }

  update(dt: number) {
    const to = this.evening ? 1 : 0
    if (this.mix !== to) {
      this.mix = calm || Math.abs(to - this.mix) < 0.004 ? to : this.mix + (to - this.mix) * ease(3, dt)
      this.light(this.mix)
    }
    const w = this.around.weather, k = calm ? 1 : ease(1.2, dt), grey = Math.max(w.rain, w.snow)
    w.rain += ((this.weather === 'rain' ? 1 : 0) - w.rain) * k; w.snow += ((this.weather === 'snow' ? 1 : 0) - w.snow) * k
    if (Math.abs(grey - Math.max(w.rain, w.snow)) > 1e-4) this.light(this.mix)
    // Lightning goes by the clock, so everyone sees the same storm.
    const slot = Math.floor(Date.now() / 7000), luck = Math.abs(Math.sin(slot * 78.233) * 43758.5) % 1, into = (Date.now() % 7000) / 1000 - luck * 4
    if (w.rain > 0.9 && !calm && luck < 0.3 && into > 0 && into < 1) { w.flash = Math.max(0, Math.sin(into * 22)) * (1 - into); if (this.struck !== slot) { this.struck = slot; this.thunder() } } else w.flash = 0
    this.desk.fadeRipples(dt)
    if (!calm) this.desk.update(dt)
    this.extras.update(calm ? 0 : dt)
    this.around.update(calm ? 0.0001 : dt, this.desk.plane.position)
  }

  private frames = 0
  private spent = 0
  private sharpness = Math.min(devicePixelRatio, 2)
  /** What to give up, in order, when a computer cannot keep up. Text is HTML, so it stays sharp throughout. */
  private savings = [
    ...[0.75, 0.56, 0.42].map((k) => () => { this.sharpness = Math.max(0.5, Math.min(devicePixelRatio, 2) * k); this.gl.setPixelRatio(this.sharpness) }),
    () => { this.sun.castShadow = this.desk.lamp.castShadow = false },
    () => { this.scene.environment = null; this.desk.simplify(); this.around.simplify(); this.extras.simplify() },
  ]
  /** Call with the time since the last frame. */
  adapt(ms: number) {
    this.spent += ms
    // Judge by about a second and a half, but never by just a frame or two.
    if (++this.frames < 6 || this.spent < 1500) return
    const mean = this.spent / this.frames
    this.frames = this.spent = 0
    if (mean > 30) this.savings.shift()?.()
  }
  /** Something for steel and glaze to reflect. Slow to make, so call this once people have something to look at. */
  polish() {
    if (!this.savings.length) return
    const pmrem = new THREE.PMREMGenerator(this.gl)
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    pmrem.dispose()
  }
  simplify() { for (const save of this.savings.splice(0)) save() }

  private turn = 0
  /** A picture of the room as you see it. Window faces are blank in it: their contents are HTML, which WebGL cannot see. */
  photo(): HTMLCanvasElement {
    posing.value = 1
    const ratio = this.gl.getPixelRatio()
    this.gl.setPixelRatio(Math.max(1, Math.min(2, 1100 / innerWidth)))
    this.gl.render(this.scene, this.camera)
    const c = document.createElement('canvas')
    c.width = this.gl.domElement.width; c.height = this.gl.domElement.height
    c.getContext('2d')!.drawImage(this.gl.domElement, 0, 0) // straight away: the picture is gone by the next frame
    posing.value = 0
    this.gl.setPixelRatio(ratio)
    return c
  }

  render() {
    // Shadows move slowly. Redrawing them every other frame looks the same and costs half as much.
    const due = this.turn++ % (this.savings.length > 3 ? 2 : 5) === 0
    this.sun.shadow.needsUpdate = due && this.mix < 1 // in the evening the lamp casts them
    this.desk.lamp.shadow.needsUpdate = due
    this.gl.render(this.scene, this.camera)
    // CSS3DRenderer wraps every window in one element whose own box sits at the world's origin. Once that
    // box is behind you or turned away, Chrome stops painting and clicking everything inside it.
    // So the HTML layer's camera never moves: its wrapper always squarely covers the screen, and the
    // world is moved around it instead. (Units here are pixels, not metres.)
    const back = innerHeight / 2 / Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2))
    this.cssCamera.projectionMatrix.copy(this.camera.projectionMatrix)
    this.cssCamera.position.z = back
    const m = this.cssScene.matrix.copy(this.camera.matrixWorldInverse), e = m.elements
    e[12] *= PX_PER_M; e[13] *= PX_PER_M; e[14] = e[14] * PX_PER_M + back
    this.cssScene.matrixWorldNeedsUpdate = true
    this.css.render(this.cssScene, this.cssCamera)
  }
}

/**
 * Material for a window's face: see-through to the HTML below, tinted by the same fog as the rest.
 * Paper also dims in the evening, as paper does. Screens stay bright.
 */
const posing = { value: 0 }
export function holeMaterial(paper: boolean) {
  return new THREE.ShaderMaterial({
    uniforms: { fogColor: air.horizon, dim: paper ? air.dim : { value: 0 }, posing, tone: { value: srgb(paper ? 0xf6f5ee : 0x26302e) } },
    vertexShader: 'varying float d; void main(){ vec4 p = modelViewMatrix * vec4(position,1.); d = -p.z; gl_Position = projectionMatrix * p; }',
    fragmentShader: `uniform vec3 fogColor; uniform float dim, posing; uniform vec3 tone; varying float d;
      void main(){ float f = smoothstep(${FOG_NEAR}.,${FOG_FAR}.,d); float near = smoothstep(1.9, 3.2, d); float a = dim * near * (1. - f);
        gl_FragColor = vec4(fogColor * f + vec3(.16,.10,.05) * a, f + a); if (posing > .5) gl_FragColor = vec4(mix(tone, fogColor, f) * (1. - dim), 1.); }`,
    blending: THREE.NoBlending,
  })
}

function skyDome() {
  const m = new THREE.Mesh(new THREE.SphereGeometry(300, 32, 16), new THREE.ShaderMaterial({
    uniforms: { horizon: air.horizon, top: air.top }, side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: 'varying vec3 p; void main(){ p = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: 'uniform vec3 horizon; uniform vec3 top; varying vec3 p; void main(){ gl_FragColor = vec4(mix(horizon, top, smoothstep(0.0, 0.55, p.y)), 1.); }',
  }))
  m.renderOrder = -1
  return m
}

/** A label that always faces the viewer. Redraws only when its text changes. */
export class Label {
  sprite: THREE.Sprite
  private canvas = document.createElement('canvas')
  private text = ''
  constructor(private bg: string, private fg: string) {
    this.sprite = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false, toneMapped: false }))
    this.sprite.visible = false
  }
  set(text: string, bg = this.bg, fg = this.fg) {
    if (text === this.text && bg === this.bg && fg === this.fg) return
    this.text = text; this.bg = bg; this.fg = fg
    this.sprite.visible = !!text
    if (!text) return
    const g = this.canvas.getContext('2d')!
    const font = '600 44px "Barlow Semi Condensed", sans-serif'
    g.font = font
    const w = Math.ceil(g.measureText(text).width) + 44
    this.canvas.width = w; this.canvas.height = 72
    g.font = font
    g.fillStyle = bg; g.beginPath(); g.roundRect(0, 0, w, 72, 12); g.fill()
    g.fillStyle = this.fg; g.textBaseline = 'middle'; g.fillText(text, 22, 38)
    this.sprite.material.map?.dispose()
    const t = new THREE.CanvasTexture(this.canvas)
    t.colorSpace = THREE.SRGBColorSpace
    this.sprite.material.map = t
    this.sprite.material.needsUpdate = true
    this.sprite.scale.set((w / 72) * 0.19, 0.19, 1)
  }
  dispose() { this.sprite.material.map?.dispose(); this.sprite.material.dispose() }
}

/** Frame-rate independent easing toward a target. Returns 1 at once when motion is reduced. */
export const ease = (rate: number, dt: number) => (calm ? 1 : 1 - Math.exp(-rate * dt))
export const turn = (from: number, to: number, k: number) => from + Math.atan2(Math.sin(to - from), Math.cos(to - from)) * k
