import * as THREE from 'three'
import owl from '../shared/owl.json'
import { canvasTexture } from './desk.ts'

/** The room the desk stands in. One metre here is about 1.5 cm of it, so a cat is as tall as a house. */

const BACK = -80, FRONT = 92, SIDE = 104, TOP = 92, LOW = -40
const WIN = { x: 52, y0: 3, y1: 60 } // the window: half its width, its sill and its top
const mat = (color: number) => new THREE.MeshLambertMaterial({ color })
const box = (w: number, h: number, d: number, m: THREE.Material, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); return o }
/** Repeatable random numbers, so the room is the same for everyone on every visit. */
const dice = (seed: number) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }

export class Surroundings {
  group = new THREE.Group()
  private view: THREE.ShaderMaterial
  private bulbs: THREE.Points
  private bulbColors: Float32Array
  private halo: THREE.Sprite[] = []
  private hands: THREE.Object3D[] = []
  private cat = { head: new THREE.Group(), tail: [] as THREE.Object3D[], eyes: [] as THREE.Mesh[] }
  private t = 0
  private evening = 0
  private clock = 99
  /** Whether it is raining or snowing, from 0 to 1, and the light of any lightning. */
  weather = { rain: 0, snow: 0, flash: 0 }
  catBody = new THREE.Group()
  private petted = 9
  private hearts: THREE.Sprite[] = []
  beat: number | null = null
  private plain: THREE.MeshBasicMaterial[] = []
  private simple = false
  private lightsOff = false
  private walled: THREE.Mesh[] = []
  private curtains: THREE.Mesh[] = []
  private hung = {} as Record<'art' | 'poster', { mesh: THREE.Mesh; own: THREE.Texture; src: string | null }>
  private papers = new Map<string, THREE.Texture>()

  constructor() {
    this.walls()
    this.view = this.outside()
    this.shelves(); this.picture(); this.pinboard(); this.wallClock(); this.sillCat()
    const r = this.stringLights()
    this.bulbs = r.points; this.bulbColors = r.colors
    this.light(0)
  }

  /** For slow graphics: walls that ignore the lamps, and no glow. */
  simplify() {
    const swapped = new Map<THREE.Material, THREE.MeshBasicMaterial>()
    this.group.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || !(o.material instanceof THREE.MeshLambertMaterial) || o instanceof THREE.InstancedMesh) return
      let m = swapped.get(o.material)
      if (!m) { m = new THREE.MeshBasicMaterial({ map: o.material.map, side: o.material.side }); m.userData.day = o.material.color.clone(); swapped.set(o.material, m); this.plain.push(m) }
      o.material = m
    })
    this.simple = true
    for (const h of this.halo) h.visible = false
    this.bulbs.visible = false
    this.light(this.evening)
  }

  // ---- decorating --------------------------------------------------------------------------------
  /** Repaints things, whether or not they were swapped for plainer ones. */
  private tint(meshes: THREE.Mesh[], color: string, map: THREE.Texture | null) {
    for (const o of meshes) {
      const m = o.material as THREE.MeshLambertMaterial | THREE.MeshBasicMaterial
      if (m instanceof THREE.MeshBasicMaterial) m.userData.day.set(color); else m.color.set(color)
      if (m.map !== map) { m.map = map; m.needsUpdate = true }
    }
    this.light(this.evening)
  }
  paintWalls(color: string, paper: string) {
    let t = this.papers.get(paper) ?? null
    if (!t && paper !== 'plain') {
      // White, so the wall's own colour shows through, with the pattern a little darker.
      t = canvasTexture(256, 256, (g) => {
        g.fillStyle = '#fff'; g.fillRect(0, 0, 256, 256); g.fillStyle = '#d3d0d0'
        if (paper === 'stripes') for (let i = 0; i < 4; i++) { g.fillRect(i * 64, 0, 30, 256); g.fillRect(i * 64 + 38, 0, 3, 256) }
        else for (const [x, y] of [[64, 64], [192, 64], [0, 192], [128, 192], [256, 192]]) {
          g.beginPath()
          if (paper === 'dots') g.arc(x, y, 17, 0, 7); else for (let i = 0; i < 10; i++) { const a = (i * Math.PI) / 5 - Math.PI / 2, r = i % 2 ? 11 : 27; g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r) }
          g.fill()
        }
      })
      t.wrapS = t.wrapT = THREE.RepeatWrapping
      this.papers.set(paper, t)
    }
    this.tint(this.walled, color, t)
  }
  paintCurtains(color: string) { this.tint(this.curtains, color, null) }
  setLights(palette: number[]) {
    this.lightsOff = !palette.length
    this.bulbs.visible = !this.lightsOff && !this.simple
    for (const s of this.halo) s.visible = this.bulbs.visible
    const c = new THREE.Color()
    if (palette.length) for (let i = 0; i < this.bulbColors.length / 3; i++) { c.set(palette[i % palette.length]); this.bulbColors.set([c.r, c.g, c.b], i * 3) }
  }
  /** Puts someone's picture in a frame, cropped to fit, or brings back what was there. */
  hang(where: 'art' | 'poster', src: string | null) {
    const f = this.hung[where]
    if (f.src === src) return
    f.src = src
    const use = (t: THREE.Texture) => { const m = f.mesh.material as THREE.MeshLambertMaterial; if (m.map !== f.own) m.map?.dispose(); m.map = t; m.needsUpdate = true }
    if (!src) return use(f.own)
    const img = new Image()
    img.onload = () => {
      if (f.src !== src) return // changed again meanwhile
      const c = f.own.image as HTMLCanvasElement, W = c.width, H = c.height, k = Math.max(W / img.width, H / img.height)
      use(canvasTexture(W, H, (g) => g.drawImage(img, (W - img.width * k) / 2, (H - img.height * k) / 2, img.width * k, img.height * k)))
    }
    img.onerror = () => { if (f.src === src) use(f.own) }
    img.src = src
  }

  light(evening: number) {
    this.evening = evening
    for (const m of this.plain) m.color.copy(m.userData.day).multiplyScalar(0.8 - evening * 0.5)
    this.view.uniforms.night.value = evening
    for (const h of this.halo) h.material.opacity = evening * 0.17
    for (const e of this.cat.eyes) (e.material as THREE.MeshBasicMaterial).color.set(0x6f8f4a).lerp(new THREE.Color(0xe8ff8a), evening)
  }

  /** `watch` is what the cat is looking at. */
  update(dt: number, watch: THREE.Vector3) {
    const t = (this.t += dt)
    const v = this.view.uniforms, w = this.weather
    v.t.value = t; v.rain.value = w.rain; v.snow.value = w.snow; v.flash.value = w.flash
    if ((this.clock += dt) > 1) this.tellTime()
    const c = this.bulbs.geometry.getAttribute('color') as THREE.BufferAttribute
    for (let i = 0; i < c.count; i++) {
      const k = (this.beat === null ? 0.16 + 0.84 * this.evening : 0.5 + 0.5 * this.evening) * (this.beat === null ? 0.72 + 0.28 * Math.sin(t * 1.3 + i * 2.1) : (Math.floor(this.beat) + i) % 3 === 0 ? 1.25 : 0.3)
      c.setXYZ(i, this.bulbColors[i * 3] * k, this.bulbColors[i * 3 + 1] * k, this.bulbColors[i * 3 + 2] * k)
    }
    c.needsUpdate = true
    const at = this.cat.head.getWorldPosition(new THREE.Vector3())
    const yaw = Math.atan2(watch.x - at.x, watch.z - at.z), pitch = Math.atan2(at.y - watch.y, Math.hypot(watch.x - at.x, watch.z - at.z))
    this.cat.head.rotation.y += (THREE.MathUtils.clamp(yaw + 0.25, -1.1, 1.1) - this.cat.head.rotation.y) * Math.min(1, dt * 3)
    this.cat.head.rotation.x += (THREE.MathUtils.clamp(pitch, -0.3, 0.35) - this.cat.head.rotation.x) * Math.min(1, dt * 3)
    this.cat.tail.forEach((s, i) => { s.rotation.z = 0.2 + Math.sin(t * 1.1 - i * 0.55) * 0.13 })
    // Being petted: eyes shut, head up, hearts.
    this.petted += dt
    const bliss = this.petted < 3.2
    if (bliss) this.cat.head.rotation.x = -0.25 + Math.sin(t * 3) * 0.06
    this.hearts.forEach((s, i) => { const k = (this.petted - i * 0.28) / 2; s.visible = k > 0 && k < 1; if (s.visible) { s.position.set(Math.sin(i * 2.4 + k * 3) * 4, 17 + k * 11, 3); s.scale.setScalar(2.4 * Math.sin(k * Math.PI) + 0.4); s.material.opacity = 1 - k } })
    const blink = bliss || t % 5.3 < 0.16 ? 0.08 : 1
    for (const e of this.cat.eyes) e.scale.y = blink
  }

  private walls() {
    const plaster = mat(0xcfc4ae), sized = (o: THREE.Mesh, u: number, v: number) => { const uv = o.geometry.getAttribute('uv'); for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * u, uv.getY(i) * v); this.walled.push(o); return o } // wallpaper keeps its scale on every wall
    const trim = mat(0xf2ede0)
    const s = new THREE.Shape()
    s.moveTo(-SIDE, LOW); s.lineTo(SIDE, LOW); s.lineTo(SIDE, TOP); s.lineTo(-SIDE, TOP)
    const h = new THREE.Path()
    h.moveTo(-WIN.x, WIN.y0); h.lineTo(-WIN.x, WIN.y1); h.lineTo(WIN.x, WIN.y1); h.lineTo(WIN.x, WIN.y0); s.holes.push(h)
    const back = new THREE.Mesh(new THREE.ShapeGeometry(s), plaster); back.position.z = BACK; sized(back, 1 / 24, 1 / 24)
    const wall = (w: number, x: number, z: number, ry: number) => { const o = new THREE.Mesh(new THREE.PlaneGeometry(w, TOP - LOW), plaster); o.position.set(x, (TOP + LOW) / 2, z); o.rotation.y = ry; return sized(o, w / 24, (TOP - LOW) / 24) }
    const depth = FRONT - BACK, mid = (FRONT + BACK) / 2
    const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(SIDE * 2, depth), mat(0xe9e2d2)); ceiling.position.set(0, TOP, mid); ceiling.rotation.x = Math.PI / 2
    this.group.add(back, wall(depth, -SIDE, mid, Math.PI / 2), wall(depth, SIDE, mid, -Math.PI / 2), wall(SIDE * 2, 0, FRONT, Math.PI), ceiling)
    // Window frame, bars and sill.
    const H = WIN.y1 - WIN.y0, cy = (WIN.y1 + WIN.y0) / 2, W = WIN.x * 2
    for (const x of [-WIN.x, WIN.x]) this.group.add(box(3, H + 6, 5, trim, x, cy, BACK))
    for (const x of [-WIN.x / 3, WIN.x / 3]) this.group.add(box(1.6, H, 2.5, trim, x, cy, BACK))
    this.group.add(box(W + 6, 3, 5, trim, 0, WIN.y1 + 1, BACK), box(W, 1.6, 2.5, trim, 0, WIN.y0 + H * 0.66, BACK), box(W + 14, 2.4, 15, trim, 0, WIN.y0 - 1.2, BACK + 5))
    // Curtains: pleats from a rippled sheet.
    for (const side of [-1, 1]) {
      const g = new THREE.PlaneGeometry(19, H + 16, 60, 1), p = g.getAttribute('position')
      for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getX(i) * 2.1) * 1.1)
      g.computeVertexNormals()
      const c = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: 0x9c4a3c, side: THREE.DoubleSide }))
      c.position.set(side * (WIN.x + 7), cy - 1, BACK + 6)
      this.group.add(c); this.curtains.push(c)
    }
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, W + 42, 12), mat(0x5b4633)); rod.rotation.z = Math.PI / 2; rod.position.set(0, WIN.y1 + 7.5, BACK + 6)
    this.group.add(rod)
  }

  /** The city, painted twice, by day and by night, and blended as the light changes. */
  private outside() {
    const W = 2048, H = 1024, ground = H * 0.86
    const city = (g: CanvasRenderingContext2D, night: boolean) => {
      const r = dice(7)
      for (const layer of [0, 1, 2]) {
        const shade = night ? ['#39406e', '#272c52', '#161a36'][layer] : ['#b9ced3', '#94b0b9', '#6d8d99'][layer]
        for (let x = -20; x < W; ) {
          const w = 34 + r() * 74, h = (60 + r() * 190) * (1.45 - layer * 0.28) * (1 - Math.abs(x / W - 0.55) * 0.55), roof = r(), y = ground - h
          g.fillStyle = shade; g.fillRect(x, y, w, h + 200)
          if (roof > 0.82) { g.beginPath(); g.moveTo(x, y); g.lineTo(x + w / 2, y - w * 0.6); g.lineTo(x + w, y); g.fill() } else if (roof > 0.66) g.fillRect(x + w / 2 - 1.5, y - 34, 3, 34)
          for (let wy = y + 9; wy < ground - 5; wy += 13) for (let wx = x + 6; wx < x + w - 8; wx += 11) {
            const on = r(), warm = r()
            if (night ? on < 0.42 - layer * 0.02 : on < 0.5) {
              g.fillStyle = night ? (warm < 0.72 ? '#ffd27a' : warm < 0.9 ? '#ff9e5e' : '#a9d4ff') : '#dbe9ea'
              g.globalAlpha = night ? 0.45 + warm * 0.5 : 0.28
              g.fillRect(wx, wy, 5, 7)
            }
          }
          g.globalAlpha = 1
          x += w + r() * 8
        }
      }
    }
    const sky = (g: CanvasRenderingContext2D, stops: [number, string][]) => { const s = g.createLinearGradient(0, 0, 0, ground); for (const [o, c] of stops) s.addColorStop(o, c); g.fillStyle = s; g.fillRect(0, 0, W, H) }
    const day = canvasTexture(W, H, (g) => {
      sky(g, [[0, '#79b4d6'], [0.55, '#b5d9e4'], [1, '#f1ecd8']])
      const r = dice(21)
      for (let i = 0; i < 9; i++) {
        const cx = r() * W, cy = 90 + r() * 330, s = 30 + r() * 46
        for (let k = 0; k < 15; k++) {
          const x = cx + (r() - 0.5) * s * 6, y = cy + (r() - 0.6) * s * 0.9, q = s * (0.5 + r() * 0.7), c = g.createRadialGradient(x, y, 0, x, y, q)
          c.addColorStop(0, 'rgba(255,255,255,.55)'); c.addColorStop(1, 'rgba(255,255,255,0)')
          g.fillStyle = c; g.fillRect(x - q, y - q, q * 2, q * 2)
        }
      }
      city(g, false)
    })
    const night = canvasTexture(W, H, (g) => {
      sky(g, [[0, '#0b0e26'], [0.45, '#232555'], [0.75, '#6b3f74'], [0.92, '#d8705c'], [1, '#ffb066']])
      const r = dice(33)
      for (let i = 0; i < 260; i++) { g.fillStyle = '#fff'; g.globalAlpha = r() * 0.8; const s = 0.8 + r() * 1.6; g.fillRect(r() * W, r() * H * 0.5, s, s) }
      g.globalAlpha = 1
      const mx = 1120, my = 300, glow = g.createRadialGradient(mx, my, 20, mx, my, 210)
      glow.addColorStop(0, 'rgba(255,240,205,.55)'); glow.addColorStop(1, 'rgba(255,240,205,0)')
      g.fillStyle = glow; g.fillRect(mx - 210, my - 210, 420, 420)
      g.fillStyle = '#fff3d4'; g.beginPath(); g.arc(mx, my, 46, 0, 7); g.fill()
      g.fillStyle = 'rgba(200,180,150,.35)'; for (const [x, y, s] of [[-14, -10, 11], [13, 8, 15], [-6, 20, 7], [18, -18, 6]]) { g.beginPath(); g.arc(mx + x, my + y, s, 0, 7); g.fill() }
      city(g, true)
    })
    const m = new THREE.ShaderMaterial({
      uniforms: { day: { value: day }, dark: { value: night }, night: { value: 0 }, t: { value: 0 }, rain: { value: 0 }, snow: { value: 0 }, flash: { value: 0 } },
      vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
      fragmentShader: `uniform sampler2D day, dark; uniform float night, t, rain, snow, flash; varying vec2 u;
        float h1(float n){ return fract(sin(n * 127.1) * 43758.5453); }
        void main(){ vec3 a = texture2D(day, u).rgb, b = texture2D(dark, u).rgb;
          // Now and then a shooting star.
          float n = floor(t / 9.), f = fract(t / 9.) * 9.; vec2 from = vec2(fract(sin(n * 12.9) * 43758.5) * .6 + .1, .8 + fract(sin(n * 7.3) * 9631.) * .15);
          vec2 d = u - from - vec2(.34, -.13) * f; float along = dot(d, normalize(vec2(-.34, .13))); float off = abs(dot(d, normalize(vec2(.13, .34))));
          b += vec3(1., .95, .85) * smoothstep(.0022, 0., off) * smoothstep(0., .004, along) * smoothstep(.11, 0., along) * step(f, .9);
          vec3 c = mix(a, b, night);
          float wet = max(rain, snow);
          c = mix(c, mix(vec3(.62, .68, .72), vec3(.1, .11, .2), night) * (.55 + .45 * dot(c, vec3(.4))), wet * (u.y * .55 + .2)); // low cloud
          if (rain > .01) for (int i = 0; i < 3; i++) { float k = float(i), w = 90. + k * 50.; vec2 p = vec2(u.x * w + u.y * 7., u.y * (5. + k * 2.) + t * (5.5 + k * 1.6)); float n = h1(floor(p.x) + k * 31.); p.y += n * 17.; c += vec3(.6, .7, .8) * smoothstep(.42, .5, fract(p.x)) * smoothstep(.58, .5, fract(p.x)) * smoothstep(.0, .3, fract(p.y)) * smoothstep(.55, .3, fract(p.y)) * step(.45, n) * rain * .3; }
          if (snow > .01) for (int i = 0; i < 4; i++) { float k = float(i), g = 16. + k * 11.; vec2 p = vec2(u.x * g * 2. + sin(t * .5 + k * 2. + u.y * 6.) * .5, u.y * g + t * (1.1 + k * .25)), id = floor(p); float n = h1(id.x * 3.1 + id.y * 17.7 + k * 7.); vec2 f = fract(p) - .5 - (vec2(n, h1(n * 91.)) - .5) * .6; c += vec3(.95) * smoothstep(.16, .04, length(f)) * step(.5, n) * snow * .8; }
          c += vec3(.75, .78, 1.) * flash * (.35 + u.y * .5);
          gl_FragColor = vec4(c, 1.);
          #include <colorspace_fragment>
        }`,
    })
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(300, 150), m)
    plane.position.set(0, 50, BACK - 60)
    this.group.add(plane)
    return m
  }

  private shelves() {
    const wood = mat(0x7a4f2c), g = new THREE.Group(), W = 120, H = 96, rows = 5
    g.add(box(W, H, 1, mat(0x5b3a20), 0, H / 2, -7))
    for (const x of [-W / 2, 0, W / 2]) g.add(box(2, H, 15, wood, x, H / 2, 0))
    for (let i = 0; i <= rows; i++) g.add(box(W, 2, 15, wood, 0, (i * H) / rows, 0))
    const r = dice(5), spots: { x: number; y: number; w: number; h: number; d: number; lean: number; c: number }[] = []
    const tints = [0xa5452f, 0x2f4a86, 0x2f6b4f, 0xd69a2a, 0xe7dcc0, 0x6b3f5e, 0x37808a, 0xc76b4a, 0x394047]
    for (let row = 0; row < rows; row++) for (const half of [-1, 1]) {
      let x = half < 0 ? -W / 2 + 2 : 2
      const end = x + W / 2 - (r() < 0.5 ? 18 : 6)
      while (x < end) {
        const w = 1.6 + r() * 2.9, h = 10 + r() * 6
        spots.push({ x: x + w / 2, y: (row * H) / rows + 1 + h / 2, w, h, d: 9 + r() * 3, lean: r() < 0.06 ? 0.14 : 0, c: tints[Math.floor(r() * tints.length)] })
        x += w + 0.12 + (r() < 0.05 ? 3 : 0)
      }
    }
    const books = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial(), spots.length), o = new THREE.Object3D()
    spots.forEach((s, i) => { o.position.set(s.x, s.y, 0.5); o.rotation.z = s.lean; o.scale.set(s.w, s.h, s.d); o.updateMatrix(); books.setMatrixAt(i, o.matrix); books.setColorAt(i, new THREE.Color(s.c)) })
    g.add(books)
    // A globe, because every room like this has one.
    const globe = new THREE.Mesh(new THREE.SphereGeometry(8, 40, 28), new THREE.MeshPhongMaterial({ shininess: 40, map: canvasTexture(512, 256, (q) => {
      q.fillStyle = '#2f6f9c'; q.fillRect(0, 0, 512, 256); q.fillStyle = '#8fb06a'
      const k = dice(91); for (let c = 0; c < 7; c++) { const cx = k() * 512, cy = 60 + k() * 130; for (let i = 0; i < 26; i++) { q.beginPath(); q.arc(cx + (k() - 0.5) * 90, cy + (k() - 0.5) * 66, 5 + k() * 15, 0, 7); q.fill() } }
    }) }))
    globe.position.set(-34, H + 12, 0); globe.rotation.z = 0.4
    g.add(globe, box(9, 2, 9, wood, -34, H + 2, 0), box(1, 4, 1, wood, -34, H + 4, 0))
    g.position.set(SIDE - 9, -34, -8); g.rotation.y = -Math.PI / 2
    this.group.add(g)
  }

  private frame(w: number, h: number, t: THREE.Texture, color: number) {
    const g = new THREE.Group()
    g.add(box(w + 4, h + 4, 1.6, mat(color), 0, 0, 0))
    const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshLambertMaterial({ map: t })); p.position.z = 0.9
    g.add(p)
    return g
  }

  /** Owl's masterpiece, framed, with two friends. */
  private picture() {
    const INK: Record<string, string> = { Black: '#26302e', Red: '#d8432f', Blue: '#2f55a4', Green: '#25805f' }
    const art = this.frame(46, 26.6, canvasTexture(960, 556, (g) => {
      g.fillStyle = '#fbf8ee'; g.fillRect(0, 0, 960, 556); g.lineWidth = 5; g.lineCap = g.lineJoin = 'round'
      for (const s of owl) { g.strokeStyle = INK[s.color]; g.beginPath(); for (let i = 0; i < s.points.length; i += 2) g.lineTo(s.points[i], s.points[i + 1]); g.stroke() }
    }), 0x3a2b1f)
    art.position.set(-SIDE + 1, 36, -34); art.rotation.y = Math.PI / 2
    const poster = this.frame(28, 40, canvasTexture(560, 800, (g) => {
      g.fillStyle = '#1f6a59'; g.fillRect(0, 0, 560, 800); g.strokeStyle = '#b9dccb'; g.globalAlpha = 0.35; g.lineWidth = 2
      for (let i = 0; i <= 560; i += 56) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 800); g.stroke() } for (let i = 16; i <= 800; i += 56) { g.beginPath(); g.moveTo(0, i); g.lineTo(560, i); g.stroke() }
      g.globalAlpha = 1; g.fillStyle = '#d8432f'; g.beginPath(); g.moveTo(190, 210); g.lineTo(370, 210); g.lineTo(340, 300); g.lineTo(350, 430); g.lineTo(420, 500); g.lineTo(140, 500); g.lineTo(210, 430); g.lineTo(220, 300); g.fill()
      g.fillStyle = '#dfe7e4'; g.beginPath(); g.moveTo(270, 500); g.lineTo(290, 500); g.lineTo(280, 650); g.fill()
      g.fillStyle = '#f2efe2'; g.textAlign = 'center'; g.font = '600 74px "Barlow Semi Condensed", sans-serif'; g.fillText('Think big.', 280, 740)
    }), 0xe8e0cc)
    poster.position.set(-SIDE + 1, 34, 12); poster.rotation.y = Math.PI / 2
    this.group.add(art, poster)
    for (const [k, g] of [['art', art], ['poster', poster]] as const) { const mesh = g.children[1] as THREE.Mesh; this.hung[k] = { mesh, own: (mesh.material as THREE.MeshLambertMaterial).map!, src: null } }
  }

  private pinboard() {
    const r = dice(13)
    const b = this.frame(96, 52, canvasTexture(1536, 832, (g) => {
      g.fillStyle = '#b98752'; g.fillRect(0, 0, 1536, 832)
      for (let i = 0; i < 9000; i++) { g.fillStyle = r() < 0.5 ? '#8f6236' : '#d6a873'; g.globalAlpha = 0.25; g.fillRect(r() * 1536, r() * 832, 3, 3) }
      g.globalAlpha = 1; g.textAlign = 'center'
      const words = ['water the plant', 'feed the cat', 'call Mum', 'try the owl', 'ship it', 'nice work', 'hello', 'tea?', 'be curious', 'tidy desk', '42', 'dentist']
      words.forEach((w, i) => {
        g.save(); g.translate(170 + (i % 6) * 240 + (r() - 0.5) * 60, 220 + Math.floor(i / 6) * 380 + (r() - 0.5) * 70); g.rotate((r() - 0.5) * 0.25)
        g.shadowColor = 'rgba(0,0,0,.35)'; g.shadowBlur = 16; g.shadowOffsetY = 8
        g.fillStyle = ['#f9dc6b', '#f6b3ab', '#aed3ec', '#b9dfb4', '#ffffff'][i % 5]; g.fillRect(-95, -95, 190, 190); g.shadowColor = 'transparent'
        g.fillStyle = '#26302e'; g.font = '600 34px "Barlow Semi Condensed", sans-serif'; g.fillText(w, 0, 14)
        g.fillStyle = ['#d8432f', '#2f55a4', '#25805f'][i % 3]; g.beginPath(); g.arc(0, -78, 11, 0, 7); g.fill(); g.restore()
      })
    }), 0x6b4a2c)
    b.position.set(0, 34, FRONT - 1); b.rotation.y = Math.PI
    this.group.add(b)
  }

  /** Shows the real time. */
  private wallClock() {
    const R = 10.5, g = new THREE.Group()
    const rim = new THREE.Mesh(new THREE.TorusGeometry(R, 0.9, 14, 56), mat(0xc2371f))
    const face = new THREE.Mesh(new THREE.CircleGeometry(R, 56), new THREE.MeshLambertMaterial({ map: canvasTexture(512, 512, (q) => {
      q.fillStyle = '#fbf8ee'; q.fillRect(0, 0, 512, 512); q.translate(256, 256); q.fillStyle = '#26302e'; q.textAlign = 'center'; q.textBaseline = 'middle'; q.font = '600 54px "Barlow Semi Condensed", sans-serif'
      for (let i = 1; i <= 60; i++) { q.save(); q.rotate((i / 60) * Math.PI * 2); q.fillRect(-(i % 5 ? 1.5 : 4), -244, i % 5 ? 3 : 8, i % 5 ? 10 : 22); q.restore() }
      for (let i = 1; i <= 12; i++) q.fillText(String(i), Math.sin((i / 6) * Math.PI) * 188, -Math.cos((i / 6) * Math.PI) * 188 + 4)
    }) }))
    g.add(rim, face)
    for (const [w, l, c, z] of [[0.75, R * 0.52, 0x26302e, 0.3], [0.5, R * 0.78, 0x26302e, 0.45], [0.2, R * 0.84, 0xc2371f, 0.6]]) {
      const pivot = new THREE.Group(); pivot.position.z = z
      pivot.add(box(w, l, 0.1, mat(c), 0, l / 2 - 0.8, 0)); g.add(pivot); this.hands.push(pivot)
    }
    g.position.set(81, 46, BACK + 1)
    this.group.add(g)
  }
  private tellTime() {
    this.clock = 0
    const d = new Date(), s = d.getSeconds(), m = d.getMinutes() + s / 60, h = (d.getHours() % 12) + m / 60
    ;[h / 12, m / 60, s / 60].forEach((f, i) => { this.hands[i].rotation.z = -f * Math.PI * 2 })
  }

  pet() { this.petted = 0 }

  private sillCat() {
    const g = this.catBody, fur = new THREE.MeshPhongMaterial({ color: 0x2b2a33, shininess: 18 }), pink = mat(0xd98f8f)
    const ball = (m: THREE.Material, x: number, y: number, z: number, sx: number, sy: number, sz: number, to: THREE.Object3D = g) => { const o = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 22), m); o.position.set(x, y, z); o.scale.set(sx, sy, sz); to.add(o); return o }
    ball(fur, 0, 5.2, -0.6, 4.5, 5.4, 4.7); ball(fur, 0, 8.4, 0.3, 3.7, 5.6, 3.6); ball(fur, 0, 11.3, 0.8, 2.6, 3.2, 2.5)
    for (const s of [-1, 1]) { ball(fur, s * 1.5, 3, 3, 1.05, 3.6, 1.1); ball(fur, s * 1.5, 0.6, 3.9, 1.25, 0.8, 1.7); ball(fur, s * 3.2, 1.6, 0.8, 2, 2, 3.2) }
    const head = this.cat.head
    head.position.set(0, 14, 1.2)
    ball(fur, 0, 0, 0, 3.3, 2.9, 2.9, head); ball(fur, 0, -0.9, 2.3, 1.5, 1, 1, head); ball(pink, 0, -0.45, 3.25, 0.35, 0.24, 0.2, head)
    for (const s of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.ConeGeometry(1.25, 2.7, 4), fur); ear.position.set(s * 1.95, 2.9, 0); ear.rotation.set(0, Math.PI / 4, -s * 0.22); head.add(ear)
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.58, 20, 14), new THREE.MeshBasicMaterial({ color: 0xd8f07a })); eye.position.set(s * 1.25, 0.45, 2.45); head.add(eye); this.cat.eyes.push(eye)
      ball(new THREE.MeshBasicMaterial({ color: 0x0b0b10 }), s * 1.27, 0.45, 2.95, 0.15, 0.44, 0.1, head)
    }
    g.add(head)
    let at: THREE.Object3D = new THREE.Group(); at.position.set(3.4, 1, -2.4); at.rotation.z = -1.5; g.add(at)
    for (let i = 0; i < 9; i++) { const seg = new THREE.Group(); seg.position.y = i ? 1.3 : 0; ball(fur, 0, 0.65, 0, 0.82 - i * 0.02, 1.5, 0.82 - i * 0.02, seg); at.add(seg); this.cat.tail.push(seg); at = seg }
    const heart = canvasTexture(64, 64, (q) => { q.fillStyle = '#ff5f7e'; q.beginPath(); q.moveTo(32, 56); q.bezierCurveTo(4, 36, 4, 12, 19, 10); q.bezierCurveTo(27, 9, 32, 16, 32, 20); q.bezierCurveTo(32, 16, 37, 9, 45, 10); q.bezierCurveTo(60, 12, 60, 36, 32, 56); q.fill() })
    for (let i = 0; i < 6; i++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: heart, transparent: true, depthWrite: false })); s.visible = false; s.raycast = () => {}; g.add(s); this.hearts.push(s) }
    g.traverse((o) => { o.userData.cat = true })
    g.position.set(31, WIN.y0, BACK + 7); g.rotation.y = -0.25; g.scale.setScalar(1.1)
    this.group.add(g)
  }

  private stringLights() {
    const n = 40, pos = new Float32Array(n * 3), colors = new Float32Array(n * 3), c = new THREE.Color(), wire: THREE.Vector3[] = []
    const soft = canvasTexture(64, 64, (g) => { const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, '#fff'); r.addColorStop(0.22, 'rgba(255,255,255,.95)'); r.addColorStop(0.35, 'rgba(255,255,255,.35)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64) })
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1), swag = (u * 4) % 1, x = (u - 0.5) * (WIN.x * 2 + 26), y = WIN.y1 + 4 - Math.sin(swag * Math.PI) * 9
      pos.set([x, y - 0.8, BACK + 9], i * 3); wire.push(new THREE.Vector3(x, y, BACK + 9))
      c.set([0xffc46b, 0xff7d5e, 0xffe7a8, 0x8fd0ff, 0xff9ecf][i % 5]); colors.set([c.r, c.g, c.b], i * 3)
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(colors.slice(), 3))
    const points = new THREE.Points(g, new THREE.PointsMaterial({ size: 5.5, map: soft, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false }))
    this.group.add(points, new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(wire), 160, 0.12, 5), mat(0x26302e)))
    for (let i = 0; i < 4; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: soft, color: 0xffa95e, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }))
      s.position.set((i - 1.5) * 32, WIN.y1, BACK + 10); s.scale.set(70, 46, 1); this.halo.push(s); this.group.add(s)
    }
    return { points, colors }
  }
}
