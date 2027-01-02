/** Wire formats and room vocabulary shared by the browser and the server. */

export type WindowType = 'terminal' | 'document' | 'note' | 'whiteboard' | 'browser' | 'timer' | 'checklist' | 'poll' | 'picture' | 'radio' | 'calculator' | 'board' | 'calendar' | 'table' | 'flashcards' | 'piano' | 'agent'
export const WINDOW_TYPES: WindowType[] = ['terminal', 'document', 'note', 'whiteboard', 'browser', 'timer', 'checklist', 'poll', 'picture', 'radio', 'calculator', 'board', 'calendar', 'table', 'flashcards', 'piano', 'agent']
export const NOTE_COLORS = { Yellow: '#f9dc6b', Pink: '#f6b3ab', Blue: '#aed3ec', Green: '#b9dfb4' }

/** Small things to play with. They are not windows, and live in a map of their own. */
export const TOYS = ['marble', 'ball', 'duck', 'car', 'rocket', 'top', 'die', 'xylophone', 'lantern', 'drum', 'robot', 'ufo', 'fireworks', 'bubbles', 'jackbox', 'magicball', 'snowglobe', 'train', 'bowling', 'cradle', 'cube', 'dinosaur', 'balloon', 'disco', 'gumball', 'plant'] as const
export type ToyKind = (typeof TOYS)[number]
export const MAX_TOYS = 40

/** Furniture and ornaments. They stay where you put them, and only move while someone is decorating. */
export const DECOR = ['rug', 'sofa', 'chair', 'table', 'lamp', 'bookcase', 'tree', 'flowers', 'cactus', 'fence', 'campfire', 'tent', 'fountain', 'sign', 'bunting', 'lights', 'balloons', 'candles', 'rainbow', 'snowman'] as const
export type DecorKind = (typeof DECOR)[number]
export const MAX_DECOR = 80
export const DECOR_SIZE = [0.5, 2.5] as const

export const WALLS = { Cream: '#cfc4ae', Sage: '#a3b394', Sky: '#a3c0d0', Blush: '#d9b0a4', Navy: '#3d4f6e', Charcoal: '#4a4d50' }
export const CURTAINS = { Brick: '#9c4a3c', Mustard: '#c9962e', Forest: '#3f6b4f', Ocean: '#34617f', Plum: '#6b3f5e', Linen: '#d8ccb4' }
export const PAPERS = ['plain', 'stripes', 'dots', 'stars'] as const
export const STRINGS = { mixed: [0xffc46b, 0xff7d5e, 0xffe7a8, 0x8fd0ff, 0xff9ecf], warm: [0xffc46b, 0xffb04a, 0xffe0a0], ice: [0x8fd0ff, 0xdff3ff, 0x9fb4ff], candy: [0xff7db4, 0xffffff, 0xff9ecf], off: [] as number[] }

export const WEATHERS = ['clear', 'rain', 'snow'] as const
export const MATS = { Green: '#35705f', Blue: '#2f5480', Plum: '#6b3a5c', Charcoal: '#32383c', Sand: '#8a7350' }

/** Half the width and depth of the cutting mat, in metres. Nobody and nothing goes past its edge. */
export const MAT = { x: 20, z: 14 }
export function onMat(x: number, z: number, margin = 1): [number, number] {
  const fit = (v: number, half: number) => Math.min(half - margin, Math.max(margin - half, v))
  return [fit(x, MAT.x), fit(z, MAT.z)]
}

/** Size of each window's face in CSS pixels. 1 metre in the room = PX_PER_M pixels. */
export const PX_PER_M = 400
export const FACE: Record<WindowType, [number, number]> = {
  terminal: [860, 540],
  document: [720, 640],
  note: [340, 340],
  whiteboard: [960, 600],
  browser: [1024, 680],
  timer: [360, 290],
  checklist: [400, 480],
  poll: [400, 440],
  picture: [600, 480],
  radio: [480, 290],
  calculator: [320, 460],
  board: [780, 520],
  calendar: [640, 600],
  table: [760, 500],
  flashcards: [460, 420],
  piano: [720, 290],
  agent: [440, 600],
}
export const WHITEBOARD_HEADER = 44
export const WHITEBOARD_INKS = { Black: '#26302e', Red: '#d8432f', Blue: '#2f55a4', Green: '#25805f' }
export const TERM_COLS = 96
export const TERM_ROWS = 27

/** Height of the middle of a window above the mat. */
export const windowY = (type: WindowType) => FACE[type][1] / PX_PER_M / 2 + 0.55

export interface Pose {
  x: number; y: number; z: number; yaw: number; pitch: number
  /** Where this person's pointer touches the room, if anywhere. */
  cursor: [number, number, number] | null
}
/** Everything about a pin that its owner can choose, besides its colour. */
export const LOOKS = {
  shape: ['classic', 'ball', 'cube', 'star', 'gem', 'mushroom'],
  hat: ['none', 'top hat', 'party hat', 'crown', 'propeller cap', 'cat ears', 'headphones', 'halo', 'flower', 'wizard hat'],
  face: ['bright', 'happy', 'sleepy', 'glasses', 'cool', 'surprised', 'one eye'],
  finish: ['glossy', 'matte', 'metal', 'stripes', 'dots', 'glitter'],
} as const
export type LookPart = keyof typeof LOOKS
export type Look = Record<LookPart, string>
/** Any input becomes a look that can be drawn; unknown parts fall back to the first choice. */
export function tidyLook(raw: unknown): Look {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  return Object.fromEntries(Object.entries(LOOKS).map(([k, v]) => [k, (v as readonly unknown[]).includes(r[k]) ? r[k] : v[0]])) as Look
}
export const COLOR_RE = /^#[0-9a-f]{6}$/i

export interface Peer { id: number; name: string; color: string; voice: boolean; look: Look }

// Poses go out ~30 times a second per person, so they are binary: 33 bytes up, 35 down.
export const POSE_UP = 33
export const POSE_DOWN = POSE_UP + 2

export function encodePose(p: Pose): ArrayBuffer {
  const buf = new ArrayBuffer(POSE_UP)
  const v = new DataView(buf)
  ;[p.x, p.y, p.z, p.yaw, p.pitch].forEach((n, i) => v.setFloat32(i * 4, n))
  v.setUint8(20, p.cursor ? 1 : 0)
  p.cursor?.forEach((n, i) => v.setFloat32(21 + i * 4, n))
  return buf
}

/** Decodes a relayed pose: sender id, then the bytes that sender uploaded. */
export function decodePose(buf: ArrayBuffer): { id: number; pose: Pose } | null {
  if (buf.byteLength !== POSE_DOWN) return null
  const v = new DataView(buf)
  const f = (i: number) => v.getFloat32(2 + i)
  const nums = [f(0), f(4), f(8), f(12), f(16)]
  const cursor = v.getUint8(22) ? ([f(21), f(25), f(29)] as [number, number, number]) : null
  if (![...nums, ...(cursor ?? [])].every(Number.isFinite)) return null
  return { id: v.getUint16(0), pose: { x: nums[0], y: nums[1], z: nums[2], yaw: nums[3], pitch: nums[4], cursor } }
}

export type ClientMsg =
  | { t: 'me'; name: string; color: string; voice: boolean; look: Look }
  | { t: 'signal'; to: number; data: unknown }
  | { t: 'ping'; at: number }
  | { t: 'ask'; win: string; text: string }
  | { t: 'stop'; win: string }

export type ServerMsg =
  | { t: 'hello'; id: number; peers: Peer[]; brain: string }
  | { t: 'peer'; peer: Peer }
  | { t: 'leave'; id: number }
  | { t: 'signal'; from: number; data: any }
  | { t: 'pong'; at: number }
  | { t: 'brain'; brain: string }
  | { t: 'notice'; text: string }

export const ROOM_RE = /^[a-z0-9][a-z0-9-]{0,39}$/
/** File names are flat on purpose: no slashes, no leading dot. */
export const FILE_RE = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}$/
