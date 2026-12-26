import { execFile, execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { spawn, type IPty } from 'node-pty'
import headless from '@xterm/headless'
import serialize from '@xterm/addon-serialize'
import type { WebSocket } from 'ws'
import { TERM_COLS, TERM_ROWS } from '../shared/protocol.ts'
import { config } from './config.ts'
import { sandboxGid, sandboxUid } from './files.ts'
import { whyFull } from './space.ts'

// Containers carry a label unique to this data directory, so cleaning up after a crash
// can never touch another SpatialDesk (or anything else) on the same machine.
const LABEL = 'spatialdesk=' + createHash('sha1').update(config.dataDir).digest('hex').slice(0, 12)
let live = 0

const docker = (...args: string[]) => new Promise<string>((ok, no) =>
  execFile('docker', args, { maxBuffer: 1 << 24 }, (e, out, err) => (e ? no(new Error(err.trim() || e.message)) : ok(out))))

let image: Promise<void> | null = null
/** Builds the sandbox image the first time it is needed. A failure is retried by the next terminal. */
export function ensureImage(onBuild?: () => void): Promise<void> {
  if (config.sandbox === 'local') return Promise.resolve()
  image ??= (async () => {
    await docker('version', '--format', '{{.Server.Version}}').catch((e) => {
      throw new Error(`Docker is not answering, so there is nowhere safe to run a shell. Start Docker, then press Enter here.\n(${e.message.split('\n')[0]})`)
    })
    if (await docker('image', 'inspect', config.image).then(() => true, () => false)) return
    if (config.image !== 'spatialdesk-sandbox') { await docker('pull', config.image); return }
    onBuild?.()
    await docker('build', '-t', config.image, new URL('../sandbox', import.meta.url).pathname)
  })()
  const mine = image
  mine.catch(() => { if (image === mine) image = null })
  return mine
}

export function removeOrphans() {
  if (config.sandbox === 'local') return
  try {
    const ids = execFileSync('docker', ['ps', '-aq', '--filter', `label=${LABEL}`], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().split('\n').filter(Boolean)
    if (ids.length) execFileSync('docker', ['rm', '-f', ...ids], { stdio: 'ignore' })
  } catch { /* Docker is not running; the first terminal will say so. */ }
}

export function sandboxArgs(name: string, workspace: string, mayWrite: boolean): string[] {
  return [
    'run', '-it', '--rm', '--init', '--name', name, '--label', LABEL, '--hostname', 'desk',
    '--user', `${sandboxUid()}:${sandboxGid()}`,
    '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges',
    '--read-only', '--tmpfs', '/tmp:size=64m,mode=1777', '--tmpfs', '/home/desk:size=64m,mode=1777',
    '--network', config.network, '--memory', '512m', '--memory-swap', '512m', '--cpus', '1', '--pids-limit', '128',
    // A file size limit of zero stops all writing but still allows deleting.
    '--ulimit', `fsize=${mayWrite ? 64 << 20 : 0}`,
    // Docker would otherwise keep a copy of everything ever printed, without limit.
    '--log-driver', 'none', '--detach-keys', 'ctrl-^,ctrl-^',
    '--mount', `type=bind,source=${workspace},target=/workspace`, '--workdir', '/workspace',
    ...Object.entries(shellEnv('/home/desk')).flatMap(([k, v]) => ['-e', `${k}=${v}`]),
    config.image, 'bash', '--norc', '--noprofile', '-i',
  ]
}

function shellEnv(home: string) {
  return {
    HOME: home, TERM: 'xterm-256color', LANG: 'C.UTF-8', HISTFILE: '', PYTHONDONTWRITEBYTECODE: '1',
    PS1: '\\[\\e[1;33m\\]\\W\\[\\e[0m\\] $ ',
    // Invisible mark printed before each prompt. It tells us a command ended, and its exit code.
    // The trap: writing past a size limit kills a program by default, the shell included. Ignored, it is an
    // ordinary error. An interactive bash resets signals as it starts, so this cannot be set from outside.
    PROMPT_COMMAND: "printf '\\033]133;D;%s\\007' $?; trap '' XFSZ",
  }
}

/** Terminal output is passed on at up to this many characters a second. Browsers cannot draw faster, and nobody can read faster. */
const RATE = 2_000_000
const BEHIND = 1 << 20

export interface RunResult { output: string; exitCode: number | null; timedOut: boolean }

/** One shell. Everyone looking at the window shares it, late arrivals included. */
export class Terminal {
  private pty: IPty | null = null
  private screen = new headless.Terminal({ cols: TERM_COLS, rows: TERM_ROWS, scrollback: 4000, allowProposedApi: true })
  private snapshot = new serialize.SerializeAddon()
  private viewers = new Set<WebSocket>()
  /** Viewers on slow connections. They get a fresh picture of the screen once they catch up. */
  private behind = new Set<WebSocket>()
  /** Output that arrived while a picture of the screen was being taken for someone. */
  private late = new Map<WebSocket, string[]>()
  private catchUp?: NodeJS.Timeout
  private allowance = RATE
  private refilled = 0
  private container = ''
  private starting = false
  private closed = false
  private atPrompt = false
  private mayWrite = true
  private stopped: string | null = null
  private onPrompt = new Set<(code: number) => void>()

  constructor(readonly workspace: string, private beforeRun: () => void) {
    this.screen.loadAddon(this.snapshot as any)
    this.screen.parser.registerOscHandler(133, (data) => {
      const [kind, code] = data.split(';')
      if (kind === 'D') {
        this.atPrompt = true
        for (const f of [...this.onPrompt]) f(Number(code))
      }
      return true
    })
    // Programs ask the terminal questions ("where is the cursor?"). With several viewers each would
    // answer, so this copy answers once and the browsers stay quiet.
    this.screen.onData((d) => this.pty?.write(d))
  }

  async start() {
    if (this.pty || this.starting || this.closed) return
    this.starting = true
    let counted = false
    try {
      if (live >= config.maxTerminals) throw new Error('This server is running as many terminals as it allows. Close one, then press Enter here.')
      live++; counted = true
      await ensureImage(() => this.emit('Building the sandbox image. This happens once and takes a minute or two.\r\n'))
      const full = config.sandbox === 'docker' ? await whyFull(this.workspace) : null
      if (this.closed) throw new Error('closed')
      this.mayWrite = !full
      if (full && !this.stopped) this.warn(full)
      this.stopped = null
      const opts = { cols: TERM_COLS, rows: TERM_ROWS, name: 'xterm-256color' }
      if (config.sandbox === 'docker') {
        this.container = 'spatialdesk-' + crypto.randomUUID().slice(0, 13)
        this.pty = spawn('docker', sandboxArgs(this.container, this.workspace, this.mayWrite), { ...opts, env: process.env as any })
      } else {
        // Hand over a minimal environment: the server's own may hold API keys.
        const env = { PATH: process.env.PATH ?? '', ...shellEnv(process.env.HOME ?? '/') }
        this.pty = spawn('bash', ['--norc', '--noprofile', '-i'], { ...opts, cwd: this.workspace, env })
      }
      const pty = this.pty
      pty.onData((d) => { this.emit(d); this.slowDown(pty, d.length) })
      pty.onExit(() => {
        live--
        this.pty = null; this.atPrompt = false; this.container = ''
        for (const f of [...this.onPrompt]) f(NaN)
        if (this.closed) return
        if (this.stopped) { this.emit('\r\n'); this.warn(this.stopped); void this.start() }
        else this.emit('\r\n\x1b[2mThe shell has ended. Press Enter to start a new one.\x1b[0m\r\n')
      })
    } catch (e: any) {
      if (counted) live--
      this.emit(`\x1b[33m${String(e.message).replace(/\n/g, '\r\n')}\x1b[0m\r\n`)
    } finally { this.starting = false }
  }

  private warn(text: string) { this.emit(`\x1b[33m${text}\x1b[0m\r\n`) }

  /** Ends whatever is running, and starts a shell that can only delete. */
  stopWriting(why: string) {
    if (!this.pty || !this.container || !this.mayWrite || this.stopped) return
    this.stopped = why
    execFile('docker', ['rm', '-f', this.container], (e) => { if (e) { console.error('could not stop a full terminal:', e.message); this.stopped = null } })
  }

  private emit(data: string) {
    if (this.closed) return
    this.screen.write(data)
    for (const missed of this.late.values()) missed.push(data)
    for (const v of this.viewers) {
      if (this.behind.has(v)) continue
      if (v.bufferedAmount < BEHIND) v.send(data)
      else { this.behind.add(v); this.catchUp ??= setInterval(() => this.refresh(), 250) }
    }
  }

  /** Skipping some output would garble the screen, so resend all of it instead. */
  private refresh() {
    for (const v of this.behind) {
      if (v.readyState !== 1) this.behind.delete(v)
      else if (v.bufferedAmount < 65536) this.sendScreen(v, () => this.behind.delete(v))
    }
    if (!this.behind.size) { clearInterval(this.catchUp); this.catchUp = undefined }
  }
  private sendScreen(v: WebSocket, then: () => void) {
    // Drain what is queued, then send the screen as it stands; new output follows in order.
    if (this.late.has(v)) return
    this.late.set(v, [])
    this.screen.write('', () => {
      const missed = this.late.get(v) ?? []
      this.late.delete(v)
      if (v.readyState === 1 && !this.closed) { v.send('\x1bc' + this.snapshot.serialize() + missed.join('')); then() }
    })
  }

  private slowDown(pty: IPty, n: number) {
    const now = performance.now()
    this.allowance = Math.min(RATE, this.allowance + ((now - this.refilled) / 1000) * RATE) - n
    this.refilled = now
    if (this.allowance >= 0) return
    pty.pause()
    setTimeout(() => { if (this.pty === pty) pty.resume() }, (-this.allowance / RATE) * 1000 + 20)
  }

  input(data: string) {
    if (!this.pty) { if (data.includes('\r')) void this.start(); return }
    if (/[\r\n]/.test(data)) { this.atPrompt = false; this.beforeRun() }
    this.pty.write(data)
  }

  view(ws: WebSocket) {
    void this.start()
    this.sendScreen(ws, () => this.viewers.add(ws))
    ws.on('message', (m, binary) => { if (!binary) this.input(m.toString()) })
    ws.on('close', () => { this.viewers.delete(ws); this.behind.delete(ws) })
  }

  private untilPrompt(ms: number): Promise<number | null> {
    return new Promise((ok) => {
      const done = (code: number | null) => { clearTimeout(timer); this.onPrompt.delete(done); ok(code) }
      const timer = setTimeout(() => done(null), ms)
      this.onPrompt.add(done)
    })
  }

  /** Types a command where everyone can see it, and waits for it to finish. */
  async run(command: string, ms: number): Promise<RunResult> {
    await this.start()
    if (!this.pty) throw new Error('The terminal could not start: ' + this.text(4))
    if (!this.atPrompt && (await this.untilPrompt(4000)) === null) {
      throw new Error('The terminal is busy with another program. Its screen shows:\n' + this.text(20))
    }
    if (!this.pty) throw new Error('The shell ended.')
    this.beforeRun()
    this.atPrompt = false
    const from = this.screen.registerMarker(0)
    const finished = this.untilPrompt(ms)
    // Clear anything half-typed, then paste as one block so a multi-line command runs as one.
    this.pty.write('\x05\x15\x1b[200~' + command.replace(/\x1b/g, '').replace(/\r?\n/g, '\r') + '\x1b[201~\r')
    const code = await finished
    if (Number.isNaN(code)) throw new Error(this.stopped ?? 'The shell ended before the command finished.')
    const output = this.lines(from && !from.isDisposed ? from.line : 0)
    from?.dispose()
    return { output, exitCode: code, timedOut: code === null }
  }

  interrupt() { this.pty?.write('\x03') }

  private lines(from: number): string {
    const b = this.screen.buffer.active
    const out: string[] = []
    for (let i = from; i <= b.baseY + b.cursorY; i++) {
      const line = b.getLine(i)
      if (!line) continue
      if (line.isWrapped && out.length) out[out.length - 1] += line.translateToString(true)
      else out.push(line.translateToString(true))
    }
    return out.join('\n').trimEnd()
  }

  text(last: number) { return this.lines(0).split('\n').slice(-last).join('\n') }

  /** 'gone': the window was closed. 'restart': the server is stopping, and browsers should try again. */
  close(why: 'gone' | 'restart') {
    if (this.closed) return
    this.closed = true
    clearInterval(this.catchUp)
    for (const v of this.viewers) v.close(why === 'gone' ? 4001 : 1012, why)
    if (this.container) execFile('docker', ['rm', '-f', this.container], () => {})
    this.pty?.kill()
    this.screen.dispose()
  }
}
