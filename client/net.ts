import { WebsocketProvider } from 'y-websocket'
import * as Y from 'yjs'
import { decodePose, encodePose, type ClientMsg, type Peer, type Pose, type ServerMsg } from '../shared/protocol.ts'

const args = new URLSearchParams(location.hash.slice(1))
/** The version on GitHub Pages: one person, no server. Anything that needs a server says so. */
export const CODESPACE = 'https://codespaces.new/KngGoldeneye/spatialdesk'
export const DEMO = import.meta.env.MODE === 'demo'
export const roomName = DEMO ? 'demo' : (args.get('room') ?? 'studio').toLowerCase()
const key = args.get('key') ?? ''
const wsBase = location.origin.replace(/^http/, 'ws')
export const invite = () => `${location.origin}/#room=${roomName}&key=${key}`
addEventListener('hashchange', () => location.reload())

export type Win = Y.Map<any>
export const doc = new Y.Doc()
export const windows = doc.getMap<Win>('windows')
export const provider = new WebsocketProvider(`${wsBase}/sync`, roomName, doc, { params: { key }, disableBc: true, connect: false })
export const awareness = provider.awareness

export function openTerminal(id: string) { return new WebSocket(`${wsBase}/term/${roomName}/${id}?key=${encodeURIComponent(key)}`) }

type Handlers = { [K in ServerMsg['t']]?: (m: Extract<ServerMsg, { t: K }>) => void }

/** The fast lane: poses, pointers and voice set-up. Reconnects by itself. */
export class Presence {
  id = 0
  ping = 0
  peers = new Map<number, Peer>()
  private ws: WebSocket | null = null
  private wait = 500
  private last = ''
  constructor(
    private on: Handlers & { pose: (id: number, p: Pose) => void; status: (s: 'open' | 'lost' | 'refused') => void },
    private me: () => Omit<Peer, 'id'> | null,
  ) {
    if (DEMO) return
    this.connect()
    setInterval(() => this.send({ t: 'ping', at: performance.now() }), 2000)
  }
  private connect() {
    const ws = (this.ws = new WebSocket(`${wsBase}/presence/${roomName}?key=${encodeURIComponent(key)}`))
    ws.binaryType = 'arraybuffer'
    ws.onmessage = ({ data }) => {
      if (typeof data !== 'string') {
        const p = decodePose(data)
        if (p) this.on.pose(p.id, p.pose)
        return
      }
      const m: ServerMsg = JSON.parse(data)
      if (m.t === 'hello') {
        this.id = m.id; this.wait = 500; this.last = ''
        this.peers = new Map(m.peers.map((p) => [p.id, p]))
        this.introduce()
        this.on.status('open')
      } else if (m.t === 'peer') this.peers.set(m.peer.id, m.peer)
      else if (m.t === 'leave') this.peers.delete(m.id)
      else if (m.t === 'pong') this.ping = performance.now() - m.at
      ;(this.on[m.t] as any)?.(m)
    }
    ws.onclose = (e) => {
      if (e.code === 4003) return this.on.status('refused')
      this.on.status('lost')
      setTimeout(() => this.connect(), this.wait)
      this.wait = Math.min(this.wait * 2, 8000)
    }
  }
  introduce() { const m = this.me(); if (m) this.send({ t: 'me', ...m }) }
  send(m: ClientMsg) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(m)) }
  pose(p: Pose) {
    if (this.ws?.readyState !== 1 || this.ws.bufferedAmount > 4096) return
    const sig = [p.x, p.y, p.z, p.yaw, p.pitch, ...(p.cursor ?? ['-'])].map((n) => (typeof n === 'number' ? n.toFixed(3) : n)).join()
    if (sig === this.last) return // standing still costs nothing
    this.last = sig
    this.ws.send(encodePose(p))
  }
}
