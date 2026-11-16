import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// In development the backend (wrangler dev) runs on :8787. Proxying the game socket through the
// Vite server keeps the browser on one origin, which is also how production works (the Worker serves
// both the built frontend and /ws/*). Use 127.0.0.1: wrangler listens on IPv4 only.
const backendProxy = {
  '/ws': { target: 'http://127.0.0.1:8787', ws: true },
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: backendProxy,
    // Set VITE_ALLOW_ALL_HOSTS=1 to open the dev server from a remote preview/tunnel hostname.
    allowedHosts: globalThis.process?.env?.VITE_ALLOW_ALL_HOSTS ? true : undefined,
  },
  preview: {
    proxy: backendProxy,
  },
})
