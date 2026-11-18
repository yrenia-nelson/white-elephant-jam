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

## Onboarding

- **How it works**: the rules open from a button on every screen (landing page, lobby, game, results).
- **Invite link**: anyone with it can join the lobby by typing a name.
- **Host-made seats**: hosts can add people by name in the lobby and send each their personal link.
  Opening it puts them straight in, with no name to type; typing that name instead won't take the seat.
- **Gift details**: hosts set a budget and how gifts get handed over, live: each field syncs as
  they type (no save button) and other hosts see "Ann is editing…" next to the field. Everyone sees them in the
  lobby, under "How it works" and on the results screen ("What happens next").

## Gift icons

The giver picks the icon everyone sees once their gift is opened (any emoji, searchable). It's
pre-filled from the description by hand-written rules (`shared/giftIcons.ts`), then from emoji named
after a word in it. Only when both come up empty does the Worker ask **Workers AI**
(`@cf/meta/llama-3.3-70b-instruct-fp8-fast`, the `AI` binding) for one emoji, offered as "✨ Use 🎸?" and never
picked automatically. Answers are cached per game and capped at 25 asks per player.

- `worker/aiIconRecorded.json` holds answers recorded from Claude for the same prompt; they're checked
  first and are what local dev and the tests use, since Workers AI needs a Cloudflare login to run
  off Cloudflare.
- To use the real model locally: `npx wrangler login` (or set `CLOUDFLARE_API_TOKEN`), then
  `CLOUDFLARE_REMOTE_BINDINGS=1 npm run dev` (this can incur Workers AI usage).

## When people drop out

The exchange always finishes: nobody is kicked out mid-game and no gift is left behind.
(This borrows Board Game Arena's "zombie player" idea, but the group plays for the missing person
instead of a bot, and the game is never abandoned.)

- **Personal links**: every player has a secret link (`?game=…&seat=…`) that *is* their identity:
  opening it plays as them on any device, no name to type. Players can copy their own; hosts can
  copy anyone's to send them (co-hosts can't get the host's). **Make a new link** retires the old
  one and signs out any device using it. The secret is removed from the address bar on open.
- **Refreshes and flaky connections**: a device rejoins its own seat automatically.
- **Stuck turn**: after a minute (sooner if the player is offline), hosts see a prompt to either
  **let them go last** (they play later) or **mark them away**. Players can also **step away**
  themselves.
- **Away players**: on each of their turns, everyone else gets 30 seconds to vote on their move
  (open a wrapped gift, steal a specific gift, or on the final turn keep/swap). Most votes wins,
  ties are broken at random, and with no votes a gift is opened for them. The vote closes early
  once everyone has voted. Coming back, or pressing **I'm back**, ends it.
- **Away host**: once a turn has been stuck for 2 minutes, any player gets the same options.
  If no host or co-host is connected for 2 minutes, the earliest-joined connected player becomes
  a stand-in co-host.
- **Turn timer** (optional, off by default): hosts pick 1, 2, 3 or 5 minutes per turn in Host
  tools (lobby or mid-game). Everyone sees the countdown; when it runs out the game opens a random
  gift for the player (on the final turn, they keep theirs). Hosts can add a minute, pause the
  current turn, or pick for the player now. Away players aren't timed (the group vote paces them),
  and the clock doesn't run out while nobody is connected.
- **Undo**: hosts can undo the last move (one level), including the final swap that ends the game.
- **Lobby**: hosts can remove a player (and their gift) before the game starts.

Timings live in `shared/protocol.ts`; the server enforces them, the UI only displays them.

## Demo mode

Start a one-player exhibition game from the landing page with **Start Demo Mode**. Bot players
join and their turns are driven by the Durable Object's alarm, not the browser. Demo autoplay stops
when every human player disconnects.
