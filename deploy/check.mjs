// Used in CI against an installed server: node deploy/check.mjs <invite link> <word that must or must not be there> [write]
import { WebSocket } from 'ws'
import { WebsocketProvider } from 'y-websocket'
import * as Y from 'yjs'
const [link, word, mode] = process.argv.slice(2), url = new URL(link), key = new URLSearchParams(url.hash.slice(1)).get('key')
const base = url.origin.replace('http', 'ws'), doc = new Y.Doc()
class Browser extends WebSocket { constructor(u, p) { super(u, p, { origin: url.origin }) } } // send Origin, as a browser would
const until = async (f, what) => { for (let i = 0; i < 300; i++) { const v = f(); if (v) return v; await new Promise((r) => setTimeout(r, 100)) } throw new Error('Timed out: ' + what) }
const sync = new WebsocketProvider(base + '/sync', 'ci', doc, { params: { key }, disableBc: true, WebSocketPolyfill: Browser })
await until(() => sync.synced, 'joining the room')
const [id, page] = ['terminal', 'document'].map((t) => [...doc.getMap('windows')].find(([, w]) => w.get('type') === t))
const term = new Browser(`${base}/term/ci/${id[0]}?key=${key}`)
let out = ''
term.on('message', (d) => (out += d))
await until(() => out.includes('$'), 'a shell prompt')
term.send('cat /etc/hostname; id -u; echo $((6*7))-ok\r')
await until(() => out.includes('42-ok'), 'a command in the sandbox')
if (!/desk/.test(out)) throw new Error('That was not the sandbox: ' + out)
const text = page[1].get('text')
if (mode === 'write') { text.insert(0, `# ${word}\n`); await new Promise((r) => setTimeout(r, 2500)) }
else if (!text.toString().includes(word)) throw new Error('The room was not kept')
console.log(mode === 'write' ? 'ok  joined over HTTPS, ran a sandboxed command, wrote to a page' : 'ok  the room and its terminal are back')
process.exit(0)
