import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { containersOf, Desk, hasDocker, until } from './helpers.ts'

describe.skipIf(!hasDocker)('disk space', () => {
  const desk = new Desk()
  beforeAll(() => desk.start({ SPATIALDESK_ROOM_MB: '60', SPATIALDESK_FREE_MB: '1' }))
  afterAll(() => desk.stop())
  const usedMb = (room: string) => Number.parseInt(execFileSync('du', ['-sm', path.join(desk.data, 'rooms', room, 'workspace')]).toString())

  async function shell(room: string) {
    const r = await desk.join(room), t = await desk.socket(`/term/${room}/${r.find('terminal')[0]}`)
    const type = async (cmd: string, wait: string | RegExp) => {
      const from = t.text().length
      t.ws.send(cmd + '\r')
      await until(() => (typeof wait === 'string' ? t.text().slice(from).includes(wait) : wait.test(t.text().slice(from))), `${cmd} -> ${wait}`)
      return t.text().slice(from)
    }
    await until(() => t.text().includes('$'), 'prompt')
    return { type, t }
  }

  test('a room that writes too much is stopped, can clean up, and can then write again', async () => {
    const { type } = await shell('big')
    const out = await type('i=0; while :; do i=$((i+1)); head -c 10M /dev/zero > f$i; sleep 0.1; done', /used its 60 MB of file space[\s\S]*\$ /)
    expect(out).toContain('delete files but not write them')
    const after = usedMb('big')
    expect(after).toBeGreaterThan(50)
    expect(after).toBeLessThan(400)
    await type('echo hello > new; echo checked-$((1+1))', /File too large[\s\S]*checked-2/)
    expect(await type('stat -c size=%s new', /size=\d/)).toContain('size=0')
    await type('rm f*; echo gone-$((1+1))', 'gone-2')
    expect(usedMb('big')).toBeLessThan(5)
    await type('exit', 'Press Enter')
    await type('', '$ ')
    expect(await type('echo hello > new; stat -c size=%s new', /size=\d/)).toContain('size=6')
  })

  test('hiding files from the count does not help', async () => {
    const { type } = await shell('hide')
    await type('mkdir h && head -c 1M /dev/zero > h/x && chmod 300 h', process.getuid?.() === 0 ? '$ ' : 'may not look into')
    // Following the advice in the message puts it right, and lets this test delete its own folder.
    await new Promise((r) => setTimeout(r, 1500))
    await type('chmod u+rwx h; ls h; echo open-$((1+1))', /x\s[\s\S]*open-2/)
  })

  test('printing forever is not kept on disk', async () => {
    const { t } = await shell('noise')
    const ids = containersOf(desk)
    expect(ids.length).toBeGreaterThan(0)
    const drivers = execFileSync('docker', ['inspect', '-f', '{{.HostConfig.LogConfig.Type}}', ...ids]).toString().trim().split('\n')
    expect(new Set(drivers)).toEqual(new Set(['none']))
    t.ws.terminate()
  })

  test('when the disk itself runs low, no room may write', async () => {
    await desk.restart({ SPATIALDESK_FREE_MB: '999999999' })
    const { type, t } = await shell('low')
    expect(t.text()).toContain('of disk space free')
    expect(await type('echo hello > new; stat -c size=%s new', /size=\d/)).toContain('size=0')
  })
})
