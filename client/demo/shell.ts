import * as Y from 'yjs'
import { FILE_RE, TERM_COLS } from '../../shared/protocol.ts'
import { doc, windows } from '../net.ts'

/** Files a program wrote that are not open as pages. Pages are files too, exactly as on the server. */
const loose = doc.getMap<string>('files')
const pages = () => new Map([...windows].filter(([, w]) => w.get('type') === 'document').map(([, w]) => [w.get('title') as string, w.get('text') as Y.Text]))
const allFiles = (): Record<string, string> => ({ ...loose.toJSON(), ...Object.fromEntries([...pages()].map(([n, t]) => [n, t.toString()])) })

function save(name: string, text: string) {
  const page = pages().get(name)
  if (!page) { if (loose.get(name) !== text) loose.set(name, text); return }
  if (page.toString() !== text) doc.transact(() => { page.delete(0, page.length); page.insert(0, text) })
}
function remove(name: string) { loose.delete(name); for (const [id, w] of windows) if (w.get('type') === 'document' && w.get('title') === name) windows.delete(id) }

const HELP = `This is a small shell that runs in your browser. Python is the real thing.

  python3 FILE   run a page       ls            list files
  node FILE      run JavaScript   cat FILE      show a file
  python3 -c '…' run a line       rm FILE       delete a file
  open FILE      put a file on a page
  echo, clear, help, and > FILE to save what a command prints

With a server, this window is a full Linux machine instead.
`
const PROMPT = '\x1b[1;33mworkspace\x1b[0m $ '

/** Splits a command line into words, minding quotes. */
export function words(line: string): string[] {
  const out: string[] = []
  let cur: string | null = null, quote = ''
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (quote) { if (c === quote) quote = ''; else if (c === '\\' && quote === '"' && /["\\]/.test(line[i + 1] ?? '')) cur += line[++i]; else cur += c }
    else if (c === '"' || c === "'") { quote = c; cur ??= '' }
    else if (c === '\\' && i + 1 < line.length) cur = (cur ?? '') + line[++i]
    else if (/\s/.test(c)) { if (cur !== null) out.push(cur); cur = null }
    else if (c === '>') { if (cur !== null) out.push(cur); cur = null; if (line[i + 1] === '>') { out.push('\0>>'); i++ } else out.push('\0>') }
    else cur = (cur ?? '') + c
  }
  if (quote) throw new Error(`Missing closing ${quote}`)
  if (cur !== null) out.push(cur)
  return out
}

export class Shell {
  static all = new Map<string, Shell>()
  private line = ''
  private at = 0
  private history: string[] = []
  private recall = 0
  private worker: Worker | null = null
  private stopJob: (() => void) | null = null
  private busy = false

  constructor(readonly id: string, private write: (s: string) => void) {
    Shell.all.set(id, this)
    write('A small shell in your browser. Python is real: try \x1b[1mpython3 average.py\x1b[0m, or \x1b[1mhelp\x1b[0m.\r\n\r\n' + PROMPT)
  }
  close() { this.stopJob?.(); this.worker?.terminate(); Shell.all.delete(this.id) }

  input(data: string) {
    if (this.busy) { if (data.includes('\x03')) this.interrupt(); return }
    const key: Record<string, () => void> = {
      '\x1b[A': () => this.browse(-1), '\x1b[B': () => this.browse(1),
      '\x1b[C': () => { this.at = Math.min(this.line.length, this.at + 1) }, '\x1b[D': () => { this.at = Math.max(0, this.at - 1) },
      '\x1b[H': () => { this.at = 0 }, '\x1b[F': () => { this.at = this.line.length }, '\x1b[3~': () => { this.line = this.line.slice(0, this.at) + this.line.slice(this.at + 1) },
    }
    if (key[data]) { key[data](); this.redraw(); return }
    if (data.startsWith('\x1b')) return
    for (const c of data.replace(/\r\n?/g, '\r')) {
      if (c === '\r' || c === '\n') {
        const line = this.line
        this.at = line.length; this.redraw()
        this.line = ''; this.at = this.row = 0
        this.write('\r\n')
        void this.run(line).then(() => this.write(PROMPT))
        return // the rest of a paste would land in the running program
      }
      if (c === '\x7f') { if (this.at) { this.line = this.line.slice(0, this.at - 1) + this.line.slice(this.at); this.at-- } }
      else if (c === '\x03') { this.write('^C\r\n' + PROMPT); this.line = ''; this.at = this.row = 0 }
      else if (c === '\x15') { this.line = this.line.slice(this.at); this.at = 0 }
      else if (c === '\x01') this.at = 0
      else if (c === '\x05') this.at = this.line.length
      else if (c === '\x0c') this.write('\x1b[2J\x1b[H')
      else if (c === '\t') this.complete()
      else if (c >= ' ') { this.line = this.line.slice(0, this.at) + c + this.line.slice(this.at); this.at += c.length }
    }
    this.redraw()
  }
  private row = 0
  private redraw() {
    // A long line covers several rows, so go back to its first one before drawing it again.
    const up = (n: number) => (n > 0 ? `\x1b[${n}A` : ''), place = (n: number) => 12 + n // "workspace $ "
    const end = place(this.line.length), cur = place(this.at), wrapped = end % TERM_COLS === 0 ? '\r\n' : ''
    this.write(up(this.row) + '\r\x1b[J' + PROMPT + this.line + wrapped + up(Math.floor(end / TERM_COLS) - Math.floor(cur / TERM_COLS)) + `\x1b[${(cur % TERM_COLS) + 1}G`)
    this.row = Math.floor(cur / TERM_COLS)
  }
  private browse(d: number) {
    this.recall = Math.max(0, Math.min(this.history.length, this.recall + d))
    this.line = this.history[this.recall] ?? ''; this.at = this.line.length
  }
  private complete() {
    const word = this.line.slice(0, this.at).split(' ').pop()!
    const hits = Object.keys(allFiles()).filter((n) => word && n.startsWith(word))
    if (hits.length === 1) { const rest = hits[0].slice(word.length) + ' '; this.line = this.line.slice(0, this.at) + rest + this.line.slice(this.at); this.at += rest.length }
  }
  interrupt() { if (this.stopJob) { this.write('^C\r\n'); this.stopJob() } }

  /** Types a command in for an agent, so everyone sees it. */
  async type(command: string) {
    if (this.busy) throw new Error('The terminal is busy with another program.')
    this.line = command; this.at = command.length; this.redraw()
    this.line = ''; this.at = this.row = 0
    this.write('\r\n')
    const r = await this.run(command)
    this.write(PROMPT)
    return r
  }

  private async run(line: string): Promise<{ output: string; exit: number }> {
    if (!line.trim()) return { output: '', exit: 0 }
    if (this.history.at(-1) !== line) this.history.push(line)
    this.recall = this.history.length
    this.busy = true
    let output = '', target: [string, boolean] | null = null
    const print = (s: string) => { output += s; if (!target) this.write(s.replace(/\r?\n/g, '\r\n')) }
    const fail = (s: string) => { output += s; this.write(s.replace(/\r?\n/g, '\r\n')); return 1 }
    let exit: number
    try {
      const w = words(line), i = w.findIndex((x) => x === '\0>' || x === '\0>>')
      if (i >= 0) {
        if (!w[i + 1] || !FILE_RE.test(w[i + 1])) throw new Error('Give a file name after >')
        target = [w[i + 1], w[i] === '\0>>']
        w.splice(i, 2)
      }
      exit = await this.command(w, print, fail)
      if (target) save(target[0], (target[1] ? allFiles()[target[0]] ?? '' : '') + output)
    } catch (e: any) { exit = fail(e.message + '\n') }
    this.busy = false
    if (output && !output.endsWith('\n') && !target) this.write('\r\n')
    return { output, exit }
  }

  private async command([cmd, ...args]: string[], print: (s: string) => void, fail: (s: string) => number): Promise<number> {
    const files = allFiles()
    const missing = args.find((a) => !a.startsWith('-') && !(a in files))
    switch (cmd) {
      case undefined: return 0
      case 'help': print(HELP); return 0
      case 'clear': this.write('\x1b[2J\x1b[3J\x1b[H'); return 0
      case 'pwd': print('/workspace\n'); return 0
      case 'echo': print(args.join(' ') + '\n'); return 0
      case 'true': return 0
      case 'false': return 1
      case 'ls': print(Object.keys(files).sort().join('\n') + (Object.keys(files).length ? '\n' : '')); return 0
      case 'cat': case 'rm': case 'open': {
        if (!args.length) return fail(`${cmd}: give a file name\n`)
        if (missing) return fail(`${cmd}: ${missing}: there is no such file\n`)
        for (const a of args) {
          if (cmd === 'cat') print(files[a])
          else if (cmd === 'rm') remove(a)
          else Shell.openPage(a, files[a])
        }
        return 0
      }
      case 'python': case 'python3': case 'node': {
        let name = args[0]
        const send = { ...files }
        if (!name) return fail(`${cmd}: give a file to run, for example ${cmd} ${cmd === 'node' ? 'app.js' : 'average.py'}\n`)
        const inline = name === (cmd === 'node' ? '-e' : '-c')
        if (inline) { name = '.line'; send[name] = args[1] ?? '' } else if (!(name in files)) return fail(`${cmd}: ${name}: there is no such file\n`)
        return this.program(cmd === 'node' ? 'js' : 'python', name, inline ? ['-c', ...args.slice(2)] : args, send, print)
      }
      default: return fail(`${cmd}: not in this small shell. Type help to see what is.\n`)
    }
  }

  static openPage: (name: string, text: string) => void = () => {}
  private static loaded = false
  private program(lang: 'python' | 'js', name: string, argv: string[], files: Record<string, string>, print: (s: string) => void): Promise<number> {
    if (lang === 'python' && !Shell.loaded) this.write('\x1b[2mFetching Python (about 5 MB, once)…\x1b[0m')
    const first = lang === 'python' && !Shell.loaded
    const worker = (this.worker ??= new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }))
    return new Promise((ok) => {
      let printed = 0, cleared = !first
      const clear = () => { if (!cleared) { cleared = true; this.write('\r\x1b[K') } }
      const end = (code: number) => { clear(); this.stopJob = null; worker.onmessage = worker.onerror = null; ok(code) }
      const stop = (code: number) => { worker.terminate(); this.worker = null; end(code) }
      this.stopJob = () => stop(130)
      worker.onerror = (e) => { print(`Could not run this here: ${e.message}\n`); stop(1) }
      worker.onmessage = ({ data }) => {
        if (data.out) {
          clear()
          printed += data.out.length
          print(data.out)
          if (printed > 2_000_000) { print('\nStopped: too much output.\n'); stop(1) }
        }
        if (data.exit === undefined) return
        if (lang === 'python') Shell.loaded = true
        if (data.files) for (const [n, t] of Object.entries(data.files as Record<string, string>)) if (n !== '.line' && FILE_RE.test(n) && t !== files[n] && t.length < 500_000) save(n, t)
        end(data.exit)
      }
      worker.postMessage({ base: new URL('.', document.baseURI).href, lang, name, argv, files })
    })
  }
}
