import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { cloudflare } from '@cloudflare/vite-plugin'

// One dev server for everything: Vite serves the React app, and the Cloudflare plugin runs the
// Worker + Durable Object (worker/) inside workerd, exactly as in production.
export default defineConfig({
  plugins: [react(), cloudflare({
            // Workers AI only runs on Cloudflare: locally it would need a Cloudflare login. Without remote
            // bindings, local dev uses the recorded icon answers instead (see worker/iconSuggest.ts).
            remoteBindings: process.env.CLOUDFLARE_REMOTE_BINDINGS === '1',
        })],
  server: {
    // Set VITE_ALLOW_ALL_HOSTS=1 to open the dev server from a remote preview/tunnel hostname.
    allowedHosts: process.env.VITE_ALLOW_ALL_HOSTS ? true : undefined,
  },
})
