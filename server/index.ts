import { createReadStream, statSync } from 'node:fs'
import { createServer, type IncomingMessage } from 'node:http'
import { createHash, timingSafeEqual } from 'node:crypto'
import path from 'node:path'
import type { Duplex } from 'node:stream'
import { WebSocketServer } from 'ws'
import { ROOM_RE } from '../shared/protocol.ts'
import { config, loadKey } from './config.ts'
import { Room } from './room.ts'
import * as agents from './agents.ts'
import { ensureImage, removeOrphans } from './terminals.ts'

const key = loadKey()
const rooms = new Map<string, Room>()
const room = (name: string) => {
  let r = rooms.get(name)
  if (!r) rooms.set(name, (r = new Room(name, (gone) => rooms.delete(gone.name))))
  return r
}

const dist = path.resolve(import.meta.dirname, '../dist')
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.woff': 'font/woff', '.svg': 'image/svg+xml' }

const http = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://x')
  if (url.pathname.startsWith('/agent/')) {
    agents.handle(req, res, url.pathname.slice(7)).catch((e) => { if (!res.headersSent) res.writeHead(400); res.end(e.message) })
    return
  }
  res.setHeader('x-content-type-options', 'nosniff')
  res.setHeader('referrer-policy', 'no-referrer')
  res.setHeader('content-security-policy', "frame-ancestors 'none'") // no framing: a click here can reach a shell
  if (vite) return vite.middlewares(req, res)
  let file: string
  try { file = path.join(dist, path.normalize(decodeURIComponent(url.pathname))) } catch { res.writeHead(400).end(); return }
  if (url.pathname === '/') file = path.join(dist, 'index.html')
  const isFile = file.startsWith(dist + path.sep) && (() => { try { return statSync(file).isFile() } catch { return false } })()
  if (!isFile) { res.writeHead(404).end('Not found'); return }
  res.writeHead(200, {
    'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream',
    'cache-control': url.pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
  })
  createReadStream(file).pipe(res)
})

const vite = config.dev
  ? await (await import('vite')).createServer({ configFile: path.resolve(import.meta.dirname, '../vite.config.ts'), appType: 'spa', server: { middlewareMode: true, hmr: { server: http } } })
  : null

const digest = (s: string) => createHash('sha256').update(s).digest()
const wss = new WebSocketServer({ noServer: true, maxPayload: 8 << 20, perMessageDeflate: false })

// A laptop that sleeps or loses its network never says goodbye. Without this its pin would stand in the room for good.
const alive = new WeakSet<object>()
wss.on('connection', (ws) => { alive.add(ws); ws.on('pong', () => alive.add(ws)) })
setInterval(() => {
  for (const ws of wss.clients) {
    if (!alive.delete(ws)) ws.terminate()
    else ws.ping()
  }
}, config.heartbeatMs).unref()

/** Another website open in the same browser can also reach localhost, so check who is asking. */
function originOk(req: IncomingMessage) {
  const origin = req.headers.origin
  if (!origin) return true // not a browser; the key still applies
  try { return new URL(origin).host === req.headers.host || config.allowedOrigins.includes(origin) } catch { return false }
}

http.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
  if (config.dev && req.headers['sec-websocket-protocol']?.startsWith('vite-')) return
  const url = new URL(req.url ?? '/', 'http://x')
  const [, kind, name, win] = url.pathname.split('/')
  const refuse = (line: string) => { socket.end(`HTTP/1.1 ${line}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`) }
  if (!originOk(req)) return refuse('403 Forbidden')
  if (!['sync', 'presence', 'term'].includes(kind) || !ROOM_RE.test(name ?? '')) return refuse('404 Not Found')
  wss.handleUpgrade(req, socket, head, (ws) => {
    ws.on('error', () => {})
    wss.emit('connection', ws, req)
    // Browsers hide the status of a refused upgrade, so accept and say why with a close code.
    if (!timingSafeEqual(digest(url.searchParams.get('key') ?? ''), digest(key))) return ws.close(4003, 'bad key')
    let r: Room
    // A room that will not open, such as one with a damaged file, must not take the others down with it.
    try { r = room(name) } catch (e) { console.error(`room ${name}: could not be opened`, e); return ws.close(1011, 'room failed') }
    if (kind === 'sync') r.attachSync(ws)
    else if (kind === 'presence') r.attachPresence(ws)
    else {
      const t = r.terminal(win ?? '')
      if (t) t.view(ws)
      else { ws.send('This room has as many terminals running as it allows.\r\n'); ws.close(4004, 'no terminal') }
    }
  })
})

removeOrphans()
http.on('error', (e: any) => {
  console.error(e.code === 'EADDRINUSE' ? `Port ${config.port} is in use. Set PORT to another one.` : e)
  process.exit(1)
})
http.listen(config.port, config.host, () => {
  const loop = ['0.0.0.0', '::'].includes(config.host) ? 'localhost' : config.host
  const stopWorker = agents.startWorker(`http://${loop}:${config.port}`, (brain) => { for (const r of rooms.values()) r.tell({ t: 'brain', brain }) })
  console.log(`\n  SpatialDesk is ready. Open this link, or share it to invite someone:\n\n    ${config.publicUrl || `http://${loop}:${config.port}`}/#room=studio&key=${key}\n`)
  if (config.sandbox === 'local') console.warn('  Warning: SPATIALDESK_SANDBOX=local. Anyone with the link, and every agent, gets a shell on this machine as you.\n')
  else ensureImage(() => console.log('  Building the terminal sandbox image (first run only).')).catch((e) => console.warn('  ' + e.message + '\n'))

  let going = false
  const shutdown = () => {
    if (going) return
    going = true
    stopWorker?.()
    for (const r of rooms.values()) r.close()
    http.close()
    removeOrphans()
    process.exit(0)
  }
  process.on('uncaughtException', (e) => {
    console.error('Unexpected error. Saving every room and stopping.', e)
    for (const r of rooms.values()) try { r.save() } catch {}
    removeOrphans()
    process.exit(1)
  })
  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
})
