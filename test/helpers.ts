import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { WebSocket } from 'ws'
import { WebsocketProvider } from 'y-websocket'
import * as Y from 'yjs'

export const KEY = 'test-key'
export const hasDocker = (() => { try { execFileSync('docker', ['image', 'inspect', 'spatialdesk-sandbox'], { stdio: 'ignore' }); return true } catch { return false } })()
const freePort = () => new Promise<number>((ok) => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address() as any; s.close(() => ok(port)) }) })
export const until = async <T>(f: () => T | Promise<T>, what: string, ms = 15_000): Promise<NonNullable<T>> => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 30))) { const v = await f(); if (v) return v as any }
  throw new Error('Timed out waiting for ' + what)
}

/** This server's own containers; other test files run theirs at the same time. */
export const containersOf = (desk: Desk) => execFileSync('docker', ['ps', '-q', '--filter', 'label=spatialdesk=' + createHash('sha1').update(desk.data).digest('hex').slice(0, 12)]).toString().split('\n').filter(Boolean)

export class Desk {
  data = mkdtempSync(path.join(os.tmpdir(), 'spatialdesk-test-'))
  port = 0
  proc!: ChildProcess
  log = ''
  private open: (() => void)[] = []
  async start(env: Record<string, string> = {}) {
    this.port ||= await freePort()
    this.log = ''
    this.proc = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], { env: { ...process.env, PORT: String(this.port), SPATIALDESK_DATA: this.data, SPATIALDESK_KEY: KEY, AGENT_PROVIDER: 'none', ...env } })
    for (const s of [this.proc.stdout!, this.proc.stderr!]) s.on('data', (d) => (this.log += d))
    await until(() => this.log.includes('ready') || (this.proc.exitCode !== null && Promise.reject(new Error(this.log))), 'server')
    return this
  }
  async restart(env: Record<string, string> = {}) { await this.kill(); return this.start(env) }
  get ws() { return `ws://127.0.0.1:${this.port}` }
  async join(room = 'test') {
    const doc = new Y.Doc()
    const p = new WebsocketProvider(this.ws + '/sync', room, doc, { params: { key: KEY }, disableBc: true, WebSocketPolyfill: WebSocket as any })
    this.open.push(() => p.destroy())
    await until(() => p.synced, 'sync')
    const windows = doc.getMap<Y.Map<any>>('windows')
    return { doc, windows, p, find: (type: string) => [...windows].find(([, w]) => w.get('type') === type)! }
  }
  async socket(p: string) {
    const ws = new WebSocket(`${this.ws}${p}?key=${KEY}`)
    const got: any[] = []
    ws.binaryType = 'arraybuffer'
    ws.on('message', (d, bin) => got.push(bin ? d : d.toString()))
    await new Promise((ok, no) => { ws.on('open', ok); ws.on('error', no) })
    this.open.push(() => ws.terminate())
    return { ws, got, text: () => got.filter((g) => typeof g === 'string').join('') }
  }
  async kill() { this.open.splice(0).forEach((f) => f()); if (this.proc.exitCode === null) { const gone = new Promise((r) => this.proc.once('exit', r)); this.proc.kill(); await gone } }
  async stop() { await this.kill(); rmSync(this.data, { recursive: true, force: true }) }
}
