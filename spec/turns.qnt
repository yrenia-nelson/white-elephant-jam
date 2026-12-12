// How a turn moves on when the player whose turn it is doesn't move it themselves, in one game
// (worker/gameState.ts): players marked away and the group vote on their move, the turn timer,
// "pick for them", "go to the back of the line", undo, and the one Durable Object alarm that
// drives all of it.
//
// Abstracted: which move is made (gifts and steals are test/gameLogic.property.test.ts's job), so
// a move just ends the turn and the next player in line is up; after MOVES moves the game ends.
// Time is abstract too: "the timer ran out" and "the vote's time is up" are steps of their own, and
// the alarm may fire at any point (whatever it finds due, it does).
// Not modelled: the lobby (its ready-up countdown, which the alarm also drives, see
// test/lobbyCountdownEvict.test.ts), demo bots, and stand-in hosts (checkHostPresence: the host
// here is fixed). Re-checked against the code on 2026-12-03: still what alarm() and scheduleAlarm do.
//
// Each part names the code it models in an `@code <file>: <exact snippet>` line (a function or
// `case` label). test/specRefs.test.ts fails if a snippet is no longer in its file: then find where
// that code went, check the spec still matches it, and update the line.
//
//   npx -y @informalsystems/quint@0.35.0 run spec/turns.qnt --invariant inv --max-samples 50000 --max-steps 30 --backend rust
module turns {
  pure val PLAYERS: Set[str] = Set("ann", "bob", "cat")
  pure val HOST: str = "ann"
  pure val MOVES: int = 5
  pure val NONE: str = ""

  type Timer = { state: str, turn: int }               // state: "none", "running", "paused", "due"
  type Vote = { open: bool, forP: str, turn: int, ballots: Set[str], ended: bool }
  pure val NO_TIMER: Timer = { state: "none", turn: 0 }
  pure val NO_VOTE: Vote = { open: false, forP: NONE, turn: 0, ballots: Set(), ended: false }

  var status: str              // "PLAYING" or "ENDED"
  var active: str              // whose turn it is (NONE once ended)
  var turnId: int              // a new turn (or the same player's turn started over) gets a new one
  var movesLeft: int
  var autoPlay: Set[str]       // players marked away
  var connected: Set[str]      // seats with a live socket (the sessions map)
  var timerOn: bool            // the host chose a turn time
  var timer: Timer
  var vote: Vote
  var undoTo: str              // one level of undo: whose turn it was before the last move (NONE: nothing)
  var alarmFor: Set[str]       // what the alarm was last booked for (scheduleAlarm's candidates)
  var lastAction: str

  // ---- what the code computes from the state ----
  pure def nextAfter(p: str): str = if (p == "ann") "bob" else if (p == "bob") "cat" else "ann"
  def inPlay: bool = status == "PLAYING"
  def human: bool = connected.size() > 0
  // @code worker/gameState.ts: private eligibleVoters(): string[] {
  def eligibleVoters(v: Vote): Set[str] = {
    val forP = if (v.open) v.forP else active
    connected.filter(p => not(p.in(autoPlay)) and p != forP)
  }
  // @code worker/gameState.ts: private shouldDriveAutoTurn(): boolean {
  def shouldDriveAutoTurn(st: str, act: str, away: Set[str]): bool = human and st == "PLAYING" and act.in(away)

  // syncVote: a vote is open exactly while an away player is up; a new turn gets a new vote.
  // @code worker/gameState.ts: private syncVote() {
  pure def syncVote(st: str, act: str, tid: int, away: Set[str], v: Vote): Vote =
    if (st != "PLAYING" or act == NONE or not(act.in(away))) NO_VOTE
    else if (v.open and v.forP == act and v.turn == tid) v
    else { open: true, forP: act, turn: tid, ballots: Set(), ended: false }

  // syncTimer: the clock runs for a present player's turn; a new turn gets a new clock.
  // @code worker/gameState.ts: private syncTimer() {
  pure def syncTimer(on: bool, st: str, act: str, tid: int, away: Set[str], t: Timer): Timer =
    if (not(on) or st != "PLAYING" or act == NONE or act.in(away)) NO_TIMER
    else if (t.state != "none" and t.turn == tid) t
    else { state: "running", turn: tid }

  // scheduleAlarm: books the alarm for the earliest of these (expiry is always there).
  // @code worker/gameState.ts: private async scheduleAlarm() {
  def alarmNeeds(st: str, act: str, away: Set[str], t: Timer): Set[str] =
    Set("expiry")
      .union(if (shouldDriveAutoTurn(st, act, away)) Set("auto") else Set())
      .union(if (t.state == "running" and human) Set("timer") else Set())
      .union(if (st == "PLAYING" and human) Set("presence") else Set())

  // ---- the end of every handled action: sync the vote and the timer, save, book the alarm ----
  // @code worker/gameState.ts: this.syncVote();
  // @code worker/gameState.ts: await this.persistState();
  action finish(st: str, act: str, tid: int, ml: int, away: Set[str], conn: Set[str], on: bool, t: Timer, v: Vote, u: str, name: str): bool = {
    val v2 = syncVote(st, act, tid, away, v)
    val t2 = syncTimer(on, st, act, tid, away, t)
    all {
      status' = st, active' = act, turnId' = tid, movesLeft' = ml, autoPlay' = away, connected' = conn,
      timerOn' = on, timer' = t2, vote' = v2, undoTo' = u,
      alarmFor' = Set("expiry")
        .union(if (conn.size() > 0 and st == "PLAYING" and act.in(away)) Set("auto") else Set())
        .union(if (t2.state == "running" and conn.size() > 0) Set("timer") else Set())
        .union(if (st == "PLAYING" and conn.size() > 0) Set("presence") else Set()),
      lastAction' = name,
    }
  }

  // A move for whoever is up (theirs, the group's pick, or the game's): the turn ends and the next
  // player is up, or the game ends. withUndo remembers whose turn it was.
  // @code worker/gameState.ts: private withUndo(move: () => void) {
  // @code worker/gameLogic.ts: advanceTurn() {
  pure def afterMoveStatus(ml: int): str = if (ml <= 1) "ENDED" else "PLAYING"
  pure def afterMoveActive(act: str, ml: int): str = if (ml <= 1) NONE else nextAfter(act)

  // ---- init: a game just started, everyone here, ann first ----
  action init = all {
    status' = "PLAYING", active' = "ann", turnId' = 1, movesLeft' = MOVES, autoPlay' = Set(),
    connected' = PLAYERS, timerOn' = false, timer' = NO_TIMER, vote' = NO_VOTE, undoTo' = NONE,
    alarmFor' = Set("expiry", "presence"), lastAction' = "init",
  }

  // ---- players ----
  // JOIN on their own link: back at the table, no longer away; a clock that ran out meanwhile restarts.
  // @code worker/gameState.ts: case "JOIN": {
  // @code worker/gameState.ts: // Welcome back: they play their own turns again.
  // @code worker/gameState.ts: // It ran out while nobody was here: give the turn a fresh clock instead of skipping it.
  action join(p: str): bool = all {
    not(p.in(connected)),
    finish(status, active, turnId, movesLeft, autoPlay.exclude(Set(p)), connected.union(Set(p)), timerOn,
      if (timer.state == "due") { ...timer, state: "running" } else timer, vote, undoTo, "join"),
  }

  // The socket closes. A full vote settles as soon as the reveal is over.
  // @code worker/gameState.ts: async webSocketClose(ws: WebSocket, code: number, reason: string) {
  // @code worker/gameState.ts: private async resolveVoteIfEveryoneVoted(): Promise<boolean> {
  action close(p: str, revealing: bool): bool = {
    val conn = connected.exclude(Set(p))
    val voters = conn.filter(q => not(q.in(autoPlay)) and q != vote.forP)
    all {
      p.in(connected),
      if (vote.open and voters.size() > 0 and voters.subseteq(vote.ballots) and not(revealing))
        resolveWith(conn, "close+resolveVote")
      else all {
        connected' = conn,
        status' = status, active' = active, turnId' = turnId, movesLeft' = movesLeft, autoPlay' = autoPlay,
        timerOn' = timerOn, timer' = timer, vote' = vote, undoTo' = undoTo, alarmFor' = alarmFor,
        lastAction' = "close",
      },
    }
  }

  // UNWRAP / STEAL / PASS by the player whose turn it is (an away player who moves is back).
  // Only accepted moves reach this step. Rejected requests leave the vote and presence unchanged.
  // @code worker/gameLogic.ts: if (chosen) this.returnIfAway(playerId);
  action ownMove(p: str): bool = all {
    p.in(connected), inPlay, p == active,
    finish(afterMoveStatus(movesLeft), afterMoveActive(active, movesLeft), turnId + 1, movesLeft - 1,
      autoPlay.exclude(Set(p)), connected, timerOn, timer, vote, active, "ownMove"),
  }

  // SET_AUTO_PLAY: yourself, or anyone if you host, or (on a stuck turn) mark the player who's up away.
  // @code worker/gameState.ts: case "SET_AUTO_PLAY":
  // @code worker/gameLogic.ts: setAutoPlay(requesterId: string, targetId: string, enabled: boolean, override = false) {
  action setAway(req: str, target: str, on: bool, stuck: bool): bool = all {
    req.in(connected), status != "ENDED",
    req == target or req == HOST or (on and stuck and target == active),
    finish(status, active, turnId, movesLeft, if (on) autoPlay.union(Set(target)) else autoPlay.exclude(Set(target)),
      connected, timerOn, timer, vote, undoTo, "setAway"),
  }

  // A full vote during a reveal waits for the alarm at reveal end (time is abstract).
  // @code worker/gameState.ts: else at = this.everyoneVoted(this.vote, voters) ? now : this.vote.endsAt;
  // @code worker/gameState.ts: case "VOTE":
  action castVote(p: str, revealing: bool): bool = {
    val v = syncVote(status, active, turnId, autoPlay, vote)
    val voters = eligibleVoters(v)
    all {
      p.in(connected), v.open, p.in(voters),
      val v2 = { ...v, ballots: v.ballots.union(Set(p)) }
      if (voters.subseteq(v2.ballots) and not(revealing)) resolveWith(connected, "castVote+resolveVote")
      else finish(status, active, turnId, movesLeft, autoPlay, connected, timerOn, timer, v2, undoTo, "castVote"),
    }
  }

  // ---- the host ----
  // PICK_NOW: settle an away player's vote now, or move for a present player.
  // @code worker/gameState.ts: case "PICK_NOW":
  // @code worker/gameState.ts: || action.turnStartedAt !== this.game.turnStartedAt) {
  action pickNow(req: str, confirmedTurn: int): bool = all {
    req.in(connected), req == HOST, inPlay, confirmedTurn == turnId,
    if (vote.open) resolveWith(connected, "pickNow+resolveVote")
    else finish(afterMoveStatus(movesLeft), afterMoveActive(active, movesLeft), turnId + 1, movesLeft - 1,
      autoPlay, connected, timerOn, timer, vote, active, "pickNow"),
  }

  // DEFER_TURN: the player who's up goes to the back of the line (here: the next player is up).
  // @code worker/gameState.ts: case "DEFER_TURN":
  // @code worker/gameLogic.ts: deferTurn(requesterId: string, override = false) {
  action defer(req: str, stuck: bool): bool = all {
    req.in(connected), req == HOST or stuck, inPlay, movesLeft > 1,
    finish(status, nextAfter(active), turnId + 1, movesLeft, autoPlay, connected, timerOn, timer, vote, active, "defer"),
  }

  // UNDO: whoever was up before the last move is up again, on a fresh turn; any vote is dropped.
  // @code worker/gameState.ts: case "UNDO":
  // @code worker/gameLogic.ts: restoreMoveState(snapshot: ReturnType<GameLogic["moveState"]>) {
  action undo(req: str): bool = all {
    req.in(connected), req == HOST, undoTo != NONE,
    finish("PLAYING", undoTo, turnId + 1, if (status == "ENDED") 1 else movesLeft + 1, autoPlay, connected,
      timerOn, timer, NO_VOTE, NONE, "undo"),
  }

  // SET_TURN_TIMER: a new limit, or off; the current turn's clock starts over.
  // @code worker/gameState.ts: case "SET_TURN_TIMER":
  action setTimer(req: str, on: bool): bool = all {
    req.in(connected), req == HOST, on != timerOn,
    finish(status, active, turnId, movesLeft, autoPlay, connected, on, NO_TIMER, vote, undoTo, "setTimer"),
  }

  // TIMER_PAUSE, for the turn the host is looking at.
  // @code worker/gameState.ts: case "TIMER_PAUSE":
  action pause(req: str, paused: bool): bool = all {
    req.in(connected), req == HOST, timer.turn == turnId,
    paused implies timer.state == "running",
    not(paused) implies timer.state == "paused",
    finish(status, active, turnId, movesLeft, autoPlay, connected, timerOn,
      { ...timer, state: if (paused) "paused" else "running" }, vote, undoTo, "pause"),
  }

  // ---- time ----
  action timerRunsOut: bool = all {
    timer.state == "running",
    timer' = { ...timer, state: "due" },
    status' = status, active' = active, turnId' = turnId, movesLeft' = movesLeft, autoPlay' = autoPlay,
    connected' = connected, timerOn' = timerOn, vote' = vote, undoTo' = undoTo, alarmFor' = alarmFor,
    lastAction' = "timerRunsOut",
  }
  action voteTimeUp: bool = all {
    vote.open, not(vote.ended),
    vote' = { ...vote, ended: true },
    status' = status, active' = active, turnId' = turnId, movesLeft' = movesLeft, autoPlay' = autoPlay,
    connected' = connected, timerOn' = timerOn, timer' = timer, undoTo' = undoTo, alarmFor' = alarmFor,
    lastAction' = "voteTimeUp",
  }

  // resolveVote: the group's pick (or the game's) is made for the away player.
  // @code worker/gameState.ts: private async resolveVote() {
  action resolveWith(conn: Set[str], name: str): bool =
    finish(afterMoveStatus(movesLeft), afterMoveActive(active, movesLeft), turnId + 1, movesLeft - 1,
      autoPlay, conn, timerOn, timer, NO_VOTE, active, name)

  // The alarm: a turn whose clock ran out (someone's here), else an away player's turn, else rebook.
  // @code worker/gameState.ts: async alarm() {
  // @code worker/gameState.ts: private async expireTurn() {
  // @code worker/gameState.ts: private async runAutoTurnFromAlarm() {
  action alarm(revealing: bool): bool = {
    val v = syncVote(status, active, turnId, autoPlay, vote)
    all {
      alarmFor.size() > 0,
      if (timer.state == "due" and human)
        finish(afterMoveStatus(movesLeft), afterMoveActive(active, movesLeft), turnId + 1, movesLeft - 1,
          autoPlay, connected, timerOn, NO_TIMER, vote, active, "alarm:expireTurn")
      else if (shouldDriveAutoTurn(status, active, autoPlay))
        if (revealing or (v.open and not(v.ended) and not(eligibleVoters(v).subseteq(v.ballots))))
          finish(status, active, turnId, movesLeft, autoPlay, connected, timerOn, timer, v, undoTo, "alarm:waitForVote")
        else resolveWith(connected, "alarm:resolveVote")
      else finish(status, active, turnId, movesLeft, autoPlay, connected, timerOn, timer, vote, undoTo, "alarm:rebook"),
    }
  }

  action step = {
    nondet p = PLAYERS.oneOf()
    nondet q = PLAYERS.oneOf()
    nondet flag = Set(true, false).oneOf()
    nondet stuck = Set(true, false).oneOf()
    any {
      join(p), close(p, flag), ownMove(p), setAway(p, q, flag, stuck), castVote(p, flag),
      pickNow(p, if (flag) turnId else turnId - 1), defer(p, stuck), undo(p), setTimer(p, flag), pause(p, flag),
      timerRunsOut, voteTimeUp, alarm(flag),
    }
  }

  // ---- what must always hold ----

  // A vote is open exactly for the away player who's up, on this turn.
  val voteIsForThisTurn = vote.open implies (inPlay and vote.forP == active and active.in(autoPlay) and vote.turn == turnId)
  val awayPlayerUpHasVote = (inPlay and active.in(autoPlay)) implies vote.open
  // Nobody votes on their own move.
  val noSelfVote = vote.open implies not(vote.forP.in(vote.ballots))
  // The clock is for this turn, and only for a player who's here to play it.
  val timerIsForThisTurn = timer.state != "none" implies (timerOn and inPlay and not(active.in(autoPlay)) and timer.turn == turnId)
  // Whatever needs the alarm has it booked: an away player's turn, a running clock (someone's here).
  val autoTurnBooked = shouldDriveAutoTurn(status, active, autoPlay) implies "auto".in(alarmFor)
  val runningTimerBooked = (timer.state == "running" and human) implies "timer".in(alarmFor)
  // The game always expires one day: the alarm is never left unbooked.
  val expiryBooked = "expiry".in(alarmFor)
  // Ended games have nobody up.
  val endedHasNoTurn = status == "ENDED" implies active == NONE

  val inv = voteIsForThisTurn and awayPlayerUpHasVote and noSelfVote and timerIsForThisTurn
    and autoTurnBooked and runningTimerBooked and expiryBooked and endedHasNoTurn
}
