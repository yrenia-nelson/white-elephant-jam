# White Elephant Jam Robustness Checklist

## Session & Identity
- [x] Duplicate active name from another tab/device is rejected with clear error.
- [x] Same player can rejoin after disconnect (tab close / socket close).
- [x] No silent auto-join on `?game=` URL load; user must explicitly join.
- [x] Heartbeat is sent from clients to keep active sessions fresh.
- [x] Stale session takeover is allowed after timeout.
- [ ] Rejoin with explicit server-issued player token instead of name matching.

## Multi-Tab Footguns
- [x] Two tabs in same browser can join as distinct players and both take turns.
- [x] Same-browser duplicate-name attempt shows recovery guidance.
- [ ] Add a visible "connected as <name>" badge in lobby/game board.
- [ ] Add warning when opening same game in another tab with same local name.

## Game Flow Validity
- [x] Host can add gift immediately after creating game.
- [x] Non-host players can add gifts and counts sync across all clients.
- [x] Start button state is gated by player/gift readiness across all clients.
- [x] Full game flows pass for 2/3/5 players.
- [x] Steal-heavy ("Max Chaos") flow completes and validates final ownership.

## Network & Reliability
- [x] Backend handles duplicate join race with deterministic error.
- [ ] Simulate packet delay/out-of-order client actions.
- [ ] Simulate rapid reconnect loop from unstable mobile network.
- [ ] Validate behavior when one client is backgrounded/throttled for long periods.
- [ ] Add observability counters for join rejects, stale takeovers, and reconnect success.

## Abuse & Input Hardening
- [x] Empty join names are rejected server-side.
- [ ] Enforce max lengths for player names and gift descriptions.
- [ ] Normalize and dedupe whitespace-only names.
- [ ] Add rate limits for high-frequency action spam.

## Test Mapping
- Frontend e2e: `/Users/nelson/code/white-elephant-jam/frontend/e2e/game-flow.spec.ts`
- Backend integration: `/Users/nelson/code/white-elephant-jam/backend/test/integration.test.ts`
- Core game rules: `/Users/nelson/code/white-elephant-jam/backend/test/gameLogic.test.ts`
