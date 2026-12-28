import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { readFileSync } from 'node:fs'
import { zipSync } from 'fflate'

// Only ship the reviewed sources and setup instructions, never a local executable.
function helperZip() {
  const files = ['Focus.cs', 'Tray.cs', 'Install.cmd', 'Read me.txt']
  return zipSync(Object.fromEntries(files.map(file => {
    const text = readFileSync(new URL('../scripts/dialer-helper/' + file, import.meta.url), 'utf8')
    return [file, Buffer.from(text.replace(/\r?\n/g, '\r\n'))]
  })))
}
// The same reviewed files as phone-controls. No folder inside: Windows makes one when it
// extracts, and Chrome only loads the folder that holds manifest.json itself.
function controlsZip() {
  return zipSync(Object.fromEntries(['manifest.json', 'controls.js'].map(file =>
    [file, new Uint8Array(readFileSync(new URL('../phone-controls/' + file, import.meta.url)))])))
}
// "npm run build" makes the screens. While building, "npx vite web" shows them live next to a running server.
export default defineConfig({
  plugins: [react(), {
    name: 'omira-dialer-helper',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'omira-dialer-helper.zip', source: helperZip() })
      this.emitFile({ type: 'asset', fileName: 'omira-call-controls.zip', source: controlsZip() })
    },
    configureServer(server) {
      server.middlewares.use('/omira-dialer-helper.zip', (_req, res) => {
        res.setHeader('Content-Type', 'application/zip')
        res.end(helperZip())
      })
      server.middlewares.use('/omira-call-controls.zip', (_req, res) => {
        res.setHeader('Content-Type', 'application/zip')
        res.end(controlsZip())
      })
    },
  }],
  build: { outDir: 'dist', emptyOutDir: true, target: 'es2022', chunkSizeWarningLimit: 1200 },
  server: { port: 4781, host: '127.0.0.1', proxy: { '/api': { target: `http://127.0.0.1:${process.env.API_PORT ?? 4780}` } } },
})
