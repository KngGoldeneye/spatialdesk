// Serves the built demo and opens it in a browser, for the tests beside this file.
import { createReadStream, existsSync, mkdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import path from 'node:path'
const { [process.env.BROWSER ?? 'chromium']: engine } = createRequire(import.meta.url)('playwright')

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.json': 'application/json' }
export const server = createServer((q, r) => {
  const p = new URL(q.url, 'http://x').pathname.replace(/^\/spatialdesk\//, ''), f = path.join('site', p || 'index.html')
  if (!existsSync(f)) return r.writeHead(404).end()
  r.writeHead(200, { 'content-type': TYPES[path.extname(f)] ?? 'application/octet-stream' }); createReadStream(f).pipe(r)
})
await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
export const url = process.argv[2] ?? `http://127.0.0.1:${server.address().port}/spatialdesk/`
mkdirSync('test/shots', { recursive: true })
// CI has no graphics card, so Firefox needs persuading.
export const browser = await engine.launch(process.env.BROWSER === 'firefox'
  ? { headless: !process.env.DISPLAY, firefoxUserPrefs: { 'webgl.force-enabled': true, 'webgl.disabled': false, 'gfx.webrender.software': true } } : {})
export const errors = []
export const page = await (await browser.newContext({ viewport: { width: 1360, height: 820 } })).newPage()
page.setDefaultTimeout(30_000)
page.on('pageerror', (e) => errors.push(e.message))
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
page.on('websocket', (w) => errors.push('opened a connection to ' + w.url()))
page.on('response', (r) => r.status() >= 400 && errors.push(r.status() + ' ' + r.url()))
page.on('dialog', (d) => d.accept())
let step = 0
export const pass = (s) => console.log(`ok ${++step}  ${s}`)
export const enter = async () => { await page.goto(url + '?debug&simple'); await page.fill('input[name=name]', 'Bob'); await page.click('.door .primary') }
export const go = (type) => page.evaluate((t) => { const id = [...desk.windows].find(([, w]) => w.get('type') === t)[0]; desk.controls.goTo(id); return id }, type)
export const idle = () => page.waitForFunction(() => [...desk.windows.values()].every((w) => w.get('type') !== 'agent' || (w.get('status') === 'idle' && w.get('messages').length)))
export const ask = async (text) => {
  const n = await page.evaluate(() => [...desk.windows.values()].find((w) => w.get('type') === 'agent').get('messages').length)
  await page.fill('.agent textarea', text); await page.press('.agent textarea', 'Enter')
  await page.waitForFunction((n) => [...desk.windows.values()].find((w) => w.get('type') === 'agent').get('messages').length > n + 1, n); await idle()
  return page.evaluate(() => { const m = [...desk.windows.values()].find((w) => w.get('type') === 'agent').get('messages'); return m.get(m.length - 1).get('text').toString() })
}
export const screen = () => page.evaluate(() => [...document.querySelectorAll('.xterm-rows > div')].map((d) => d.textContent.replace(/\u00a0/g, ' ').trimEnd()).join('\n').trimEnd())
export const type = async (cmd, want) => {
  await page.keyboard.type(cmd + '\n')
  await page.waitForFunction((w) => [...document.querySelectorAll('.xterm-rows > div')].map((d) => d.textContent.replace(/\u00a0/g, ' ')).join('\n').includes(w), want).catch(async () => { throw new Error(`${cmd}: wanted "${want}", got:\n${await screen()}`) })
}
export const doc = (name) => page.evaluate((n) => [...desk.windows.values()].find((w) => w.get('title') === n)?.get('text').toString(), name)

/** Runs the checks, and leaves a picture behind if one fails. */
export async function run(name, checks) {
  try {
    await checks()
    if (errors.length) throw new Error('The page reported problems')
    pass('No errors, failed requests or connections')
  } catch (e) {
    console.error(e, errors); process.exitCode = 1
    await page.screenshot({ path: `test/shots/${name}-failed-${process.env.BROWSER ?? 'chromium'}.png` }).catch(() => {})
  } finally { await browser.close(); server.close() }
}
