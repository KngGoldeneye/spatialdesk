import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import * as Y from 'yjs'
import { containersOf, Desk, hasDocker, until } from './helpers.ts'

describe.skipIf(!hasDocker)('in Docker (run "npm run sandbox" first)', () => {
  const desk = new Desk()
  beforeAll(() => desk.start({ AGENT_PROVIDER: 'offline' }))
  afterAll(() => desk.stop())
  const containers = () => containersOf(desk)

  test('a shell is boxed in, and its container goes away with the window', async () => {
    const r = await desk.join('box')
    const [id] = r.find('terminal')
    const before = containers()
    const t = await desk.socket(`/term/box/${id}`)
    await until(() => t.text().includes('$'), 'prompt')
    const mine = containers().filter((c) => !before.includes(c))
    expect(mine).toHaveLength(1)
    const run = async (cmd: string) => {
      const n = t.text().length, mark = 'END' + Math.floor(Math.random() * 1e9)
      t.ws.send(`${cmd}; echo ${mark.slice(0, 3)}''${mark.slice(3)}\r`)
      await until(() => t.text().slice(n).includes(mark), cmd)
      return t.text().slice(n)
    }
    expect(await run('id -u')).not.toMatch(/\n0\r/)
    expect(await run('touch /etc/x')).toContain('Read-only file system')
    expect(await run('grep CapEff /proc/self/status')).toContain('0000000000000000')
    expect(await run('grep NoNewPrivs /proc/self/status')).toMatch(/NoNewPrivs:\s+1/)
    expect(await run('tail -n +3 /proc/net/dev | cut -d: -f1 | tr -d " " | paste -sd,; ls /var/run/docker.sock')).toMatch(/[\r\n]lo\r[\s\S]*No such file/)
    expect(await run('head -c 80000000 /dev/zero > big; stat -c %s big; rm -f big')).toContain('67108864')
    r.windows.delete(id)
    await until(() => !containers().includes(mine[0]), 'container removal')
  })

  test('hand a page to an agent and it repairs the bug where everyone can watch', async () => {
    const r = await desk.join('fix')
    const [doc, w] = r.find('document'), [agent, a] = r.find('agent')
    const p = await desk.socket('/presence/fix')
    p.ws.send(JSON.stringify({ t: 'me', name: 'Ada', color: '#112233' }))
    await until(() => desk.log.includes('Agents: no model'), 'agent process')
    ;(a.get('holding') as Y.Map<true>).set(doc, true)
    await new Promise((x) => setTimeout(x, 100))
    p.ws.send(JSON.stringify({ t: 'ask', win: agent, text: 'fix this' }))
    const visited = new Set<string>()
    a.observe(() => visited.add(a.get('at')))
    const said = () => (a.get('messages') as Y.Array<Y.Map<any>>).toArray().map((m) => `${m.get('role')}: ${m.get('text')}`)
    await until(() => said().some((s) => s.startsWith('agent:')) && a.get('status') === 'idle', 'the fix', 25_000)
    expect(w.get('text').toString()).toContain('len(values)')
    expect(said()).toEqual(['user: fix this', 'tool: $ python3 average.py', 'tool: Read average.py', 'tool: Rewrote average.py', 'tool: $ python3 average.py',
      'agent: average.py runs now. I changed “valus” to “values” on line 8.'])
    expect(visited).toContain(doc)
    expect(visited).toContain(r.find('terminal')[0])
  })

  test('with no model, an agent can still draw an owl', async () => {
    const r = await desk.join('owl'), [agent, a] = r.find('agent'), p = await desk.socket('/presence/owl')
    p.ws.send(JSON.stringify({ t: 'ask', win: agent, text: 'draw an owl' }))
    await until(() => (a.get('messages') as Y.Array<any>).length > 2 && a.get('status') === 'idle', 'the owl', 20_000)
    expect(r.find('whiteboard')[1].get('strokes').length).toBe(85)
  })

  test('commands report real exit codes, several lines run as one, and Stop interrupts', async () => {
    const r = await desk.join('run')
    const [agent, a] = r.find('agent')
    const p = await desk.socket('/presence/run')
    const msgs = () => (a.get('messages') as Y.Array<Y.Map<any>>).toArray().map((m) => m.get('text').toString())
    const ask = async (text: string) => { const n = msgs().length; p.ws.send(JSON.stringify({ t: 'ask', win: agent, text })); await until(() => msgs().length > n + 1 && a.get('status') === 'idle', text); return msgs().at(-1) }
    await until(() => desk.log.includes('Agents: no model'), 'agent process')
    expect(await ask('run `exit_with() { return $1; }; exit_with 7`')).toBe('It ended with exit code 7.')
    expect(await ask('run `for i in 1 2 3\ndo echo line$i\nsleep 0.2\ndone\nfalse`')).toBe('It ended with exit code 1.')
    p.ws.send(JSON.stringify({ t: 'ask', win: agent, text: 'run `sleep 60`' }))
    await until(() => a.get('status') === 'running', 'start')
    await new Promise((x) => setTimeout(x, 900))
    p.ws.send(JSON.stringify({ t: 'stop', win: agent }))
    await until(() => a.get('status') === 'idle', 'stop')
    expect(msgs().at(-1)).toBe('Stopped.')
    expect(await ask('run `true`')).toBe('Done. It exited cleanly.')
  })
})
