import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const env = process.env
/** Where people reach the server, if not at HOST:PORT. Codespaces gives each port its own address. */
const publicUrl = (env.SPATIALDESK_URL || (env.CODESPACE_NAME && env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN
  ? `https://${env.CODESPACE_NAME}-${env.PORT ?? 8787}.${env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN}` : '')).replace(/\/+$/, '')
const megabytes = (name: string, fallback: number) => {
  const n = Number(env[name] || fallback)
  if (!Number.isFinite(n) || n < 0) throw new Error(`${name} must be a number of megabytes, not "${env[name]}"`)
  return n
}
export const config = {
  host: env.HOST ?? '127.0.0.1',
  port: Number(env.PORT ?? 8787),
  dataDir: path.resolve(env.SPATIALDESK_DATA ?? 'data'),
  /** 'docker' isolates every terminal. 'local' gives the room a shell on this machine. */
  sandbox: (env.SPATIALDESK_SANDBOX ?? 'docker') as 'docker' | 'local',
  image: env.SPATIALDESK_IMAGE ?? 'spatialdesk-sandbox',
  /** Docker network for terminals. 'none' means no network at all. */
  network: env.SPATIALDESK_NETWORK ?? 'none',
  publicUrl,
  // A proxy in front may rewrite the Host header, so the public address is allowed by name.
  allowedOrigins: [...(env.ALLOWED_ORIGINS ?? '').split(','), publicUrl && new URL(publicUrl).origin].filter(Boolean),
  maxTerminalsPerRoom: 6,
  maxTerminals: 24,
  /** File space for each room's terminals, and disk space that terminals may never use up. */
  roomMb: megabytes('SPATIALDESK_ROOM_MB', 1024),
  freeMb: megabytes('SPATIALDESK_FREE_MB', 2048),
  /** Size at which a room's shared text and drawings stop accepting large additions. */
  docMb: megabytes('SPATIALDESK_DOC_MB', 64),
  idleMinutes: 10,
  heartbeatMs: Number(env.SPATIALDESK_HEARTBEAT_MS ?? 30_000),
  agent: env.AGENT_PROVIDER !== 'none',
  dev: env.SPATIALDESK_DEV === '1',
}
if (!['docker', 'local'].includes(config.sandbox)) {
  throw new Error(`SPATIALDESK_SANDBOX must be "docker" or "local", not "${config.sandbox}"`)
}

/**
 * Anyone in a room can use its terminals, so joining needs a key. It lives in the invite link's
 * fragment, which browsers never send in requests or Referer headers.
 */
export function loadKey(): string {
  if (env.SPATIALDESK_KEY) return env.SPATIALDESK_KEY
  mkdirSync(config.dataDir, { recursive: true })
  const file = path.join(config.dataDir, 'access-key')
  if (existsSync(file)) return readFileSync(file, 'utf8').trim()
  const key = randomBytes(18).toString('base64url')
  writeFileSync(file, key, { mode: 0o600 })
  return key
}
