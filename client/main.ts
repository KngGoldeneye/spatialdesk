import '@fontsource/barlow-semi-condensed/400.css'
import '@fontsource/barlow-semi-condensed/600.css'
import '@fontsource/red-hat-mono/400.css'
import '@fontsource/red-hat-mono/700.css'
import './style.css'
import { STARTER } from '../shared/starter.ts'
import { WINDOW_TYPES, type WindowType } from '../shared/protocol.ts'
import { Sound, Voice } from './audio.ts'
import { Pin } from './characters.ts'
import { Controls, typing } from './controls.ts'
import { h, icon, toast } from './dom.ts'
import * as Y from 'yjs'
import { awareness, CODESPACE, DEMO, doc, invite, Presence, provider, roomName, windows } from './net.ts'
import { Stage } from './scene.ts'
import { Room } from './windows.ts'

await Promise.allSettled(['600 44px "Barlow Semi Condensed"', '14px "Red Hat Mono"'].map((f) => document.fonts.load(f)))

const root = document.getElementById('room')!, hud = document.getElementById('hud')!
const stage = new Stage(root)
const room = new Room(stage)
const pins = new Map<number, Pin>()
let me: { name: string; color: string } | null = null
let sound: Sound | null = null
let voice: Voice | null = null
const COLORS = { Red: '#d8432f', Yellow: '#b97800', Blue: '#2f55a4', Green: '#25805f', Violet: '#8a5a9e', Pink: '#c4487c' }

// ---- people ----------------------------------------------------------------------------------------
const pin = (id: number) => { let p = pins.get(id); if (!p) pins.set(id, (p = new Pin(stage.scene))); return p }
const drop = (id: number) => { pins.get(id)?.dispose(); pins.delete(id); voice?.drop(id); drawPeople() }
const setBrain = (b: string) => { room.brain = b; room.onBrain.forEach((f) => f()) }
let lost = false
const net: Presence = new Presence({
  hello(m) {
    for (const id of [...pins.keys()]) drop(id)
    for (const p of m.peers) { pin(p.id).identify(p.name, p.color); voice?.greet(p.id) }
    setBrain(m.brain); drawPeople()
  },
  peer({ peer }) {
    if (!pins.has(peer.id)) { if (me) toast(`${peer.name} joined`); voice?.greet(peer.id) }
    pin(peer.id).identify(peer.name, peer.color); drawPeople()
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

if (DEMO) {
  setBrain('demo')
  for (const { type, at, title, text } of STARTER) {
    const w = windows.get(room.spawn(type, at))!
    if (title) w.set('title', title)
    if (text) (w.get('text') as Y.Text).insert(0, text)
  }
  room.ask = (win, text) => doc.transact(() => {
    const note = (role: string, by: string, body: string) => new Y.Map<any>([['role', role], ['by', by], ['text', new Y.Text(body)]])
    windows.get(win)!.get('messages').push([note('user', me?.name ?? '', text),
      note('agent', '', 'I can hold your pages here, but I cannot work on them: this demo has no server. Choose Start a server at the top right to get one of your own. Give it a language model too, and I can read, write, run and draw for you.')])
  })
}

const controls = new Controls(stage, root, room, () => drawMode())

// ---- heads-up display -------------------------------------------------------------------------------
const people = h('ul', { class: 'people' })
const things = h('ul', { class: 'things' })
const list = h('details', { class: 'list popover-host' }, h('summary', {}, 'In this room'), h('div', { class: 'popover' }, people, things))
const back = h('button', { type: 'button', class: 'back', hidden: true, onclick: () => controls.leave() }, 'Step back')
const ping = h('span', { class: 'ping' })
const micButton = h('button', { type: 'button', class: 'icon', 'aria-pressed': 'false', 'aria-label': 'Microphone', title: 'Turn on microphone' }, icon('micoff'))
const soundButton = h('button', { type: 'button', class: 'icon', 'aria-pressed': 'true', 'aria-label': 'Sound', title: 'Mute the room' }, icon('sound'))
const aboveButton = h('button', { type: 'button', class: 'tool', onclick: () => controls.above() }, icon('above'), h('span', {}, 'From above'))
const NAMES: Record<WindowType, string> = { terminal: 'Terminal', document: 'Document', whiteboard: 'Whiteboard', browser: 'Web page', agent: 'Agent' }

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
    ['Yellow handle', 'Drag to move a window. Scroll to push or pull it'], ['Drop on a clip', 'Hand that window to the agent'],
  ].flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)]))),
  h('button', { type: 'button', class: 'primary', onclick: () => help.close() }, 'Close'))

hud.append(
  h('div', { class: 'top' }, h('strong', {}, roomName), list, back),
  h('div', { class: 'top right' }, ping, soundButton, DEMO ? null : micButton,
    DEMO && h('a', { class: 'code', href: CODESPACE, target: '_blank', rel: 'noopener' }, 'Start a server'),
    DEMO ? h('a', { class: 'code', href: 'https://github.com/KngGoldeneye/spatialdesk', target: '_blank', rel: 'noopener' }, 'Get the code') : h('button', { type: 'button', onclick: async () => {
      try { await navigator.clipboard.writeText(invite()); toast('Invite link copied. Anyone who has it can use the terminals in this room.') } catch { prompt('Copy this link', invite()) }
    } }, 'Invite'),
    h('button', { type: 'button', onclick: () => help.showModal() }, 'Help')),
  h('nav', { class: 'ruler', 'aria-label': 'Add to the room' },
    ...WINDOW_TYPES.map((type) => h('button', { type: 'button', class: 'tool', onclick: () => {
      if (!DEMO && !provider.synced) return toast('Still connecting. Try again in a moment.')
      controls.leave()
      controls.goTo(room.spawn(type, controls.spot()))
    } }, icon(type), h('span', {}, NAMES[type]))), h('hr'), aboveButton),
  help)
document.addEventListener('pointerdown', (e) => { if (list.open && !list.contains(e.target as Node)) list.open = false })
addEventListener('keydown', (e) => { if (e.key === '?' && !typing() && me && !document.activeElement?.closest('.face')) help.showModal() })

// ---- the door ---------------------------------------------------------------------------------------
const store = { get: (k: string) => { try { return localStorage.getItem(k) } catch { return null } }, set: (k: string, v: string) => { try { localStorage.setItem(k, v) } catch {} } }
const names = Object.entries(COLORS)
const savedColor = store.get('color')
const start = names.some(([, c]) => c === savedColor) ? savedColor! : names[Math.floor(Math.random() * names.length)][1]
const nameField = h('input', { name: 'name', maxlength: '24', autocomplete: 'nickname', value: store.get('name') ?? '', required: true })
const door = h('form', { class: 'card door' },
  h('h1', {}, 'SpatialDesk'),
  h('p', {}, 'A desk big enough to walk around on, with working terminals, shared pages, and clips that do errands.'),
  DEMO && h('p', { class: 'note' }, 'This is a solo demo. Walk, write, draw and move things. Terminals, agents and other people need the server, and nothing here is saved. ',
    h('a', { href: CODESPACE, target: '_blank', rel: 'noopener' }, 'Start your own server on GitHub')),
  h('label', {}, 'Your name', nameField),
  h('fieldset', {}, h('legend', {}, 'Your pin'), ...names.map(([n, c]) => h('label', { class: 'swatch', style: `--ink:${c}`, title: n }, h('input', { type: 'radio', name: 'color', value: c, checked: c === start, 'aria-label': n })))),
  h('button', { class: 'primary' }, DEMO ? 'Walk in' : `Walk into ${roomName}`))
door.addEventListener('submit', (e) => {
  e.preventDefault()
  const data = new FormData(door)
  me = { name: String(data.get('name')).trim() || 'Guest', color: String(data.get('color')) }
  store.set('name', me.name); store.set('color', me.color)
  awareness.setLocalStateField('user', { name: me.name, color: me.color, colorLight: me.color + '33' })
  sound = room.sound = new Sound() // browsers only allow audio after a click like this one
  voice = new Voice(sound, net)
  net.introduce()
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
nameField.focus()

// ---- every frame ------------------------------------------------------------------------------------
let last = performance.now(), sent = 0
stage.gl.setAnimationLoop((now) => {
  const dt = Math.min((now - last) / 1000, 0.1)
  last = now
  room.update(dt)
  controls.update(dt)
  for (const [id, p] of pins) { p.level = voice?.place(id, p.group.position.x, p.group.position.z) ?? 0; p.update(dt, stage.camera.position) }
  sound?.listen(stage.camera)
  if (me && now - sent > 32) {
    sent = now
    const c = controls.cursor
    net.pose({ ...controls.pose, cursor: c ? [c.x, c.y, c.z] : null })
  }
  stage.render()
})
setInterval(() => { ping.textContent = lost ? 'Offline' : net.ping ? `${Math.max(1, Math.round(net.ping))} ms` : '' }, 1000)

if (import.meta.env.DEV || new URLSearchParams(location.search).has('debug')) (window as any).desk = { controls, room, stage, net, windows, pins, get voice() { return voice }, get sound() { return sound } }
