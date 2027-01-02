import type * as Y from 'yjs'
import { CURTAINS, DECOR, MATS, MAX_DECOR, PAPERS, STRINGS, WALLS, WEATHERS, type DecorKind } from '../shared/protocol.ts'
import { pictureOk } from '../shared/windows.ts'
import { typing, type Controls } from './controls.ts'
import { SETS, type Decor } from './decor.ts'
import { PLAIN } from './decorthings.ts'
import { h, icon, toast } from './dom.ts'
import { shrink } from './panels/picture.ts'
import type { Stage } from './scene.ts'

const NAMES: Record<DecorKind, string> = { rug: 'Rug', sofa: 'Sofa', chair: 'Chair', table: 'Tea table', lamp: 'Lamp', bookcase: 'Bookcase', tree: 'Tree', flowers: 'Flowers', cactus: 'Cactus', fence: 'Fence', campfire: 'Campfire', tent: 'Tent', fountain: 'Fountain', sign: 'Sign', bunting: 'Bunting', lights: 'Fairy lights', balloons: 'Balloons', candles: 'Candles', rainbow: 'Rainbow', snowman: 'Snowman' }
const PAINTS = { Red: '#c2371f', Orange: '#e8812e', Yellow: '#f2c230', Green: '#4f9a4a', Teal: '#2f9c95', Blue: '#2f6fbf', Purple: '#8a5a9e', Pink: '#e27aa0', Wood: '#a8703f', White: '#f4f1e6', Grey: '#8d989a', Black: '#32383c' }
const FRAMES = { art: 'Wide frame', poster: 'Tall frame' } as const
const cap = (s: string) => s[0].toUpperCase() + s.slice(1)

/** The decorating panel: things to put out, and how the room itself looks. */
export function decorating(decor: Decor, controls: Controls, stage: Stage, settings: Y.Map<any>, ready: () => boolean) {
  const full = () => toast(`That is as much as the room can hold: ${MAX_DECOR} decorations. Remove some first.`)
  const button = (label: string, run: () => void, props = {}) => h('button', { type: 'button', onclick: () => (ready() ? run() : toast('Still connecting. Try again in a moment.')), ...props }, label)

  // ---- things
  const things = h('div', { class: 'pick' }, ...DECOR.map((k) => button(NAMES[k], () => { const [x, z, ry] = controls.ahead(3.6); if (!decor.add(k, x, z, ry)) full() })))
  const sets = h('div', { class: 'pick' }, ...Object.keys(SETS).map((name) => button(name, () => { const [x, z, ry] = controls.ahead(6); if (!decor.addSet(name, x, z, ry)) full() })))
  const undo = button('Undo', () => decor.undo())
  const clear = button('Remove everything', () => { decor.clear(); toast('All the decorations are gone.', { label: 'Undo', run: () => decor.undo() }) })
  const hint = h('p', {}, '')
  const page1 = h('div', { class: 'page' }, hint, things, h('b', {}, 'Ready-made'), sets, h('div', { class: 'row' }, undo, clear))

  // ---- the room
  const marks: (() => void)[] = []
  const chips = (label: string, key: string, all: [string, unknown][], first: unknown, swatch = false) => {
    const row = h('div', { class: 'chips', role: 'group', 'aria-label': label }, ...all.map(([name, value]) => button(swatch ? '' : name, () => settings.set(key, value), { class: swatch ? 'swatch' : '', title: name, 'aria-label': name, style: swatch ? `--ink:${value}` : undefined })))
    const now = () => (all.some(([, v]) => v === settings.get(key)) ? settings.get(key) : first)
    marks.push(() => all.forEach(([, v], i) => row.children[i].setAttribute('aria-pressed', String(v === now()))))
    return { els: [h('b', {}, label), row], now }
  }
  const light = chips('Light', 'evening', [['Day', false], ['Evening', true]], false)
  const sky = chips('Weather', 'weather', WEATHERS.map((w) => [cap(w), w]), 'clear')
  const wall = chips('Walls', 'wall', Object.entries(WALLS), WALLS.Cream, true), paper = chips('Wallpaper', 'paper', PAPERS.map((p) => [cap(p), p]), 'plain')
  const curtain = chips('Curtains', 'curtain', Object.entries(CURTAINS), CURTAINS.Brick, true), string = chips('String lights', 'string', Object.keys(STRINGS).map((s) => [cap(s), s]), 'mixed')
  const mat = chips('Mat', 'mat', Object.entries(MATS), MATS.Green, true)
  const clutter = chips('Things on the desk', 'tidy', [['Leave out', false], ['Put away', true]], false)
  const pictures = Object.entries(FRAMES).map(([key, name]) => {
    const pick = h('input', { type: 'file', accept: 'image/*', hidden: true, 'aria-label': `Picture for the ${name.toLowerCase()}` })
    pick.addEventListener('change', async () => {
      const file = pick.files?.[0]
      pick.value = ''
      if (!file) return
      try {
        const b = await createImageBitmap(file), src = shrink(b, b.width, b.height)
        b.close()
        if (src) settings.set(key, src); else toast('That picture is too detailed to share. Try a smaller one.')
      } catch { toast('That file is not a picture this browser can open.') }
    })
    const back = button('Put back', () => settings.delete(key), { 'aria-label': `Put back the picture in the ${name.toLowerCase()}` })
    marks.push(() => { back.hidden = !pictureOk(settings.get(key)) })
    return h('div', { class: 'row' }, h('span', {}, name), button('Choose', () => pick.click(), { 'aria-label': `Choose a picture for the ${name.toLowerCase()}` }), back, pick)
  })
  const page2 = h('div', { class: 'page' }, ...[light, sky, wall, paper, curtain, string, mat, clutter].flatMap((c) => c.els), h('b', {}, 'Pictures on the left wall'), ...pictures, h('small', {}, 'Everyone in the room sees the same.'))

  // ---- the panel
  const tabs = [h('button', { type: 'button', role: 'tab', onclick: () => show(0) }, 'Things'), h('button', { type: 'button', role: 'tab', onclick: () => show(1) }, 'Room')]
  const show = (n: number) => { tabs.forEach((t, i) => t.setAttribute('aria-selected', String(i === n))); page1.hidden = n !== 0; page2.hidden = n !== 1; if (n) decor.select(null) }
  const panel = h('aside', { class: 'deck', hidden: true, 'aria-label': 'Decorate' }, h('header', {}, h('div', { role: 'tablist' }, ...tabs), h('button', { type: 'button', class: 'primary', onclick: () => close() }, 'Done')), page1, page2)

  // ---- what you can do with the thing you picked
  const name = h('strong')
  const words = h('input', { type: 'text', maxlength: '60', 'aria-label': 'Words on the sign', placeholder: 'Words on the sign' })
  words.addEventListener('input', () => decor.set('text', words.value))
  const paints = h('div', { class: 'swatches' }, ...Object.entries(PAINTS).map(([n, c]) => button('', () => decor.set('color', c), { class: 'swatch', title: n, 'aria-label': n, style: `--ink:${c}`, 'data-c': c })))
  const bar = h('div', { class: 'tweak', hidden: true, role: 'toolbar', 'aria-label': 'Change this decoration' }, name, words, paints, h('div', { class: 'row' },
    button('↺', () => decor.turn(Math.PI / 12), { title: 'Turn left', 'aria-label': 'Turn left' }), button('↻', () => decor.turn(-Math.PI / 12), { title: 'Turn right', 'aria-label': 'Turn right' }),
    button('Smaller', () => decor.grow(1 / 1.15)), button('Bigger', () => decor.grow(1.15)), button('Copy', () => { if (!decor.copy()) full() }), button('Remove', () => decor.remove()),
    h('button', { type: 'button', class: 'icon', 'aria-label': 'Finish with this one', title: 'Finish with this one', onclick: () => decor.select(null) }, icon('close'))))

  const draw = () => {
    const it = decor.get(decor.selected)
    panel.hidden = !decor.on; bar.hidden = !decor.on || !it
    document.body.classList.toggle('decorating', decor.on); document.body.classList.toggle('picked', decor.on && !!it)
    undo.disabled = !decor.canUndo; clear.disabled = !decor.count
    hint.textContent = decor.count ? 'Drag things to move them. Click one to turn it, resize it or paint it.' : 'Choose something, and it appears in front of you.'
    if (!it) return
    name.textContent = NAMES[it.kind]
    words.hidden = it.kind !== 'sign'; paints.hidden = PLAIN.includes(it.kind)
    if (document.activeElement !== words) words.value = String(it.d.get('text') ?? '')
    for (const b of paints.children) b.setAttribute('aria-pressed', String((b as HTMLElement).dataset.c === it.d.get('color')))
  }
  decor.changed = draw
  const open = (tab = 0) => { controls.leave(); decor.start(); show(tab) }
  const close = () => decor.finish()
  addEventListener('keydown', (e) => {
    if (!decor.on || e.ctrlKey || e.metaKey || e.altKey) return
    if (e.key === 'Escape') { if (typing()) (document.activeElement as HTMLElement).blur(); else if (decor.selected) decor.select(null); else if (controls.mode === 'walk') close(); return }
    if (typing() || !decor.selected) return
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); decor.remove() } else if (e.code === 'KeyR') decor.turn(e.shiftKey ? -Math.PI / 12 : Math.PI / 12)
  })

  /** Makes the room match its settings. */
  const apply = () => {
    for (const m of marks) m()
    stage.weather = sky.now()
    const a = stage.around
    stage.desk.paint.mat(mat.now()); stage.desk.tidy(clutter.now())
    a.paintWalls(wall.now(), paper.now()); a.paintCurtains(curtain.now()); a.setLights(STRINGS[string.now() as keyof typeof STRINGS])
    for (const key of Object.keys(FRAMES) as (keyof typeof FRAMES)[]) a.hang(key, pictureOk(settings.get(key)) ? settings.get(key) : null)
  }
  show(0); draw()
  return { panel, bar, open, close, apply }
}
