import { MAX_PICTURE, pictureOk } from '../../shared/windows.ts'
import { h, toast } from '../dom.ts'
import { doc } from '../net.ts'
import type { Panel, PanelContext } from '../windows.ts'

/** Shrinks a picture until it is small enough to share with the room. */
export function shrink(source: CanvasImageSource, w: number, hgt: number): string | null {
  for (const side of [1100, 800, 560]) for (const quality of [0.84, 0.66]) {
    const k = Math.min(1, side / Math.max(w, hgt)), c = h('canvas', { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(hgt * k)) }), g = c.getContext('2d')!
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(source, 0, 0, c.width, c.height)
    const url = c.toDataURL('image/jpeg', quality)
    if (url.length < MAX_PICTURE && pictureOk(url)) return url
  }
  return null
}

export function picturePanel({ id, win, room }: PanelContext): Panel {
  const body = h('div', { class: 'photo' })
  const caption = h('input', { class: 'caption', type: 'text', placeholder: 'Write a caption', 'aria-label': 'Caption', maxlength: '80' })
  caption.addEventListener('change', () => win.set('caption', caption.value))
  const use = async (file: Blob | null | undefined) => {
    if (!file) return
    try {
      const b = await createImageBitmap(file), src = shrink(b, b.width, b.height)
      b.close()
      if (src) win.set('src', src); else toast('That picture is too detailed to share. Try a smaller one.')
    } catch { toast('That file is not a picture this browser can open.') }
  }
  const pick = h('input', { type: 'file', accept: 'image/*', hidden: true })
  pick.addEventListener('change', () => { void use(pick.files?.[0]); pick.value = '' })
  const choose = h('button', { type: 'button', onclick: () => pick.click() }, 'Choose')
  const snap = h('button', { type: 'button', class: 'run', onclick: () => room.takePhoto(id) }, 'Take a photo')
  const save = h('button', { type: 'button', onclick: () => h('a', { href: win.get('src'), download: 'spatialdesk.jpg' }).click() }, 'Save')
  let shown: string | null = null
  const draw = () => {
    const src = pictureOk(win.get('src')) ? (win.get('src') as string) : ''
    if (document.activeElement !== caption) caption.value = String(win.get('caption') ?? '')
    save.hidden = !src
    if (src === shown) return
    shown = src
    body.replaceChildren(src ? h('img', { src, alt: caption.value || 'A shared picture', draggable: false }) : h('p', { class: 'empty' }, 'Drop a picture here, choose one, or take a photo of the room.'), caption)
  }
  body.addEventListener('dragover', (e) => e.preventDefault())
  body.addEventListener('drop', (e) => { e.preventDefault(); void use(e.dataTransfer?.files[0]) })
  const paste = (e: ClipboardEvent) => { if (body.closest('.focused')) void use([...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith('image/'))) }
  addEventListener('paste', paste)
  win.observe(draw); draw()
  void doc
  return { body, tools: [snap, choose, save, pick], dispose: () => { win.unobserve(draw); removeEventListener('paste', paste) } }
}
