/** Wire formats and room vocabulary shared by the browser and the server. */

export type WindowType = 'terminal' | 'document' | 'whiteboard' | 'browser' | 'agent'
export const WINDOW_TYPES: WindowType[] = ['terminal', 'document', 'whiteboard', 'browser', 'agent']

/** Size of each window's face in CSS pixels. 1 metre in the room = PX_PER_M pixels. */
export const PX_PER_M = 400
export const FACE: Record<WindowType, [number, number]> = {
  terminal: [860, 540],
  document: [720, 640],
  whiteboard: [960, 600],
  browser: [1024, 680],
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
export interface Peer { id: number; name: string; color: string; voice: boolean }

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
  | { t: 'me'; name: string; color: string; voice: boolean }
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
