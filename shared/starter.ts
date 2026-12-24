import type { WindowType } from './protocol.ts'

const SCRIPT = `# This script has a bug. Drag this page by its handle and drop it on
# Owl, the clip next to the terminal. Then ask Owl to fix it.

readings = [18.2, 19.1, 21.4, 20.8]


def average(values):
    return sum(values) / len(valus)


print(f"Average temperature: {average(readings):.1f}")
`
/** What a new room contains. */
export const STARTER: { type: WindowType; at: { x: number; z: number; ry: number }; title?: string; text?: string }[] = [
  { type: 'document', at: { x: -2.55, z: -1.7, ry: 0.5 }, title: 'average.py', text: SCRIPT },
  { type: 'terminal', at: { x: 0, z: -2.6, ry: 0 }, title: 'Terminal' },
  { type: 'agent', at: { x: 2.0, z: -2.2, ry: -0.35 } },
  { type: 'whiteboard', at: { x: 4.3, z: 0.1, ry: -1.1 }, title: 'Whiteboard' },
]
