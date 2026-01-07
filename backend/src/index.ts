import { Hono } from 'hono'
import { upgradeWebSocket } from 'hono/cloudflare-workers'
import { GameState } from './gameState'

type Bindings = {
  GAME_STATE: DurableObjectNamespace<GameState>
}

const app = new Hono<{ Bindings: Bindings }>()

app.get('/', (c) => {
  return c.text('White Elephant Backend is Running!')
})

app.get('/ws/game/:id', async (c) => {
  const id = c.req.param('id')
  console.log(`[Router] Connection request for game ID: ${id}`);
  const idObj = c.env.GAME_STATE.idFromName(id)
  console.log(`[Router] Resolved DO ID: ${idObj.toString()}`);
  const stub = c.env.GAME_STATE.get(idObj)
  return stub.fetch(c.req.raw)
})

export default app
export { GameState }

