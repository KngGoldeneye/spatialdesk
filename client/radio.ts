import { STATIONS } from '../shared/windows.ts'
import type { Sound } from './audio.ts'

/**
 * A radio that writes its own music. What plays is worked out from the clock, so everyone who hears
 * a station hears the same bar, and nothing is streamed or stored.
 */
const hz = (n: number) => 440 * 2 ** ((n - 69) / 12)
/** Repeatable chance: the same step always gives the same answer. */
const chance = (n: number) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x) }
interface Station { bpm: number; chords: number[][]; scale: number[]; swing: number }
const PROGRAM: Station[] = [
  { bpm: 74, swing: 0.17, scale: [60, 62, 64, 67, 69, 72, 74, 76], chords: [[50, 57, 60, 64, 65], [55, 59, 62, 65, 69], [48, 55, 59, 62, 64], [45, 55, 60, 64, 67]] },
  { bpm: 104, swing: 0, scale: [57, 60, 62, 64, 67, 69, 72, 76], chords: [[45, 57, 60, 64], [41, 57, 60, 65], [48, 55, 60, 64], [43, 55, 59, 62]] },
  { bpm: 88, swing: 0, scale: [72, 74, 76, 79, 81, 84, 86, 88], chords: [[60, 64, 67], [57, 60, 64], [65, 69, 72], [67, 71, 74]] },
]
export const beatOf = (station: number, now = Date.now()) => (now / 60_000) * PROGRAM[station % PROGRAM.length].bpm

export class Tuner {
  private out: GainNode
  private speaker: PannerNode
  private timer = 0
  private step = -1
  constructor(private sound: Sound, readonly station: number, x: number, y: number, z: number) {
    this.speaker = sound.panner(x, y, z, 2.6)
    this.out = new GainNode(sound.ctx, { gain: 0 })
    const warm = new BiquadFilterNode(sound.ctx, { type: 'lowpass', frequency: station === 0 ? 2600 : 7000 })
    this.out.connect(warm).connect(this.speaker)
    this.out.gain.setTargetAtTime(0.5, sound.ctx.currentTime, 0.4)
    this.timer = window.setInterval(() => this.plan(), 60)
  }
  move(x: number, y: number, z: number) { this.speaker.positionX.value = x; this.speaker.positionY.value = y; this.speaker.positionZ.value = z }
  stop() {
    clearInterval(this.timer)
    this.out.gain.setTargetAtTime(0, this.sound.ctx.currentTime, 0.1)
    setTimeout(() => this.speaker.disconnect(), 900)
  }

  /** Writes a little ahead of the clock. A tab that was asleep simply joins in again. */
  private plan() {
    const { ctx } = this.sound, p = PROGRAM[this.station]
    if (ctx.state !== 'running') return
    const len = 60_000 / p.bpm / 4, now = Date.now(), last = Math.floor((now + 220) / len)
    if (this.step < last - 8) this.step = Math.floor(now / len)
    while (this.step < last) {
      this.step++
      const late = this.step % 2 ? p.swing * len : 0
      this.play(this.step, Math.max(ctx.currentTime, ctx.currentTime + (this.step * len + late - now) / 1000), len / 1000)
    }
  }
  private note(n: number, at: number, time: number, loud: number, type: OscillatorType, attack = 0.005, cut = 0) {
    const { ctx } = this.sound, o = new OscillatorNode(ctx, { type, frequency: hz(n), detune: (chance(n + at) - 0.5) * 9 }), g = new GainNode(ctx, { gain: 0 })
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(loud, at + attack); g.gain.exponentialRampToValueAtTime(0.0006, at + time)
    if (cut) { const f = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: cut, Q: 4 }); f.frequency.setValueAtTime(cut, at); f.frequency.exponentialRampToValueAtTime(Math.max(80, cut * 0.25), at + time); o.connect(f).connect(g) } else o.connect(g)
    g.connect(this.out); o.start(at); o.stop(at + time + 0.02)
    o.onended = () => g.disconnect()
  }
  private hit(kind: 'kick' | 'snare' | 'hat', at: number, loud: number) {
    const { ctx } = this.sound, g = new GainNode(ctx, { gain: loud })
    if (kind === 'kick') {
      const o = new OscillatorNode(ctx, { frequency: 130 })
      o.frequency.setValueAtTime(130, at); o.frequency.exponentialRampToValueAtTime(42, at + 0.13); g.gain.setValueAtTime(loud, at); g.gain.exponentialRampToValueAtTime(0.001, at + 0.3)
      o.connect(g).connect(this.out); o.start(at); o.stop(at + 0.32); o.onended = () => g.disconnect()
      return
    }
    const s = new AudioBufferSourceNode(ctx, { buffer: this.sound.hiss() }), f = new BiquadFilterNode(ctx, { type: kind === 'hat' ? 'highpass' : 'bandpass', frequency: kind === 'hat' ? 7500 : 1900 }), time = kind === 'hat' ? 0.045 : 0.16
    g.gain.setValueAtTime(loud, at); g.gain.exponentialRampToValueAtTime(0.001, at + time)
    s.connect(f).connect(g).connect(this.out); s.start(at, chance(at) * 0.5); s.stop(at + time); s.onended = () => g.disconnect()
  }
  private play(step: number, at: number, len: number) {
    const p = PROGRAM[this.station], i = step % 16, bar = Math.floor(step / 16), chord = p.chords[bar % p.chords.length], luck = chance(step), pick = p.scale[Math.floor(chance(step * 3.7 + Math.floor(bar / 4)) * p.scale.length)]
    if (this.station === 0) {
      if (i === 0) for (const n of chord.slice(1)) this.note(n, at, len * 15, 0.055, 'triangle', 0.06)
      if (i === 0 || i === 10) this.note(chord[0] - 12, at, len * 5, 0.24, 'sine', 0.01)
      if (i === 0 || i === 7 || i === 10) this.hit('kick', at, 0.5)
      if (i === 4 || i === 12) this.hit('snare', at, 0.24)
      if (i % 2 === 0) this.hit('hat', at, 0.05 + luck * 0.05)
      if (i % 2 === 0 && luck > 0.63 && bar % 8 > 1) this.note(pick, at, len * 5, 0.1, 'sine', 0.01)
    } else if (this.station === 1) {
      if (i % 2 === 0) this.note(chord[0] - 12 + (i % 8 === 6 ? 12 : 0), at, len * 1.8, 0.2, 'sawtooth', 0.005, 900)
      if (i === 0) for (const n of chord.slice(1)) { this.note(n, at, len * 16, 0.035, 'sawtooth', 0.15, 1500); this.note(n + 12, at, len * 16, 0.016, 'sawtooth', 0.2, 2200) }
      if (i % 4 === 0) this.hit('kick', at, 0.6)
      if (i === 4 || i === 12) this.hit('snare', at, 0.38)
      if (i % 4 === 2) this.hit('hat', at, 0.14)
      if (bar % 8 > 3) this.note(chord[1 + (step % 3)] + 12 + (step % 6 > 2 ? 12 : 0), at, len * 1.5, 0.05, 'square', 0.004, 3000)
    } else {
      const box = (n: number, loud: number) => { this.note(n, at, 1.5, loud, 'sine', 0.002); this.note(n + 24, at, 0.35, loud * 0.28, 'sine', 0.002) }
      if (i % 4 === 0) box(chord[(i / 4) % 3] + 12, 0.11)
      if (i % 2 === 0 && luck > 0.42) box(pick, 0.14)
    }
  }
}
export const stationName = (i: number) => STATIONS[i % STATIONS.length]
