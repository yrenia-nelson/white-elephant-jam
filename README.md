# White Elephant Jam

## Local e2e dev setup (frontend + backend)

Run both apps together from the repo root and stop both with one `Ctrl+C`.

### 1. Install dependencies

```bash
npm install
npm --prefix backend install
npm --prefix frontend install
```

### 2. Start frontend + backend together

```bash
npm run dev:e2e
```

This starts:
- Frontend at `http://localhost:5173`
- Backend at `http://localhost:8787`

Press `Ctrl+C` once to stop and tear down both processes.

The frontend talks to the backend through Vite's dev proxy (`/ws` → `127.0.0.1:8787`), so the
browser only ever uses one origin, just like production. To open the dev server from a remote
preview or tunnel hostname, start it with `VITE_ALLOW_ALL_HOSTS=1`.

## Tests

```bash
npm run test:backend   # Vitest in the Workers runtime (rules + Durable Object integration)
npm run test:e2e       # Playwright (starts both dev servers if they aren't running)
npm run lint           # ESLint for the frontend (TypeScript + React rules)
npm run typecheck      # TypeScript for backend and frontend
```

CI (`.github/workflows/ci.yml`) runs all of these plus a deploy dry run on every PR.

## Deploy (Cloudflare)

One Worker serves both the built frontend (Workers static assets) and the game WebSockets
(`/ws/game/:id` → one Durable Object per game). Static files are matched first; anything else
(including `/ws/*` and `/health`) reaches the Worker.

```bash
npx --prefix backend wrangler login   # once
npm run deploy:dry-run                # build + bundle check, no upload
npm run deploy                        # build frontend, deploy Worker + assets
```

Notes:
- Durable Objects use SQLite-backed storage (`new_sqlite_classes`). If a Worker named `backend`
  was already deployed with the older key-value storage, Cloudflare keeps that backend because
  migration `v1` is already applied.
- Workers Logs are enabled (`observability` in `backend/wrangler.jsonc`).

## Demo mode (single player)

You can now start a one-player exhibition game from the landing page with `Start Demo Mode`.

- It creates bot players and starts immediately.
- Bot turns are automated by the backend Durable Object (alarm-driven), not by the browser.
- If all human players disconnect, demo autoplay stops automatically.

## Notes

- The orchestration script is at `scripts/dev-e2e.sh`.
- If either frontend or backend exits, the script exits and cleans up the other process.
