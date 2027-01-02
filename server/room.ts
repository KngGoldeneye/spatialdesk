import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import * as Y from 'yjs'
import * as awarenessProtocol from 'y-protocols/awareness'
import * as syncProtocol from 'y-protocols/sync'
import * as encoding from 'lib0/encoding'
import * as decoding from 'lib0/decoding'
import type { WebSocket } from 'ws'
import { COLOR_RE, DECOR, MAX_DECOR, MAX_TOYS, onMat, POSE_DOWN, POSE_UP, tidyLook, TOYS, windowY, WINDOW_TYPES, type ClientMsg, type Peer, type ServerMsg, type WindowType } from '../shared/protocol.ts'
import { STARTER } from '../shared/starter.ts'
import { freshParts, isSound } from '../shared/windows.ts'
import { config } from './config.ts'
import { FileMirror } from './files.ts'
import { Terminal } from './terminals.ts'
import { whyFull } from './space.ts'
import * as agents from './agents.ts'

const SYNC = 0, AWARENESS = 1
export type Win = Y.Map<any>

const CLIP_NAMES = ['Owl', 'Gem', 'Regal', 'Banjo', 'Eureka', 'Ideal', 'Niagara', 'Rinklip']

interface Conn { ws: WebSocket; peer: Peer; joined: boolean; lastPose: Buffer | null }

export class Room {
  readonly doc = new Y.Doc()
  readonly windows = this.doc.getMap<Win>('windows')
  readonly toys = this.doc.getMap<Y.Map<any>>('toys')
  readonly decor = this.doc.getMap<Y.Map<any>>('decor')
  readonly files: FileMirror
  private awareness = new awarenessProtocol.Awareness(this.doc)
  private syncers = new Map<WebSocket, Set<number>>()
  private conns = new Map<number, Conn>()
  private terminals = new Map<string, Terminal>()
  private nextId = 1
  private bytes = 0
  private saveTimer?: NodeJS.Timeout
  private spaceTimer?: NodeJS.Timeout
  private idleTimer?: NodeJS.Timeout
  private file: string

  constructor(readonly name: string, private onEmpty: (r: Room) => void) {
    const dir = path.join(config.dataDir, 'rooms', name)
    mkdirSync(dir, { recursive: true })
    this.file = path.join(dir, 'room.bin')
    let saved: Buffer | null = null
    try { saved = readFileSync(this.file) } catch (e: any) { if (e.code !== 'ENOENT') throw e }
    if (saved) { Y.applyUpdate(this.doc, saved); this.bytes = saved.length }
    else this.seed()
    for (const w of this.windows.values()) if (w.get('type') === 'agent' && w.get('status') !== 'idle') { w.set('status', 'idle'); w.set('at', null) }

    this.files = new FileMirror(path.join(dir, 'workspace'), this.windows)
    this.awareness.setLocalState(null)
    this.doc.on('update', (update: Uint8Array) => {
      const enc = encoding.createEncoder()
      encoding.writeVarUint(enc, SYNC)
      syncProtocol.writeUpdate(enc, update)
      this.fanout(encoding.toUint8Array(enc))
      this.bytes += update.length // corrected at each save
      // Saving writes the whole room, so do it less often as the room grows.
      this.saveTimer ??= setTimeout(() => this.save(), 1000 + this.bytes / 5000)
    })
    this.awareness.on('update', ({ added, updated, removed }: any, origin: any) => {
      const owned = this.syncers.get(origin)
      if (owned) { added.forEach((c: number) => owned.add(c)); removed.forEach((c: number) => owned.delete(c)) }
      this.fanout(this.awarenessFrame([...added, ...updated, ...removed]))
    })
    this.windows.observeDeep((events) => this.tidy(events))
    this.tidy()
    this.toys.observeDeep(() => this.tidyToys())
    this.tidyToys()
    this.decor.observeDeep(() => this.tidyDecor())
    this.tidyDecor()
    this.windows.observe(() => {
      for (const [id, t] of this.terminals) if (!this.windows.has(id)) { t.close('gone'); this.terminals.delete(id) }
    })
  }

  /** Browsers trust what is in the room, so one malformed window would break it for everybody. Remove those. */
  private tidy(events?: Y.YEvent<any>[]) {
    const ids = events ? new Set(events.flatMap((e) => (e.path.length === 0 ? [...e.changes.keys.keys()] : e.path.length === 1 ? [String(e.path[0])] : []))) : [...this.windows.keys()]
    const num = (v: unknown) => typeof v === 'number' && Math.abs(v) < 1e5
    const bad = [...ids].filter((id) => {
      if (!this.windows.has(id)) return false
      const w = this.windows.get(id) as Win
      if (!(w instanceof Y.Map) || !WINDOW_TYPES.includes(w.get('type')) || typeof w.get('title') !== 'string') return true
      if (!['x', 'y', 'z', 'ry'].every((k) => num(w.get(k)))) return true
      return !isSound(w.get('type'), w)
    })
    const stray = [...ids].flatMap((id) => {
      const w = bad.includes(id) ? undefined : this.windows.get(id)
      if (!w) return []
      const [x, z] = onMat(w.get('x'), w.get('z'))
      return x === w.get('x') && z === w.get('z') ? [] : [{ w, x, z }]
    })
    if (bad.length || stray.length) this.doc.transact(() => {
      for (const id of bad) this.windows.delete(id)
      for (const { w, x, z } of stray) { w.set('x', x); w.set('z', z) } // back onto the mat
    })
  }

  private tidyToys() {
    const bad = [...this.toys.keys()].filter((id, i) => {
      const t = this.toys.get(id) as Y.Map<any>
      return i >= MAX_TOYS || !(t instanceof Y.Map) || !TOYS.includes(t.get('kind')) || !['x', 'z', 'vx', 'vz', 'n'].every((k) => Number.isFinite(t.get(k)) && Math.abs(t.get(k)) < 1e6)
    })
    if (bad.length) this.doc.transact(() => { for (const id of bad) this.toys.delete(id) })
  }

  private tidyDecor() {
    const bad = [...this.decor.keys()].filter((id, i) => {
      const d = this.decor.get(id) as Y.Map<any>
      return i >= MAX_DECOR || !(d instanceof Y.Map) || !DECOR.includes(d.get('kind')) || !['x', 'z', 'ry', 'size'].every((k) => Number.isFinite(d.get(k)) && Math.abs(d.get(k)) < 1e6)
    })
    if (bad.length) this.doc.transact(() => { for (const id of bad) this.decor.delete(id) })
  }

  private seed() {
    this.doc.transact(() => {
      for (const { at, ...w } of STARTER) this.addWindow(w.type, { ...at, title: w.title, text: w.text })
    })
  }

  addWindow(type: WindowType, o: { x: number; z: number; ry: number; title?: string; text?: string; by?: string; color?: string }): string {
    ;[o.x, o.z] = onMat(o.x, o.z)
    const id = crypto.randomUUID().slice(0, 8)
    const w: Win = new Y.Map()
    const used = new Set([...this.windows.values()].map((v) => v.get('title')))
    const title = o.title ?? (type === 'agent' ? CLIP_NAMES.find((n) => !used.has(n)) ?? 'Clip' : type)
    for (const [k, v] of Object.entries({ type, title, x: o.x, y: windowY(type), z: o.z, ry: o.ry, createdAt: Date.now() + this.windows.size, by: o.by ?? '' })) w.set(k, v)
    for (const [k, v] of Object.entries(freshParts(type))) w.set(k, v)
    if (o.color) w.set('color', o.color)
    this.doc.transact(() => {
      this.windows.set(id, w)
      if (o.text) (w.get('text') as Y.Text).insert(0, o.text) // only once it belongs to the room
    })
    return id
  }

  /** A clear spot beside an existing window, facing the same way. */
  spotBeside(id: string): { x: number; z: number; ry: number } {
    const w = this.windows.get(id)
    const [x, z, ry] = [w?.get('x') ?? 0, w?.get('z') ?? 0, w?.get('ry') ?? 0]
    const free = (px: number, pz: number) => onMat(px, pz).join() === [px, pz].join() && [...this.windows.values()].every((v) => Math.hypot(v.get('x') - px, v.get('z') - pz) > 1.7)
    for (let step = 1; step < 12; step++) for (const side of [-1, 1]) {
      const px = x + Math.cos(ry) * side * step * 2.3, pz = z - Math.sin(ry) * side * step * 2.3
      if (free(px, pz)) return { x: px, z: pz, ry }
    }
    return { x, z: z + 1, ry }
  }

  terminal(id: string): Terminal | null {
    const have = this.terminals.get(id)
    if (have) return have
    if (this.windows.get(id)?.get('type') !== 'terminal' || this.terminals.size >= config.maxTerminalsPerRoom) return null
    const t = new Terminal(this.files.dir, () => this.files.flush())
    this.terminals.set(id, t)
    if (config.sandbox === 'docker') this.spaceTimer ??= setTimeout(() => this.watchSpace(), 1000)
    return t
  }

  /** Looks often, because a program can write a lot in a few seconds. */
  private async watchSpace() {
    try {
      const full = await whyFull(this.files.dir)
      if (full) for (const t of this.terminals.values()) t.stopWriting(full)
    } catch (e) { console.error(`room ${this.name}: could not check disk space`, e) }
    this.spaceTimer = this.terminals.size ? setTimeout(() => this.watchSpace(), 1000) : undefined
  }

  // ---- shared document -------------------------------------------------------------------------

  private fanout(frame: Uint8Array) { for (const ws of this.syncers.keys()) if (ws.readyState === 1) ws.send(frame) }

  private awarenessFrame(ids: number[]) {
    const enc = encoding.createEncoder()
    encoding.writeVarUint(enc, AWARENESS)
    encoding.writeVarUint8Array(enc, awarenessProtocol.encodeAwarenessUpdate(this.awareness, ids))
    return encoding.toUint8Array(enc)
  }

  attachSync(ws: WebSocket) {
    this.syncers.set(ws, new Set())
    this.touch()
    ws.on('message', (data: Buffer) => {
      try {
        const dec = decoding.createDecoder(new Uint8Array(data))
        const kind = decoding.readVarUint(dec)
        if (kind === SYNC) {
          if (this.refuse(data.length)) return
          const enc = encoding.createEncoder()
          encoding.writeVarUint(enc, SYNC)
          syncProtocol.readSyncMessage(dec, enc, this.doc, ws)
          if (encoding.length(enc) > 1) ws.send(encoding.toUint8Array(enc))
        } else if (kind === AWARENESS) {
          awarenessProtocol.applyAwarenessUpdate(this.awareness, decoding.readVarUint8Array(dec), ws)
        }
      } catch (e) { console.error(`room ${this.name}: dropped a malformed message`, e) }
    })
    ws.on('close', () => {
      const owned = this.syncers.get(ws)
      this.syncers.delete(ws)
      if (owned) awarenessProtocol.removeAwarenessStates(this.awareness, [...owned], null)
      this.touch()
    })
    const enc = encoding.createEncoder()
    encoding.writeVarUint(enc, SYNC)
    syncProtocol.writeSyncStep1(enc, this.doc)
    ws.send(encoding.toUint8Array(enc))
    const states = [...this.awareness.getStates().keys()]
    if (states.length) ws.send(this.awarenessFrame(states))
  }


  private warned = 0
  /** A full room still takes small edits, so people can tidy it up, until it is twice over. */
  private refuse(size: number) {
    const max = config.docMb * 1024 * 1024
    if (this.bytes + size < max || (size < 1024 && this.bytes < 2 * max)) return false
    if (Date.now() - this.warned > 10_000) {
      this.warned = Date.now()
      this.tell({ t: 'notice', text: 'This room is full, so that last change was not saved. Delete some pages or drawings, then reload.' })
    }
    return true
  }

  // ---- people ----------------------------------------------------------------------------------

  attachPresence(ws: WebSocket) {
    while (!this.nextId || this.conns.has(this.nextId)) this.nextId = (this.nextId + 1) & 0xffff
    const id = this.nextId
    this.nextId = (id + 1) & 0xffff
    const me: Conn = { ws, peer: { id, name: 'Guest', color: '#d8432f', voice: false, look: tidyLook(null) }, joined: false, lastPose: null }
    this.conns.set(id, me)
    this.touch()
    const send = (c: Conn, m: ServerMsg) => { if (c.ws.readyState === 1) c.ws.send(JSON.stringify(m)) }
    const others = () => [...this.conns.values()].filter((c) => c !== me)

    ws.on('message', (data: Buffer, binary) => {
      if (binary) {
        if (data.length !== POSE_UP || !me.joined) return
        const out = Buffer.allocUnsafe(POSE_DOWN)
        out.writeUInt16BE(id, 0)
        data.copy(out, 2)
        me.lastPose = out
        // Relay at once. A pose is stale in 33 ms, so skip anyone whose connection is backed up.
        for (const c of others()) if (c.ws.readyState === 1 && c.ws.bufferedAmount < 8192) c.ws.send(out)
        return
      }
      let m: ClientMsg
      try { m = JSON.parse(data.toString()) } catch { return }
      // Window data comes from other clients, so treat a surprise in it as their problem, not ours.
      try { handle(m) } catch (e) { console.error(`room ${this.name}: ignored a request`, e) }
    })
    const handle = (m: ClientMsg) => {
      if (m?.t === 'ping') send(me, { t: 'pong', at: m.at })
      else if (m?.t === 'me') {
        me.joined = true
        me.peer = {
          id, voice: !!m.voice, look: tidyLook(m.look),
          name: String(m.name ?? '').trim().slice(0, 24) || 'Guest',
          color: COLOR_RE.test(m.color) ? m.color : '#d8432f',
        }
        for (const c of others()) send(c, { t: 'peer', peer: me.peer })
      } else if (m?.t === 'signal') {
        const to = this.conns.get(m.to)
        if (to) send(to, { t: 'signal', from: id, data: m.data })
      } else if (m?.t === 'ask') agents.ask(this, m.win, me.peer.name, String(m.text ?? '').slice(0, 8000))
      else if (m?.t === 'stop') agents.stop(this, m.win)
    }
    ws.on('close', () => {
      this.conns.delete(id)
      for (const c of others()) send(c, { t: 'leave', id })
      this.touch()
    })
    send(me, { t: 'hello', id, peers: others().filter((c) => c.joined).map((c) => c.peer), brain: agents.brain() })
    for (const c of others()) if (c.lastPose) ws.send(c.lastPose)
  }

  tell(m: ServerMsg) { for (const c of this.conns.values()) if (c.ws.readyState === 1) c.ws.send(JSON.stringify(m)) }

  // ---- lifetime --------------------------------------------------------------------------------

  private touch() {
    clearTimeout(this.idleTimer)
    if (this.syncers.size || this.conns.size) return
    this.idleTimer = setTimeout(() => {
      if (agents.busy(this)) return this.touch()
      this.close()
      this.onEmpty(this)
    }, config.idleMinutes * 60_000)
    this.idleTimer.unref()
  }

  save() {
    clearTimeout(this.saveTimer)
    this.saveTimer = undefined
    // Write beside, then swap, so a crash mid-write cannot lose the room.
    try {
      const state = Y.encodeStateAsUpdate(this.doc)
      this.bytes = state.length
      writeFileSync(this.file + '.tmp', state)
      renameSync(this.file + '.tmp', this.file)
    } catch (e: any) { // a full disk, most likely: keep everyone's work in memory and try again
      console.error(`room ${this.name}: could not save (${e.message}). Trying again in 10 seconds.`)
      this.saveTimer = setTimeout(() => this.save(), 10_000)
    }
  }

  close() {
    clearTimeout(this.idleTimer)
    for (const t of this.terminals.values()) t.close('restart')
    this.terminals.clear()
    this.files.close()
    this.save()
    this.doc.destroy()
  }
}
