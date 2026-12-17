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
- Game state is stored in the Durable Object's SQLite-backed storage and expires 28 days after the
  last activity (24 hours for a demo, 2 hours after a game ends).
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

### Formal spec (Quint)

Two [Quint](https://quint-lang.org) models of the game server (`worker/gameState.ts`):

- `spec/seats.qnt`: seats, personal links and connections: who holds which seat, the token behind
  each personal link, and the seat each socket remembers through hibernation.
- `spec/turns.qnt`: how a turn moves on without its player: players marked away and the group vote,
  the turn timer and its pause, the host's pick / back of the line / undo, and the alarm behind them.

The rules themselves (gifts, steals) are `test/gameLogic.property.test.ts`'s job. `npm run spec`
plays 50,000 random runs of each and checks their invariants after every step.
`test/turns.property.test.ts` checks the same invariants on the real Durable Object (random play,
the clock moving on, alarms, evictions), and that an eviction changes nothing the game remembers.
For an exhaustive check of every run up to a length (Java 21 needed; slow past 6 steps):

```bash
npx -y @informalsystems/quint@0.35.0 verify spec/seats.qnt --invariant inv --max-steps 6
```

Each part of the spec names the code it models (`// @code worker/gameState.ts: case "JOIN": {`), and
`test/specRefs.test.ts` fails when that code is no longer there. Quint isn't a project dependency
(its `tar` has open advisories, and the patched `tar` breaks its download): `npm run spec` fetches
a pinned version with `npx`. When it does, check the spec still
matches the code, then update the line. Change the spec along with the seat code.

### Lag and dropped connections

`e2e/lag.spec.ts` plays games where each browser has its own lag, jitter, held-back messages and
dropped connections, then checks that every screen ends up with the same game. It drives a test-only
hook around the game's WebSocket (`src/context/testNet.ts`), switched on by `window.__wejNet`, which
the spec sets with `addInitScript`. The hook only exists in dev builds (`import.meta.env.DEV`):
production bundles leave it out (check with `npm run build && grep -r __wejNet dist/`, which should
find nothing).

Two of Chrome's own tools turned out not to do what they promise for the game's socket, so the spec
doesn't rely on them:

- **Chrome's throttling** (`Network.emulateNetworkConditions` over CDP): its `latency` setting slows
  HTTP (a `/health` fetch went from ~120 to ~805 ms at 800 ms) but not WebSocket messages. Pings
  stayed at 4–140 ms, on the socket already open and on one opened afterwards. A bandwidth cap
  (50 kbit/s) does slow socket messages (~400–530 ms a ping), on open and new sockets alike, but it's
  a throughput limit, not a delay you can set. (Measured against the local dev server; the `cdp` test
  prints `[lag] cdp` lines.)
- **`context.setOffline(true)`** doesn't close an open WebSocket. Its messages stall, then all arrive
  on the same socket once back online. It does refuse new connections. So the offline test also
  drops the socket, which is what a real outage eventually does.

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

### Staging first

Some bugs only show up on the real network and real Cloudflare: Durable Objects hibernating and
waking, alarm timing, latency, Workers AI, shops that block link previews. So before a production
deploy:

```bash
CLOUDFLARE_ACCOUNT_ID=<account id> npm run deploy:staging   # build for staging, deploy white-elephant-jam-staging
npm run smoke:staging                                        # 3 browsers play a real game on it
npm run deploy                                               # then production
```

- Staging is a separate Worker, `white-elephant-jam-staging`, at
  https://white-elephant-jam-staging.cc.workers.dev. It has its own Durable Objects (games, AI budget,
  link cache), a lower AI cap, and no custom domain (`env.staging` in `wrangler.jsonc`).
- **Never use `wrangler deploy --env staging` here.** With the Cloudflare Vite plugin the environment
  is picked when building (`CLOUDFLARE_ENV=staging`), and `wrangler deploy` deploys whatever `dist/`
  was built for. It ignores `--env`, so after a normal build it deploys *production*.
  `npm run deploy:staging` (`scripts/deploy-staging.mjs`) builds for staging and refuses to deploy
  unless the build's config names the staging Worker with no routes.
- The game lives at https://whiteelephantjam.com. The old address, https://white-elephant-jam.cc.workers.dev
  (same Worker, same games; it hosted the 2026-12-16 work game for a network that blocked the .com),
  sends its pages to the .com in the page itself, carrying a player's seat along as a personal link,
  since each address keeps its own browser storage (`src/canonicalHost.ts`). Invite and personal links
  use the address you're on. www.whiteelephantjam.com redirects to the .com (`worker/wwwRedirect.ts`,
  `npm run deploy:www`).
- `/robots.txt` allows indexing only on whiteelephantjam.com. Workers.dev (kept for work networks that block
  the .com), staging and local dev all answer `Disallow: /` (`worker/robots.ts`).
- The smoke test (`smoke/staging.smoke.ts`, its own Playwright config, never part of `npm test`) plays
  a whole game with a real shop link, a reload mid-game and a quiet spell (only the 20 s presence
  alarm wakes the Durable Object then). It also runs a practice game, whose countdown and bots run on alarms. It prints
  `[smoke]` lines with what it measured. `STAGING_URL`, `SMOKE_LINK` and `SMOKE_IDLE_MS` change the
  target, the shop link and the quiet spell.

### Updating while people play

A deploy doesn't kick anyone: Durable Objects keep their WebSockets open across a code update (they
pick up the new code within about 5 minutes). Open pages notice the new build by themselves: they check
`/version` when they open, every 2 minutes, and when the tab comes back into view. Then a note appears
and the page reloads at a quiet moment: at once if the tab is in the background, otherwise after a few
seconds of nobody typing or holding a gift, and never while there's unsaved gift text. The seat is
remembered, so the player lands right back at the table. (See `src/appUpdate.ts`, `shared/version.ts`.)

If a change means older pages can't play correctly any more (the messages between page and server
changed), bump `PROTOCOL` and `MIN_CLIENT_PROTOCOL` in `shared/version.ts`. Older pages then reload
right away, and the server refuses to seat them. For such a change, deploy with
`npx wrangler deploy --durable-objects-code-update-mode immediate` so games don't keep running the old
server code for those 5 minutes.

### Looking inside a game

`GET /debug/game/<id>` returns everything a game has stored (its whole state, seat tokens and delivery
addresses included), when its alarm next fires, and how many sockets are open. It answers only with the
`DEBUG_TOKEN` secret, and doesn't exist at all on a Worker without one. Set the secret once per Worker:

```bash
npx wrangler secret put DEBUG_TOKEN
npx wrangler secret put DEBUG_TOKEN --env staging
```

```bash
curl -H "Authorization: Bearer $DEBUG_TOKEN" https://white-elephant-jam.cc.workers.dev/debug/game/<id>
```

Asking about a game that doesn't exist returns empty storage; it doesn't create a game.

`GET /debug/ai` (same secret) returns today's AI calls against the daily cap: `{ day, used, limit }`.
AI is the only cost that grows on its own; everything else fits in the Workers Paid plan's included
usage for ordinary traffic.

```bash
curl -H "Authorization: Bearer $DEBUG_TOKEN" https://white-elephant-jam.cc.workers.dev/debug/ai
```

## Sound

Game moments have sound effects (unwrap, steal, your turn, players joining, the final fanfare),
synthesized with the Web Audio API in `src/audio/sfx.ts` — no audio files. The speaker button in
the lobby and game header mutes them; the choice is remembered per browser. Browsers only play
audio after the first click or key press on the page.

## Onboarding

- **How it works**: the rules open from a button on every screen (landing page, lobby, game, results).
- **Invite link**: anyone with it can join the lobby by typing a name.
- **Playing or just hosting**: whoever creates the game is the host, and plays too by default. Pick
  "Just host" in the lobby (until the start; "I'll play too" switches back) to run the game without
  playing: the host keeps every host tool but brings no gift, has no seat at the table and takes no
  turn. The start then needs 2 or more other players, each with a gift.
- **Ready up**: once their gift is in, everyone presses "I'm ready", the host and co-hosts too (a
  host who is just hosting presses it without a gift). Editing or taking back your gift takes it
  back. There's no Start button: once everyone has said it, the lobby counts down 5 seconds and the
  game starts by itself; anyone un-readying (or someone new walking in) stops the countdown. The
  lobby names who hasn't said it. A host-made seat nobody has opened yet doesn't hold it up (the host
  vouches for the gift they entered; once its person opens their link, they say it themselves).
  Force Start in Host tools skips the wait, and the server refuses a START_GAME that skips it.
  Practice games keep their own ready-up ("Play with a friend") and the host's Start with bots.
- **Host-made seats**: hosts can add people by name in the lobby and send each their personal link.
  Opening it puts them straight in, with no name to type; typing that name instead won't take the seat.
- **Gift details**: hosts set a budget and how gifts get handed over, live: each field syncs as
  they type (no save button) and other hosts see "Ann is editing…" next to the field. Everyone sees them in the
  lobby, under "How it works" and on the results screen ("What happens next").

## Table backgrounds

In the lobby or during play, a host or co-host can open **Host tools** and pick Classic, Winter,
Hearthside or Midnight under **Table background for everyone**. The 3D room changes for players
and watchers together. Each person keeps their own light or dark mode and camera angle.

New games start in Winter. The room is saved with the game and included in backups. Games and
backups from before this setting keep the Classic table.

## Gift icons

The giver picks the icon everyone sees once their gift is opened (any emoji, searchable). It's
pre-filled from the description by hand-written rules (`shared/giftIcons.ts`), then from emoji named
after a word in it. Only when both come up empty does the Worker ask **Workers AI**
(`@cf/meta/llama-3.3-70b-instruct-fp8-fast`, the `AI` binding) for up to four emoji, best first: the first
becomes the default (marked "✨ AI guess") and the rest are offered next to it. The giver's own pick always
wins. Answers are cached per game and capped at 25 asks per player.

- `worker/aiIconRecorded.json` holds answers recorded from Claude for the same prompt; they're checked
  first and are what local dev and the tests use, since Workers AI needs a Cloudflare login to run
  off Cloudflare.
- To use the real model locally: `npx wrangler login` (or set `CLOUDFLARE_API_TOKEN`), then
  `CLOUDFLARE_REMOTE_BINDINGS=1 npm run dev` (this can incur Workers AI usage).

## Gift wrapping and shaking

Like at a real party, you can size up the pile before anything is opened. The giver chooses how their
gift is wrapped: **size** (pocket, shoebox, big, huge), **shape** (box, flat, tube or bottle, gift bag, lumpy)
and **weight** (`shared/wrap.ts`). A tiny gift in a huge box is allowed. Our guess is pre-filled from the
description (rules first, then Workers AI), and changes with it until the giver changes something.

- Once the game starts, everyone sees each wrapped gift's size and shape, drawn as a chunky, flat-shaded
  block on a shared floor line (`src/components/GiftArt.tsx`), so a pocket-sized gift really looks small.
  In the lobby the wrapping stays hidden, since it would tie each gift to its "<name> added a gift" event.
- The weight is never in anyone's state but the giver's. **Shake** a wrapped gift to feel it: the server
  tells only you ("Whoa, that's heavy."), and everyone else sees it wobble.

### AI budget

Every Workers AI call, from every game (icons and wrapping), takes one from a single daily budget kept
by the `AiBudget` Durable Object (`worker/aiBudget.ts`, `AI_DAILY_LIMIT` in `wrangler.jsonc`, default
2000 a day, reset at midnight UTC). Games and players are free to create, so per-player caps alone
can't bound the bill; this does. Once it's spent, suggestions stop for the day and everything falls
back to the rules. Spending it logs a warning in Workers Logs.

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

## Acknowledgements

White Elephant Jam owes a lot to [Steal or Reveal](https://stealorreveal.com/)
([Leftyshields/better-white-elephant](https://github.com/Leftyshields/better-white-elephant), MIT),
a real-time multiplayer white elephant game for remote teams that we used as a reference. White
Elephant Jam is its successor, and ran Boingo's gift exchange in 2026.
