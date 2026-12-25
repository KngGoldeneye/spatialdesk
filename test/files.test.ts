import { execFileSync } from 'node:child_process'
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import * as Y from 'yjs'
import { applyDiff, sharedEnds, writeSafe } from '../server/files.ts'

let dir: string
beforeEach(() => { dir = mkdtempSync(path.join(os.tmpdir(), 'spatialdesk-files-')) })
afterEach(() => rmSync(dir, { recursive: true, force: true }))

test('saving keeps a script executable and leaves nothing behind', () => {
  writeFileSync(path.join(dir, 'a.sh'), 'old'); chmodSync(path.join(dir, 'a.sh'), 0o755)
  expect(writeSafe(dir, 'a.sh', 'new')).toBe(true)
  expect(statSync(path.join(dir, 'a.sh')).mode & 0o777).toBe(0o755)
  expect(readdirSync(dir)).toEqual(['a.sh'])
})

test('saving over a link replaces the link and spares its target', () => {
  const target = path.join(dir, 'target'), link = path.join(dir, 'a.md')
  writeFileSync(target, 'host file'); symlinkSync(target, link)
  expect(writeSafe(dir, 'a.md', 'page')).toBe(true)
  expect([readFileSync(target, 'utf8'), readFileSync(link, 'utf8')]).toEqual(['host file', 'page'])
})

test.skipIf(process.getuid?.() !== 0 || process.platform !== 'linux')('a full disk leaves the old file whole', () => {
  execFileSync('mount', ['-t', 'tmpfs', '-o', 'size=64k', 'tmpfs', dir])
  try {
    writeFileSync(path.join(dir, 'a.md'), 'precious')
    try { writeFileSync(path.join(dir, 'fill'), Buffer.alloc(1 << 20)) } catch {}
    expect(writeSafe(dir, 'a.md', 'x'.repeat(20_000))).toBe(false)
    expect(readFileSync(path.join(dir, 'a.md'), 'utf8')).toBe('precious')
  } finally { execFileSync('umount', [dir]) }
})

test('random edits full of emoji reach another person intact', () => {
  const chars = ['a', 'b', '\n', 'é', '😀', '😁', '👩‍💻', '𝒳']
  const text = () => Array.from({ length: Math.floor(Math.random() * 12) }, () => chars[Math.floor(Math.random() * chars.length)]).join('')
  const mine = new Y.Doc(), theirs = new Y.Doc()
  mine.on('update', (u) => Y.applyUpdate(theirs, u))
  for (let i = 0; i < 3000; i++) {
    const next = text()
    applyDiff(mine.getText('t'), next, null)
    expect(theirs.getText('t').toString()).toBe(next)
  }
  expect(sharedEnds('aXa', 'aa')).toEqual([1, 1])
})
