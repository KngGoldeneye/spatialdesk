import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { WebSocket } from 'ws'
import * as Y from 'yjs'
import { decodePose, encodePose } from '../shared/protocol.ts'
import { Desk, KEY, until } from './helpers.ts'

const desk = new Desk()
beforeAll(() => desk.start({ SPATIALDESK_SANDBOX: 'local', SPATIALDESK_HEARTBEAT_MS: '1000', SPATIALDESK_DOC_MB: '2', CODESPACE_NAME: 'happy-owl', GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN: 'app.github.dev' }))
afterAll(() => desk.stop())
const file = (room: string, name: string) => path.join(desk.data, 'rooms', room, 'workspace', name)

const closeCode = (url: string, headers = {}) => new Promise<number | string>((ok) => {
  const ws = new WebSocket(url, { headers })
  ws.on('close', (c) => ok(c)); ws.on('unexpected-response', (_q, r) => ok(r.statusCode!)); ws.on('error', () => {})
})

test('the door is locked: wrong key, other websites and bad room names are turned away', async () => {
  for (const kind of ['sync', 'presence', 'term']) {
    expect(await closeCode(`${desk.ws}/${kind}/test`)).toBe(4003)
    expect(await closeCode(`${desk.ws}/${kind}/test?key=nope`)).toBe(4003)
    expect(await closeCode(`${desk.ws}/${kind}/test?key=${KEY}`, { origin: 'https://evil.example' })).toBe(403)
  }
  // Codespaces rewrites Host, so its public address must be let in by name, and only that one.
  const origin = `https://happy-owl-${desk.port}.app.github.dev`
  expect(desk.log).toContain(`${origin}/#room=studio`)
  expect(await closeCode(`${desk.ws}/sync/test?key=nope`, { origin })).toBe(4003)
  expect(await closeCode(`${desk.ws}/sync/test?key=nope`, { origin: origin.replace('happy', 'evil') })).toBe(403)
  expect(await closeCode(`${desk.ws}/sync/..%2f..?key=${KEY}`)).toBe(404)
  expect((await fetch(`http://127.0.0.1:${desk.port}/agent/next`, { method: 'POST' })).status).toBe(403)
  expect((await fetch(`http://127.0.0.1:${desk.port}/..%2f..%2fpackage.json`)).status).toBe(404)
})

test('two people typing in the same place at once end up with the same text', async () => {
  const [a, b] = [await desk.join('crdt'), await desk.join('crdt')]
  const [id] = a.find('document')
  const [ta, tb] = [a, b].map((r) => r.windows.get(id)!.get('text') as Y.Text)
  for (let i = 0; i < 40; i++) { ta.insert(0, 'a'); tb.insert(0, 'b'); if (i % 10 === 0) await new Promise((r) => setTimeout(r, 5)) }
  await until(() => ta.length === tb.length && ta.toString() === tb.toString() && ta.toString().split('def ')[0].match(/[ab]/g)!.length >= 80, 'convergence')
})

test('a pin looks the way its owner chose, and nonsense becomes a plain pin', async () => {
  const [a, b] = [await desk.socket('/presence/looks'), await desk.socket('/presence/looks')]
  const seen = (n: string) => until(() => { const m = b.got.filter((g) => typeof g === 'string' && g.includes(`"name":"${n}"`)).at(-1); return m && JSON.parse(m).peer }, n)
  a.ws.send(JSON.stringify({ t: 'me', name: 'Fancy', color: '#12ab9f', look: { shape: 'gem', hat: 'crown', face: 'cool', finish: 'dots', extra: 1 } }))
  expect(await seen('Fancy')).toMatchObject({ color: '#12ab9f', look: { shape: 'gem', hat: 'crown', face: 'cool', finish: 'dots' } })
  a.ws.send(JSON.stringify({ t: 'me', name: 'Odd', color: 'url(x)', look: { shape: { a: 1 }, hat: '<b>', face: null } }))
  expect(await seen('Odd')).toMatchObject({ color: '#d8432f', look: { shape: 'classic', hat: 'none', face: 'bright', finish: 'glossy' } })
  a.ws.send(JSON.stringify({ t: 'me', name: 'Older', color: '#112233' }))
  expect((await seen('Older')).look.shape).toBe('classic')
})

test('a pose reaches the other person well under 50 ms', async () => {
  const [a, b] = [await desk.socket('/presence/fast'), await desk.socket('/presence/fast')]
  a.ws.send(JSON.stringify({ t: 'me', name: 'A', color: '#112233' }))
  await until(() => b.text().includes('"A"'), 'arrival')
  const times: number[] = []
  for (let i = 0; i < 100; i++) {
    const before = b.got.length, t = performance.now()
    a.ws.send(encodePose({ x: i, y: 1.6, z: 0, yaw: 0.5, pitch: 0, cursor: [1, 2, 3] }))
    while (b.got.length === before) await new Promise((r) => setImmediate(r))
    times.push(performance.now() - t)
    expect(decodePose(b.got.at(-1))!.pose).toMatchObject({ x: i, yaw: 0.5, cursor: [1, 2, 3] })
  }
  times.sort((x, y) => x - y)
  console.log(`pose relay: median ${times[50].toFixed(2)} ms, 95th percentile ${times[95].toFixed(2)} ms`)
  expect(times[95]).toBeLessThan(50)
})

test('someone whose connection dies silently leaves the room, and others stay', async () => {
  const [a, b] = [await desk.socket('/presence/ghost'), await desk.socket('/presence/ghost')]
  a.ws.send(JSON.stringify({ t: 'me', name: 'Ghost', color: '#112233' }))
  await until(() => b.text().includes('Ghost'), 'arrival')
  ;(a.ws as any)._socket.pause() // still connected, but no longer answering
  await until(() => b.text().includes('"leave"'), 'departure', 5000)
  await new Promise((r) => setTimeout(r, 1500))
  expect(b.ws.readyState).toBe(1)
})

test('pages and files mirror each other, and renaming follows', async () => {
  const r = await desk.join('files')
  const [, w] = r.find('document')
  const text: Y.Text = w.get('text')
  await until(() => existsSync(file('files', 'average.py')), 'file')
  text.insert(0, '# hi\n')
  await until(() => readFileSync(file('files', 'average.py'), 'utf8').startsWith('# hi\n'), 'write')
  writeFileSync(file('files', 'average.py'), 'print("from disk")\n')
  await until(() => text.toString() === 'print("from disk")\n', 'read back')
  w.set('title', 'moved.py')
  await until(() => existsSync(file('files', 'moved.py')) && !existsSync(file('files', 'average.py')), 'rename')
  w.set('title', '../../escape.py')
  await until(() => w.get('title') === 'escape.py', 'name cleaned')
})

test('a symlink planted in the workspace cannot reach files on the host', async () => {
  const r = await desk.join('links')
  const [, w] = r.find('document')
  const secret = path.join(desk.data, 'secret')
  writeFileSync(secret, 'host secret')
  await until(() => existsSync(file('links', 'average.py')), 'file')
  rmSync(file('links', 'average.py'))
  symlinkSync(secret, file('links', 'average.py'))
  await new Promise((r) => setTimeout(r, 300))
  ;(w.get('text') as Y.Text).insert(0, 'overwritten?')
  await new Promise((r) => setTimeout(r, 700))
  expect(readFileSync(secret, 'utf8')).toBe('host secret')
  expect(w.get('text').toString()).not.toContain('host secret')
})

test('everyone shares one shell, and latecomers see what is on its screen', async () => {
  const r = await desk.join('shell')
  const [id] = r.find('terminal')
  const a = await desk.socket(`/term/shell/${id}`)
  await until(() => a.text().includes('$'), 'prompt')
  a.ws.send('echo $((40+2))-done\r')
  await until(() => a.text().includes('42-done'), 'output')
  const b = await desk.socket(`/term/shell/${id}`)
  await until(() => b.text().includes('42-done'), 'replay')
  r.windows.delete(id)
  await until(() => a.ws.readyState === 3, 'close')
})

test('endless output is slowed down, and the shell still answers at once', async () => {
  const r = await desk.join('flood'), t = await desk.socket(`/term/flood/${r.find('terminal')[0]}`)
  await until(() => t.text().includes('$'), 'prompt')
  t.ws.send('yes ' + 'a'.repeat(70) + '\r')
  await new Promise((x) => setTimeout(x, 3000))
  expect(t.text().length).toBeLessThan(12e6)
  const start = performance.now()
  t.ws.send('\x03'); t.ws.send('echo sti$((1+1))l-here\r')
  await until(() => t.text().includes('sti2l-here'), 'the shell to answer')
  expect(performance.now() - start).toBeLessThan(3000)
})

test('malformed windows are removed, so they cannot break the room for others', async () => {
  const r = await desk.join('junk'), before = r.windows.size
  for (const type of ['constructor', 'document', 'whiteboard', 'agent', 5]) { const m = new Y.Map(); m.set('type', type); r.windows.set('bad' + type, m as any) }
  r.windows.set('raw', 'not a window' as any)
  r.find('terminal')[1].set('x', 'left')
  await until(() => r.windows.size === before - 1, 'clean-up')
})

test('nothing leaves the mat, and broken or endless toys are put away', async () => {
  const r = await desk.join('edge'), [, w] = r.find('terminal')
  r.doc.transact(() => { w.set('x', 5000); w.set('z', -90) })
  await until(() => w.get('x') === 19 && w.get('z') === -13, 'the window to come back')
  const toys = r.doc.getMap<Y.Map<any>>('toys')
  const toy = (o: object) => new Y.Map(Object.entries({ kind: 'duck', x: 0, z: 0, vx: 0, vz: 0, n: 0, ...o }))
  r.doc.transact(() => { toys.set('good', toy({})); toys.set('a', toy({ kind: 'bomb' })); toys.set('b', toy({ x: NaN })); toys.set('c', 'no' as any) })
  await until(() => toys.size === 1 && toys.has('good'), 'clean-up')
  r.doc.transact(() => { for (let i = 0; i < 60; i++) toys.set('t' + i, toy({})) })
  await until(() => toys.size === 40, 'the limit')
  const decor = r.doc.getMap<Y.Map<any>>('decor'), thing = (o: object) => new Y.Map(Object.entries({ kind: 'sofa', x: 0, z: 0, ry: 0, size: 1, color: '#c2371f', ...o }))
  r.doc.transact(() => { decor.set('good', thing({})); decor.set('a', thing({ kind: 'throne' })); decor.set('b', thing({ size: 'big' })); decor.set('c', 7 as any) })
  await until(() => decor.size === 1 && decor.has('good'), 'clean-up')
  r.doc.transact(() => { for (let i = 0; i < 120; i++) decor.set('d' + i, thing({})) })
  await until(() => decor.size === 80, 'the limit')
})

test('a room with a damaged file is refused, and the rest carry on', async () => {
  mkdirSync(path.join(desk.data, 'rooms', 'damaged'), { recursive: true })
  writeFileSync(path.join(desk.data, 'rooms', 'damaged', 'room.bin'), Buffer.from([1, 2, 3, 255, 255, 9]))
  expect(await closeCode(`${desk.ws}/sync/damaged?key=${KEY}`)).toBe(1011)
  expect((await desk.join('healthy')).windows.size).toBe(4)
})

test('a room stops growing at its limit, says so, and can still be tidied', async () => {
  const r = await desk.join('large'), p = await desk.socket('/presence/large')
  const text = r.find('document')[1].get('text') as Y.Text
  for (let i = 0; i < 6; i++) { text.insert(0, String(i).repeat(500_000)); await new Promise((x) => setTimeout(x, 50)) }
  await until(() => p.text().includes('This room is full'), 'notice')
  const size = async () => (await desk.join('large')).find('document')[1].get('text').length as number
  const full = await size()
  expect(full).toBeLessThan(2_100_000)
  const other = (await desk.join('large')).find('document')[1].get('text') as Y.Text
  other.delete(0, 1_000_000)
  await new Promise((x) => setTimeout(x, 200))
  expect(await size()).toBe(full - 1_000_000)
})

test('rooms survive a restart, and malformed messages do not end the process', async () => {
  const r = await desk.join('keep')
  const s = await desk.socket('/sync/keep')
  s.ws.send(Buffer.from([0, 2, 255, 255, 255, 1]))
  const bad = new Y.Map(); bad.set('type', 'agent'); r.windows.set('broken', bad as any)
  const p = await desk.socket('/presence/keep')
  p.ws.send(JSON.stringify({ t: 'ask', win: 'broken', text: 'x' })); p.ws.send('{nope'); p.ws.send('null')
  r.windows.delete('broken')
  ;(r.find('document')[1].get('text') as Y.Text).insert(0, '# remember me\n')
  await new Promise((x) => setTimeout(x, 300))
  expect(desk.proc.exitCode).toBe(null)
  await desk.kill()
  await desk.start({ SPATIALDESK_SANDBOX: 'local' })
  const again = await desk.join('keep')
  expect(again.find('document')[1].get('text').toString()).toMatch(/^# remember me/)
})
