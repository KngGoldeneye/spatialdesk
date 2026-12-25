/** Runs Python and JavaScript off the main thread, so an endless loop can be stopped by ending the worker. */
type Job = { base: string; lang: 'python' | 'js'; name: string; argv: string[]; files: Record<string, string> }
const send = (m: { out?: string; exit?: number; files?: Record<string, string> }) => postMessage(m)
// One message for each print would bury the page, so gather output and pass it on in batches.
let held = '', sentAt = 0
const flush = () => { if (held) send({ out: held }); held = ''; sentAt = performance.now() }
const say = (s: string) => { held += s; if (held.length > 8192 || performance.now() - sentAt > 40) flush() }
let python: Promise<any> | null = null

const RUN = `
import os, runpy, sys, traceback, types
def _run(name, argv):
    for k, m in list(sys.modules.items()):   # another page may have changed since
        if (getattr(m, "__file__", None) or "").startswith("/workspace/"): del sys.modules[k]
    sys.argv = list(argv)
    path = "/workspace/" + name
    main = types.ModuleType("__main__"); main.__file__ = path
    before = sys.modules["__main__"]; sys.modules["__main__"] = main
    try:
        with open(path) as f: exec(compile(f.read(), path, "exec"), main.__dict__)
        return 0
    except SystemExit as e:
        if e.code is None or isinstance(e.code, int): return e.code or 0
        print(e.code, file=sys.stderr); return 1
    except BaseException as e:
        traceback.print_exception(type(e), e, e.__traceback__ and e.__traceback__.tb_next); return 1
    finally:
        sys.modules["__main__"] = before
        sys.stdout.flush(); sys.stderr.flush()
if "/workspace" not in sys.path: sys.path.insert(0, "/workspace")
sys.dont_write_bytecode = True
`

async function start(base: string) {
  const { loadPyodide } = await import(/* @vite-ignore */ base + 'pyodide/pyodide.mjs')
  const py = await loadPyodide({ indexURL: base + 'pyodide/' })
  const text = new TextDecoder()
  const write = (b: Uint8Array) => { say(text.decode(b, { stream: true })); return b.length }
  py.setStdout({ write, isatty: true }); py.setStderr({ write, isatty: true }); py.setStdin({ stdin: () => null })
  py.FS.mkdirTree('/workspace')
  py.runPython(RUN)
  return py
}

async function runPython(j: Job) {
  const py = await (python ??= start(j.base))
  const at = (n: string) => '/workspace/' + n
  for (const n of py.FS.readdir('/workspace')) if (py.FS.isFile(py.FS.stat(at(n)).mode)) py.FS.unlink(at(n))
  for (const [n, t] of Object.entries(j.files)) py.FS.writeFile(at(n), t)
  py.FS.chdir('/workspace')
  const run = py.globals.get('_run'), argv = py.toPy(j.argv)
  const exit = run(j.name, argv)
  run.destroy(); argv.destroy()
  const files: Record<string, string> = {}
  for (const n of py.FS.readdir('/workspace')) if (py.FS.isFile(py.FS.stat(at(n)).mode)) files[n] = py.FS.readFile(at(n), { encoding: 'utf8' })
  return { exit, files }
}

async function runJs(j: Job) {
  const show = (v: unknown) => { try { return typeof v === 'string' ? v : v instanceof Error ? String(v.stack) : typeof v === 'object' ? JSON.stringify(v, null, 2) : String(v) } catch { return String(v) } }
  const log = (...a: unknown[]) => say(a.map(show).join(' ') + '\n')
  try {
    await new (Object.getPrototypeOf(async () => {}).constructor)('console', j.files[j.name])({ log, info: log, debug: log, warn: log, error: log })
    return { exit: 0, files: j.files }
  } catch (e) { log(`Uncaught ${e}`); return { exit: 1, files: j.files } }
}

onmessage = async ({ data }: MessageEvent<Job>) => {
  try {
    const result = await (data.lang === 'python' ? runPython(data) : runJs(data))
    flush()
    send(result)
  }
  catch (e) { python = null; send({ out: `Could not start: ${e}\n`, exit: 1 }) }
}
