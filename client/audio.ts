import type * as THREE from 'three'
import type { Presence } from './net.ts'
import { calm } from './dom.ts'

const RTC: RTCConfiguration = { iceServers: [{ urls: import.meta.env.VITE_STUN ?? 'stun:stun.l.google.com:19302' }] }

/** All sound has a place in the room, and gets louder as you approach it. */
export class Sound {
  ctx = new AudioContext()
  private out = this.ctx.createGain()
  private noise: AudioBuffer
  private hums = new Map<string, { panner: PannerNode; gain: GainNode; osc: OscillatorNode[] }>()
  muted = false

  constructor() {
    this.out.connect(this.ctx.destination)
    this.noise = this.ctx.createBuffer(1, this.ctx.sampleRate * 0.05, this.ctx.sampleRate)
    const d = this.noise.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (d.length * 0.12))
  }
  mute(m: boolean) { this.muted = m; this.out.gain.setTargetAtTime(m ? 0 : 1, this.ctx.currentTime, 0.02) }

  panner(x: number, y: number, z: number, near = 1.2) {
    const p = new PannerNode(this.ctx, { panningModel: 'HRTF', distanceModel: 'inverse', refDistance: near, rolloffFactor: 1.6, positionX: x, positionY: y, positionZ: z })
    p.connect(this.out)
    return p
  }
  listen(cam: THREE.PerspectiveCamera) {
    const l = this.ctx.listener, e = cam.matrixWorld.elements
    if (!l.positionX) { // Firefox
      l.setPosition(e[12], e[13], e[14]); l.setOrientation(-e[8], -e[9], -e[10], e[4], e[5], e[6])
      return
    }
    l.positionX.value = e[12]; l.positionY.value = e[13]; l.positionZ.value = e[14]
    l.forwardX.value = -e[8]; l.forwardY.value = -e[9]; l.forwardZ.value = -e[10]
    l.upX.value = e[4]; l.upY.value = e[5]; l.upZ.value = e[6]
  }
  /** A key press somewhere in the room. */
  tap(x: number, y: number, z: number) {
    if (this.muted || this.ctx.state !== 'running') return
    const s = new AudioBufferSourceNode(this.ctx, { buffer: this.noise, playbackRate: 0.7 + Math.random() * 0.5 })
    const g = new GainNode(this.ctx, { gain: 0.16 }), p = this.panner(x, y, z)
    s.connect(g).connect(p)
    s.onended = () => p.disconnect()
    s.start()
  }
  /** Paper sliding into the clip. */
  snap(x: number, y: number, z: number) {
    const o = new OscillatorNode(this.ctx, { type: 'triangle', frequency: 900 }), g = new GainNode(this.ctx, { gain: 0.22 }), p = this.panner(x, y, z)
    const t = this.ctx.currentTime
    o.frequency.exponentialRampToValueAtTime(180, t + 0.07)
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.14)
    o.connect(g).connect(p)
    o.onended = () => p.disconnect()
    o.start(); o.stop(t + 0.15)
  }
  private tone(x: number, y: number, z: number, type: OscillatorType, from: number, to: number, time: number, loud: number, after = 0) {
    if (this.muted || this.ctx.state !== 'running') return
    const t = this.ctx.currentTime + after
    const o = new OscillatorNode(this.ctx, { type, frequency: from }), g = new GainNode(this.ctx, { gain: 0 }), p = this.panner(x, y, z, 1.6)
    o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + time)
    g.gain.setValueAtTime(loud, t); g.gain.exponentialRampToValueAtTime(0.001, t + time)
    o.connect(g).connect(p)
    o.onended = () => p.disconnect()
    o.start(t); o.stop(t + time + 0.02)
  }
  knock(x: number, y: number, z: number, pitch: number) { this.tone(x, y, z, 'sine', pitch, pitch * 0.7, 0.09, 0.3) }
  squeak(x: number, y: number, z: number) { this.tone(x, y, z, 'square', 620, 1150, 0.11, 0.07); this.tone(x, y, z, 'square', 1100, 560, 0.15, 0.06, 0.13) }
  /** A wooden bar, struck. */
  chime(x: number, y: number, z: number, f: number) { this.tone(x, y, z, 'sine', f, f * 0.998, 0.7, 0.32); this.tone(x, y, z, 'sine', f * 3.9, f * 3.88, 0.16, 0.09) }
  piano(x: number, y: number, z: number, n: number) { const f = 440 * 2 ** ((n - 69) / 12); this.tone(x, y, z, 'triangle', f, f, 1.5, 0.3); this.tone(x, y, z, 'sine', f * 2, f * 2, 0.8, 0.1); this.tone(x, y, z, 'sine', f * 5.02, f * 5, 0.09, 0.05) }
  private burst(x: number, y: number, z: number, cut: number, time: number, loud: number, near = 2) {
    if (this.muted || this.ctx.state !== 'running') return
    const t = this.ctx.currentTime, s = new AudioBufferSourceNode(this.ctx, { buffer: this.hiss() }), f = new BiquadFilterNode(this.ctx, { type: 'lowpass', frequency: cut }), g = new GainNode(this.ctx, { gain: loud }), p = this.panner(x, y, z, near)
    f.frequency.exponentialRampToValueAtTime(cut * 0.15, t + time); g.gain.exponentialRampToValueAtTime(0.001, t + time)
    s.connect(f).connect(g).connect(p)
    s.onended = () => p.disconnect()
    s.start(); s.stop(t + time)
  }
  boom(x: number, y: number, z: number) { this.burst(x, y, z, 1400, 0.9, 0.9, 7); this.tone(x, y, z, 'sine', 120, 38, 0.5, 0.5) }
  drum(x: number, y: number, z: number) { for (const d of [0, 0.16]) { this.tone(x, y, z, 'sine', 190, 62, 0.32, 0.75, d) } this.burst(x, y, z, 2600, 0.09, 0.25) }
  beeps(x: number, y: number, z: number) { [880, 1320, 990, 1760].forEach((f, i) => this.tone(x, y, z, 'square', f, f, 0.08, 0.05, i * 0.11)) }
  warble(x: number, y: number, z: number) { for (let i = 0; i < 14; i++) this.tone(x, y, z, 'sine', i % 2 ? 620 + i * 22 : 420 + i * 22, i % 2 ? 420 + i * 22 : 620 + i * 22, 0.2, 0.09, i * 0.2) }
  /** Pop goes the weasel, more or less. */
  jingle(x: number, y: number, z: number) { [523, 523, 587, 587, 659, 784, 659, 523].forEach((f, i) => this.tone(x, y, z, 'triangle', f, f, 0.15, 0.16, i * 0.155)); this.tone(x, y, z, 'sawtooth', 180, 900, 0.22, 0.16, 1.3) }
  whistle(x: number, y: number, z: number) { for (const [d, l] of [[0, 0.22], [0.32, 0.6]]) for (const f of [622, 740, 932]) this.tone(x, y, z, 'triangle', f, f * 0.985, l, 0.09, d) }
  strike(x: number, y: number, z: number) { this.burst(x, y, z, 320, 0.95, 0.5); setTimeout(() => { for (let i = 0; i < 9; i++) this.tone(x, y, z, 'triangle', 700 + Math.random() * 900, 380, 0.09, 0.2, Math.random() * 0.3) }, 820) }
  clacks(x: number, y: number, z: number) { for (let i = 0; i < 12; i++) this.tone(x, y, z, 'sine', 2900, 2500, 0.05, 0.3 * 0.86 ** i, 0.69 + i * 0.683) }
  clicks(x: number, y: number, z: number) { for (let i = 0; i < 14; i++) this.tone(x, y, z, 'square', 420, 210, 0.035, 0.07, 0.2 + i / 2.6) }
  growl(x: number, y: number, z: number) { for (const f of [92, 138, 71]) this.tone(x, y, z, 'sawtooth', f * 1.5, f * 0.7, 1.3, 0.2); this.burst(x, y, z, 900, 1.2, 0.3) }
  private patter: GainNode | null = null
  /** Rain on the window, as loud as the rain is heavy. */
  rain(level: number, x: number, y: number, z: number) {
    if (!this.patter) {
      if (level < 0.02) return
      const s = new AudioBufferSourceNode(this.ctx, { buffer: this.hiss(), loop: true }), f = new BiquadFilterNode(this.ctx, { type: 'bandpass', frequency: 1500, Q: 0.4 })
      this.patter = new GainNode(this.ctx, { gain: 0 })
      s.connect(f).connect(this.patter).connect(this.panner(x, y, z, 30)); s.start()
    }
    this.patter.gain.setTargetAtTime(level * 0.28, this.ctx.currentTime, 0.3)
  }
  thunder(x: number, y: number, z: number) { const go = () => { this.burst(x, y, z, 240, 3.2, 1, 40); this.burst(x, y, z, 110, 4, 1, 40) }; setTimeout(go, 700) }
  meow(x: number, y: number, z: number) { if (!this.muted) { this.tone(x, y, z, 'sawtooth', 520, 880, 0.18, 0.5); this.tone(x, y, z, 'sawtooth', 860, 430, 0.42, 0.45, 0.16); for (let i = 0; i < 26; i++) this.tone(x, y, z, 'sine', 58, 44, 0.07, 0.9, 0.9 + i * 0.09) } }
  shutter(x: number, y: number, z: number) { this.burst(x, y, z, 5200, 0.05, 0.5); this.tone(x, y, z, 'square', 1500, 700, 0.03, 0.12, 0.07) }
  ratchet(x: number, y: number, z: number) { for (let i = 0; i < 9; i++) this.tone(x, y, z, 'square', 300 + i * 22, 240, 0.03, 0.05, i * 0.07) }
  roar(x: number, y: number, z: number) {
    if (this.muted || this.ctx.state !== 'running') return
    const t = this.ctx.currentTime, s = new AudioBufferSourceNode(this.ctx, { buffer: this.hiss(), loop: true }), f = new BiquadFilterNode(this.ctx, { type: 'lowpass', frequency: 260 }), g = new GainNode(this.ctx, { gain: 0 }), p = this.panner(x, y, z, 3)
    f.frequency.linearRampToValueAtTime(900, t + 1.2); f.frequency.linearRampToValueAtTime(240, t + 3.2)
    g.gain.linearRampToValueAtTime(0.5, t + 0.5); g.gain.linearRampToValueAtTime(0.4, t + 1.6); g.gain.linearRampToValueAtTime(0.0001, t + 3.4)
    s.connect(f).connect(g).connect(p)
    s.onended = () => p.disconnect()
    s.start(); s.stop(t + 3.5)
  }
  private hissing: AudioBuffer | null = null
  hiss() {
    if (this.hissing) return this.hissing
    const b = (this.hissing = this.ctx.createBuffer(1, this.ctx.sampleRate, this.ctx.sampleRate)), d = b.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
    return b
  }
  /** A small bell, three times. */
  bell(x: number, y: number, z: number) { for (let i = 0; i < 3; i++) for (const f of [1046, 1568, 2637]) this.tone(x, y, z, 'sine', f, f * 0.997, 0.9, 0.13, i * 0.42) }

  /** A working agent murmurs to itself, so you can hear which one is busy. */
  hum(id: string, on: boolean, x: number, z: number) {
    let h = this.hums.get(id)
    if (on && !h) {
      const panner = this.panner(x, 0.5, z), gain = new GainNode(this.ctx, { gain: 0 })
      const osc = [196, 294.5].map((frequency) => { const o = new OscillatorNode(this.ctx, { frequency, type: 'sine' }); o.connect(gain); o.start(); return o })
      gain.connect(panner)
      gain.gain.setTargetAtTime(0.035, this.ctx.currentTime, 0.3)
      this.hums.set(id, (h = { panner, gain, osc }))
    } else if (!on && h) {
      this.hums.delete(id)
      h.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.2)
      const gone = h
      setTimeout(() => { gone.osc.forEach((o) => o.stop()); gone.panner.disconnect() }, 1200)
    }
    if (h) { h.panner.positionX.value = x; h.panner.positionZ.value = z }
  }
}

interface Link { pc: RTCPeerConnection; polite: boolean; making: boolean; ignore: boolean; sender?: RTCRtpSender; panner?: PannerNode; meter?: AnalyserNode; el?: HTMLAudioElement }

/** Voice goes directly between browsers; the server only introduces them. */
export class Voice {
  private links = new Map<number, Link>()
  private mic: MediaStream | null = null
  private buf = new Float32Array(256)
  constructor(private sound: Sound, private net: Presence) {}
  get on() { return !!this.mic }

  async toggle(): Promise<void> {
    if (this.mic) {
      this.mic.getTracks().forEach((t) => t.stop())
      this.mic = null
      for (const l of this.links.values()) if (l.sender) { l.pc.removeTrack(l.sender); l.sender = undefined }
      return
    }
    this.mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
    for (const id of this.net.peers.keys()) this.offerMic(id)
  }
  /** Call when someone arrives, so they hear a microphone that is already on. */
  greet(id: number) { if (this.mic) this.offerMic(id) }
  private offerMic(id: number) {
    const l = this.link(id)
    if (!l.sender) l.sender = l.pc.addTrack(this.mic!.getAudioTracks()[0], this.mic!)
  }

  private link(id: number): Link {
    const have = this.links.get(id)
    if (have) return have
    const pc = new RTCPeerConnection(RTC)
    const l: Link = { pc, polite: this.net.id > id, making: false, ignore: false }
    this.links.set(id, l)
    const tell = (data: unknown) => this.net.send({ t: 'signal', to: id, data })
    pc.onicecandidate = (e) => { if (e.candidate) tell({ ice: e.candidate }) }
    pc.onnegotiationneeded = async () => {
      try { l.making = true; await pc.setLocalDescription(); tell({ sdp: pc.localDescription }) }
      catch (e) { console.warn('voice', e) } finally { l.making = false }
    }
    pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed') pc.restartIce() }
    pc.ontrack = ({ streams, track }) => {
      const stream = streams[0] ?? new MediaStream([track])
      l.panner?.disconnect()
      // Chrome only feeds remote audio to Web Audio while some element is also playing it.
      l.el = Object.assign(new Audio(), { srcObject: stream, muted: true })
      l.el.play().catch(() => {})
      l.panner = this.sound.panner(0, 1, 0, 1.6)
      l.meter = new AnalyserNode(this.sound.ctx, { fftSize: 256 })
      const src = this.sound.ctx.createMediaStreamSource(stream)
      src.connect(l.meter); src.connect(l.panner)
    }
    return l
  }

  async signal(from: number, data: any) {
    const l = this.link(from)
    try {
      if (data.sdp) {
        const clash = data.sdp.type === 'offer' && (l.making || l.pc.signalingState !== 'stable')
        l.ignore = !l.polite && clash
        if (l.ignore) return
        await l.pc.setRemoteDescription(data.sdp)
        if (data.sdp.type === 'offer') { await l.pc.setLocalDescription(); this.net.send({ t: 'signal', to: from, data: { sdp: l.pc.localDescription } }) }
      } else if (data.ice) await l.pc.addIceCandidate(data.ice).catch((e) => { if (!l.ignore) throw e })
    } catch (e) { console.warn('voice', e) }
  }
  /** Moves someone's voice to where they stand, and returns how loud they are. */
  place(id: number, x: number, z: number): number {
    const l = this.links.get(id)
    if (!l?.panner || !l.meter) return 0
    l.panner.positionX.value = x; l.panner.positionZ.value = z
    if (calm) return 0
    l.meter.getFloatTimeDomainData(this.buf)
    return Math.min(1, Math.sqrt(this.buf.reduce((a, v) => a + v * v, 0) / this.buf.length) * 6)
  }
  drop(id: number) { const l = this.links.get(id); l?.pc.close(); l?.panner?.disconnect(); this.links.delete(id) }
  dropAll() { for (const id of [...this.links.keys()]) this.drop(id) }
}
