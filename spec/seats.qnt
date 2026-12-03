// Seats, personal links and connections in one game (worker/gameState.ts), as a state machine.
//
// What's modelled is who is bound to which seat: the seat tokens (personal links), the
// sessions map (seat -> socket, in memory), and each socket's attachment (the seat id stored on
// the socket itself, which is what rebuilds the sessions map when the Durable Object wakes from
// hibernation, see restoreSessionsAfterWake). Gifts, turns and the rules aren't modelled here
// (test/gameLogic.property.test.ts covers those).
//
// Each action follows one branch of the real handler, with the same checks. Every part names the
// code it models in an `@code <file>: <exact snippet>` line (a function or `case` label, not a line
// number). test/specRefs.test.ts fails if a snippet is no longer in its file: when it does, find
// where that code went, check the spec still matches it, and update the line.
// Check with:
//   npx -y @informalsystems/quint@0.35.0 run spec/seats.qnt --max-samples 20000 --max-steps 25
//   npx -y @informalsystems/quint@0.35.0 verify spec/seats.qnt --max-steps 8
module seats {
  // Seat ids double as names (a seat's name is unique in a game). Renaming isn't modelled: it only
  // changes which name joinName looks a seat up by, and keeps names unique.
  // @code worker/gameState.ts: case "RENAME":
  // @code worker/gameLogic.ts: renamePlayer(requesterId: string, targetId: string, rawName: unknown): boolean {
  pure val NAMES: Set[str] = Set("ann", "bob", "cat")
  pure val SOCKETS: Set[int] = Set(1, 2, 3)
  pure val MAX_TOKENS: int = 10
  pure val NONE: str = ""

  // @code worker/gameState.ts: lastStatus: GameStatus = "LOBBY";
  // @code worker/gameLogic.ts: status: GameStatus
  var status: str                 // "LOBBY" or "PLAYING"
  var players: Set[str]
  var admin: str
  var coAdmins: Set[str]
  // @code worker/gameState.ts: playerTokens: Map<string, string> = new Map();
  var tokens: str -> int          // playerTokens: seat -> its current personal-link token
  var nextToken: int
  // @code worker/gameState.ts: releasedSeatIds: Set<string> = new Set();
  var released: Set[str]          // releasedSeatIds
  // @code worker/gameState.ts: reservedSeatIds: Set<string> = new Set();
  var reserved: Set[str]          // reservedSeatIds (saved by the host, not yet claimed)
  // @code worker/gameState.ts: sessions: Map<string, SessionInfo> = new Map();
  var sessions: str -> int        // in memory: seat -> socket
  // @code worker/gameState.ts: ws.serializeAttachment({ playerId, joinedAt: this.now() } satisfies SocketAttachment);
  var attach: int -> str          // on each socket: the seat it's bound to (NONE: none)
  var open: Set[int]              // sockets still connected
  var everIssued: Set[int]        // every token any device was ever given (old links included)
  var lastAction: str

  // ---- helpers ----
  pure def without(m: str -> int, k: str): str -> int = m.keys().exclude(Set(k)).mapBy(x => m.get(x))
  // @code worker/gameState.ts: private findPlayerIdBySocket(ws: WebSocket): string | undefined {
  def boundTo(s: int): str =
    sessions.keys().fold(NONE, (acc, p) => if (sessions.get(p) == s) p else acc)
  // @code worker/gameLogic.ts: canManage(playerId: string): boolean {
  def canManage(p: str): bool = p == admin or p.in(coAdmins)
  // @code worker/gameState.ts: private findPlayerIdByToken(token: string): string | undefined {
  def tokenOwner(t: int): str =
    tokens.keys().fold(NONE, (acc, p) => if (tokens.get(p) == t) p else acc)

  // Binding a socket to a seat (end of JOIN): it leaves any other seat it held, and remembers this one.
  // @code worker/gameState.ts: if (socket.ws === ws && id !== playerId) {
  // @code worker/gameState.ts: this.sessions.set(playerId, { ws, lastSeen: this.now() });
  def bindSessions(s: int, p: str): str -> int =
    sessions.keys().filter(q => sessions.get(q) != s and q != p).mapBy(q => sessions.get(q)).put(p, s)

  // ---- init ----
  action init = all {
    status' = "LOBBY",
    players' = Set(),
    admin' = NONE,
    coAdmins' = Set(),
    tokens' = Map(),
    nextToken' = 1,
    released' = Set(),
    reserved' = Set(),
    sessions' = Map(),
    attach' = SOCKETS.mapBy(_ => NONE),
    open' = Set(),
    everIssued' = Set(),
    lastAction' = "init",
  }

  // ---- connections ----
  // @code worker/gameState.ts: async fetch(): Promise<Response> {
  action connect(s: int): bool = all {
    not(s.in(open)),
    open' = open.union(Set(s)),
    attach' = attach.set(s, NONE),
    status' = status, players' = players, admin' = admin, coAdmins' = coAdmins, tokens' = tokens,
    nextToken' = nextToken, released' = released, reserved' = reserved, sessions' = sessions,
    everIssued' = everIssued,
    lastAction' = "connect",
  }

  // webSocketClose: drop the session that uses this socket.
  // @code worker/gameState.ts: async webSocketClose(ws: WebSocket, code: number, reason: string) {
  action close(s: int): bool = all {
    s.in(open),
    open' = open.exclude(Set(s)),
    sessions' = sessions.keys().filter(p => sessions.get(p) != s).mapBy(p => sessions.get(p)),
    attach' = attach.set(s, NONE),
    status' = status, players' = players, admin' = admin, coAdmins' = coAdmins, tokens' = tokens,
    nextToken' = nextToken, released' = released, reserved' = reserved, everIssued' = everIssued,
    lastAction' = "close",
  }

  // The object is evicted while sockets stay open, then wakes: sessions are rebuilt from attachments.
  // @code worker/gameState.ts: private restoreSessionsAfterWake() {
  action hibernateAndWake: bool = all {
    sessions' = open.filter(s => attach.get(s) != NONE).fold(Map(), (m, s) => m.put(attach.get(s), s)),
    status' = status, players' = players, admin' = admin, coAdmins' = coAdmins, tokens' = tokens,
    nextToken' = nextToken, released' = released, reserved' = reserved, attach' = attach, open' = open,
    everIssued' = everIssued,
    lastAction' = "hibernateAndWake",
  }

  // ---- JOIN ----
  // A brand-new name, in the lobby. The first player creates the game and hosts it.
  // @code worker/gameState.ts: case "JOIN": {
  // @code worker/gameState.ts: playerId = crypto.randomUUID();
  // @code worker/gameLogic.ts: addPlayer(id: string, name: string, isBot = false) {
  action joinNew(s: int, name: str): bool = all {
    s.in(open), status == "LOBBY", not(name.in(players)), nextToken <= MAX_TOKENS,
    players' = players.union(Set(name)),
    admin' = if (admin == NONE) name else admin,
    tokens' = tokens.put(name, nextToken),
    nextToken' = nextToken + 1,
    everIssued' = everIssued.union(Set(nextToken)),
    sessions' = bindSessions(s, name),
    attach' = attach.set(s, name),
    status' = status, coAdmins' = coAdmins, released' = released, reserved' = reserved, open' = open,
    lastAction' = "joinNew",
  }

  // A personal link: any token a device was ever given. Only the seat's current token works.
  // (Mid-game a valid token always means "my seat"; in the lobby the name must match too, which
  // a personal link supplies.)
  // @code worker/gameState.ts: if (tokenPlayerId && tokenOwner && (tokenNameMatches || this.game.status !== "LOBBY")) {
  // @code worker/gameState.ts: private kickSocket(ws: WebSocket, code: number, reason: string) {
  action joinToken(s: int, t: int): bool = {
    val p = tokenOwner(t)
    all {
      s.in(open), t.in(everIssued), p != NONE,
      // An existing session on another socket is kicked (attachment cleared, closes later).
      val old = if (sessions.keys().contains(p)) sessions.get(p) else 0
      attach' = (if (old != 0 and old != s) attach.set(old, NONE) else attach).set(s, p),
      sessions' = bindSessions(s, p),
      reserved' = reserved.exclude(Set(p)),
      status' = status, players' = players, admin' = admin, coAdmins' = coAdmins, tokens' = tokens,
      nextToken' = nextToken, released' = released, open' = open, everIssued' = everIssued,
      lastAction' = "joinToken",
    }
  }

  // Typing the name of an existing seat: only a released seat, and only if nobody is live on it
  // (a stale session is kicked). The seat gets a new token, so old links stop working.
  // @code worker/gameState.ts: } else if (existingPlayerId) {
  // @code worker/gameState.ts: const isStale = this.now() - lastSeen > STALE_SESSION_MS;
  action joinName(s: int, name: str, stale: bool): bool = {
    val hasOther = sessions.keys().contains(name) and sessions.get(name) != s
    all {
      s.in(open), name.in(players), not(name.in(reserved)), name.in(released), nextToken <= MAX_TOKENS,
      not(hasOther) or stale,
      val old = if (hasOther) sessions.get(name) else 0
      attach' = (if (old != 0) attach.set(old, NONE) else attach).set(s, name),
      released' = released.exclude(Set(name)),
      tokens' = tokens.put(name, nextToken),
      nextToken' = nextToken + 1,
      everIssued' = everIssued.union(Set(nextToken)),
      sessions' = bindSessions(s, name),
      status' = status, players' = players, admin' = admin, coAdmins' = coAdmins, reserved' = reserved,
      open' = open,
      lastAction' = "joinName",
    }
  }

  // ---- seat management (each needs a bound socket) ----
  // @code worker/gameState.ts: case "LEAVE_LOBBY":
  // @code worker/gameLogic.ts: leaveLobby(playerId: string) {
  action leaveLobby(s: int): bool = {
    val p = boundTo(s)
    all {
      s.in(open), p != NONE, status == "LOBBY", p != admin,
      players' = players.exclude(Set(p)),
      coAdmins' = coAdmins.exclude(Set(p)),
      tokens' = without(tokens, p),
      reserved' = reserved.exclude(Set(p)),
      sessions' = without(sessions, p),
      // The socket forgets the seat too (it used to keep it, and a wake handed the gone seat back).
      // @code worker/gameState.ts: try { ws.serializeAttachment(null); } catch { /* closing */ }
      attach' = attach.set(s, NONE),
      status' = status, admin' = admin, nextToken' = nextToken, released' = released, open' = open,
      everIssued' = everIssued,
      lastAction' = "leaveLobby",
    }
  }

  // @code worker/gameState.ts: case "REMOVE_PLAYER":
  // @code worker/gameLogic.ts: removePlayer(requesterId: string, targetId: string) {
  action removePlayer(s: int, target: str): bool = {
    val p = boundTo(s)
    all {
      s.in(open), p != NONE, canManage(p), status == "LOBBY", target.in(players), target != p, target != admin,
      players' = players.exclude(Set(target)),
      coAdmins' = coAdmins.exclude(Set(target)),
      tokens' = without(tokens, target),
      reserved' = reserved.exclude(Set(target)),
      released' = released.exclude(Set(target)),
      sessions' = without(sessions, target),
      attach' = if (sessions.keys().contains(target)) attach.set(sessions.get(target), NONE) else attach,
      status' = status, admin' = admin, nextToken' = nextToken, open' = open, everIssued' = everIssued,
      lastAction' = "removePlayer",
    }
  }

  // @code worker/gameState.ts: case "RELEASE_SEAT":
  action releaseSeat(s: int, target: str): bool = {
    val p = boundTo(s)
    all {
      s.in(open), p != NONE, canManage(p), target.in(players), target != p, target != admin,
      released' = released.union(Set(target)),
      tokens' = without(tokens, target),
      sessions' = without(sessions, target),
      attach' = if (sessions.keys().contains(target)) attach.set(sessions.get(target), NONE) else attach,
      status' = status, players' = players, admin' = admin, coAdmins' = coAdmins, nextToken' = nextToken,
      // A released seat is no longer saved for someone, or nobody could take it by name.
      // @code worker/gameState.ts: this.reservedSeatIds.delete(targetPlayerId);
      reserved' = reserved.exclude(Set(target)), open' = open, everIssued' = everIssued,
      lastAction' = "releaseSeat",
    }
  }

  // SEAT_LINK with regenerate (or a seat with no token): a new token; the old device is signed out.
  // @code worker/gameState.ts: case "SEAT_LINK":
  action newLink(s: int, target: str): bool = {
    val p = boundTo(s)
    val isSelf = target == p
    all {
      s.in(open), p != NONE, target.in(players), nextToken <= MAX_TOKENS,
      isSelf or (canManage(p) and (target != admin or p == admin)),
      tokens' = tokens.put(target, nextToken),
      nextToken' = nextToken + 1,
      everIssued' = everIssued.union(Set(nextToken)),
      released' = released.exclude(Set(target)),
      sessions' = if (not(isSelf) and sessions.keys().contains(target)) without(sessions, target) else sessions,
      attach' = if (not(isSelf) and sessions.keys().contains(target)) attach.set(sessions.get(target), NONE) else attach,
      status' = status, players' = players, admin' = admin, coAdmins' = coAdmins, reserved' = reserved,
      open' = open,
      lastAction' = "newLink",
    }
  }

  // ADD_SEAT in the lobby: the host saves a seat for someone and gets its link.
  // @code worker/gameState.ts: case "ADD_SEAT":
  action addSeat(s: int, name: str): bool = {
    val p = boundTo(s)
    all {
      s.in(open), p != NONE, canManage(p), status == "LOBBY", not(name.in(players)), nextToken <= MAX_TOKENS,
      players' = players.union(Set(name)),
      tokens' = tokens.put(name, nextToken),
      nextToken' = nextToken + 1,
      everIssued' = everIssued.union(Set(nextToken)),
      reserved' = reserved.union(Set(name)),
      status' = status, admin' = admin, coAdmins' = coAdmins, released' = released, sessions' = sessions,
      attach' = attach, open' = open,
      lastAction' = "addSeat",
    }
  }

  // @code worker/gameState.ts: case "SET_CO_ADMIN":
  // @code worker/gameLogic.ts: setCoAdmin(requesterId: string, targetId: string, enabled: boolean) {
  action setCoAdmin(s: int, target: str, on: bool): bool = {
    val p = boundTo(s)
    all {
      s.in(open), p != NONE, p == admin, target.in(players), target != admin,
      coAdmins' = if (on) coAdmins.union(Set(target)) else coAdmins.exclude(Set(target)),
      status' = status, players' = players, admin' = admin, tokens' = tokens, nextToken' = nextToken,
      released' = released, reserved' = reserved, sessions' = sessions, attach' = attach, open' = open,
      everIssued' = everIssued,
      lastAction' = "setCoAdmin",
    }
  }

  // @code worker/gameState.ts: case "START_GAME":
  action start(s: int): bool = {
    val p = boundTo(s)
    all {
      s.in(open), p != NONE, canManage(p), status == "LOBBY", players.size() >= 2,
      status' = "PLAYING",
      players' = players, admin' = admin, coAdmins' = coAdmins, tokens' = tokens, nextToken' = nextToken,
      released' = released, reserved' = reserved, sessions' = sessions, attach' = attach, open' = open,
      everIssued' = everIssued,
      lastAction' = "start",
    }
  }

  action step = {
    nondet s = SOCKETS.oneOf()
    nondet name = NAMES.oneOf()
    nondet t = 1.to(MAX_TOKENS).oneOf()
    nondet flag = Set(true, false).oneOf()
    any {
      connect(s), close(s), hibernateAndWake,
      joinNew(s, name), joinToken(s, t), joinName(s, name, flag),
      leaveLobby(s), removePlayer(s, name), releaseSeat(s, name), newLink(s, name), addSeat(s, name),
      setCoAdmin(s, name, flag), start(s),
    }
  }

  // ---- what must always hold ----

  // Every live session is a seat in the game (nobody acts for a seat that's gone).
  val noGhostSessions = sessions.keys().subseteq(players)

  // A socket holds at most one seat.
  val oneSeatPerSocket = sessions.keys().forall(p => sessions.keys().forall(q => p == q or sessions.get(p) != sessions.get(q)))

  // Waking from hibernation changes nothing: what each open socket remembers matches the sessions map.
  val attachmentsMatchSessions =
    open.forall(s => attach.get(s) == NONE or (sessions.keys().contains(attach.get(s)) and sessions.get(attach.get(s)) == s))
    and sessions.keys().forall(p => sessions.get(p).in(open) and attach.get(sessions.get(p)) == p)

  // Personal links belong to seats that exist; a released seat has none (its old link is dead).
  val tokensForSeats = tokens.keys().subseteq(players)
  val releasedHasNoLink = released.forall(p => not(tokens.keys().contains(p)))

  // Every seat that nobody holds can be got back: by its link, or by typing its name once released.
  // (A released seat that is still "saved for someone" can't be taken by name, and has no link.)
  val everySeatReachable = players.forall(p =>
    sessions.keys().contains(p) or tokens.keys().contains(p) or (p.in(released) and not(p.in(reserved))))

  val inv = noGhostSessions and oneSeatPerSocket and attachmentsMatchSessions and tokensForSeats
    and releasedHasNoLink and everySeatReachable
}
