import * as THREE from 'three'
import { CSS3DRenderer } from 'three/addons/renderers/CSS3DRenderer.js'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { PX_PER_M } from '../shared/protocol.ts'
import { calm } from './dom.ts'

export const SKY = 0xcfe0da
const FOG_NEAR = 16, FOG_FAR = 70
const LINE = '#b9dccb'

/**
 * Two layers make one picture. Live HTML sits below, placed in 3D by CSS. The WebGL canvas sits on
 * top and cuts a transparent hole wherever a window's face is, writing depth as it does. So a pushpin
 * walking in front of a terminal really does cover it, and clicks still land on real HTML.
 */
export class Stage {
  scene = new THREE.Scene()
  cssScene = new THREE.Scene()
  camera = new THREE.PerspectiveCamera(58, 1, 0.05, 200)
  gl: THREE.WebGLRenderer
  css = new CSS3DRenderer()
  private cssCamera = new THREE.PerspectiveCamera()
  private mat: THREE.Mesh
  private sun = new THREE.DirectionalLight(0xfff3dc, 3.1)

  constructor(root: HTMLElement) {
    this.gl = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    this.gl.setPixelRatio(Math.min(devicePixelRatio, 2))
    this.gl.shadowMap.enabled = true
    this.gl.shadowMap.type = THREE.PCFShadowMap
    this.gl.domElement.className = 'gl'
    this.css.domElement.className = 'css'
    root.append(this.css.domElement, this.gl.domElement)

    this.cssScene.matrixAutoUpdate = false
    this.scene.background = new THREE.Color(SKY)
    this.scene.fog = new THREE.Fog(SKY, FOG_NEAR, FOG_FAR)
    this.scene.add(new THREE.HemisphereLight(0xf4fffb, 0x3d7a68, 1.7))
    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(2048, 2048)
    this.sun.shadow.radius = 5
    this.sun.shadow.bias = -0.0004
    this.sun.shadow.normalBias = 0.03
    const c = this.sun.shadow.camera
    c.left = c.bottom = -17; c.right = c.top = 17; c.near = 1; c.far = 60
    this.scene.add(this.sun, this.sun.target)

    this.mat = cuttingMat()
    this.scene.add(this.mat, numerals(), ...props())
    const fit = () => {
      this.camera.aspect = innerWidth / innerHeight
      this.camera.updateProjectionMatrix()
      this.gl.setSize(innerWidth, innerHeight)
      this.css.setSize(innerWidth, innerHeight)
    }
    addEventListener('resize', fit)
    fit()
  }

  private frames = 0
  private spent = 0
  private sharpness = Math.min(devicePixelRatio, 2)
  /** Trades sharpness of the 3D layer for smoothness on slow graphics. Text is HTML, so it stays sharp regardless. */
  adapt(ms: number) {
    if (ms > 400) { this.frames = this.spent = 0; return } // the tab was in the background
    this.spent += ms
    if (++this.frames < 45) return
    const mean = this.spent / this.frames
    this.frames = this.spent = 0
    if (mean < 30) return
    if (this.sharpness > 0.6) this.gl.setPixelRatio((this.sharpness = Math.max(0.6, this.sharpness * 0.75)))
    else if (this.sun.castShadow) this.sun.castShadow = false
  }

  render() {
    // The mat, and the light that shades it, follow the viewer: the desk has no edge.
    const { x, z } = this.camera.position
    this.mat.position.set(Math.round(x / 10) * 10, 0, Math.round(z / 10) * 10)
    const [sx, sz] = [Math.round(x), Math.round(z)]
    this.sun.position.set(sx - 8, 22, sz + 12)
    this.sun.target.position.set(sx, 0, sz)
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

/** Material for a window's face: see-through to the HTML below, tinted by the same fog as the rest. */
export function holeMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { fogColor: { value: new THREE.Color(SKY).convertLinearToSRGB() } },
    vertexShader: 'varying float d; void main(){ vec4 p = modelViewMatrix * vec4(position,1.); d = -p.z; gl_Position = projectionMatrix * p; }',
    fragmentShader: `uniform vec3 fogColor; varying float d; void main(){ float f = smoothstep(${FOG_NEAR}.,${FOG_FAR}.,d); gl_FragColor = vec4(fogColor*f, f); }`,
    blending: THREE.NoBlending,
  })
}

function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas')
  c.width = w; c.height = h
  draw(c.getContext('2d')!)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 16
  return t
}

function cuttingMat() {
  // One tile is 5 m: a fine line every 0.5 m, a stronger one every metre, a 45 degree guide across.
  const t = canvasTexture(1024, 1024, (g) => {
    g.fillStyle = '#25705f'; g.fillRect(0, 0, 1024, 1024)
    const image = g.getImageData(0, 0, 1024, 1024)
    for (let i = 0; i < image.data.length; i += 4) {
      const n = (Math.random() - 0.5) * 9
      image.data[i] += n; image.data[i + 1] += n; image.data[i + 2] += n
    }
    g.putImageData(image, 0, 0)
    g.strokeStyle = LINE
    for (let i = 0; i <= 10; i++) {
      const p = (i / 10) * 1024
      g.globalAlpha = i % 2 ? 0.2 : 0.5
      g.lineWidth = i % 2 ? 2 : 3
      g.beginPath(); g.moveTo(p, 0); g.lineTo(p, 1024); g.moveTo(0, p); g.lineTo(1024, p); g.stroke()
    }
    g.globalAlpha = 0.16; g.lineWidth = 2
    g.beginPath(); g.moveTo(0, 0); g.lineTo(1024, 1024); g.stroke()
  })
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.repeat.set(40, 40)
  const m = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.MeshStandardMaterial({ map: t, roughness: 0.92 }))
  m.rotation.x = -Math.PI / 2
  m.receiveShadow = true
  m.name = 'floor'
  return m
}

function numerals() {
  const t = canvasTexture(4096, 128, (g) => {
    g.fillStyle = LINE; g.strokeStyle = LINE
    g.font = '600 50px "Barlow Semi Condensed", sans-serif'
    for (let i = 0; i <= 400; i++) {
      const x = 48 + i * 10
      g.globalAlpha = 0.8
      g.fillRect(x - 1, 0, 2.5, i % 10 === 0 ? 46 : i % 5 === 0 ? 30 : 18)
      if (i % 10 === 0) { g.textAlign = 'left'; g.fillText(String(i / 10), x + 8, 60) }
    }
  })
  const m = new THREE.Mesh(new THREE.PlaneGeometry(40.96, 1.28), new THREE.MeshStandardMaterial({ map: t, transparent: true, roughness: 0.92, polygonOffset: true, polygonOffsetFactor: -2 }))
  m.rotation.x = -Math.PI / 2
  m.position.set(0, 0.004, 2.64)
  m.receiveShadow = true
  return m
}

const std = (color: number, roughness = 0.6, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness })
const shade = <T extends THREE.Object3D>(o: T) => { o.traverse((c) => { c.castShadow = c.receiveShadow = true }); return o }

/** The rest of the desk, at the size it would be if you were as tall as a pushpin. */
function props(): THREE.Object3D[] {
  const pencil = new THREE.Group()
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 13, 6), std(0xefb02e, 0.45))
  const wood = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.6, 1.7, 24), std(0xe2bd8d, 0.9)); wood.position.y = 7.35
  const lead = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.16, 0.5, 24), std(0x2b3032, 0.4)); lead.position.y = 8.45
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.9, 32), std(0xb9c3c2, 0.3, 0.8)); band.position.y = -6.9
  const rub = new THREE.Mesh(new THREE.CylinderGeometry(0.57, 0.57, 0.9, 32), std(0xe58c86, 0.9)); rub.position.y = -7.7
  pencil.add(barrel, wood, lead, band, rub)
  pencil.rotation.set(0, 0.28, Math.PI / 2 - 0.0, 'YXZ')
  pencil.position.set(-3, 0.55, -12)

  const mug = new THREE.Group()
  const glaze = std(0xf6f7f3, 0.25)
  const cup = new THREE.Mesh(new THREE.LatheGeometry([[0, 0], [2.3, 0], [2.6, 0.3], [2.7, 6], [2.55, 6.1], [2.42, 5.9], [2.35, 0.6], [0, 0.5]].map(([x, y]) => new THREE.Vector2(x, y)), 64), glaze)
  const coffee = new THREE.Mesh(new THREE.CircleGeometry(2.4, 48), std(0x4a2c1a, 0.15)); coffee.rotation.x = -Math.PI / 2; coffee.position.y = 5.1
  const ear = new THREE.Mesh(new THREE.TorusGeometry(1.5, 0.32, 20, 48, Math.PI), glaze); ear.position.set(2.6, 3.1, 0); ear.rotation.z = -Math.PI / 2
  mug.add(cup, coffee, ear)
  mug.position.set(11.5, 0, -10.5); mug.rotation.y = 0.5

  const eraser = new THREE.Group()
  const gum = new THREE.Mesh(new RoundedBoxGeometry(4.2, 1.1, 1.9, 5, 0.22), std(0xf4f3ee, 0.95))
  const sleeve = new THREE.Mesh(new RoundedBoxGeometry(2.7, 1.16, 1.96, 3, 0.1), std(0x2f55a4, 0.7)); sleeve.position.x = 0.75
  eraser.add(gum, sleeve)
  eraser.position.set(-10, 0.58, -4.5); eraser.rotation.y = 0.9

  const notes = new THREE.Group()
  ;[0xf3cf57, 0xf3cf57, 0xef9a8f, 0x9cc9e8].forEach((c, i) => {
    const pad = new THREE.Mesh(new THREE.BoxGeometry(3, 0.28, 3), std(c, 0.95))
    pad.position.y = 0.14 + i * 0.28; pad.rotation.y = i * 0.07 - 0.1
    notes.add(pad)
  })
  notes.position.set(9, 0, 6.5)

  const clip = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(
    [[0, 0], [0, 3.4], [0.35, 3.9], [0.95, 3.9], [1.3, 3.4], [1.3, -0.6], [0.9, -1.1], [0.1, -1.1], [-0.35, -0.6], [-0.35, 3.9], [0.1, 4.5], [1.2, 4.5], [1.7, 3.9], [1.7, 0]].map(([x, z]) => new THREE.Vector3(x, 0.09, z)), false, 'catmullrom', 0.35), 220, 0.085, 12), std(0xc9d2d2, 0.25, 0.9))
  clip.position.set(-7, 0, 4); clip.rotation.y = 0.8
  return [pencil, mug, eraser, notes, clip].map(shade)
}

/** A label that always faces the viewer. Redraws only when its text changes. */
export class Label {
  sprite: THREE.Sprite
  private canvas = document.createElement('canvas')
  private text = ''
  constructor(private bg: string, private fg: string) {
    this.sprite = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false }))
    this.sprite.visible = false
  }
  set(text: string, bg = this.bg) {
    if (text === this.text && bg === this.bg) return
    this.text = text; this.bg = bg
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
