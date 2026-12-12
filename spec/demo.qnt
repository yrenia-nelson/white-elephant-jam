// A practice game (demo mode, worker/gameState.ts): the host and bots, the bots moving only while it's
// a practice game. Its last move ends it, and it stops itself then; the host's one level of Undo can
// take that move back (the practice game must come back with it, or its bots never move again). The
// host's "Me next" jumps the line, and an Undo mustn't quietly send them back. And on the page
// (src/components/GameBoard.tsx): the move that ended it plays out before the end screen takes over.
//
// Abstracted: which move is made (a turn is just played; the game ends once everyone in line has had
// one), the final swap, away players and votes (spec/turns.qnt), time. The host here plays.
//
// Each part names the code it models in an `@code <file>: <exact snippet>` line. test/specRefs.test.ts
// fails if a snippet is no longer in its file: then find where that code went, check the spec still
// matches it, and update the line.
//
//   npx -y @informalsystems/quint@0.35.0 run spec/demo.qnt --invariant inv --max-samples 50000 --max-steps 30 --backend rust
module demo {
  pure val HOST: str = "h"
  pure val START: List[str] = ["b1", "b2", "h", "b3"]

  // The undo's copy of the game (moveState()), and whether the move it takes back ended a practice game.
  type Undo = { has: bool, status: str, order: List[str], cur: int, keepsDemo: bool }
  pure val NO_UNDO: Undo = { has: false, status: "", order: [], cur: 0, keepsDemo: false }
  // An event: its type and whether someone (rather than the game itself) did it.
  type Event = { t: str, actor: bool }

  var status: str               // "PLAYING" or "ENDED"
  var demoMode: bool
  var order: List[str]          // the turn order
  var cur: int                  // whose turn it is: order[cur]
  var undo: Undo
  var events: List[Event]
  // The page:
  var revealUp: bool            // the last move's reveal (or steal splash) is still playing
  // What really happened (to check against):
  var endedByMove: bool         // the game ended on a move (not the host's End Game)
  var jumped: bool              // the host pressed Me next and their turn hasn't come yet
  var lastAction: str

  pure def indexOf(l: List[str], p: str): int = l.indices().fold(-1, (a, i) => if (l[i] == p) i else a)
  // Takes p out of the line and puts them straight after the turn at `c`.
  pure def jumpTo(l: List[str], p: str, c: int): List[str] = {
    val rest = l.select(x => x != p)
    rest.slice(0, c + 1).concat([p]).concat(rest.slice(c + 1, rest.length()))
  }

  // ---- the page ----
  pure def endedOnAMove(e: Event): bool = e.t == "move"
  // @code src/components/stealBeats.ts: e.type !== "BOOMERANG" && !(e.type === "DEMO_STOPPED" && !e.actorId)
  // @code src/components/GameBoard.tsx: const lastGameEvent = newestGameEvent(gameState?.events);
  pure def lastGameEvent(es: List[Event]): Event =
    es.foldl({ t: "", actor: false }, (a, e) => if (e.t == "boomerang" or (e.t == "demoStopped" and not(e.actor))) a else e)
  // @code src/components/GameBoard.tsx: const finishingLastMove = ended && endedOnAMove(lastGameEvent) && (!!stealShow || !!reveal);
  def gameOver: bool = status == "ENDED" and not(endedOnAMove(lastGameEvent(events)) and revealUp)

  action init = all {
    status' = "PLAYING", demoMode' = true, order' = START, cur' = 0, undo' = NO_UNDO, events' = [],
    revealUp' = false, endedByMove' = false, jumped' = false, lastAction' = "init",
  }

  // ---- the server ----

  // A practice game that's no longer being played stops itself (no actor): kept for the undo if a
  // move it can take back ended it.
  // @code worker/gameState.ts: private async syncDemoDriver() {
  // @code worker/gameState.ts: private async stopDemoInternal(reason: string, actorId: string | null = null) {
  // @code worker/gameState.ts: if (this.undo && !actorId) {
  pure def stopsItself(st: str, demo: bool): bool = demo and st == "ENDED"

  // A turn played (a bot's, from the alarm, only in a practice game; or the host's own), with its undo.
  // @code worker/gameState.ts: private withUndo(move: () => void) {
  action play(name: str): bool = {
    val c = cur + 1
    val ends = c >= order.length()
    val st = if (ends) "ENDED" else "PLAYING"
    val stops = stopsItself(st, demoMode)
    nondet emptyReverse = Set(true, false).oneOf()
    val moved = events.append({ t: "move", actor: true })
    val played = if (ends and emptyReverse) moved.append({ t: "boomerang", actor: false }) else moved
    all {
      status' = st, cur' = c, order' = order,
      undo' = { has: true, status: status, order: order, cur: cur, keepsDemo: stops },
      demoMode' = (demoMode and not(stops)),
      events' = if (stops) played.append({ t: "demoStopped", actor: false }) else played,
      revealUp' = true, endedByMove' = ends,
      jumped' = (jumped and not(ends) and order[c] != HOST),
      lastAction' = name,
    }
  }
  action botMoves = all { status == "PLAYING", demoMode, order[cur] != HOST, play("botMoves") }
  action hostMoves = all { status == "PLAYING", order[cur] == HOST, play("hostMoves") }

  // Me next: the host jumps the line, here and in the undo's copy.
  // @code worker/gameLogic.ts: moveUpNext(playerId: string) {
  // @code worker/gameLogic.ts: moveUpNextInSnapshot(snapshot: ReturnType<GameLogic["moveState"]>, playerId: string) {
  // @code worker/gameState.ts: if (this.undo) this.game.moveUpNextInSnapshot(this.undo.snapshot, playerId);
  action meNext = {
    val i = indexOf(order, HOST)
    val si = indexOf(undo.order, HOST)
    val snapJumps = undo.has and undo.status == "PLAYING" and si > undo.cur + 1
    all {
      demoMode, status == "PLAYING", i > cur,
      order' = if (i > cur + 1) jumpTo(order, HOST, cur) else order,
      undo' = if (snapJumps) { ...undo, order: jumpTo(undo.order, HOST, undo.cur) } else undo,
      jumped' = true,
      status' = status, demoMode' = demoMode, cur' = cur, events' = events, revealUp' = revealUp,
      endedByMove' = endedByMove, lastAction' = "meNext",
    }
  }

  // The host's End Game: a move of its own (it can be undone), not one that plays out.
  // @code worker/gameState.ts: this.withUndo(() => this.game.forceEndGame(id));
  action endGame = all {
    status == "PLAYING",
    status' = "ENDED", cur' = cur, order' = order,
    undo' = { has: true, status: status, order: order, cur: cur, keepsDemo: demoMode },
    demoMode' = false,
    events' = if (demoMode) events.append({ t: "forceEnd", actor: true }).append({ t: "demoStopped", actor: false })
              else events.append({ t: "forceEnd", actor: true }),
    revealUp' = revealUp, endedByMove' = false, jumped' = jumped, lastAction' = "endGame",
  }

  // "End practice game": it's over for good (no undo back into a bot's turn).
  // @code worker/gameState.ts: // Undoing back into a bot turn would stall (bots only move in demo mode).
  action endPractice = all {
    demoMode,
    undo' = NO_UNDO, demoMode' = false, status' = "ENDED", cur' = cur, order' = order,
    events' = (if (status == "PLAYING") events.append({ t: "forceEnd", actor: true }) else events).append({ t: "demoStopped", actor: true }),
    revealUp' = revealUp, endedByMove' = if (status == "PLAYING") false else endedByMove, jumped' = jumped, lastAction' = "endPractice",
  }

  // Undo: the game as it was before the last move, and a practice game again if that move ended one.
  // @code worker/gameState.ts: const { snapshot, label, demo } = this.undo;
  // @code worker/gameState.ts: if (demo && !this.demoMode) {
  action doUndo = all {
    undo.has,
    status' = undo.status, order' = undo.order, cur' = undo.cur,
    demoMode' = (demoMode or undo.keepsDemo),
    undo' = NO_UNDO,
    events' = events.append({ t: "undone", actor: true }),
    revealUp' = revealUp, endedByMove' = false, jumped' = jumped, lastAction' = "undo",
  }

  // The page: the reveal finishes (or the end screen's fallback timer ends it).
  action revealEnds = all {
    revealUp,
    revealUp' = false,
    status' = status, demoMode' = demoMode, order' = order, cur' = cur, undo' = undo, events' = events,
    endedByMove' = endedByMove, jumped' = jumped, lastAction' = "revealEnds",
  }

  action step = any { botMoves, hostMoves, meNext, endGame, endPractice, doUndo, revealEnds }

  // ---- what must always hold ----
  // A game being played is a practice game: its bots can move (an undone ending once left it not one).
  val botsCanMove = status == "PLAYING" implies demoMode
  // The move that ended it plays out before the end screen (the practice game's own "ended" line once
  // hid it, and the last word's swap was never seen).
  val lastMoveIsShown = (status == "ENDED" and endedByMove and revealUp) implies not(gameOver)
  // Me next sticks till the host's turn comes, undo or not.
  val meNextSticks = (jumped and status == "PLAYING") implies (indexOf(order, HOST) <= cur + 1)

  val inv = botsCanMove and lastMoveIsShown and meNextSticks
}
