# White Elephant Jam Robustness Checklist

## Session & Identity
- [x] Duplicate active name from another tab/device is rejected with clear error.
- [x] Same player can rejoin after disconnect (tab close / socket close).
- [x] No silent auto-join on `?game=` URL load; user must explicitly join.
- [x] Heartbeat is sent from clients to keep active sessions fresh.
- [x] Stale session takeover is allowed after timeout.
- [x] Rejoin with explicit server-issued player token instead of name matching.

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

## Game Rules & Privacy
- [x] Wrapped gift contents are only sent to the gift's giver until the gift is opened (or the game ends).
- [x] No instant steal-backs: a victim can't immediately re-steal the gift just taken from them.
- [x] Final turn is a swap (or keep) that ends the game; every player finishes with exactly one gift.
- [x] The pile is shuffled at start. With givers hidden, other players' giver IDs and giver-specific swap explanations stay private until results. The active player and eligible voters still need the legal choices. They may infer a giver when the only possible reason for a missing swap is the hand-back rule.
- [x] A robbed player is never left without a legal move (steal-back block is waived, or the turn is skipped).
- [x] Malformed or duplicate custom turn orders can't half-start a game.

## Network & Reliability
- [x] Player/socket mapping survives Durable Object hibernation (socket attachments).
- [x] Heartbeats are answered by the runtime (auto-response) without waking the Durable Object.
- [x] Router only accepts 7-char game IDs and WebSocket upgrades.
- [x] Expiry alarm can't reschedule itself in the past while a tab stays open.
- [x] Client ignores late events from replaced sockets and reconnects when heartbeats go unanswered.
- [x] Server completes the WebSocket close handshake.
- [x] Backend handles duplicate join race with deterministic error.
- [ ] Simulate packet delay/out-of-order client actions.
- [ ] Simulate rapid reconnect loop from unstable mobile network.
- [ ] Validate behavior when one client is backgrounded/throttled for long periods.
- [ ] Add observability counters for join rejects, stale takeovers, and reconnect success.

## Abuse & Input Hardening
- [x] Empty join names are rejected server-side.
- [x] Enforce max lengths for player names (24) and gift descriptions (120).
- [x] Normalize whitespace and reject whitespace-only names.
- [x] Strip invisible/bidi characters; reject non-text names and gift descriptions.
- [x] Cap players per game (60).
- [x] Security headers and a content security policy on the deployed site (`public/_headers`).
- [x] Per-socket rate limit on actions (burst 20, 5/s), throttled error replies, 4 KB message cap.
- [x] Mid-game seats (including demo bots) can only be retaken with the player's token or after an admin releases the seat; a release is single-use and retires the old token.

## Test Mapping
- Browser e2e: `e2e/game-flow.spec.ts`, `e2e/jank.spec.ts`
- Durable Object integration: `test/integration.test.ts`
- Core game rules: `test/gameLogic.test.ts`
