import { spawn, type ChildProcess } from 'node:child_process'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import * as Y from 'yjs'
import { config } from './config.ts'
import { FACE, NOTE_COLORS, WHITEBOARD_HEADER, WHITEBOARD_INKS } from '../shared/protocol.ts'
import { applyDiff, sharedEnds, splits } from './files.ts'
import type { Room } from './room.ts'
import { COLS, isRef, MAX_CELL, ROWS, workOut } from '../shared/sheet.ts'
import { BOARD_COLUMNS } from '../shared/windows.ts'

/**
 * The agents think in Python (agent/main.py) and act through this file.
 * Python long-polls for work, then calls tools here. Tools edit the same shared document people
 * edit, so an agent typing is just one more collaborator.
 */
interface Job { id: string; room: Room; agent: string; stopped: boolean; msg: Y.Map<any> | null; started: number }

const token = randomBytes(24).toString('hex')
const jobs = new Map<string, Job>()
const queue: object[] = []
let waiting: ((job: object | null) => void) | null = null
let child: ChildProcess | null = null
let brainName = 'starting'
let onBrain: (b: string) => void = () => {}
export const brain = () => brainName
export const busy = (room: Room) => [...jobs.values()].some((j) => j.room === room)

export function startWorker(url: string, brainChanged: (b: string) => void) {
  onBrain = brainChanged
  if (!config.agent) { setBrain('off'); return }
  let stopping = false
  const launch = () => {
    const c = child = spawn(process.env.PYTHON ?? 'python3', [new URL('../agent/main.py', import.meta.url).pathname], {
      stdio: ['ignore', 'inherit', 'inherit'], env: { ...process.env, SPATIALDESK_URL: url, SPATIALDESK_AGENT_TOKEN: token },
    })
    let ended = false
    const down = (why: string) => {
      if (ended) return
      ended = true
      waiting?.(null); waiting = null
      queue.length = 0
      for (const j of [...jobs.values()]) finish(j, 'I stopped unexpectedly before finishing. Ask me again.')
      setBrain('off')
      if (stopping) return
      console.error(`Agent process ${why}. Restarting in 3 seconds.`)
      setTimeout(launch, 3000).unref()
    }
    c.on('error', (e) => down(`could not start (${e.message})`))
    c.on('exit', (code) => down(`exited with ${code}`))
  }
  launch()
  return () => { stopping = true; child?.kill() }
}
function setBrain(b: string) { if (b !== brainName) { brainName = b; onBrain(b) } }

const agentWin = (room: Room, id: string) => {
  const w = room.windows.get(id)
  return w?.get('type') === 'agent' ? w : null
}

function say(win: Y.Map<any>, role: 'user' | 'agent' | 'tool', text: string, by = '') {
  const m = new Y.Map<any>()
  m.set('role', role); m.set('by', by); m.set('text', new Y.Text(text))
  const log: Y.Array<Y.Map<any>> = win.get('messages')
  log.push([m])
  if (log.length > 200) log.delete(0, log.length - 200)
  return m
}

export function ask(room: Room, id: string, by: string, text: string) {
  const win = agentWin(room, id)
  if (!win || !text.trim()) return
  if ([...jobs.values()].some((j) => j.room === room && j.agent === id)) return
  const history = (win.get('messages') as Y.Array<Y.Map<any>>).toArray().slice(-30)
    .map((m) => ({ role: m.get('role'), text: m.get('text').toString() })).filter((m) => m.role !== 'tool')
  say(win, 'user', text, by)
  if (brainName === 'off') {
    say(win, 'agent', 'The agent process is not running, so I cannot work right now. Check the server log.')
    return
  }
  const job: Job = { id: randomBytes(8).toString('hex'), room, agent: id, stopped: false, msg: null, started: Date.now() }
  jobs.set(job.id, job)
  win.set('status', 'reading')
  const payload = { job: job.id, name: win.get('title'), by, text, history, room: describe(room, id) }
  if (waiting) { waiting(payload); waiting = null } else queue.push(payload)
}

export function stop(room: Room, id: string) {
  for (const j of jobs.values()) if (j.room === room && j.agent === id && !j.stopped) {
    j.stopped = true
    const at = agentWin(room, id)?.get('at')
    if (at && room.windows.get(at)?.get('type') === 'terminal') room.terminal(at)?.interrupt()
    finish(j, 'Stopped.')
  }
}

function finish(job: Job, last?: string) {
  if (!jobs.delete(job.id)) return
  const win = agentWin(job.room, job.agent)
  if (!win) return
  if (last) say(win, 'agent', last)
  win.set('status', 'idle')
  win.set('at', null)
}

function tally(w: Y.Map<any>) {
  const votes = [...(w.get('votes') as Y.Map<string>).values()]
  return (w.get('options') as Y.Array<Y.Map<any>>).toArray().map((o) => ({ answer: o.get('text'), votes: votes.filter((v) => v === o.get('id')).length }))
}

const list = (w: Y.Map<any>, key: string) => (w.get(key) as Y.Array<Y.Map<any>>).toArray().filter((c) => c instanceof Y.Map).slice(0, 100)

function describe(room: Room, agentId: string) {
  const held: Y.Map<any> | undefined = room.windows.get(agentId)?.get('holding')
  return [...room.windows.entries()].filter(([id]) => id !== agentId).map(([id, w]) => ({
    id, type: w.get('type'), title: w.get('title'), handed_to_you: !!held?.has(id),
    ...(w.get('type') === 'note' && { text: clip(w.get('text').toString(), 600) }),
    ...(w.get('type') === 'checklist' && { items: (w.get('items') as Y.Array<Y.Map<any>>).toArray().slice(0, 100).map((i) => `${i.get('done') ? '[x]' : '[ ]'} ${i.get('text')}`) }),
    ...(w.get('type') === 'poll' && { question: w.get('question'), answers: tally(w) }),
    ...(w.get('type') === 'board' && { cards: list(w, 'cards').map((c) => `${BOARD_COLUMNS[c.get('col')] ?? BOARD_COLUMNS[0]}: ${c.get('text')}`) }),
    ...(w.get('type') === 'flashcards' && { cards: list(w, 'cards').map((c) => `${c.get('front')} / ${c.get('back')}`) }),
    ...(w.get('type') === 'calendar' && { events: [...(w.get('events') as Y.Map<Y.Map<any>>).values()].filter((e) => e instanceof Y.Map).slice(0, 100).map((e) => `${e.get('day')}: ${e.get('text')}`).sort() }),
    ...(w.get('type') === 'table' && { cells: Object.fromEntries([...(w.get('cells') as Y.Map<string>)].filter(([k, v]) => isRef(k) && v)) }),
    ...(w.get('type') === 'browser' && { url: w.get('url') }),
  }))
}

// ---- tools ---------------------------------------------------------------------------------------

const BOARD = [FACE.whiteboard[0], FACE.whiteboard[1] - WHITEBOARD_HEADER]
type Args = Record<string, any>
const str = (a: Args, k: string) => {
  if (typeof a[k] !== 'string') throw new Error(`"${k}" is required and must be a string`)
  return a[k] as string
}

function resolve(job: Job, ref: string, type: string): [string, Y.Map<any>] {
  const all = [...job.room.windows.entries()].filter(([, w]) => w.get('type') === type)
  const hit = all.find(([id]) => id === ref) ?? all.find(([, w]) => w.get('title') === ref)
  if (!hit) throw new Error(`There is no ${type} "${ref}". Available: ${all.map(([id, w]) => `${w.get('title')} (${id})`).join(', ') || 'none'}`)
  return hit
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const clip = (s: string, n = 12_000) => (s.length > n ? `${s.slice(0, n / 2)}\n[... ${s.length - n} characters left out ...]\n${s.slice(-n / 2)}` : s)

function goTo(job: Job, winId: string, status: string) {
  const w = agentWin(job.room, job.agent)
  w?.set('at', winId); w?.set('status', status)
}

/** Types into a document at a readable pace. Positions are relative, so people can edit alongside. */
async function typeInto(job: Job, text: Y.Text, at: number, removed: number, inserted: string) {
  const doc = job.room.doc
  if (removed) text.delete(at, removed)
  const step = Math.max(2, Math.ceil(inserted.length / 60))
  let cursor = Y.createRelativePositionFromTypeIndex(text, at, -1)
  for (let i = 0, end = 0; i < inserted.length; i = end) {
    end = i + step
    if (splits(inserted, end)) end++
    if (i) await sleep(25)
    if (job.stopped) throw new Error('Stopped.')
    const pos = Y.createAbsolutePositionFromRelativePosition(cursor, doc)
    if (!pos) throw new Error('The document was closed while I was typing.')
    const piece = inserted.slice(i, end)
    text.insert(pos.index, piece)
    cursor = Y.createRelativePositionFromTypeIndex(text, pos.index + piece.length, -1)
  }
  job.room.files.flush()
}

const tools: Record<string, (job: Job, a: Args) => Promise<unknown> | unknown> = {
  list_room: (job) => describe(job.room, job.agent),

  read_document(job, a) {
    const [id, w] = resolve(job, str(a, 'document'), 'document')
    goTo(job, id, 'reading')
    return clip(w.get('text').toString(), 60_000)
  },

  async edit_document(job, a) {
    const [id, w] = resolve(job, str(a, 'document'), 'document')
    const [from, to] = [str(a, 'old_text'), str(a, 'new_text')]
    const text: Y.Text = w.get('text')
    const body = text.toString()
    if (!from) throw new Error('old_text is empty. Use write_document to replace everything.')
    const at = body.indexOf(from)
    if (at < 0) throw new Error('old_text was not found. Read the document again: someone may have changed it.')
    if (body.indexOf(from, at + 1) >= 0) throw new Error('old_text appears more than once. Include more of the surrounding text.')
    goTo(job, id, 'writing')
    // Leave the unchanged ends alone.
    const [p, s] = sharedEnds(from, to)
    await typeInto(job, text, at + p, from.length - p - s, to.slice(p, to.length - s))
    return 'Edited.'
  },

  async write_document(job, a) {
    const [id, w] = resolve(job, str(a, 'document'), 'document')
    goTo(job, id, 'writing')
    const text: Y.Text = w.get('text')
    if (!text.length) await typeInto(job, text, 0, 0, str(a, 'content'))
    else { applyDiff(text, str(a, 'content'), 'agent'); job.room.files.flush() }
    return 'Written.'
  },

  async create_document(job, a) {
    const name = str(a, 'name'), content = str(a, 'content')
    if ([...job.room.windows.values()].some((w) => w.get('type') === 'document' && w.get('title') === name)) {
      throw new Error(`"${name}" is already open. Use edit_document or write_document.`)
    }
    if (job.room.windows.size >= 60) throw new Error('The room is full. Close some windows first.')
    const id = job.room.addWindow('document', { ...job.room.spotBeside(job.agent), title: name, by: agentWin(job.room, job.agent)?.get('title') })
    const w = job.room.windows.get(id)!
    goTo(job, id, 'writing')
    await sleep(500)
    // An empty page takes on the contents of an existing file of that name, so replace, not append.
    const text: Y.Text = w.get('text')
    if (text.length) applyDiff(text, content, 'agent')
    else await typeInto(job, text, 0, 0, content)
    job.room.files.flush()
    return { document: id, name: w.get('title') }
  },

  async add_note(job, a) {
    const content = str(a, 'text')
    if (content.length > 600) throw new Error('A note holds 600 characters at most. Use create_document for more.')
    if (job.room.windows.size >= 60) throw new Error('The room is full. Close some windows first.')
    const color = NOTE_COLORS[(a.color ?? 'Yellow') as keyof typeof NOTE_COLORS]
    if (!color) throw new Error(`"color" must be one of ${Object.keys(NOTE_COLORS).join(', ')}`)
    const id = job.room.addWindow('note', { ...job.room.spotBeside(job.agent), title: 'Note', color, by: agentWin(job.room, job.agent)?.get('title') })
    goTo(job, id, 'writing')
    await sleep(500)
    await typeInto(job, job.room.windows.get(id)!.get('text'), 0, 0, content)
    return { note: id }
  },

  async make_checklist(job, a) {
    const items = a.items
    if (!Array.isArray(items) || !items.length || items.length > 50 || !items.every((i) => typeof i === 'string' && i.trim() && i.length <= 200)) throw new Error('"items" must be 1 to 50 short texts')
    if (job.room.windows.size >= 60) throw new Error('The room is full. Close some windows first.')
    const id = job.room.addWindow('checklist', { ...job.room.spotBeside(job.agent), title: str(a, 'title').slice(0, 60) || 'To do', by: agentWin(job.room, job.agent)?.get('title') })
    goTo(job, id, 'writing')
    await sleep(500)
    for (const text of items) {
      if (job.stopped || !job.room.windows.has(id)) throw new Error('Stopped.')
      ;(job.room.windows.get(id)!.get('items') as Y.Array<Y.Map<any>>).push([new Y.Map<any>([['text', text.trim()], ['done', false]])])
      await sleep(120)
    }
    return { checklist: id }
  },

  async make_table(job, a) {
    const rows = a.rows
    if (!Array.isArray(rows) || !rows.length || rows.length > ROWS || !rows.every((r) => Array.isArray(r) && r.length <= COLS.length && r.every((c) => ['string', 'number'].includes(typeof c) && String(c).length <= MAX_CELL))) throw new Error(`"rows" must be 1 to ${ROWS} lists of at most ${COLS.length} short texts or numbers`)
    if (job.room.windows.size >= 60) throw new Error('The room is full. Close some windows first.')
    const id = job.room.addWindow('table', { ...job.room.spotBeside(job.agent), title: str(a, 'title').slice(0, 60) || 'Table', by: agentWin(job.room, job.agent)?.get('title') })
    goTo(job, id, 'writing')
    await sleep(500)
    for (const [r, row] of rows.entries()) {
      const w = job.room.windows.get(id)
      if (job.stopped || !w) throw new Error('Stopped.')
      job.room.doc.transact(() => row.forEach((c: unknown, i: number) => { if (c !== '') (w.get('cells') as Y.Map<string>).set(COLS[i] + (r + 1), String(c)) }))
      await sleep(150)
    }
    const cells = job.room.windows.get(id)?.get('cells') as Y.Map<string> | undefined
    return { table: id, shows: cells ? Object.fromEntries([...workOut((k) => cells.get(k) ?? '')].map(([k, v]) => [k, v.wrong ?? v.text])) : {} }
  },

  async make_flashcards(job, a) {
    const cards = a.cards, ok = (v: unknown) => typeof v === 'string' && !!v.trim() && v.length <= 200
    if (!Array.isArray(cards) || !cards.length || cards.length > 50 || !cards.every((c) => ok(c?.front) && ok(c?.back))) throw new Error('"cards" must be 1 to 50 items, each with a short "front" and "back"')
    if (job.room.windows.size >= 60) throw new Error('The room is full. Close some windows first.')
    const id = job.room.addWindow('flashcards', { ...job.room.spotBeside(job.agent), title: str(a, 'title').slice(0, 60) || 'Flashcards', by: agentWin(job.room, job.agent)?.get('title') })
    goTo(job, id, 'writing')
    ;(job.room.windows.get(id)!.get('cards') as Y.Array<Y.Map<any>>).push(cards.map((c) => new Y.Map<any>([['front', c.front.trim()], ['back', c.back.trim()]])))
    await sleep(700)
    return { flashcards: id }
  },

  async run_command(job, a) {
    const command = str(a, 'command')
    let id: string
    if (a.terminal) [id] = resolve(job, a.terminal, 'terminal')
    else {
      const held: Y.Map<any> = agentWin(job.room, job.agent)!.get('holding')
      const all = [...job.room.windows.entries()].filter(([, w]) => w.get('type') === 'terminal').map(([k]) => k)
      id = all.find((k) => held.has(k)) ?? all[0] ?? job.room.addWindow('terminal', { ...job.room.spotBeside(job.agent), title: 'Terminal' })
    }
    goTo(job, id, 'running')
    const term = job.room.terminal(id)
    if (!term) throw new Error('This room has as many terminals running as it allows.')
    await sleep(350) // let the clip reach the window before it types
    const secs = Math.min(Math.max(Number(a.timeout_seconds) || 60, 1), 300)
    const r = await term.run(command, secs * 1000)
    return { exit_code: r.exitCode, output: clip(r.output), ...(r.timedOut && { note: `Still running after ${secs} seconds. Use read_terminal to check on it.` }) }
  },

  read_terminal(job, a) {
    const [id] = resolve(job, str(a, 'terminal'), 'terminal')
    goTo(job, id, 'reading')
    return clip(job.room.terminal(id)?.text(200) ?? '')
  },

  read_whiteboard(job, a) {
    const [id, w] = resolve(job, str(a, 'whiteboard'), 'whiteboard')
    goTo(job, id, 'reading')
    const strokes = (w.get('strokes') as Y.Array<Y.Map<any>>).toArray()
      .map((s) => ({ color: s.get('color'), points: (s.get('points') as Y.Array<number>).toArray().map(Math.round) }))
    return { width: BOARD[0], height: BOARD[1], strokes: clip(JSON.stringify(strokes), 30_000) }
  },

  async draw(job, a) {
    const [id, w] = resolve(job, str(a, 'whiteboard'), 'whiteboard')
    if (!Array.isArray(a.strokes) || !a.strokes.length) throw new Error('"strokes" must be a list with at least one stroke')
    if (a.strokes.length > 150) throw new Error('Draw at most 150 strokes at a time.')
    // Check everything first, so a mistake never leaves half a drawing.
    const plan = a.strokes.map((s: any, i: number) => {
      const p = s?.points
      if (!Array.isArray(p) || p.length < 2 || p.length % 2 || p.length > 800 || !p.every(Number.isFinite)) {
        throw new Error(`Stroke ${i + 1}: "points" must be a flat list x1, y1, x2, y2, ... of at most 400 points`)
      }
      const color = WHITEBOARD_INKS[(s.color ?? 'Black') as keyof typeof WHITEBOARD_INKS]
      if (!color) throw new Error(`Stroke ${i + 1}: "color" must be one of ${Object.keys(WHITEBOARD_INKS).join(', ')}`)
      return { color, points: p.map((n: number, k: number) => Math.min(Math.max(n, 0), BOARD[k % 2])) }
    })
    goTo(job, id, 'drawing')
    await sleep(500)
    const strokes: Y.Array<Y.Map<any>> = w.get('strokes')
    const pause = Math.min(60, 6000 / plan.length)
    for (const s of plan) {
      if (job.stopped || !job.room.windows.has(id)) throw new Error('The drawing was interrupted.')
      const m = new Y.Map<any>()
      m.set('color', s.color)
      m.set('points', Y.Array.from(s.points))
      strokes.push([m])
      await sleep(pause)
    }
    return `Drew ${plan.length} strokes.`
  },

  /** Everything with words in it, for the Python side to index and search. */
  corpus: (job) => [...job.room.windows.entries()].flatMap(([id, w]) => {
    const type = w.get('type')
    const text = type === 'document' || type === 'note' ? w.get('text').toString() : type === 'terminal' ? job.room.terminal(id)?.text(500) ?? '' : ''
    return text.trim() ? [{ id, type, title: w.get('title'), text: text.slice(0, 200_000) }] : []
  }),
}

// ---- HTTP bridge ---------------------------------------------------------------------------------

const authorised = (req: IncomingMessage) => {
  const got = Buffer.from(req.headers.authorization ?? ''), want = Buffer.from('Bearer ' + token)
  return got.length === want.length && timingSafeEqual(got, want)
}

async function body(req: IncomingMessage): Promise<any> {
  const parts: Buffer[] = []
  let size = 0
  for await (const p of req) { size += p.length; if (size > 8 << 20) throw new Error('too large'); parts.push(p) }
  return parts.length ? JSON.parse(Buffer.concat(parts).toString()) : {}
}

export async function handle(req: IncomingMessage, res: ServerResponse, route: string) {
  const reply = (code: number, data: unknown) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(data)) }
  if (!authorised(req) || req.method !== 'POST') return reply(403, { error: 'forbidden' })
  const b = await body(req)

  if (route === 'hello') { setBrain(String(b.brain)); return reply(200, {}) }
  if (route === 'next') {
    const ready = queue.shift()
    if (ready) return reply(200, ready)
    const job = await new Promise<object | null>((ok) => {
      const mine = (j: object | null) => { clearTimeout(t); ok(j) }
      const t = setTimeout(() => { if (waiting === mine) waiting = null; ok(null) }, 25_000)
      res.on('close', () => { if (waiting === mine) { waiting = null; mine(null) } })
      waiting = mine
    })
    return reply(200, job ?? {})
  }

  const job = jobs.get(b.job)
  const win = job && agentWin(job.room, job.agent)
  if (job && !win) jobs.delete(job.id) // the agent was removed from the room mid-task
  if (!job || !win) return reply(410, { error: 'This job was stopped.' })
  if (route === 'text') {
    if (!job.msg) job.msg = say(win, 'agent', '')
    const t: Y.Text = job.msg.get('text')
    t.insert(t.length, String(b.text))
    return reply(200, {})
  }
  if (route === 'done') { finish(job); return reply(200, {}) }
  if (route === 'tool') {
    const tool = Object.hasOwn(tools, b.name) ? tools[b.name] : null
    if (!tool) return reply(200, { error: `There is no tool called "${b.name}".` })
    job.msg = null
    if (b.label) say(win, 'tool', String(b.label).slice(0, 300))
    try {
      const result = await tool(job, b.args ?? {})
      return reply(jobs.has(job.id) ? 200 : 410, { result })
    } catch (e: any) { return reply(200, { error: e.message }) }
  }
  reply(404, { error: 'not found' })
}
