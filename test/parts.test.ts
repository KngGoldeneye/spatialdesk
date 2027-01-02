import { expect, test } from 'vitest'
import * as Y from 'yjs'
import { calculate } from '../shared/calc.ts'
import { WINDOW_TYPES } from '../shared/protocol.ts'
import { asNumber, workOut } from '../shared/sheet.ts'
import { freshParts, isSound, pictureOk } from '../shared/windows.ts'

test('sums come out right', () => {
  const sums: [string, number][] = [['2+3×4', 14], ['(2+3)×4', 20], ['10−2−3', 5], ['12÷4÷3', 1], ['2^3^2', 512], ['−2^2', -4], ['2×−3', -6], ['50%', 0.5], ['200×10%', 20], ['√16+1', 5], ['2π', 6.28318530718], ['3(4+1)', 15], ['0.1+0.2', 0.3], ['1,000+1', 1001], ['(1+2', 3], ['1e3', 1000], ['.5×2', 1]]
  for (const [s, v] of sums) expect([s, calculate(s)]).toEqual([s, v])
  for (const bad of ['', '2+', '×3', '2..3', '()', 'alert(1)', '1 2 x', '(((']) expect(() => calculate(bad), bad).toThrow()
  expect(() => calculate('1÷0')).toThrow('divide by zero')
  expect(() => calculate('√−1')).toThrow('no answer')
})
test('every kind of window starts out sound, and is unsound without its parts', () => {
  const windows = new Y.Doc().getMap<Y.Map<any>>('w')
  for (const type of WINDOW_TYPES) {
    const w = new Y.Map<any>(), parts = Object.entries(freshParts(type))
    for (const [k, v] of parts) w.set(k, v)
    windows.set(type, w)
    expect([type, isSound(type, w)]).toEqual([type, true])
    for (const [k, v] of parts) if (v instanceof Y.AbstractType) { const was = w.get(k); w.set(k, 'x'); expect(isSound(type, w)).toBe(false); w.set(k, was instanceof Y.Text ? new Y.Text() : was instanceof Y.Array ? new Y.Array() : new Y.Map()) }
  }
})
test('only real, small pictures are shown', () => {
  expect(pictureOk('data:image/jpeg;base64,/9j/4AAQ')).toBe(true)
  for (const bad of ['javascript:alert(1)', 'data:text/html;base64,AAAA', 'data:image/svg+xml;base64,AAAA', 'https://x.example/a.jpg', 'data:image/png;base64,AA"onerror=', 'data:image/png;base64,' + 'A'.repeat(500_000), null, 5]) expect(pictureOk(bad)).toBe(false)
})
test('tables add up, and say what is wrong', () => {
  const show = (cells: Record<string, string>) => Object.fromEntries([...workOut((r) => cells[r] ?? '')].map(([k, v]) => [k, v.wrong ?? v.text]))
  expect(show({ A1: 'Price', A2: '£1,200.50', A3: '3', B1: '=SUM(A1:A3)', B2: '=b1*2', B3: '=average(a2:a3, a3)', B4: '=-A3^2', B5: '=1e3+C9', B6: '=MAX(A3:A2)-COUNT(A1:A3)' })).toMatchObject({ B1: '1203.5', B2: '2407', B3: '402.1666667', B4: '-9', B5: '1000', B6: '1198.5' })
  expect(show({ A1: 'x', B1: '=A1+1', B2: '=B3', B3: '=B2', B4: '=1/0', B5: '=B4', B6: '=Z9', B7: '=FOO(A1)', B8: '=A1:A2', B9: '=' })).toMatchObject({ B1: 'A1 is not a number.', B2: 'These cells depend on each other.', B3: 'These cells depend on each other.', B4: 'You cannot divide by zero.', B5: 'B4 has a problem.', B6: 'There is no cell Z9.', B7: expect.stringContaining('There is no FOO'), B8: expect.any(String), B9: expect.any(String) })
  expect(['1,200', '-£3.5', '12%', '.5', '1.2.3', '12 eggs', '', '0x10'].map(asNumber)).toEqual([1200, -3.5, 0.12, 0.5, null, null, null, null])
})
