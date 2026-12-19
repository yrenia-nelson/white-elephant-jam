import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { cloudflare } from '@cloudflare/vite-plugin'
import { execSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { staticLandingHtml } from './src/components/landingCopy'

// Which build this is (shared/version.ts): open pages compare it with the deployed one and reload
// at a quiet moment when it changes. "dev" while developing, which never asks anyone to reload.
const buildId = (command: string) => {
  if (process.env.BUILD_ID) return process.env.BUILD_ID
  if (command !== 'build') return 'dev'
  let sha = 'local'
  try { sha = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() } catch { /* not a git checkout */ }
  // Kept in the environment: the config is evaluated once per build environment (page and Worker),
  // and both must get the same ID.
  process.env.BUILD_ID = `${sha}-${Date.now().toString(36)}`
  return process.env.BUILD_ID
}

// Leaves the build ID next to the build (dist/.build-id) for deploy scripts that bundle the Worker themselves.
const recordBuildId = (id: string): Plugin => ({
  name: 'record-build-id',
  apply: 'build',
  closeBundle() {
    mkdirSync('dist', { recursive: true })
    writeFileSync('dist/.build-id', id)
  },
})

// The front page's words as plain HTML in the page's root, for crawlers and previews that don't run
// scripts (src/components/landingCopy.ts). React replaces them when it starts.
const staticLanding = (): Plugin => ({
  name: 'static-landing',
  transformIndexHtml(html) {
    const root = '<div id="root"></div>'
    if (!html.includes(root)) throw new Error('index.html has no empty root for the static front page')
    return html.replace(root, `<div id="root"><div class="static-landing">${staticLandingHtml()}</div></div>`)
  },
})

// One dev server for everything: Vite serves the React app, and the Cloudflare plugin runs the
// Worker + Durable Object (worker/) inside workerd, exactly as in production.
export default defineConfig(({ command }) => {
  const id = buildId(command)
  return {
    define: { __BUILD_ID__: JSON.stringify(id) },
    plugins: [react(), cloudflare({
              // Workers AI only runs on Cloudflare: locally it would need a Cloudflare login. Without remote
              // bindings, local dev uses the recorded icon answers instead (see worker/iconSuggest.ts).
              remoteBindings: process.env.CLOUDFLARE_REMOTE_BINDINGS === '1',
          }), recordBuildId(id), staticLanding()],
    server: {
      // Set VITE_ALLOW_ALL_HOSTS=1 to open the dev server from a remote preview/tunnel hostname.
      allowedHosts: process.env.VITE_ALLOW_ALL_HOSTS ? true : undefined,
    },
  }
})
