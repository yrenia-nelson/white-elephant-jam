# White Elephant Jam: frontend

React + Vite + Tailwind single-page app.

- `src/context/GameContext.tsx`: WebSocket connection, reconnects, and game state.
- `src/components/`: `Landing`, `Lobby`, `GameBoard`, `GiftCard`, `ActivityLog`.
- `e2e/`: Playwright tests (they start both dev servers if they aren't running).

```bash
npm install
npm run dev         # http://localhost:5173, proxies /ws to the backend on :8787
npm run lint
npm run typecheck
npm run build       # type-checks, then builds to dist/
npm run test:e2e
```

The app always connects to `/ws/game/:id` on its own origin. Set `VITE_WS_BASE_URL`
(for example `wss://example.com`) only if the backend lives on a different host.
