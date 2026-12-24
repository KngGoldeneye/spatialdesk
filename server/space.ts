import { execFile } from 'node:child_process'
import { statfs } from 'node:fs/promises'
import { config } from './config.ts'

const MB = 1024 * 1024
const size = (mb: number) => (mb >= 1024 ? `${+(mb / 1024).toFixed(1)} GB` : `${mb} MB`)
const HELP = 'Terminals here can delete files but not write them. Delete some, then type exit and press Enter.'

/** Space taken by a folder, or why it cannot be told. What is inside is written by strangers, so doubt counts against it. */
export function measure(dir: string): Promise<number | string> {
  return new Promise((ok) => {
    execFile('du', ['-skx', dir], { env: { PATH: process.env.PATH, LC_ALL: 'C' }, timeout: 10_000, maxBuffer: 1 << 20 }, (e: any, out, err) => {
      if (e?.killed || e?.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') ok('This room has too many files to keep track of.')
      // Files vanish while du looks, which is fine. A folder that hides its contents is not.
      else if (/Permission denied/.test(err)) ok('This room has folders that the server may not look into. (chmod u+rwx makes them readable.)')
      else ok(Number.parseInt(out) * 1024 || 0)
    })
  })
}

/** Why the terminals of a room may not write files right now, or null if they may. */
export async function whyFull(dir: string): Promise<string | null> {
  // Deleted files that a program still holds open take space that du cannot see, and there may be many
  // rooms. Watching what is left on the disk covers those.
  const fs = await statfs(config.dataDir)
  if (fs.bavail * fs.bsize < config.freeMb * MB) return `The server is keeping its last ${size(config.freeMb)} of disk space free. ${HELP}`
  const used = await measure(dir)
  if (typeof used === 'string') return `${used} ${HELP}`
  return used > config.roomMb * MB ? `This room has used its ${size(config.roomMb)} of file space. ${HELP}` : null
}
