# White Elephant Jam: backend

Cloudflare Worker (Hono) plus one Durable Object per game.

- `src/index.ts`: router. `GET /health`, and `GET /ws/game/:id` (WebSocket only, 7-character game IDs).
- `src/gameState.ts`: the `GameState` Durable Object. Holds the WebSockets (hibernation API),
  persists the game, runs demo bots and expiry from a single alarm.
- `src/gameLogic.ts`: the rules, with no Cloudflare dependencies.

```bash
npm install
npm run dev        # wrangler dev on http://localhost:8787
npm test           # Vitest in the Workers runtime
npm run typecheck
```

Deploying is done from the repo root (`npm run deploy`), which builds the frontend first.
`npm run deploy` here expects `../frontend/dist` to exist and uploads it as static assets.

After changing bindings in `wrangler.jsonc`, regenerate types with `npm run cf-typegen`.
