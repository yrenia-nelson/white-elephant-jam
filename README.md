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

## Demo mode (single player)

You can now start a one-player exhibition game from the landing page with `Start Demo Mode`.

- It creates bot players and starts immediately.
- Bot turns are automated by the backend Durable Object (alarm-driven), not by the browser.
- If all human players disconnect, demo autoplay stops automatically.

## Notes

- The orchestration script is at `scripts/dev-e2e.sh`.
- If either frontend or backend exits, the script exits and cleans up the other process.
