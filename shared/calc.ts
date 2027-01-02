/** Works out a sum such as "2 × (3 + 4) ^ 2 ÷ 7". Its own small parser, so nothing typed here is ever run as code. */
export function calculate(input: string): number {
  const s = input.replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-').replace(/,/g, '').replace(/\s+/g, '')
  let i = 0
  const fail = (): never => { throw new Error('That sum is not finished.') }
  const sum = (): number => { let v = product(); while (s[i] === '+' || s[i] === '-') v = s[i++] === '+' ? v + product() : v - product(); return v }
  const product = (): number => {
    let v = signed()
    for (;;) {
      if (s[i] === '*') { i++; v *= signed() } else if (s[i] === '/') { i++; v /= signed() }
      else if (s[i] === '(' || s[i] === 'π' || s[i] === '√') v *= signed() // 2π, 3(4+1)
      else return v
    }
  }
  const signed = (): number => (s[i] === '-' ? (i++, -signed()) : s[i] === '+' ? (i++, signed()) : power())
  const power = (): number => { const v = after(); return s[i] === '^' ? (i++, v ** signed()) : v }
  const after = (): number => { let v = atom(); while (s[i] === '%') { i++; v /= 100 } return v }
  const atom = (): number => {
    if (s[i] === '(') { i++; const v = sum(); if (s[i] === ')') i++; else if (i < s.length) fail(); return v } // a missing last ) is forgiven
    if (s[i] === 'π') { i++; return Math.PI }
    if (s[i] === '√') { i++; return Math.sqrt(signed()) }
    const m = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(s.slice(i)) ?? fail()
    i += m[0].length
    return Number(m[0])
  }
  if (!s || s.length > 300) fail()
  const v = sum()
  if (i < s.length) fail()
  if (!Number.isFinite(v)) throw new Error(Number.isNaN(v) ? 'That has no answer.' : 'You cannot divide by zero.')
  return Number(v.toPrecision(12))
}
