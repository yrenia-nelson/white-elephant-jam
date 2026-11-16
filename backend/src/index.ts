import { Hono } from 'hono'
import { GameState } from './gameState'

type Bindings = {
  GAME_STATE: DurableObjectNamespace<GameState>
}

// Game IDs are 7 lowercase letters/digits (see frontend generateGameId). Rejecting anything else
// stops arbitrary URLs from creating new Durable Objects.
const GAME_ID_RE = /^[a-z0-9]{7}$/

const app = new Hono<{ Bindings: Bindings }>()

app.get('/health', (c) => c.text('White Elephant Backend is Running!'))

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

export default app
export { GameState }
