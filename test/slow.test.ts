import headless from '@xterm/headless'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { TERM_COLS, TERM_ROWS } from '../shared/protocol.ts'
import { Desk, until } from './helpers.ts'

const desk = new Desk()
beforeAll(() => desk.start({ SPATIALDESK_SANDBOX: 'local' }))
afterAll(() => desk.stop())

const render = async (output: string) => {
  const term = new headless.Terminal({ cols: TERM_COLS, rows: TERM_ROWS, allowProposedApi: true })
  await new Promise<void>((ok) => term.write(output, ok))
  const b = term.buffer.active
  return Array.from({ length: TERM_ROWS }, (_, i) => b.getLine(b.baseY + i)?.translateToString(true) ?? '').join('\n').trimEnd()
}

test('a viewer who falls behind is given the whole screen again, not a garbled one', async () => {
  const [id] = (await desk.join('slow')).find('terminal')
  const [fast, slow] = [await desk.socket(`/term/slow/${id}`), await desk.socket(`/term/slow/${id}`)]
  await until(() => fast.text().includes('$') && slow.text().includes('$'), 'prompts')
  ;(slow.ws as any)._socket.pause()
  fast.ws.send('for i in $(seq 200000); do printf "\\e[3$((i%8))mline %d %s\\n" $i aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa; done; echo fin$((1+1))shed\r')
  await until(() => fast.got.slice(-20).join('').includes('fin2shed'), 'the output to finish', 25_000)
  ;(slow.ws as any)._socket.resume()
  await until(() => slow.got.slice(-20).join('').includes('fin2shed'), 'the slow viewer to catch up')
  expect(slow.got.filter((g) => g.startsWith('\x1bc')).length).toBeGreaterThan(1) // it really did fall behind
  expect(slow.text().length).toBeLessThan(fast.text().length)
  await new Promise((r) => setTimeout(r, 400))
  expect(await render(slow.text())).toBe(await render(fast.text()))
}, 45_000)
