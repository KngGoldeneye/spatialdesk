import * as Y from 'yjs'
import owl from '../../shared/owl.json'
import { WHITEBOARD_INKS } from '../../shared/protocol.ts'
import { doc, windows, type Win } from '../net.ts'
import { Shell } from './shell.ts'

/** What an agent can do with no language model, as in agent/brains.py: run things, fix simple Python slips, and draw one owl. */
const HELP = 'I have no language model here, so I know three things: I can fix simple Python mistakes (hand me a page and say: fix this), run a command (say: run `ls`), and draw an owl. Start a server and connect a model, and I can do far more.'
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const stopped = new Set<string>()

/** Turns a Python error into a corrected page, or null. */
export function suggest(source: string, output: string, file: string): [string, string] | null {
  const lines = source.split('\n'), name = file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const at = [...output.matchAll(new RegExp(`File "[^"\\n]*${name}", line (\\d+)`, 'g'))].map((m) => Number(m[1])).pop()
  if (!at || at > lines.length) return null
  if (output.includes("expected ':'")) {
    const [, code, comment] = lines[at - 1].match(/^(.*?)(\s{2,}#.*)?$/)!
    lines[at - 1] = code.trimEnd() + ':' + (comment ?? '')
    return [lines.join('\n'), `added the missing colon on line ${at}`]
  }
  const m = output.match(/(?:name|has no attribute) '(\w+)'.*Did you mean: '\.?(\w+)'\?/)
  if (!m || !new RegExp(`\\b${m[1]}\\b`).test(lines[at - 1])) return null
  lines[at - 1] = lines[at - 1].replace(new RegExp(`\\b${m[1]}\\b`, 'g'), m[2])
  return [lines.join('\n'), `changed “${m[1]}” to “${m[2]}” on line ${at}`]
}

export function stop(id: string) {
  const me = windows.get(id)
  if (!me || me.get('status') === 'idle') return
  stopped.add(id)
  Shell.all.get(me.get('at'))?.interrupt()
}

export async function ask(id: string, by: string, text: string, spawn: (type: 'terminal' | 'whiteboard') => string) {
  const me = windows.get(id)!
  if (me.get('status') !== 'idle') return
  stopped.delete(id)
  const check = () => { if (stopped.has(id) || !windows.has(id)) throw new Error('Stopped.') }
  const note = (role: string, body: string) => {
    const m = new Y.Map<any>([['role', role], ['by', role === 'user' ? by : ''], ['text', new Y.Text(body)]])
    me.get('messages').push([m])
    return m.get('text') as Y.Text
  }
  const say = async (body: string) => { const t = note('agent', ''); for (const w of body.match(/\S+\s*/g) ?? []) { t.insert(t.length, w); await sleep(18) } }
  const visit = async (win: string, status: string) => { check(); doc.transact(() => { me.set('at', win); me.set('status', status) }); await sleep(700); check() }
  const pick = (type: string): [string, Win] | undefined => {
    const all = [...windows].filter(([, w]) => w.get('type') === type)
    return all.find(([k]) => me.get('holding').has(k)) ?? all[0]
  }
  const run = async (command: string) => {
    const term = pick('terminal')?.[0] ?? spawn('terminal')
    note('tool', '$ ' + command)
    await visit(term, 'running')
    const shell = Shell.all.get(term)
    if (!shell) throw new Error('That terminal is not ready yet. Ask me again in a moment.')
    const r = await shell.type(command)
    check()
    return r
  }

  note('user', text)
  me.set('status', 'reading')
  try {
    const command = text.match(/\brun\s+`([^`]+)`/i)
    if (command) {
      const { exit } = await run(command[1])
      return await say(exit === 0 ? 'Done. It exited cleanly.' : `It ended with exit code ${exit}.`)
    }
    if (/\b(draw|sketch|doodle|paint)\b/i.test(text)) {
      if (!/\bowls?\b/i.test(text)) return await say('An owl is the only thing I can draw from memory. With a language model I could try that.')
      const board = pick('whiteboard')?.[0] ?? spawn('whiteboard')
      note('tool', `Drew on ${windows.get(board)!.get('title')}`)
      await visit(board, 'drawing')
      for (const s of owl) {
        const m = new Y.Map<any>([['color', WHITEBOARD_INKS[s.color as keyof typeof WHITEBOARD_INKS]], ['points', Y.Array.from(s.points)]])
        const strokes = windows.get(board)?.get('strokes')
        if (!strokes) throw new Error('The whiteboard was closed while I was drawing.')
        strokes.push([m])
        await sleep(60); check()
      }
      return await say('There you are. A self-portrait, in a way.')
    }
    if (!/\b(fix|debug|run|repair|broken|bug|error|works?)\b/i.test(text)) return await say(HELP)
    const docs = [...windows].filter(([, w]) => w.get('type') === 'document' && w.get('title').endsWith('.py'))
    const page = docs.find(([, w]) => text.includes(w.get('title'))) ?? docs.find(([k]) => me.get('holding').has(k))
    if (!page) return await say('Hand me a Python page first: drag it by its yellow handle and drop it on me.')
    const [pid, w] = page, name = w.get('title') as string, fixes: string[] = []
    for (let i = 0; i < 6; i++) {
      const { output, exit } = await run('python3 ' + name)
      if (exit === 0) return await say(fixes.length ? `${name} runs now. I ${fixes.join(', and ')}.` : `${name} ran without errors.`)
      note('tool', 'Read ' + name)
      await visit(pid, 'reading')
      const body: Y.Text = w.get('text'), fix = suggest(body.toString(), output, name)
      if (!fix) return await say(`It fails with “${output.trim().split('\n').pop()}”. That one needs a language model, and I have none here.`)
      note('tool', 'Edited ' + name)
      me.set('status', 'writing')
      doc.transact(() => { body.delete(0, body.length); body.insert(0, fix[0]) })
      await sleep(600)
      fixes.push(fix[1])
    }
    await say('I fixed several mistakes but it still fails. This needs a closer look than I can give it without a model.')
  } catch (e: any) { if (windows.has(id)) note('agent', e.message) }
  finally { stopped.delete(id); if (windows.has(id)) doc.transact(() => { me.set('status', 'idle'); me.set('at', null) }) }
}
