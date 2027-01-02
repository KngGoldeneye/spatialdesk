import { calculate } from './calc.ts'

/** A small table with sums. Cells are text; one that starts with = is worked out. */
export const COLS = ['A', 'B', 'C', 'D', 'E', 'F'], ROWS = 12, MAX_CELL = 200
const REF = /^[A-F]([1-9]|1[0-2])$/
export const isRef = (s: string) => REF.test(s)
/** 1,200 and £3.50 and 12% are numbers too. */
export function asNumber(text: string): number | null {
  const s = text.trim().replace(/^(-?)[£$€]/, '$1').replace(/,(?=\d{3})/g, '')
  return /^-?(\d+\.?\d*|\.\d+)%?$/.test(s) ? (s.endsWith('%') ? Number(s.slice(0, -1)) / 100 : Number(s)) : null
}
const LISTS: Record<string, (n: number[]) => number> = {
  SUM: (n) => n.reduce((a, b) => a + b, 0), COUNT: (n) => n.length,
  AVERAGE: (n) => { if (!n.length) throw new Error('There are no numbers to average.'); return LISTS.SUM(n) / n.length },
  MIN: (n) => (n.length ? Math.min(...n) : 0), MAX: (n) => (n.length ? Math.max(...n) : 0),
}
export type Shown = { text: string; number: boolean; wrong?: string }

/** What every filled cell shows. `get` returns the raw text of a cell. */
export function workOut(get: (ref: string) => string): Map<string, Shown> {
  const done = new Map<string, Shown & { value: number | null }>(), busy = new Set<string>()
  const cell = (ref: string) => {
    const have = done.get(ref)
    if (have) return have
    if (busy.has(ref)) throw new Error('These cells depend on each other.')
    busy.add(ref)
    const raw = get(ref).slice(0, MAX_CELL)
    let out: Shown & { value: number | null }
    if (!raw.startsWith('=')) { const value = asNumber(raw); out = { text: raw, number: value !== null, value } }
    else try {
      const value = formula(raw.slice(1))
      out = { text: String(Number(value.toPrecision(10))), number: true, value }
    } catch (e) { out = { text: '?', number: false, wrong: (e as Error).message, value: null } }
    busy.delete(ref)
    done.set(ref, out)
    return out
  }
  const number = (ref: string): number => {
    const c = cell(ref)
    if (c.wrong) throw new Error(c.wrong.includes('depend') ? c.wrong : `${ref} has a problem.`)
    if (c.value === null && c.text.trim()) throw new Error(`${ref} is not a number.`)
    return c.value ?? 0
  }
  const range = (part: string): number[] => {
    const [from, to = from] = part.split(':')
    if (!isRef(from) || !isRef(to)) throw new Error('Write a range like A1:A5.')
    const [c1, c2] = [from, to].map((r) => COLS.indexOf(r[0])).sort((a, b) => a - b), [r1, r2] = [from, to].map((r) => Number(r.slice(1))).sort((a, b) => a - b), out: number[] = []
    for (let c = c1; c <= c2; c++) for (let r = r1; r <= r2; r++) {
      const ref = COLS[c] + r, v = cell(ref)
      if (v.wrong) throw new Error(v.wrong.includes('depend') ? v.wrong : `${ref} has a problem.`)
      if (v.value !== null) out.push(v.value) // headings in the range are skipped
    }
    return out
  }
  const formula = (f: string): number => calculate(f.toUpperCase().replace(/\s+/g, '')
    .replace(/([A-Z]{3,})\(([^()]*)\)/g, (_, name: string, args: string) => {
      if (!Object.hasOwn(LISTS, name)) throw new Error(`There is no ${name}. Try SUM, AVERAGE, MIN, MAX or COUNT.`)
      return `(${LISTS[name](args.split(',').flatMap(range))})`
    })
    .replace(/[A-Z]\d+/g, (ref: string, at: number, all: string) => {
      if (/^E\d+$/.test(ref) && /[\d.]/.test(all[at - 1] ?? '')) return ref // 1e5
      if (!isRef(ref)) throw new Error(`There is no cell ${ref}.`)
      return `(${number(ref)})`
    }))
  for (const c of COLS) for (let r = 1; r <= ROWS; r++) if (get(c + r)) cell(c + r)
  return done
}
