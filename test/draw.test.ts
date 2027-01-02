import { createServer } from 'node:http'
import { afterAll, beforeAll, expect, test } from 'vitest'
import * as Y from 'yjs'
import { Desk, until } from './helpers.ts'

// A stand-in for Ollama that asks for one bad drawing, then a good one.
const draw = (points: number[], color: string) => ({ role: 'assistant', content: '', tool_calls: [{ function: { name: 'draw', arguments: { whiteboard: 'Whiteboard', strokes: [{ points: [10, 10, 20, 20] }, { points, color }] } } }] })
const note = { role: 'assistant', content: '', tool_calls: [{ function: { name: 'add_note', arguments: { text: 'Milk 🥛 and eggs', color: 'Pink' } } }] }
const list = { role: 'assistant', content: '', tool_calls: [{ function: { name: 'make_checklist', arguments: { title: 'Trip', items: ['Pack', 'Lock up'] } } }] }
const call = (name: string, args: object) => ({ role: 'assistant', content: '', tool_calls: [{ function: { name, arguments: args } }] })
const table = call('make_table', { title: 'Costs', rows: [['Item', 'Price'], ['Tea', '3'], ['Cake', 4], ['All', '=SUM(B2:B3)']] }), deck = call('make_flashcards', { title: 'Capitals', cards: [{ front: 'Peru', back: 'Lima' }] })
const replies: any[] = [draw([1, 2, 3], 'Red'), draw([100, 100, 5000, -5], 'Red'), note, list, table, deck, { role: 'assistant', content: 'Drawn.' }]
const results: string[] = []
const model = createServer(async (req, res) => {
  let body = ''
  for await (const c of req) body += c
  const last = body && JSON.parse(body).messages?.at(-1)
  if (last?.role === 'tool') results.push(last.content)
  res.end(JSON.stringify(req.url === '/api/tags' ? { models: [{ name: 'fake' }] } : req.url === '/api/show' ? { capabilities: ['tools'] } : { message: replies.shift() }))
})
const desk = new Desk()
beforeAll(async () => {
  await new Promise<void>((ok) => model.listen(0, '127.0.0.1', ok))
  await desk.start({ SPATIALDESK_SANDBOX: 'local', AGENT_PROVIDER: 'ollama', OLLAMA_URL: `http://127.0.0.1:${(model.address() as any).port}` })
  await until(() => desk.log.includes('Agents: fake'), 'agent')
})
afterAll(async () => { await desk.stop(); model.close() })

test('an agent draws on the whiteboard, and a bad drawing leaves no trace', async () => {
  const r = await desk.join('draw'), [agent, a] = r.find('agent')
  const p = await desk.socket('/presence/draw')
  p.ws.send(JSON.stringify({ t: 'ask', win: agent, text: 'draw something' }))
  await until(() => results.length === 6 && a.get('status') === 'idle', 'drawing')
  expect(results[0]).toContain('Stroke 2: "points" must be')
  const strokes = (r.find('whiteboard')[1].get('strokes') as Y.Array<any>).toJSON()
  expect(strokes).toEqual([{ color: '#26302e', points: [10, 10, 20, 20] }, { color: '#d8432f', points: [100, 100, 960, 0] }])
  const n = r.find('note')[1]
  expect([n.get('text').toString(), n.get('color')]).toEqual(['Milk 🥛 and eggs', '#f6b3ab'])
  const c = r.find('checklist')[1]
  expect([c.get('title'), c.get('items').toJSON()]).toEqual(['Trip', [{ text: 'Pack', done: false }, { text: 'Lock up', done: false }]])
  expect(r.find('table')[1].get('cells').get('B4')).toBe('=SUM(B2:B3)')
  expect(JSON.parse(results[4]).shows).toMatchObject({ A2: 'Tea', B4: '7' })
  expect(r.find('flashcards')[1].get('cards').toJSON()).toEqual([{ front: 'Peru', back: 'Lima' }])
})
