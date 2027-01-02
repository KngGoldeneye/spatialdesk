import '@fontsource/barlow-semi-condensed/400.css'
import '@fontsource/barlow-semi-condensed/600.css'
import '@fontsource/red-hat-mono/400.css'
import '@fontsource/red-hat-mono/700.css'
import './style.css'
import { MATS, ROOM_RE, TOYS, WEATHERS, type Look, type ToyKind, WINDOW_TYPES, type WindowType } from '../shared/protocol.ts'
import { Sound, Voice } from './audio.ts'
import { Pin, readable } from './pin.ts'
import { savedOutfit, wardrobe } from './wardrobe.ts'
import { Controls, typing } from './controls.ts'
import { h, icon, toast } from './dom.ts'
import { beatOf } from './radio.ts'
import { shrink } from './panels/picture.ts'
import { Toys } from './toys.ts'
import { awareness, DEMO, doc, invite, Presence, provider, roomName, windows } from './net.ts'
import { Stage } from './scene.ts'
import { Room } from './windows.ts'

await Promise.allSettled(['600 44px "Barlow Semi Condensed"', '14px "Red Hat Mono"'].map((f) => document.fonts.load(f)))

const root = document.getElementById('room')!, hud = document.getElementById('hud')!
let stage: Stage
try { stage = new Stage(root) } catch (e) {
  document.body.append(h('div', { class: 'card door' }, h('h1', {}, 'This browser cannot show the room'),
    h('p', {}, 'SpatialDesk needs WebGL 2 for its 3D graphics. Turn on hardware acceleration in the browser settings, or try another browser.')))
  throw e
}
const room = new Room(stage)
const pins = new Map<number, Pin>()
let me: { name: string; color: string; look: Look } | null = null
let sound: Sound | null = null
let voice: Voice | null = null

// ---- people ----------------------------------------------------------------------------------------
const pin = (id: number) => { let p = pins.get(id); if (!p) pins.set(id, (p = new Pin(stage.scene))); return p }
const drop = (id: number) => { pins.get(id)?.dispose(); pins.delete(id); voice?.drop(id); drawPeople() }
const setBrain = (b: string) => { room.brain = b; room.onBrain.forEach((f) => f()) }
let lost = false
const net: Presence = new Presence({
  hello(m) {
    for (const id of [...pins.keys()]) drop(id)
    for (const p of m.peers) { pin(p.id).identify(p.name, p.color, p.look); voice?.greet(p.id) }
    setBrain(m.brain); drawPeople()
  },
  peer({ peer }) {
    if (!pins.has(peer.id)) { if (me) toast(`${peer.name} joined`); voice?.greet(peer.id) }
    pin(peer.id).identify(peer.name, peer.color, peer.look); drawPeople()
  },
  leave: ({ id }) => drop(id),
  signal: ({ from, data }) => void voice?.signal(from, data),
  brain: (m) => setBrain(m.brain),
  notice: (m) => toast(m.text),
  pose: (id, p) => { if (net.peers.has(id)) pin(id).moveTo(p) },
  status(s) {
    if (s === 'refused') { provider.disconnect(); refused(); return }
    if (s === 'open') { provider.connect(); if (lost) toast('Back in the room') }
    if (s === 'lost' && !lost) { voice?.dropAll(); toast('Lost the connection. Trying again…') }
    lost = s === 'lost'
  },
}, () => me && { ...me, voice: !!voice?.on })
room.ask = (win, text) => net.send({ t: 'ask', win, text })
room.stop = (win) => net.send({ t: 'stop', win })

const toys = new Toys(stage)
const controls = new Controls(stage, root, room, toys, () => drawMode())
let warned = false
controls.edge = () => { if (!warned) toast('That is the edge of the mat.'); warned = true }
toys.rolled = (n) => toast(`You rolled a ${n}`)
let startOver = () => {}
if (DEMO) {
  setBrain('demo')
  startOver = (await import('./demo/index.ts')).startDemo(room, () => me?.name ?? '', () => controls.spot())
}

// Day or evening is part of the room, so everyone sees the same light.
const settings = doc.getMap<any>('room')
const lightButton = h('button', { type: 'button', class: 'icon', onclick: () => settings.set('evening', !settings.get('evening')) })
const drawLight = () => {
  stage.evening = settings.get('evening') === true
  lightButton.replaceChildren(icon(stage.evening ? 'sun' : 'moon'))
  lightButton.title = stage.evening ? 'Back to daylight' : 'Turn on the lamp'
  lightButton.setAttribute('aria-label', lightButton.title)
}
const chips = (label: string, all: [string, string][], key: string, first: string, swatch = false) => {
  const row = h('div', { class: 'chips', role: 'group', 'aria-label': label }, ...all.map(([name, value]) => h('button', { type: 'button', class: swatch ? 'swatch' : '', title: name, 'aria-label': name, 'data-v': value, style: swatch ? `--ink:${value}` : undefined, onclick: () => settings.set(key, value) }, swatch ? null : name)))
  const mark = () => { const now = all.some(([, v]) => v === settings.get(key)) ? settings.get(key) : first; for (const b of row.children) b.setAttribute('aria-pressed', String((b as HTMLElement).dataset.v === now)); return now as string }
  return { row, mark }
}
const sky = chips('Weather', [['Clear', 'clear'], ['Rain', 'rain'], ['Snow', 'snow']], 'weather', 'clear'), mats = chips('Mat', Object.entries(MATS), 'mat', MATS.Green, true)
const dayKeys = h('div', { class: 'chips', role: 'group', 'aria-label': 'Time of day' }, ...[['Day', false], ['Evening', true]].map(([n, v]) => h('button', { type: 'button', onclick: () => settings.set('evening', v) }, String(n))))
const lookMenu: HTMLDetailsElement = h('details', { class: 'list look' }, h('summary', { class: 'icon', title: 'Change the room', 'aria-label': 'Change the room' }, icon('room')), h('div', { class: 'popover' }, h('b', {}, 'Light'), dayKeys, h('b', {}, 'Weather'), sky.row, h('b', {}, 'Mat'), mats.row, h('small', {}, 'Everyone in the room sees the same.')))
let painted: string = MATS.Green, pets: number | null = null
const drawLook = () => {
  drawLight()
  ;[...dayKeys.children].forEach((b, i) => b.setAttribute('aria-pressed', String(!!i === stage.evening)))
  stage.weather = WEATHERS.find((w) => w === sky.mark()) ?? 'clear'
  const m = mats.mark()
  if (m !== painted) stage.desk.paint.mat((painted = m))
  const n = Number(settings.get('pets')) || 0
  if (pets !== null && n !== pets) { stage.around.pet(); sound?.meow(31, 12, -70) }
  pets = n
}
settings.observe(drawLook); drawLook()
controls.pet = () => settings.set('pets', (Number(settings.get('pets')) || 0) + 1)
stage.thunder = () => sound?.thunder(0, 30, -90)
toys.beat = () => (room.playing === null ? null : beatOf(room.playing))

// Time to get into position, then a flash.
room.takePhoto = (id) => {
  controls.leave()
  const count = h('div', { class: 'countdown', role: 'status' }, '3')
  document.body.append(count)
  let n = 3
  const timer = setInterval(() => {
    if (--n > 0) { count.textContent = String(n); return }
    clearInterval(timer)
    const shot = stage.photo(), src = shrink(shot, shot.width, shot.height), c = stage.camera.position
    count.textContent = ''; count.classList.add('flash'); setTimeout(() => count.remove(), 450)
    sound?.shutter(c.x, c.y, c.z)
    const w = room.get(id)
    if (w && src) { w.set('src', src); toast('Got it. The photo is in its frame.') }
  }, 900)
}
let setup: HTMLDialogElement | null = null
if (DEMO) setup = (await import('./demo/setup.ts')).setupDialog()

// ---- rooms ------------------------------------------------------------------------------------------
const recent: string[] = (() => { try { const r = JSON.parse(localStorage.getItem('rooms') ?? '[]'); return Array.isArray(r) ? r.filter((x) => ROOM_RE.test(x)) : [] } catch { return [] } })()
const goRoom = (name: string) => { const u = new URL(invite()); const q = new URLSearchParams(u.hash.slice(1)); q.set('room', name); location.hash = q.toString() }
const roomField = h('input', { type: 'text', placeholder: 'Name a room', 'aria-label': 'Room name', maxlength: '40', spellcheck: 'false', autocapitalize: 'off' })
const roomsMenu = h('details', { class: 'list' }, h('summary', {}, h('strong', {}, roomName)), h('div', { class: 'popover' },
  h('ul', { class: 'things' }, ...recent.filter((r) => r !== roomName).slice(0, 8).map((r) => h('li', {}, h('button', { type: 'button', onclick: () => goRoom(r) }, r)))),
  h('form', { class: 'row', onsubmit: (e: Event) => {
    e.preventDefault()
    const name = roomField.value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40)
    if (!ROOM_RE.test(name)) return toast('Use letters and numbers for a room name.')
    if (name !== roomName) goRoom(name)
  } }, roomField, h('button', { type: 'submit', class: 'primary' }, 'Go')),
  h('small', {}, 'A new name makes a new, empty room on this server.')))

// ---- heads-up display -------------------------------------------------------------------------------
const people = h('ul', { class: 'people' })
const things = h('ul', { class: 'things' })
const list = h('details', { class: 'list popover-host' }, h('summary', {}, 'In this room'), h('div', { class: 'popover' }, people, things))
const back = h('button', { type: 'button', class: 'back', hidden: true, onclick: () => controls.leave() }, 'Step back')
const ping = h('span', { class: 'ping' })
const micButton = h('button', { type: 'button', class: 'icon', 'aria-pressed': 'false', 'aria-label': 'Microphone', title: 'Turn on microphone' }, icon('micoff'))
const soundButton = h('button', { type: 'button', class: 'icon', 'aria-pressed': 'true', 'aria-label': 'Sound', title: 'Mute the room' }, icon('sound'))
const aboveButton = h('button', { type: 'button', class: 'tool', onclick: () => controls.above() }, icon('above'), h('span', {}, 'From above'))
const NAMES: Record<WindowType, string> = { terminal: 'Terminal', document: 'Document', whiteboard: 'Whiteboard', note: 'Note', timer: 'Timer', checklist: 'Checklist', poll: 'Poll', picture: 'Picture', radio: 'Radio', calculator: 'Calculator', browser: 'Web page', agent: 'Agent' }

function drawPeople() {
  people.replaceChildren(
    h('li', {}, h('i', { style: `background:${me?.color ?? '#888'}` }), `${me?.name ?? ''} (you)`),
    ...[...net.peers.values()].map((p) => h('li', {}, h('i', { style: `background:${p.color}` }), p.name, p.voice ? icon('mic') : null)))
}
let thingsKey = ''
function drawThings() {
  const next = [...windows].map(([id, w]) => id + w.get('title')).join()
  if (next === thingsKey) return
  thingsKey = next
  things.replaceChildren(...[...windows].map(([id, w]) => h('li', {}, h('button', { type: 'button', onclick: () => { list.open = false; controls.goTo(id) } }, icon(w.get('type')), w.get('title')))))
}
room.changed = drawThings
function drawMode() {
  back.hidden = controls.mode !== 'window'
  document.body.classList.toggle('at-window', !back.hidden)
  aboveButton.setAttribute('aria-pressed', String(controls.mode === 'above'))
}

micButton.onclick = async () => {
  if (!voice) return
  try { await voice.toggle() } catch { toast('The browser blocked the microphone. Allow it in the address bar, then try again.'); return }
  micButton.replaceChildren(icon(voice.on ? 'mic' : 'micoff'))
  micButton.setAttribute('aria-pressed', String(voice.on))
  micButton.title = voice.on ? 'Turn off microphone' : 'Turn on microphone'
  net.introduce()
}
soundButton.onclick = () => {
  if (!sound) return
  sound.mute(!sound.muted)
  soundButton.replaceChildren(icon(sound.muted ? 'soundoff' : 'sound'))
  soundButton.setAttribute('aria-pressed', String(!sound.muted))
  soundButton.title = sound.muted ? 'Unmute the room' : 'Mute the room'
}

const help = h('dialog', { class: 'card' }, h('h2', {}, 'Getting around'),
  h('dl', {}, ...([
    ['W A S D', 'Walk. Hold Shift to run'], ['Q E', 'Turn'], ['Drag', 'Look around'], ['Click the mat', 'Walk there'],
    ['Click a window', 'Go to it and use it'], ['Esc', 'Step back. In a terminal, use the Step back button'],
    ['Yellow handle', 'Drag to move a window. Scroll to push or pull it'], ['Drop on a clip', 'Hand that window to the agent'], ['Toys', 'Walk into them, tap them, or drag them'], ['Click the cat', 'Pet it'], ['Pin button', 'Change how you look to others'],
  ].flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)]))),
  h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', onclick: () => help.close() }, 'Close'),
    DEMO && h('button', { type: 'button', onclick: () => { if (confirm('Clear this demo and put everything back as it was?')) startOver() } }, 'Start over')))

const MAIN: WindowType[] = ['terminal', 'document', 'note', 'whiteboard', 'agent']
function spawner(type: WindowType) {
  return h('button', { type: 'button', class: 'tool', onclick: () => {
    if (!DEMO && !provider.synced) return toast('Still connecting. Try again in a moment.')
    moreMenu.open = false
    controls.leave()
    controls.goTo(room.spawn(type, controls.spot()))
  } }, icon(type), h('span', {}, NAMES[type]))
}
const moreMenu: HTMLDetailsElement = h('details', { class: 'list tray more' }, h('summary', { class: 'tool' }, icon('more'), h('span', {}, 'More')), h('div', { class: 'popover up' }))
moreMenu.querySelector('.popover')!.append(...WINDOW_TYPES.filter((t) => !MAIN.includes(t)).map(spawner))
const TOY_NAMES: Record<ToyKind, string> = { marble: 'Marble', ball: 'Beach ball', duck: 'Duck', car: 'Wind-up car', rocket: 'Rocket', top: 'Spinning top', die: 'Die', xylophone: 'Xylophone', lantern: 'Lantern', drum: 'Drum', robot: 'Robot', ufo: 'UFO', fireworks: 'Fireworks', bubbles: 'Bubble machine', jackbox: 'Jack-in-the-box', magicball: 'Magic ball', snowglobe: 'Snow globe', train: 'Train set', bowling: 'Bowling', cradle: 'Cradle', cube: 'Puzzle cube', dinosaur: 'Dinosaur', balloon: 'Hot-air balloon', disco: 'Disco ball', gumball: 'Gumball machine', plant: 'Plant' }
const toyMenu: HTMLDetailsElement = h('details', { class: 'list tray toys' }, h('summary', { class: 'tool' }, icon('toys'), h('span', {}, 'Toys')), h('div', { class: 'popover up' },
  ...TOYS.map((kind) => h('button', { type: 'button', onclick: () => {
    if (!DEMO && !provider.synced) return toast('Still connecting. Try again in a moment.')
    controls.leave()
    const [x, z] = controls.nearby()
    toyMenu.open = false // or it would cover the toy
    if (!toys.add(kind, x, z)) toast('There are enough toys out. Put some away first.')
  } }, TOY_NAMES[kind])),
  h('p', {}, 'Tap a toy, or walk into it. Drag one off the mat to put it away.'),
  h('button', { type: 'button', onclick: () => { toys.clear(); toyMenu.open = false } }, 'Put them all away')))

hud.append(
  h('div', { class: 'top' }, DEMO ? h('strong', {}, 'demo') : roomsMenu, list, back),
  h('div', { class: 'top right' }, ping, h('button', { type: 'button', class: 'icon', title: 'Change your pin', 'aria-label': 'Change your pin', onclick: () => openCloset() }, icon('pin')), lookMenu, lightButton, soundButton, DEMO ? null : micButton,
    DEMO && h('button', { type: 'button', class: 'code', onclick: () => setup?.showModal() }, 'Start a server'),
    DEMO ? h('a', { class: 'code source', href: 'https://github.com/KngGoldeneye/spatialdesk', target: '_blank', rel: 'noopener' }, 'Get the code') : h('button', { type: 'button', onclick: async () => {
      try { await navigator.clipboard.writeText(invite()); toast('Invite link copied. Anyone who has it can use the terminals in this room.') } catch { prompt('Copy this link', invite()) }
    } }, 'Invite'),
    h('button', { type: 'button', onclick: () => help.showModal() }, 'Help')),
  h('nav', { class: 'ruler', 'aria-label': 'Add to the room' },
    ...MAIN.map(spawner), moreMenu, toyMenu, h('hr'), aboveButton),
  help)
document.addEventListener('pointerdown', (e) => { for (const d of [list, roomsMenu, toyMenu, moreMenu, lookMenu]) if (d.open && !d.contains(e.target as Node)) d.open = false })
if (setup) hud.after(setup)
addEventListener('keydown', (e) => { if (e.key === '?' && !typing() && me && !document.activeElement?.closest('.face')) help.showModal() })

// ---- your pin ---------------------------------------------------------------------------------------
const self = new Pin(stage.scene)
function dress(name: string) {
  const o = dressing.outfit
  me = { name, ...o }
  self.identify(name, o.color, o.look)
  // Other people's editors put white text on this colour, so a pale one is darkened there.
  const ink = readable(o.color) === '#ffffff' ? o.color : '#' + [1, 3, 5].map((i) => Math.round(parseInt(o.color.slice(i, i + 2), 16) * 0.55).toString(16).padStart(2, '0')).join('')
  awareness.setLocalStateField('user', { name, color: ink, colorLight: ink + '33' })
}
const closet = h('dialog', { class: 'card closet' }, h('h2', {}, 'Your pin'), h('div', { class: 'here' }),
  h('button', { type: 'button', class: 'primary', onclick: () => closet.close() }, 'Done'))
closet.addEventListener('close', () => { dressing.save(); dress(me?.name ?? 'Guest'); net.introduce(); drawPeople() })
hud.append(closet)
function openCloset() { closet.querySelector('.here')!.replaceChildren(dressing.el); closet.showModal(); dressing.open() }

// ---- the door ---------------------------------------------------------------------------------------
const store = { get: (k: string) => { try { return localStorage.getItem(k) } catch { return null } }, set: (k: string, v: string) => { try { localStorage.setItem(k, v) } catch {} } }
const dressing = wardrobe(savedOutfit())
const nameField = h('input', { name: 'name', maxlength: '24', autocomplete: 'nickname', value: store.get('name') ?? '', required: true })
const door = h('form', { class: 'card door' },
  h('h1', {}, 'SpatialDesk'),
  h('p', {}, 'A desk big enough to walk around on, with working terminals, shared pages, and clips that do errands.'),
  DEMO && h('p', { class: 'note' }, 'This demo is yours alone and runs in your browser, real Python included. For company, full Linux terminals and smarter agents, ',
    h('button', { type: 'button', class: 'link', onclick: () => setup?.showModal() }, 'get your own server')),
  h('label', {}, 'Your name', nameField),
  h('div', { class: 'yours' }, h('b', {}, 'Your pin'), dressing.el),
  h('button', { class: 'primary' }, DEMO ? 'Walk in' : `Walk into ${roomName}`))
door.addEventListener('submit', (e) => {
  e.preventDefault()
  const data = new FormData(door)
  store.set('name', String(data.get('name')).trim())
  dressing.save()
  dress(String(data.get('name')).trim() || 'Guest')
  sound = room.sound = toys.sound = new Sound() // browsers only allow audio after a click like this one
  voice = new Voice(sound, net)
  net.introduce()
  if (!DEMO) try { localStorage.setItem('rooms', JSON.stringify([roomName, ...recent.filter((r) => r !== roomName)].slice(0, 12))) } catch {}
  door.remove()
  hud.hidden = false
  controls.enabled = true
  drawPeople(); drawThings()
})
function refused() {
  door.remove(); hud.hidden = true; controls.enabled = false
  document.body.append(h('div', { class: 'card door' }, h('h1', {}, 'This link does not open the room'),
    h('p', {}, 'Its key is missing or out of date. Use the full link that the server prints when it starts, or ask whoever invited you for a new one.')))
}
document.body.append(door)
dressing.open()
nameField.focus()
setTimeout(() => stage.polish(), 400)
if (setup && new URLSearchParams(location.search).has('server')) setup.showModal()

// Footsteps light up the mat, yours and everyone else's.
const steps = new Map<number, [number, number]>()
function walked(id: number, x: number, z: number, on: boolean) {
  const was = steps.get(id)
  if (!was || !on || Math.hypot(x - was[0], z - was[1]) > 4) { steps.set(id, [x, z]); return }
  if (Math.hypot(x - was[0], z - was[1]) < 1.1) return
  steps.set(id, [x, z])
  stage.desk.splash(x, z, 0.8)
}

// ---- every frame ------------------------------------------------------------------------------------
let last = performance.now(), sent = 0
// Let the welcome card appear first: the very first frame is by far the slowest.
requestAnimationFrame(() => setTimeout(() => stage.gl.setAnimationLoop(draw), 30))
function draw(now: number) {
  const dt = Math.min((now - last) / 1000, 0.1)
  if (!document.hidden) stage.adapt(now - last)
  last = now
  stage.update(dt)
  toys.update(dt)
  stage.around.beat = toys.beat()
  sound?.rain(stage.around.weather.rain, 0, 25, -76)
  room.update(dt)
  controls.update(dt)
  walked(0, stage.camera.position.x, stage.camera.position.z, controls.mode === 'walk')
  for (const [id, p] of pins) { walked(id, p.group.position.x, p.group.position.z, p.group.visible)
    p.level = voice?.place(id, p.group.position.x, p.group.position.z) ?? 0; p.update(dt, stage.camera.position) }
  if (me) {
    self.shown = controls.mode === 'above'
    self.moveTo({ ...controls.pose, cursor: null })
    self.update(dt, stage.camera.position)
  }
  sound?.listen(stage.camera)
  if (me && now - sent > 32) {
    sent = now
    const c = controls.cursor
    net.pose({ ...controls.pose, cursor: c ? [c.x, c.y, c.z] : null })
  }
  stage.render()
}
setInterval(() => { ping.textContent = lost ? 'Offline' : net.ping ? `${Math.max(1, Math.round(net.ping))} ms` : '' }, 1000)

if (import.meta.env.DEV || new URLSearchParams(location.search).has('debug')) (window as any).desk = { self, toys, settings, controls, room, stage, net, windows, pins, get voice() { return voice }, get sound() { return sound } }
