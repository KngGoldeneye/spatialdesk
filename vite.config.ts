import { cpSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { defineConfig, type Plugin } from 'vite'

/** The demo runs real Python in the browser. Serve it from the same place, not from someone else's CDN. */
const bundlePython = (): Plugin => ({
  name: 'bundle-python',
  writeBundle({ dir }) {
    const from = path.dirname(createRequire(import.meta.url).resolve('pyodide/package.json'))
    for (const f of ['pyodide.mjs', 'pyodide.asm.mjs', 'pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide-lock.json']) cpSync(path.join(from, f), path.join(dir!, 'pyodide', f))
  },
})
export default defineConfig(({ mode }) => ({
  root: 'client',
  build: { outDir: '../dist', emptyOutDir: true, chunkSizeWarningLimit: 2500 },
  worker: { format: 'es' },
  plugins: mode === 'demo' ? [bundlePython()] : [],
}))
