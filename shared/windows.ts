import * as Y from 'yjs'
import { NOTE_COLORS, type WindowType } from './protocol.ts'

/** What each kind of window holds besides its place and title. Browsers and the server both make windows from this. */
const PARTS: Record<WindowType, Record<string, () => unknown>> = {
  terminal: {},
  document: { text: () => new Y.Text() },
  note: { text: () => new Y.Text(), color: () => NOTE_COLORS.Yellow },
  whiteboard: { strokes: () => new Y.Array() },
  browser: { url: () => '' },
  timer: { ends: () => 0, left: () => 5 * 60_000 },
  checklist: { items: () => new Y.Array() },
  poll: { question: () => '', options: () => new Y.Array(), votes: () => new Y.Map() },
  picture: { src: () => '', caption: () => '' },
  radio: { on: () => false, station: () => 0 },
  calculator: { sum: () => '' },
  board: { cards: () => new Y.Array() },
  calendar: { events: () => new Y.Map() },
  table: { cells: () => new Y.Map() },
  flashcards: { cards: () => new Y.Array() },
  piano: { notes: () => new Y.Map(), tune: () => [], plays: () => 0 },
  agent: { messages: () => new Y.Array(), holding: () => new Y.Map(), status: () => 'idle', at: () => null },
}
export function freshParts(type: WindowType): Record<string, unknown> {
  return Object.fromEntries(Object.entries(PARTS[type]).map(([k, make]) => [k, make()]))
}
/** Whether a window can be shown without surprises. Shared types must be there; plain values are checked where they are used. */
export function isSound(type: WindowType, w: Y.Map<any>): boolean {
  return Object.entries(PARTS[type]).every(([k, make]) => {
    const want = make()
    return !(want instanceof Y.AbstractType) || w.get(k)?.constructor === want.constructor
  })
}

export const MAX_PICTURE = 400_000
export const pictureOk = (src: unknown): src is string => typeof src === 'string' && src.length < MAX_PICTURE && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(src)
export const BOARD_COLUMNS = ['To do', 'Doing', 'Done'] as const
export const DAY_RE = /^\d{4}-\d\d-\d\d$/
export const STATIONS = ['Rainy window', 'Neon drive', 'Music box'] as const
