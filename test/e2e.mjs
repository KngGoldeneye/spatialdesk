// Drives the real app in two browsers: npm run build && npm run e2e
// Needs Playwright (npm i --no-save playwright && npx playwright install chromium) and Docker with the sandbox image.
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
const { chromium } = createRequire(import.meta.url)('playwright')

const shots = path.resolve('test/shots'), data = mkdtempSync(path.join(os.tmpdir(), 'spatialdesk-e2e-')), PORT = '8799'
mkdirSync(shots, { recursive: true })
const launch = () => spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], { stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, PORT, SPATIALDESK_DATA: data, SPATIALDESK_KEY: 'k', AGENT_PROVIDER: 'offline' } })
const ready = (s) => new Promise((ok) => s.stdout.on('data', (d) => /Agents:/.test(d) && ok()))
let server = launch()
await ready(server)
const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] })
const errors = []
let step = 0
const pass = (what) => console.log(`ok ${++step}  ${what}`)

async function enter(name) {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 820 }, deviceScaleFactor: 1, permissions: ['microphone'] })
  const page = await ctx.newPage()
  page.setDefaultTimeout(30_000) // without a GPU this can run at one or two frames a second
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`))
  page.on('console', (m) => m.type() === 'error' && errors.push(`${name}: ${m.text()}`))
  await page.goto(`http://127.0.0.1:${PORT}/?debug&simple#room=demo&key=k`)
  await page.fill('input[name=name]', name)
  await page.click('.door .primary')
  await page.waitForFunction(() => window.desk.windows.size >= 4)
  return page
}
const idOf = (p, type) => p.evaluate((t) => [...desk.windows].find(([, w]) => w.get('type') === t)[0], type)
/** Where something in the room is on the screen. */
const onScreen = (p, id, part) => p.evaluate(([id, part]) => {
  const o = part === 'clip' ? desk.room.clips.get(id).group : desk.room.items.get(id).handle
  const v = o.getWorldPosition(o.position.clone()); if (part === 'clip') v.y += 0.4
  v.project(desk.stage.camera)
  return [(v.x + 1) / 2 * innerWidth, (1 - v.y) / 2 * innerHeight]
}, [id, part])
/** Waits until the camera has held still for three drawn frames, however slowly they come. */
const settle = (p) => p.evaluate(() => { window.__still = 0; window.__at = '' }).then(() => p.waitForFunction(() => {
  const c = desk.stage.camera.position, s = `${c.x.toFixed(3)},${c.y.toFixed(3)},${c.z.toFixed(3)}`
  window.__still = window.__at === s ? window.__still + 1 : 0; window.__at = s
  return window.__still >= 3
}, null, { polling: 'raf' }))

try {
  const ada = await enter('Ada')
  const lin = await enter('Lin')
  const [doc, term, agent, board] = await Promise.all(['document', 'terminal', 'agent', 'whiteboard'].map((t) => idOf(ada, t)))

  await lin.keyboard.down('d'); await lin.waitForFunction(() => desk.stage.camera.position.x > 0.8); await lin.keyboard.up('d')
  const x = await lin.evaluate(() => desk.stage.camera.position.x)
  await ada.waitForFunction((x) => { const p = [...desk.pins.values()][0]; return p && p.name === 'Lin' && p.group.position.x > 0.3 }, x)
  pass('Ada sees Lin walk')

  await lin.click('[aria-label="Change your pin"]')
  for (let i = 0; i < 20 && (await lin.textContent('.closet [aria-label=Hat] output')) !== 'Crown'; i++) await lin.click('.closet [aria-label="Next hat"]')
  await lin.click('.closet > button')
  await ada.waitForFunction(() => [...desk.net.peers.values()][0].look.hat === 'crown' && [...desk.pins.values()][0].made.includes('crown'))
  pass('Lin puts on a crown, and Ada sees it')

  await settle(ada)
  const [hx, hy] = await onScreen(ada, doc, 'handle'), [cx, cy] = await onScreen(ada, agent, 'clip')
  await ada.mouse.move(hx, hy); await ada.waitForTimeout(200)
  await ada.mouse.down(); await ada.mouse.move((hx + cx) / 2, hy, { steps: 4 }); await ada.waitForTimeout(300)
  await ada.mouse.move(cx, cy, { steps: 4 }); await ada.waitForTimeout(300)
  await ada.screenshot({ path: shots + '/1-handing-over.png' })
  await ada.mouse.up()
  await lin.waitForFunction(([a, d]) => desk.windows.get(a).get('holding').has(d), [agent, doc])
  pass('Ada drags the page onto Owl, and Lin sees Owl holding it')

  await ada.evaluate((id) => desk.controls.goTo(id), agent); await settle(ada)
  // Owl's visit can be shorter than a frame here, so note it as it happens rather than looking for it.
  await lin.evaluate((a) => { window.visits = []; const w = desk.windows.get(a); w.observe(() => window.visits.push(w.get('at'))) }, agent)
  await ada.fill('.agent textarea', 'Fix this'); await ada.keyboard.press('Enter')
  await lin.waitForFunction((t) => window.visits.includes(t), term)
  await lin.evaluate(() => { desk.controls.pos.set(0.3, 1.6, 2.6) }); await lin.waitForTimeout(600)
  await lin.screenshot({ path: shots + '/2-owl-working.png' })
  await ada.waitForFunction((d) => desk.windows.get(d).get('text').toString().includes('len(values)'), doc)
  await ada.waitForFunction((a) => desk.windows.get(a).get('status') === 'idle', agent)
  await ada.waitForTimeout(300)
  await ada.screenshot({ path: shots + '/3-owl-done.png' })
  pass('Owl runs the page, fixes it, and runs it again')

  await lin.evaluate((id) => desk.controls.goTo(id), doc); await settle(lin)
  await lin.click('.document .cm-line:last-child'); await lin.keyboard.press('Control+End'); await lin.keyboard.type('print("typed by Lin")\n')
  await ada.waitForFunction((d) => desk.windows.get(d).get('text').toString().includes('typed by Lin'), doc)
  await lin.click('.document .run')
  await ada.waitForFunction(() => /^typed by Lin/m.test([...document.querySelectorAll('.xterm-rows > div')].map((d) => d.textContent).join('\n')))
  pass('Lin edits the page and presses Run; Ada sees the output')

  await ada.evaluate((id) => desk.controls.goTo(id), doc); await settle(ada); await ada.waitForTimeout(300)
  await ada.screenshot({ path: shots + '/4-editing-together.png' })

  await ada.evaluate((id) => desk.controls.goTo(id), board); await settle(ada)
  const box = await ada.locator('.whiteboard canvas').boundingBox()
  await ada.mouse.move(box.x + 200, box.y + 200); await ada.mouse.down()
  for (let i = 0; i < 30; i++) await ada.mouse.move(box.x + 200 + i * 12, box.y + 200 + Math.sin(i / 3) * 70)
  await ada.mouse.up()
  const pts = await lin.waitForFunction((b) => { const s = desk.windows.get(b).get('strokes'); return s.length === 1 && s.get(0).get('points').length > 40 && s.get(0).get('points').toArray().slice(0, 2) }, board)
  const [px, py] = await pts.jsonValue()
  assert.ok(Math.abs(px - 200) < 3 && Math.abs(py - 200) < 3, `the mark landed at ${px},${py}, not under the pointer`)
  pass('A whiteboard mark lands under the pointer and reaches Lin')

  await ada.click('.whiteboard [aria-label^=Close]')
  await lin.waitForFunction((b) => !desk.windows.has(b), board)
  await ada.click('.toast button')
  await lin.waitForFunction((b) => desk.windows.get(b)?.get('strokes').length === 1, board)
  pass('Closing a whiteboard can be undone, drawing included')

  await ada.click('[aria-label=Microphone]')
  await lin.waitForFunction(() => { const l = [...(desk.voice?.links.values() ?? [])][0]; return l?.pc.connectionState === 'connected' && l.panner && l.meter })
  await lin.waitForFunction(() => { const l = [...desk.voice.links.values()][0], b = new Float32Array(256); l.meter.getFloatTimeDomainData(b); return b.some((v) => Math.abs(v) > 0.005) })
  pass("Lin hears Ada's microphone, placed in the room")

  await ada.evaluate(() => desk.controls.leave())
  await ada.click('.ruler .toys summary'); await ada.click('.toys .popover >> text=Marble')
  await lin.waitForFunction(() => desk.toys.items.size === 1)
  await ada.evaluate(() => { const [id] = desk.toys.items.keys(); desk.toys.push(id, -7, 30) })
  const resting = (p) => p.waitForFunction(() => { const [t] = desk.toys.items.values(), v = `${t.x.toFixed(3)},${t.z.toFixed(3)}`, same = window.__toy === v && t.t > 8; window.__toy = v; return same && v }, null, { polling: 400 }).then((h) => h.jsonValue())
  const [here, there] = [await resting(ada), await resting(lin)]
  const [[ax, az], [bx, bz]] = [here, there].map((v) => v.split(',').map(Number))
  assert.ok(Math.hypot(ax - bx, az - bz) < 0.03, `the marble stopped at ${here} for Ada and ${there} for Lin`)
  await lin.click('[aria-label="Turn on the lamp"]')
  await ada.waitForFunction(() => desk.stage.evening)
  await lin.click('[aria-label="Back to daylight"]')
  pass('A marble comes to rest in the same place for both, and the light is shared')

  await ada.click('.ruler >> text=Decorate'); await ada.click('.pick >> text=Sofa'); await ada.click('.tweak >> text=Bigger'); await ada.click('.deck [role=tab] >> text=Room'); await ada.click('.deck [aria-label=Sage]'); await ada.click('.deck >> text=Done')
  await lin.waitForFunction(() => { const [s] = desk.decor.items.values(); return s?.kind === 'sofa' && s.size === 1.15 && desk.settings.get('wall') === '#a3b394' })
  const piano = await ada.evaluate(() => desk.room.spawn('piano', { x: 4, z: 6, ry: 0 }))
  await lin.waitForFunction((id) => desk.room.items.has(id), piano); await lin.evaluate(() => { window.heard = []; desk.sound.piano = (x, y, z, n) => heard.push(n) })
  await ada.evaluate((id) => desk.windows.get(id).get('notes').set('67', 1), piano); await lin.waitForFunction(() => heard[0] === 67)
  await ada.evaluate((id) => desk.windows.delete(id), piano)
  pass("Lin sees Ada's decorating, and hears Ada's piano")

  await new Promise((r) => { server.once('exit', r); server.kill() })
  server = launch()
  await ready(server)
  await ada.waitForFunction(() => [...desk.pins.values()].some((p) => p.name === 'Lin' && p.group.visible))
  await lin.evaluate((id) => desk.controls.goTo(id), term); await settle(lin)
  await lin.waitForFunction(() => !document.querySelector('.xterm-rows').textContent.includes('typed by Lin') && document.querySelector('.xterm-rows').textContent.includes('$'))
  await lin.click('.terminal .screen'); await lin.keyboard.type('echo back-$((1+1))-work\n')
  await ada.waitForFunction(() => document.querySelector('.xterm-rows').textContent.includes('back-2-work'))
  // The lost connections are expected; anything else is not.
  errors.splice(0, errors.length, ...errors.filter((e) => !/WebSocket connection to/.test(e)))
  pass('When the server restarts, people, pages and terminals come back by themselves')

  await ada.click('.ruler >> text=Agent'); await settle(ada)
  assert.equal(await ada.evaluate(() => desk.room.clips.size), 2)
  await ada.click('.back'); await ada.click('.ruler >> text=From above'); await settle(ada); await ada.waitForTimeout(400)
  await ada.screenshot({ path: shots + '/5-from-above.png' })
  pass('A second agent joins, and the desk can be seen from above')
  await lin.click('summary >> text=demo'); await lin.fill('[aria-label="Room name"]', 'My New Room!'); await Promise.all([lin.waitForNavigation(), lin.click('text=Go')])
  await lin.waitForFunction(() => window.desk?.windows.size === 4)
  assert.match(lin.url(), /room=my-new-room&key=k/)
  pass('Lin makes a new room from the menu')
  assert.deepEqual(errors, [])
  pass('No errors in either browser')
} catch (e) {
  for (const [i, c] of browser.contexts().entries()) await c.pages()[0]?.screenshot({ path: `${shots}/failed-${i}.png` }).catch(() => {})
  console.error(e, errors)
  process.exitCode = 1
} finally {
  await browser.close()
  await new Promise((r) => { server.once('exit', r); server.kill() })
  rmSync(data, { recursive: true, force: true })
}
