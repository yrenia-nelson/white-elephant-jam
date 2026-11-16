# White Elephant Jam

An online white elephant gift exchange: share a link, everyone adds a gift, then take turns
unwrapping and stealing. Built as a single Cloudflare Worker.

## How it fits together

```
src/        React app (Vite + Tailwind + Framer Motion)       → served as static assets
worker/     Worker entry (Hono router) + GameState Durable Object + game rules
shared/     Wire-format types and text cleaning used by both sides
test/       Worker tests (Vitest running inside workerd)
e2e/        Browser tests (Playwright)
```

- `GET /ws/game/:id` upgrades to a WebSocket handled by one Durable Object per game
  (`worker/gameState.ts`). Game IDs are 7 lowercase letters/digits.
- The Durable Object uses the WebSocket Hibernation API, so idle games cost nothing; heartbeats
  are answered by the runtime without waking it.
- Game state is stored in the Durable Object's SQLite-backed storage and expires 24 hours after the
  last activity (2 hours after a game ends).
- Every other path is the React app (single-page-app fallback to `index.html`).

## Develop

```bash
npm install
npm run dev            # http://localhost:5173 — app and Worker together (Cloudflare Vite plugin)
```

The Cloudflare Vite plugin runs the Worker and Durable Object inside the real Workers runtime
(workerd), so there is one dev server and no proxy. To open it from a remote preview or tunnel
hostname, start it with `VITE_ALLOW_ALL_HOSTS=1`.

## Test

```bash
npm run lint
npm run typecheck      # app, Worker, and tooling projects
npm run test:worker    # game rules + Durable Object integration (Vitest in workerd)
npm run test:e2e       # Playwright; starts the dev server if it isn't running
```

CI (`.github/workflows/ci.yml`) runs all of these plus a deploy dry run on every PR.

## Deploy

```bash
npx wrangler login     # once
npm run deploy:dry-run # build + bundle check, no upload
npm run deploy         # build, then deploy the Worker with the app as static assets
```

- The Worker is named `white-elephant-jam` (see `wrangler.jsonc`). Workers Logs are enabled.
- Security headers for the app live in `public/_headers`.
- After changing bindings in `wrangler.jsonc`, run `npm run cf-typegen` to refresh
  `worker-configuration.d.ts`.

## Sound

Game moments have sound effects (unwrap, steal, your turn, players joining, the final fanfare),
synthesized with the Web Audio API in `src/audio/sfx.ts` — no audio files. The speaker button in
the lobby and game header mutes them; the choice is remembered per browser. Browsers only play
audio after the first click or key press on the page.

## Demo mode

Start a one-player exhibition game from the landing page with **Start Demo Mode**. Bot players
join and their turns are driven by the Durable Object's alarm, not the browser. Demo autoplay stops
when every human player disconnects.
