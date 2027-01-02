// Drives the server-free demo as published: npm run demo && node test/demo.e2e.mjs [address of a live copy]
// BROWSER=firefox or webkit tries another engine.
import { createReadStream, existsSync, mkdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import path from 'node:path'
import assert from 'node:assert/strict'
const { [process.env.BROWSER ?? 'chromium']: engine } = createRequire(import.meta.url)('playwright')

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.json': 'application/json' }
const server = createServer((q, r) => {
  const p = new URL(q.url, 'http://x').pathname.replace(/^\/spatialdesk\//, ''), f = path.join('site', p || 'index.html')
  if (!existsSync(f)) return r.writeHead(404).end()
  r.writeHead(200, { 'content-type': TYPES[path.extname(f)] ?? 'application/octet-stream' }); createReadStream(f).pipe(r)
})
await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
const url = process.argv[2] ?? `http://127.0.0.1:${server.address().port}/spatialdesk/`
mkdirSync('test/shots', { recursive: true })
// CI has no graphics card, so Firefox needs persuading.
const browser = await engine.launch(process.env.BROWSER === 'firefox'
  ? { headless: !process.env.DISPLAY, firefoxUserPrefs: { 'webgl.force-enabled': true, 'webgl.disabled': false, 'gfx.webrender.software': true } } : {}), errors = []
const page = await (await browser.newContext({ viewport: { width: 1360, height: 820 } })).newPage()
page.setDefaultTimeout(30_000)
page.on('pageerror', (e) => errors.push(e.message))
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
page.on('websocket', (w) => errors.push('opened a connection to ' + w.url()))
page.on('response', (r) => r.status() >= 400 && errors.push(r.status() + ' ' + r.url()))
page.on('dialog', (d) => d.accept())
let step = 0
const pass = (s) => console.log(`ok ${++step}  ${s}`)
const enter = async () => { await page.goto(url + '?debug&simple'); await page.fill('input[name=name]', 'Bob'); await page.click('.door .primary') }
const go = (type) => page.evaluate((t) => { const id = [...desk.windows].find(([, w]) => w.get('type') === t)[0]; desk.controls.goTo(id); return id }, type)
const idle = () => page.waitForFunction(() => [...desk.windows.values()].every((w) => w.get('type') !== 'agent' || (w.get('status') === 'idle' && w.get('messages').length)))
const ask = async (text) => {
  const n = await page.evaluate(() => [...desk.windows.values()].find((w) => w.get('type') === 'agent').get('messages').length)
  await page.fill('.agent textarea', text); await page.press('.agent textarea', 'Enter')
  await page.waitForFunction((n) => [...desk.windows.values()].find((w) => w.get('type') === 'agent').get('messages').length > n + 1, n); await idle()
  return page.evaluate(() => { const m = [...desk.windows.values()].find((w) => w.get('type') === 'agent').get('messages'); return m.get(m.length - 1).get('text').toString() })
}
const screen = () => page.evaluate(() => [...document.querySelectorAll('.xterm-rows > div')].map((d) => d.textContent.replace(/\u00a0/g, ' ').trimEnd()).join('\n').trimEnd())
const type = async (cmd, want) => {
  await page.keyboard.type(cmd + '\n')
  await page.waitForFunction((w) => [...document.querySelectorAll('.xterm-rows > div')].map((d) => d.textContent.replace(/\u00a0/g, ' ')).join('\n').includes(w), want).catch(async () => { throw new Error(`${cmd}: wanted "${want}", got:\n${await screen()}`) })
}
const doc = (name) => page.evaluate((n) => [...desk.windows.values()].find((w) => w.get('title') === n)?.get('text').toString(), name)

try {
  await enter()
  const [d, a] = await page.evaluate(() => ['document', 'agent'].map((t) => [...desk.windows].find(([, w]) => w.get('type') === t)[0]))
  await page.evaluate(([a, d]) => desk.room.hand(a, d), [a, d])
  await go('agent')
  assert.equal(await ask('fix this'), 'average.py runs now. I changed “valus” to “values” on line 8.')
  assert.match(await doc('average.py'), /len\(values\)/)
  pass('Owl fixes the starter script with real Python')

  assert.match(await ask('draw an owl'), /self-portrait/)
  assert.equal(await page.evaluate(() => [...desk.windows.values()].find((w) => w.get('type') === 'whiteboard').get('strokes').length), 85)
  await go('whiteboard'); await page.waitForTimeout(3000); await page.screenshot({ path: 'test/shots/demo-owl.png' })
  assert.match(await ask('draw a horse'), /only thing I can draw/)
  assert.match(await ask('run `nope`'), /exit code 1/)
  pass('Owl draws an owl, and is honest about horses')

  await go('terminal'); await page.waitForTimeout(1500); await page.click('.terminal .screen')
  await type('python3 average.py', 'Average temperature: 19.9')
  await type('clear', 'workspace $')
  await type(`python3 -c 'open("made.txt","w").write("é😀 made"); print(6*7)'`, '\n42')
  await type('cat made.txt', 'é😀 made')
  await type('echo "a  b" > note.md', '$'); await type('ls', 'note.md')
  await type('open note.md', '$'); assert.equal(await doc('note.md'), 'a  b\n')
  await go('terminal'); await page.waitForTimeout(1500); await page.click('.terminal .screen')
  await type('clear', 'workspace $'); await type('cat nothing', 'there is no such file')
  await type(`python3 -c 'import sys; sys.exit(3)'`, '$'); await type(`node -e 'console.log([1,2].map(x => x * 2))'`, '4')
  await type(`python3 -c 'print(undefined_thing)'`, "NameError: name 'undefined_thing' is not defined")
  await page.keyboard.type('python3 -c "while True: pass"\n'); await page.waitForTimeout(1500)
  await page.keyboard.press('Control+c'); await type('echo alive', '\nalive')
  await page.keyboard.type('python3 -c "while True: print(1)"\n')
  await type('', 'too much output'); await type('echo still alive', '\nstill alive')
  await page.keyboard.type('x'.repeat(150)); await page.waitForTimeout(600); for (let i = 0; i < 145; i++) await page.keyboard.press('Backspace')
  await page.waitForTimeout(600)
  assert.match(await screen(), /still alive\nworkspace \$ xxxxx$/)
  await page.keyboard.press('Control+c')
  await page.screenshot({ path: 'test/shots/demo-shell.png' })
  pass('The shell runs Python and JavaScript, saves files, and survives endless programs')

  await page.click('.back')
  const far = await page.evaluate(async () => { desk.controls.pos.set(0, 1.6, 0); desk.controls.keys.add('KeyS'); desk.controls.keys.add('ShiftLeft'); for (let i = 0; i < 400; i++) desk.controls.update(0.05); desk.controls.keys.clear(); return desk.controls.pos.z })
  assert.ok(far > 12 && far <= 13.4, `walked to ${far}`)
  const inMug = await page.evaluate(() => { const s = desk.stage.desk.solids.find((s) => s.r > 3); desk.controls.pos.set(s.x + 0.5, 1.6, s.z); desk.controls.update(0.02); return Math.hypot(desk.controls.pos.x - s.x, desk.controls.pos.z - s.z) - s.r })
  assert.ok(inMug > 0.3, 'you can stand inside the mug')
  pass('You cannot walk off the mat or through the mug')

  await page.evaluate(() => { desk.controls.pos.set(0, 1.6, 6); desk.controls.yaw = 0; desk.controls.pitch = -0.3 })
  await page.click('.ruler .toys summary'); await page.click('.toys .popover >> text=Die'); await page.click('.ruler .toys summary'); await page.click('.toys .popover >> text=Marble')
  const rest = await page.evaluate(() => { const ids = [...desk.toys.items.keys()]; for (const id of ids) desk.toys.push(id, 60, -45); for (let i = 0; i < 300; i++) desk.toys.update(0.05); return [...desk.toys.items.values()].map((t) => [t.kind, t.x, t.z]) })
  assert.equal(rest.length, 2)
  for (const [k, x, z] of rest) assert.ok(Math.abs(x) <= 20 && Math.abs(z) <= 14, `${k} rolled off to ${x},${z}`)
  await page.waitForSelector('text=/You rolled a [1-6]/')
  pass('Toys roll, bounce off the edge, and dice give a number')
  const toys = await page.evaluate(async () => {
    const t = desk.toys, run = (n) => { for (let i = 0; i < n; i++) t.update(0.05) }, out = {}
    t.clear()
    for (const k of ['ball', 'car', 'rocket', 'top', 'xylophone', 'lantern', 'duck', 'plant', 'drum', 'robot', 'ufo', 'fireworks', 'bubbles', 'jackbox', 'magicball', 'snowglobe', 'train', 'bowling', 'cradle', 'cube', 'dinosaur', 'balloon', 'disco', 'gumball']) { t.add(k, 0, 5); const [id, it] = [...t.items].at(-1); run(2)
      t.push(id, 4, -3, 5); run(50); const mid = [it.obj.position.x, it.obj.position.y, it.obj.position.z]; run(200)
      out[k] = { mid, end: [it.obj.position.x, it.obj.position.y, it.obj.position.z], face: it.toy.get('face') }; t.remove(id) }
    run(200)
    return { out, left: t.items.size, smoke: t.smoke.length + t.bursts.length }
  })
  const { ball, car, rocket, xylophone, lantern } = toys.out
  assert.ok(rocket.mid[1] > 6 && rocket.end[1] < 0.5, `the rocket went ${rocket.mid[1]} up and ended at ${rocket.end[1]}`)
  assert.ok(Math.hypot(car.end[0], car.end[2] - 5) > 5 && Math.hypot(ball.end[0], ball.end[2] - 5) > 4, 'the car and the ball should travel')
  assert.deepEqual([xylophone.face, lantern.face, lantern.end[0]], [5, 2, 0])
  assert.deepEqual([toys.left, toys.smoke], [0, 0])
  for (const [k, t] of Object.entries(toys.out)) assert.ok(t.end.every(Number.isFinite), k)
  assert.ok(Math.hypot(toys.out.robot.end[0], toys.out.robot.end[2] - 5) > 3, 'the robot should walk')
  // A real tap, on a toy whose glow surrounds it.
  const tap = await page.evaluate(() => {
    const c = desk.controls, t = desk.toys; t.clear(); t.add('lantern', 0, 4); c.leave(); c.pos.set(0, 1.6, 7); c.yaw = 0; c.pitch = -0.35
    for (let i = 0; i < 80; i++) { c.update(0.05); t.update(0.05) }
    const v = [...t.items.values()][0].obj.position.clone().project(desk.stage.camera); return [(v.x + 1) / 2 * innerWidth, (1 - v.y) / 2 * innerHeight]
  })
  await page.mouse.click(tap[0], tap[1])
  await page.waitForFunction(() => [...desk.toys.items.values()][0].toy.get('face') === 2)
  pass('All the toys play their part, and tapping one works through its glow')

  await page.click('[aria-label="Change your pin"]')
  const before = await page.textContent('.closet [aria-label=Hat] output')
  await page.click('.closet [aria-label="Next hat"]'); assert.notEqual(await page.textContent('.closet [aria-label=Hat] output'), before)
  for (let i = 0; i < 12; i++) await page.click('.closet .surprise')
  await page.evaluate(() => { const c = document.querySelector('.closet input[type=color]'); c.value = '#12ab9f'; c.dispatchEvent(new Event('input')) })
  const worn = await page.textContent('.closet [aria-label=Shape] output')
  await page.click('.closet > button'); await page.click('.ruler >> text=From above')
  await page.waitForFunction(() => desk.self.group.visible)
  await page.click('.ruler >> text=From above'); await page.waitForFunction(() => !desk.self.group.visible)
  pass('You can restyle your pin, and see yourself from above')

  await page.click('.ruler >> text=Note'); await page.waitForTimeout(1500); await page.click('.note .cm-content'); await page.keyboard.type('Buy milk')
  await page.click('.back'); await page.click('.ruler >> text=More'); await page.click('.ruler >> text=Timer'); await page.waitForTimeout(1500)
  await page.click('.timer >> text=+1 min'); assert.equal(await page.textContent('.digits'), '06:00')
  await page.click('.timer >> text=Start'); await page.waitForFunction(() => document.querySelector('.digits').textContent === '05:58')
  await page.evaluate(() => { const w = [...desk.windows.values()].find((w) => w.get('type') === 'timer'); w.set('ends', Date.now() + 700) })
  await page.waitForSelector('.clock.over')
  await page.click('.back'); await page.click('[aria-label="Turn on the lamp"]'); await page.waitForTimeout(3500)
  await page.screenshot({ path: 'test/shots/demo-evening.png' })
  pass('Notes, the timer and the evening lamp work')

  const more = async (name) => { if (await page.isVisible('.back')) await page.click('.back'); await page.click('.ruler >> text=More'); await page.click(`.more .popover >> text=${name}`); await page.waitForTimeout(1600) }
  await more('Checklist')
  for (const t of ['Feed the cat', 'Water the plant']) { await page.fill('.checklist form input', t); await page.press('.checklist form input', 'Enter') }
  await page.click('.checklist li >> text=Feed the cat'); await page.waitForSelector('.checklist >> text=1 of 2')
  await more('Poll')
  await page.fill('.question', 'Lunch?'); await page.press('.question', 'Enter')
  for (const t of ['Soup', 'Toast']) { await page.fill('.poll form input', t); await page.press('.poll form input', 'Enter') }
  await page.click('.choice >> text=Soup'); await page.waitForSelector('.poll >> text=1 vote'); await page.click('.choice >> text=Toast')
  assert.deepEqual(await page.locator('.choice b').allTextContents(), ['0', '1'])
  await more('Calculator')
  for (const k of ['7', 'Times', '(', '2', '+', '4', ')', '=']) await page.click(`.calculator .keys [aria-label="${k}"]`)
  assert.equal(await page.inputValue('.sum'), '42'); await page.fill('.sum', '9/0'); await page.waitForSelector('text=You cannot divide by zero')
  await more('Radio'); await page.click('.radio >> text=Neon drive')
  await page.waitForFunction(() => desk.room.playing === 1 && desk.room.tuners.size === 1)
  await page.screenshot({ path: 'test/shots/demo-radio.png' }); await page.click('.radio >> text=Turn off'); await page.waitForFunction(() => desk.room.tuners.size === 0)
  await more('Picture'); await page.click('.picture >> text=Take a photo')
  await page.waitForFunction(() => [...desk.windows.values()].some((w) => w.get('type') === 'picture' && w.get('src').length > 3000), null, { timeout: 60_000 })
  const photo = await page.evaluate(async () => { const i = new Image(); i.src = [...desk.windows.values()].find((w) => w.get('type') === 'picture').get('src'); await i.decode(); const c = document.createElement('canvas'); c.width = 40; c.height = 24; const g = c.getContext('2d'); g.drawImage(i, 0, 0, 40, 24); const d = g.getImageData(0, 0, 40, 24).data, seen = new Set(); for (let k = 0; k < d.length; k += 4) seen.add([d[k] >> 5, d[k + 1] >> 5, d[k + 2] >> 5].join()); return seen.size })
  assert.ok(photo > 12, `the photo has only ${photo} colours, so it is probably blank`)
  pass('The checklist, poll, calculator, radio and camera all work')

  await page.click('[aria-label="Change the room"]')
  await page.click('.look >> text=Rain'); await page.click('.look [aria-label=Plum]'); await page.click('.look >> text=Day')
  await page.waitForFunction(() => desk.stage.around.weather.rain > 0.9 && !desk.stage.evening)
  await page.keyboard.press('Escape'); await page.click('[aria-label="Change the room"]')
  const cat = await page.evaluate(() => { const c = desk.controls; c.leave(); c.pos.set(8, 1.6, -6); c.yaw = -0.33; c.pitch = 0.12; for (let i = 0; i < 80; i++) c.update(0.05); const v = desk.stage.around.catBody.position.clone(); v.y += 9; v.project(desk.stage.camera); return [(v.x + 1) / 2 * innerWidth, (1 - v.y) / 2 * innerHeight] })
  await page.mouse.click(cat[0], cat[1]); await page.waitForFunction(() => desk.settings.get('pets') === 1 && desk.stage.around.petted < 9)
  pass('Weather and mat can be changed, and the cat can be petted')

  // On a phone the toolbar is icons only, but what its menus hold still needs words.
  const size = page.viewportSize()
  await page.setViewportSize({ width: 390, height: 780 })
  for (const m of ['toys', 'more']) {
    await page.click(`.ruler .${m} summary`)
    const b = await page.locator(`.ruler .${m} .popover`).boundingBox()
    assert.ok(b.x >= 0 && b.x + b.width <= 390 && b.y >= 0, `the ${m} menu runs off a phone's screen`)
  }
  for (const el of await page.locator('.more .popover .tool span').all()) assert.ok((await el.boundingBox())?.width > 20, 'a label in the More menu is hidden')
  await page.click('.ruler .more summary'); await page.setViewportSize(size)
  pass('The menus are labelled on a phone')

  await page.click('.top.right >> text=Start a server'); await page.click('.setup summary')
  const script = () => page.inputValue('.setup textarea')
  assert.match(await script(), /^#!\/bin\/bash\nexport SPATIALDESK_KEY='[\w-]{24}'\ncurl .*\| bash -s --\n$/)
  await page.fill('.setup input[placeholder^=desk]', "x'; id"); assert.equal(await script(), ''); assert.match(await page.textContent('.problem'), /not a domain/)
  await page.fill('.setup input[placeholder^=desk]', 'desk.example.com'); assert.match(await script(), /-- desk\.example\.com/)
  await page.fill('.setup input[placeholder^=desk]', ''); await page.fill('.setup input[inputmode=decimal]', 'nope'); await page.click('text=Find my server')
  await page.waitForSelector('text=Type the address as four numbers')
  await page.click('.setup > button')
  pass('The setup page writes a script and refuses nonsense')

  await page.waitForTimeout(1200); await enter()
  assert.equal(await page.evaluate(() => [...desk.windows.values()].find((w) => w.get('type') === 'note').get('text').toString()), 'Buy milk')
  const kept = await page.evaluate(() => JSON.parse(localStorage.getItem('pin')))
  assert.deepEqual([kept.color, kept.look.shape], ['#12ab9f', worn.toLowerCase()])
  assert.match(await doc('average.py'), /len\(values\)/); assert.equal(await doc('note.md'), 'a  b\n')
  await page.waitForTimeout(500); await go('terminal'); await page.waitForTimeout(1500); await page.click('.terminal .screen'); await type('ls', 'made.txt')
  await page.click('.back'); await page.click('.top.right >> text=Help'); await Promise.all([page.waitForNavigation(), page.click('text=Start over')])
  await page.waitForFunction(() => window.desk?.windows.size === 4)
  assert.match(await doc('average.py'), /len\(valus\)/)
  pass('The room is kept between visits, and Start over resets it')
  assert.deepEqual(errors, [])
  pass('No errors, failed requests or connections')
} catch (e) { console.error(e, errors); await page.screenshot({ path: `test/shots/demo-failed-${process.env.BROWSER ?? 'chromium'}.png` }).catch(() => {}); process.exitCode = 1 }
finally { await browser.close(); server.close() }
