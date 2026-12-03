import { Hono } from 'hono'
import { GameState } from './gameState'
import { servePhoto } from './linkPreview'
import { robotsTxt } from './robots'
import { serveTopicIcon } from './topicIcon'
import { BUILD_ID, MIN_CLIENT_PROTOCOL, PROTOCOL, type VersionInfo } from '../shared/version'

// Game IDs are 7 lowercase letters/digits (see frontend generateGameId). Rejecting anything else
// stops arbitrary URLs from creating new Durable Objects.
const GAME_ID_RE = /^[a-z0-9]{7}$/

const app = new Hono<{ Bindings: Env }>()

app.get('/health', (c) => c.text('White Elephant Backend is Running!'))

// Open pages ask this now and then, to notice a new deploy and reload at a quiet moment.
app.get('/version', (c) => {
  c.header('Cache-Control', 'no-store')
  return c.json({ build: BUILD_ID, protocol: PROTOCOL, minProtocol: MIN_CLIENT_PROTOCOL } satisfies VersionInfo)
})

// Search engines index only the real address. Staging, the workers.dev addresses and anything
// else (previews, local dev) say "keep out", so a test deploy never shows up in search results.
app.get('/robots.txt', (c) => {
  c.header('Cache-Control', 'public, max-age=3600')
  return c.text(robotsTxt(new URL(c.req.url).hostname))
})

// A gift's product photo, passed through from the shop (see shared/product.ts photoSrc).
app.get('/img', (c) => servePhoto(c.req.raw))

// A call service's favicon for the topic banner (fixed list, cached; see worker/topicIcon.ts).
app.get('/topic-icon/:service', (c) => serveTopicIcon(c.req.raw))

app.get('/ws/game/:id', async (c) => {
  if (c.req.header('Upgrade')?.toLowerCase() !== 'websocket') {
    return c.text('Expected a WebSocket upgrade request.', 426)
  }
  const id = c.req.param('id').trim().toLowerCase()
  if (!GAME_ID_RE.test(id)) {
    return c.text('Invalid game ID.', 400)
  }
  const stub = c.env.GAME_STATE.get(c.env.GAME_STATE.idFromName(id))
  return stub.fetch(c.req.raw)
})

// Debugging: everything a game has stored (seat tokens and addresses included), for whoever holds
// the DEBUG_TOKEN secret (`wrangler secret put DEBUG_TOKEN`). Without that secret set, it isn't there.
app.get('/debug/game/:id', async (c) => {
  const secret = (c.env as Env & { DEBUG_TOKEN?: string }).DEBUG_TOKEN
  if (!secret) return c.notFound()
  if (!sameSecret(c.req.header('Authorization') ?? '', `Bearer ${secret}`)) return c.text('Unauthorized.', 401)
  const id = c.req.param('id').trim().toLowerCase()
  if (!GAME_ID_RE.test(id)) return c.text('Invalid game ID.', 400)
  c.header('Cache-Control', 'no-store')
  const dump = await c.env.GAME_STATE.get(c.env.GAME_STATE.idFromName(id)).debugDump()
  return c.json({ id, ...dump, alarmAt: dump.alarmAt === null ? null : new Date(dump.alarmAt).toISOString() })
})

// Debugging: today's AI calls against the daily cap (the only cost that grows on its own), behind the same secret.
app.get('/debug/ai', async (c) => {
  const secret = (c.env as Env & { DEBUG_TOKEN?: string }).DEBUG_TOKEN
  if (!secret) return c.notFound()
  if (!sameSecret(c.req.header('Authorization') ?? '', `Bearer ${secret}`)) return c.text('Unauthorized.', 401)
  c.header('Cache-Control', 'no-store')
  return c.json(await c.env.AI_BUDGET.get(c.env.AI_BUDGET.idFromName('global')).usage())
})

// Compares in constant time, so the response time says nothing about how much of a guess was right.
function sameSecret(given: string, expected: string): boolean {
  const a = new TextEncoder().encode(given), b = new TextEncoder().encode(expected)
  return a.byteLength === b.byteLength && crypto.subtle.timingSafeEqual(a, b)
}

export default app
export { GameState }
export { AiBudget } from "./aiBudget"
export { LinkCache } from "./linkCache"
