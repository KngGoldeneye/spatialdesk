import { execFileSync } from 'node:child_process'
import { expect, test } from 'vitest'
import { onMat } from '../shared/protocol.ts'
import { DOMAIN_RE, IP_RE, newKey, serverUrl, setupScript } from '../shared/setup.ts'

test('the setup script is valid bash and carries the choices', () => {
  const key = newKey(), s = setupScript({ key, domain: 'desk.example.com', claudeKey: 'sk-ant-api03-abc_DEF-123456' })
  expect(key).toMatch(/^[A-Za-z0-9_-]{24}$/)
  execFileSync('bash', ['-n'], { input: s })
  expect(s).toMatch(/^#!\/bin\/bash\n/)
  expect(s).toContain(`SPATIALDESK_KEY='${key}'`)
  expect(s).toMatch(/\| bash -s -- desk\.example\.com\n$/)
  expect(setupScript({ key })).not.toContain('ANTHROPIC')
})
test('nothing unexpected can get into a script that runs as root', () => {
  const key = newKey()
  for (const bad of ["a.com'; rm -rf /", 'a.com b', '$(id).com', 'https://a.com', 'localhost', 'a..com', '-a.com']) {
    expect(DOMAIN_RE.test(bad)).toBe(false)
    expect(() => setupScript({ key, domain: bad })).toThrow()
  }
  expect(() => setupScript({ key: "x'; id; '" })).toThrow()
  expect(() => setupScript({ key, claudeKey: "sk-ant-aaaaaaaaaaaa'; id" })).toThrow()
})
test('addresses', () => {
  expect(serverUrl('203.0.113.7')).toBe('https://203-0-113-7.sslip.io')
  expect(serverUrl('', 'desk.example.com')).toBe('https://desk.example.com')
  expect(['1.2.3.4', '255.0.0.1'].every((i) => IP_RE.test(i))).toBe(true)
  expect(['1.2.3', '256.1.1.1', '1.2.3.4.5', 'a.b.c.d'].some((i) => IP_RE.test(i))).toBe(false)
})
test('the mat has an edge', () => { expect(onMat(999, -999)).toEqual([19, -13]); expect(onMat(3, 4)).toEqual([3, 4]) })
