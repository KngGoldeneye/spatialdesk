import { randomUUID } from 'node:crypto'
import { closeSync, constants, existsSync, fchownSync, fchmodSync, fstatSync, lstatSync, mkdirSync, chownSync, openSync, readFileSync, renameSync, unlinkSync, watch, writeFileSync, type FSWatcher } from 'node:fs'
import path from 'node:path'
import * as Y from 'yjs'
import { FILE_RE } from '../shared/protocol.ts'

const MAX_FILE = 512 * 1024
const { O_RDONLY, O_WRONLY, O_CREAT, O_EXCL, O_NOFOLLOW, O_NONBLOCK } = constants

/** Containers run as this user, never as root. */
export const sandboxUid = () => process.getuid?.() || 1000
export const sandboxGid = () => process.getgid?.() || 1000

/**
 * The workspace is writable from inside the sandbox, so its contents are hostile: a file may be
 * swapped for a symlink to somewhere on the host, or for a pipe that blocks forever.
 * Every open here refuses links, never blocks, and insists on a regular file.
 */
export function readSafe(dir: string, name: string): string | null {
  if (!FILE_RE.test(name)) return null
  let fd: number | undefined
  try {
    fd = openSync(path.join(dir, name), O_RDONLY | O_NOFOLLOW | O_NONBLOCK)
    const st = fstatSync(fd)
    if (!st.isFile() || st.size > MAX_FILE) return null
    const text = readFileSync(fd, 'utf8')
    return text.includes('\0') ? null : text
  } catch { return null } finally { if (fd !== undefined) closeSync(fd) }
}

/** Writes beside, then swaps, so a full disk can never leave half a file. The swap replaces a planted link, not its target. */
export function writeSafe(dir: string, name: string, text: string): boolean {
  if (!FILE_RE.test(name)) return false
  const to = path.join(dir, name), tmp = path.join(dir, `.${randomUUID()}.tmp`)
  let mode = 0o644
  try { const st = lstatSync(to); if (st.isFile()) mode = st.mode & 0o777 } catch {} // keep a script executable
  let fd: number | undefined
  try {
    fd = openSync(tmp, O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW, 0o600)
    writeFileSync(fd, text)
    if (process.getuid?.() === 0) fchownSync(fd, sandboxUid(), sandboxGid())
    fchmodSync(fd, mode)
    closeSync(fd); fd = undefined
    renameSync(tmp, to)
    return true
  } catch {
    if (fd !== undefined) try { closeSync(fd) } catch {}
    try { unlinkSync(tmp) } catch {}
    return false
  }
}

const isLow = (c: number) => c >= 0xdc00 && c <= 0xdfff
/** Whether cutting here would split a character stored as two units, such as an emoji. Yjs corrupts the halves. */
export const splits = (s: string, i: number) => i > 0 && i < s.length && isLow(s.charCodeAt(i)) && !isLow(s.charCodeAt(i - 1)) && s.charCodeAt(i - 1) >= 0xd800
/** How much two texts share at the start and at the end, in whole characters. */
export function sharedEnds(a: string, b: string): [number, number] {
  const max = Math.min(a.length, b.length)
  let p = 0
  while (p < max && a[p] === b[p]) p++
  if (splits(a, p) || splits(b, p)) p--
  let s = 0
  while (s < max - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++
  if (s && (splits(a, a.length - s) || splits(b, b.length - s))) s--
  return [p, s]
}

/** Changes `text` into `next` with the smallest single edit, so other people's carets stay put. */
export function applyDiff(text: Y.Text, next: string, origin: unknown) {
  const prev = text.toString()
  if (prev === next) return
  const [a, b] = sharedEnds(prev, next)
  text.doc!.transact(() => {
    if (prev.length - a - b > 0) text.delete(a, prev.length - a - b)
    if (next.length - a - b > 0) text.insert(a, next.slice(a, next.length - b))
  }, origin)
}

interface Mirrored { name: string; win: Y.Map<any>; onDisk: string | null; timer?: NodeJS.Timeout }

/** Keeps every document in the room and the file of the same name in /workspace identical. */
export class FileMirror {
  private docs = new Map<string, Mirrored>()
  private watcher: FSWatcher
  private pending = new Map<string, NodeJS.Timeout>()
  private observer: (events: Y.YEvent<any>[], tx: Y.Transaction) => void

  constructor(readonly dir: string, private windows: Y.Map<Y.Map<any>>) {
    mkdirSync(dir, { recursive: true })
    if (process.getuid?.() === 0) chownSync(dir, sandboxUid(), sandboxGid())
    this.watcher = watch(dir, (_e, name) => {
      if (!name) return
      clearTimeout(this.pending.get(name))
      this.pending.set(name, setTimeout(() => { this.pending.delete(name); this.pull(name) }, 80))
    })
    this.watcher.on('error', (e) => console.error('workspace watch:', e.message))
    this.observer = () => this.reconcile()
    windows.observeDeep(this.observer)
    this.reconcile()
  }

  private reconcile() {
    const taken = new Set<string>()
    const wins = [...this.windows.entries()]
      .filter(([, w]) => w instanceof Y.Map && w.get('type') === 'document' && w.get('text') instanceof Y.Text)
      .sort((a, b) => (a[1].get('createdAt') ?? 0) - (b[1].get('createdAt') ?? 0) || (a[0] < b[0] ? -1 : 1))
    const seen = new Set<string>()
    for (const [id, win] of wins) {
      seen.add(id)
      const name = this.uniqueName(String(win.get('title') ?? ''), taken)
      taken.add(name)
      if (win.get('title') !== name) win.set('title', name)
      const old = this.docs.get(id)
      if (old?.name === name && old.win === win) {
        if (win.get('text').toString() !== old.onDisk) this.schedule(old)
        continue
      }
      const m: Mirrored = { name, win, onDisk: null }
      if (old) {
        clearTimeout(old.timer)
        // Renamed: remove the file we wrote under the old name, unless a terminal changed it since.
        if (old.onDisk !== null && readSafe(this.dir, old.name) === old.onDisk && !taken.has(old.name)) {
          try { unlinkSync(path.join(this.dir, old.name)) } catch {}
        }
      }
      this.docs.set(id, m)
      const existing = readSafe(this.dir, name)
      const text: Y.Text = win.get('text')
      if (existing && text.length === 0) { m.onDisk = existing; applyDiff(text, existing, 'disk') }
      else this.push(m)
    }
    for (const [id, m] of this.docs) {
      if (!seen.has(id)) { clearTimeout(m.timer); this.docs.delete(id) } // closing a page keeps its file
    }
  }

  private uniqueName(raw: string, taken: Set<string>): string {
    let name = raw.trim().replace(/[^A-Za-z0-9_.-]+/g, '-').replace(/^[.-]+/, '').slice(0, 56)
    if (!FILE_RE.test(name)) name = 'untitled.md'
    if (!taken.has(name)) return name
    const { name: stem, ext } = path.parse(name)
    for (let i = 2; ; i++) if (!taken.has(`${stem}-${i}${ext}`)) return `${stem}-${i}${ext}`
  }

  private schedule(m: Mirrored) {
    clearTimeout(m.timer)
    m.timer = setTimeout(() => this.push(m), 250)
  }

  private push(m: Mirrored) {
    clearTimeout(m.timer)
    m.timer = undefined
    const text = m.win.get('text')?.toString() ?? ''
    if (text === m.onDisk) return
    if (writeSafe(this.dir, m.name, text)) m.onDisk = text
    else m.timer = setTimeout(() => this.push(m), 5000) // a full disk, most likely; the page itself is safe
  }

  private pull(name: string) {
    for (const m of this.docs.values()) {
      if (m.name !== name || m.timer) continue // someone is typing; their text wins and is written next
      const disk = readSafe(this.dir, name)
      if (disk === null || disk === m.onDisk || !(m.win.get('text') instanceof Y.Text)) continue
      m.onDisk = disk
      applyDiff(m.win.get('text'), disk, 'disk')
    }
  }

  /** Writes everything out now, so a command run next sees the latest text. */
  flush() { for (const m of this.docs.values()) this.push(m) }
  exists(name: string) { return FILE_RE.test(name) && existsSync(path.join(this.dir, name)) }
  close() {
    this.flush()
    this.windows.unobserveDeep(this.observer)
    this.watcher.close()
    this.pending.forEach(clearTimeout)
  }
}
