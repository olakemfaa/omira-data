import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
// "npm run build" makes the screens. While building, "npx vite web" shows them live next to a running server.
export default defineConfig({
  plugins: [react()],
  build: { outDir: 'dist', emptyOutDir: true, target: 'es2022', chunkSizeWarningLimit: 1200 },
  server: { port: 4781, host: '127.0.0.1', proxy: { '/api': { target: `http://127.0.0.1:${process.env.API_PORT ?? 4780}` } } },
})
