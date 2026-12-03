// Seats, personal links and connections in one game (worker/gameState.ts), as a state machine.
//
// What's modelled is who is bound to which seat: the seat tokens (personal links), the
// sessions map (seat -> socket, in memory), each socket's attachment (the seat id stored on the
// socket itself, which is what rebuilds the sessions map when the Durable Object wakes from
// hibernation, see restoreSessionsAfterWake), seat names (which change), watchers, and what each
// page remembers between connections (the name and link it sends when it reconnects). Gifts,
// turns and the rules aren't modelled here (test/gameLogic.property.test.ts and spec/turns.qnt).
//
// Each action follows one branch of the real handler, with the same checks. Every part names the
// code it models in an `@code <file>: <exact snippet>` line (a function or `case` label, not a line
// number). test/specRefs.test.ts fails if a snippet is no longer in its file: when it does, find
// where that code went, check the spec still matches it, and update the line.
// Check with:
//   npx -y @informalsystems/quint@0.35.0 run spec/seats.qnt --invariant inv --max-samples 50000 --max-steps 30 --backend rust
module seats {
  // Seat ids (crypto.randomUUID, never reused) are separate from names: a seat can be renamed.
  pure val SEATS: Set[str] = Set("s1", "s2", "s3", "s4")
  pure val NAMES: Set[str] = Set("ann", "bob", "cat")
  // A page (browser tab) and its socket: one socket at a time, and the page outlives it.
  pure val PAGES: Set[int] = Set(1, 2, 3)
  pure val MAX_TOKENS: int = 10
  pure val NONE: str = ""

  // @code worker/gameState.ts: lastStatus: GameStatus = "LOBBY";
  // @code worker/gameLogic.ts: status: GameStatus
  var status: str                 // "LOBBY" or "PLAYING"
  var players: Set[str]           // seat ids in the game
  var used: Set[str]              // seat ids ever handed out
  var nameOf: str -> str          // each seat's current name
  // @code worker/gameState.ts: seatFormerNames: Map<string, string[]> = new Map();
  var formerNames: str -> Set[str] // names a seat had before (what an offline page may still send)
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
  // @code worker/gameState.ts: private watchers = new Set<WebSocket>();
  var watching: Set[int]
  var open: Set[int]              // sockets still connected
  var everIssued: Set[int]        // every token any device was ever given (old links included)
  // What the page keeps (src/context/GameContext.tsx): the name it joined as (kept up to date while
  // it's connected, from the state) and its seat's secret (0: none).
  var pageName: int -> str
  var pageToken: int -> int
  // The last reconnect: the seat its link belonged to, and the seat it got.
  var reconnectWanted: str
  var reconnectGot: str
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
  // The seat that has this name now (JOIN's existingPlayerId).
  def seatNamed(n: str): str =
    players.fold(NONE, (acc, p) => if (nameOf.get(p) == n) p else acc)

  // Binding a socket to a seat (end of JOIN): it leaves any other seat it held, and remembers this one.
  // @code worker/gameState.ts: if (socket.ws === ws && id !== playerId) {
  // @code worker/gameState.ts: this.sessions.set(playerId, { ws, lastSeen: this.now() });
  def bindSessions(s: int, p: str): str -> int =
    sessions.keys().filter(q => sessions.get(q) != s and q != p).mapBy(q => sessions.get(q)).put(p, s)

  // ---- init ----
  action init = all {
    status' = "LOBBY",
    players' = Set(),
    used' = Set(),
    nameOf' = SEATS.mapBy(_ => NONE),
    formerNames' = SEATS.mapBy(_ => Set()),
    admin' = NONE,
    coAdmins' = Set(),
    tokens' = Map(),
    nextToken' = 1,
    released' = Set(),
    reserved' = Set(),
    sessions' = Map(),
    attach' = PAGES.mapBy(_ => NONE),
    watching' = Set(),
    open' = Set(),
    everIssued' = Set(),
    pageName' = PAGES.mapBy(_ => NONE),
    pageToken' = PAGES.mapBy(_ => 0),
    reconnectWanted' = NONE,
    reconnectGot' = NONE,
    lastAction' = "init",
  }

  // ---- connections ----
  // @code worker/gameState.ts: async fetch(): Promise<Response> {
  action connect(s: int): bool = all {
    not(s.in(open)),
    open' = open.union(Set(s)),
    attach' = attach.set(s, NONE),
    status' = status, players' = players, used' = used, nameOf' = nameOf, formerNames' = formerNames,
    admin' = admin, coAdmins' = coAdmins, tokens' = tokens, nextToken' = nextToken, released' = released,
    reserved' = reserved, sessions' = sessions, watching' = watching, everIssued' = everIssued,
    pageName' = pageName, pageToken' = pageToken, reconnectWanted' = reconnectWanted, reconnectGot' = reconnectGot,
    lastAction' = "connect",
  }

  // webSocketClose: drop the session (or the watcher) that uses this socket.
  // @code worker/gameState.ts: async webSocketClose(ws: WebSocket, code: number, reason: string) {
  // @code worker/gameState.ts: this.watchers.delete(ws);
  action close(s: int): bool = all {
    s.in(open),
    open' = open.exclude(Set(s)),
    sessions' = sessions.keys().filter(p => sessions.get(p) != s).mapBy(p => sessions.get(p)),
    attach' = attach.set(s, NONE),
    watching' = watching.exclude(Set(s)),
    status' = status, players' = players, used' = used, nameOf' = nameOf, formerNames' = formerNames,
    admin' = admin, coAdmins' = coAdmins, tokens' = tokens, nextToken' = nextToken, released' = released,
    reserved' = reserved, everIssued' = everIssued,
    pageName' = pageName, pageToken' = pageToken, reconnectWanted' = reconnectWanted, reconnectGot' = reconnectGot,
    lastAction' = "close",
  }

  // The object is evicted while sockets stay open, then wakes: sessions are rebuilt from attachments
  // (watchers too, from theirs, so `watching` is unchanged).
  // @code worker/gameState.ts: private restoreSessionsAfterWake() {
  action hibernateAndWake: bool = all {
    sessions' = open.filter(s => attach.get(s) != NONE).fold(Map(), (m, s) => m.put(attach.get(s), s)),
    status' = status, players' = players, used' = used, nameOf' = nameOf, formerNames' = formerNames,
    admin' = admin, coAdmins' = coAdmins, tokens' = tokens, nextToken' = nextToken, released' = released,
    reserved' = reserved, attach' = attach, watching' = watching, open' = open, everIssued' = everIssued,
    pageName' = pageName, pageToken' = pageToken, reconnectWanted' = reconnectWanted, reconnectGot' = reconnectGot,
    lastAction' = "hibernateAndWake",
  }

  // WATCH: a socket with no seat watches. Nothing a watcher sends is handled (JOIN included).
  // @code worker/gameState.ts: case "WATCH": {
  // @code worker/gameState.ts: if (playerId) throw new Error("You are playing in this game already.");
  // @code worker/gameState.ts: if (this.watchers.has(ws)) {
  action watch(s: int): bool = all {
    s.in(open), not(s.in(watching)), boundTo(s) == NONE, players.size() > 0,
    watching' = watching.union(Set(s)),
    status' = status, players' = players, used' = used, nameOf' = nameOf, formerNames' = formerNames,
    admin' = admin, coAdmins' = coAdmins, tokens' = tokens, nextToken' = nextToken, released' = released,
    reserved' = reserved, sessions' = sessions, attach' = attach, open' = open, everIssued' = everIssued,
    pageName' = pageName, pageToken' = pageToken, reconnectWanted' = reconnectWanted, reconnectGot' = reconnectGot,
    lastAction' = "watch",
  }

  // ---- JOIN: one handler, three branches, picked exactly as the code picks them ----
  // The page sends a name and the secret it has (0: none). With no name, the token's seat names it.
  // @code worker/gameState.ts: case "JOIN": {
  // @code worker/gameState.ts: || (tokenPlayerId ? sanitizePlayerName(this.game.players.get(tokenPlayerId)?.name ?? "") : "");
  // In the lobby, a link counts only with its seat's name (or a name the seat had before: a page that
  // was away while it was renamed still sends that). Another name on a shared browser is another person.
  // @code worker/gameState.ts: const tokenNameMatches = !!tokenOwner && this.seatNames(tokenPlayerId!).includes(normalizedName);
  def linkFor(name: str, t: int): str = {
    val owner = if (t > 0) tokenOwner(t) else NONE
    if (owner == NONE) NONE
    else if (name == NONE or name == nameOf.get(owner) or name.in(formerNames.get(owner)) or status != "LOBBY") owner
    else NONE
  }

  // Ends every successful JOIN: bind the socket, and the page remembers the seat's name and secret.
  // @code worker/gameState.ts: this.send(ws, { type: "JOINED", playerId, playerToken, name: this.game.players.get(playerId)?.name ?? requestedName });
  action joined(s: int, p: str, attach2: int -> str, tokens2: str -> int, nameOf2: str -> str): bool = all {
    sessions' = bindSessions(s, p),
    attach' = attach2.set(s, p),
    tokens' = tokens2,
    nameOf' = nameOf2,
    pageName' = pageName.set(s, nameOf2.get(p)),
    pageToken' = pageToken.set(s, tokens2.get(p)),
  }

  // A valid link: the seat is theirs. An existing session on another socket is kicked (attachment
  // cleared, it closes later).
  // @code worker/gameState.ts: if (tokenPlayerId && tokenOwner && (tokenNameMatches || this.game.status !== "LOBBY")) {
  // @code worker/gameState.ts: private kickSocket(ws: WebSocket, code: number, reason: string) {
  action joinByLink(s: int, p: str, how: str): bool = {
    val old = if (sessions.keys().contains(p)) sessions.get(p) else 0
    all {
      joined(s, p, if (old != 0 and old != s) attach.set(old, NONE) else attach, tokens, nameOf),
      reserved' = reserved.exclude(Set(p)),
      status' = status, players' = players, used' = used, formerNames' = formerNames, admin' = admin,
      coAdmins' = coAdmins, nextToken' = nextToken, released' = released, watching' = watching, open' = open,
      everIssued' = everIssued,
      lastAction' = how,
    }
  }

  // The name of an existing seat: only a released seat, and only if nobody is live on it (a stale
  // session is kicked). The seat gets a new token, so old links stop working.
  // @code worker/gameState.ts: } else if (existingPlayerId) {
  // @code worker/gameState.ts: const isStale = this.now() - lastSeen > STALE_SESSION_MS;
  action joinByName(s: int, p: str, stale: bool, how: str): bool = {
    val hasOther = sessions.keys().contains(p) and sessions.get(p) != s
    val old = if (hasOther) sessions.get(p) else 0
    all {
      not(p.in(reserved)), p.in(released), nextToken <= MAX_TOKENS,
      not(hasOther) or stale,
      joined(s, p, if (old != 0) attach.set(old, NONE) else attach, tokens.put(p, nextToken), nameOf),
      released' = released.exclude(Set(p)),
      nextToken' = nextToken + 1,
      everIssued' = everIssued.union(Set(nextToken)),
      status' = status, players' = players, used' = used, formerNames' = formerNames, admin' = admin,
      coAdmins' = coAdmins, reserved' = reserved, watching' = watching, open' = open,
      lastAction' = how,
    }
  }

  // A name nobody has, in the lobby: a new seat. The first player creates the game and hosts it.
  // @code worker/gameState.ts: playerId = crypto.randomUUID();
  // @code worker/gameLogic.ts: addPlayer(id: string, name: string, isBot = false) {
  action joinNew(s: int, id: str, name: str, how: str): bool = all {
    status == "LOBBY", not(id.in(used)), nextToken <= MAX_TOKENS,
    joined(s, id, attach, tokens.put(id, nextToken), nameOf.set(id, name)),
    players' = players.union(Set(id)),
    used' = used.union(Set(id)),
    formerNames' = formerNames.set(id, Set()),
    admin' = if (admin == NONE) id else admin,
    nextToken' = nextToken + 1,
    everIssued' = everIssued.union(Set(nextToken)),
    status' = status, coAdmins' = coAdmins, released' = released, reserved' = reserved, watching' = watching,
    open' = open,
    lastAction' = how,
  }

  action join(s: int, name: str, t: int, id: str, stale: bool, how: str): bool = {
    val viaLink = linkFor(name, t)
    val sent = if (name != NONE) name else if (t > 0 and tokenOwner(t) != NONE) nameOf.get(tokenOwner(t)) else NONE
    val got = if (viaLink != NONE) viaLink else if (seatNamed(sent) != NONE) seatNamed(sent) else id
    all {
      s.in(open), not(s.in(watching)), sent != NONE,
      reconnectWanted' = if (how == "reconnect") tokenOwner(t) else reconnectWanted,
      reconnectGot' = if (how == "reconnect") got else reconnectGot,
      if (viaLink != NONE) joinByLink(s, viaLink, how)
      else if (seatNamed(sent) != NONE) joinByName(s, seatNamed(sent), stale, how)
      else joinNew(s, id, sent, how),
    }
  }

  // The page reconnects on its own (dropped Wi-Fi, a phone waking up): it sends the name it
  // remembers and its secret. Recorded, to check it got the seat its link belongs to.
  // @code src/context/GameContext.tsx: ws.send(JSON.stringify({ type: "JOIN", name: normalizedName, playerToken: storedToken,
  action reconnect(s: int, id: str, stale: bool): bool = all {
    pageName.get(s) != NONE,
    join(s, pageName.get(s), pageToken.get(s), id, stale, "reconnect"),
  }
  // A personal link, a reload, or the front page's Rejoin card: the secret, and no name.
  // @code src/components/Landing.tsx: connect(game.gameId, getSeatToken(game.gameId) ? "" : game.name);
  action openLink(s: int, t: int, id: str, stale: bool): bool = all {
    t.in(everIssued),
    join(s, NONE, t, id, stale, "openLink"),
  }
  // Typing a name on the front page (the browser's secret for this game goes with it).
  action typeName(s: int, name: str, id: str, stale: bool): bool =
    join(s, name, pageToken.get(s), id, stale, "typeName")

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
      status' = status, used' = used, nameOf' = nameOf, formerNames' = formerNames.set(p, Set()), admin' = admin,
      nextToken' = nextToken, released' = released, watching' = watching, open' = open, everIssued' = everIssued,
      pageName' = pageName, pageToken' = pageToken, reconnectWanted' = reconnectWanted, reconnectGot' = reconnectGot,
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
      status' = status, used' = used, nameOf' = nameOf, formerNames' = formerNames.set(target, Set()), admin' = admin,
      nextToken' = nextToken, watching' = watching, open' = open, everIssued' = everIssued,
      pageName' = pageName, pageToken' = pageToken, reconnectWanted' = reconnectWanted, reconnectGot' = reconnectGot,
      lastAction' = "removePlayer",
    }
  }

  // @code worker/gameState.ts: case "RELEASE_SEAT":
  // @code worker/gameState.ts: this.seatFormerNames.delete(targetPlayerId);
  action releaseSeat(s: int, target: str): bool = {
    val p = boundTo(s)
    all {
      s.in(open), p != NONE, canManage(p), target.in(players), target != p, target != admin,
      released' = released.union(Set(target)),
      tokens' = without(tokens, target),
      sessions' = without(sessions, target),
      attach' = if (sessions.keys().contains(target)) attach.set(sessions.get(target), NONE) else attach,
      status' = status, players' = players, used' = used, nameOf' = nameOf, formerNames' = formerNames.set(target, Set()),
      admin' = admin, coAdmins' = coAdmins, nextToken' = nextToken,
      // A released seat is no longer saved for someone, or nobody could take it by name.
      // @code worker/gameState.ts: this.reservedSeatIds.delete(targetPlayerId);
      reserved' = reserved.exclude(Set(target)), watching' = watching, open' = open, everIssued' = everIssued,
      pageName' = pageName, pageToken' = pageToken, reconnectWanted' = reconnectWanted, reconnectGot' = reconnectGot,
      lastAction' = "releaseSeat",
    }
  }

  // SEAT_LINK with regenerate (or a seat with no token): a new token; the old device is signed out.
  // (Asking for yourself hands your page the new secret too.)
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
      pageToken' = if (isSelf) pageToken.set(s, nextToken) else pageToken,
      status' = status, players' = players, used' = used, nameOf' = nameOf, formerNames' = formerNames,
      admin' = admin, coAdmins' = coAdmins, reserved' = reserved, watching' = watching, open' = open,
      pageName' = pageName, reconnectWanted' = reconnectWanted, reconnectGot' = reconnectGot,
      lastAction' = "newLink",
    }
  }

  // ADD_SEAT: the host saves a seat for someone (in the lobby, or a late arrival mid-game) and gets its link.
  // @code worker/gameState.ts: case "ADD_SEAT":
  // @code worker/gameState.ts: const late = this.game.status !== "LOBBY";
  action addSeat(s: int, id: str, name: str): bool = {
    val p = boundTo(s)
    all {
      s.in(open), p != NONE, canManage(p), seatNamed(name) == NONE, not(id.in(used)), nextToken <= MAX_TOKENS,
      players' = players.union(Set(id)),
      used' = used.union(Set(id)),
      nameOf' = nameOf.set(id, name),
      formerNames' = formerNames.set(id, Set()),
      tokens' = tokens.put(id, nextToken),
      nextToken' = nextToken + 1,
      everIssued' = everIssued.union(Set(nextToken)),
      reserved' = reserved.union(Set(id)),
      status' = status, admin' = admin, coAdmins' = coAdmins, released' = released, sessions' = sessions,
      attach' = attach, watching' = watching, open' = open,
      pageName' = pageName, pageToken' = pageToken, reconnectWanted' = reconnectWanted, reconnectGot' = reconnectGot,
      lastAction' = "addSeat",
    }
  }

  // RENAME: your own name, or anyone's (not the host's) if you host. Names stay unique. The renamed
  // seat's page hears it only if it's connected; the seat keeps its old names for a page that wasn't.
  // @code worker/gameState.ts: case "RENAME":
  // @code worker/gameLogic.ts: renamePlayer(requesterId: string, targetId: string, rawName: unknown): boolean {
  // @code worker/gameState.ts: private noteFormerName(playerId: string, before: string) {
  // @code src/context/GameContext.tsx: if (myName && joinedRef.current && myName !== joinNameRef.current) {
  action rename(s: int, target: str, name: str): bool = {
    val p = boundTo(s)
    val old = nameOf.get(target)
    all {
      s.in(open), p != NONE, target.in(players), name != old, seatNamed(name) == NONE,
      target == p or (canManage(p) and target != admin),
      nameOf' = nameOf.set(target, name),
      formerNames' = formerNames.set(target, formerNames.get(target).union(Set(old)).exclude(Set(name))),
      pageName' = if (sessions.keys().contains(target)) pageName.set(sessions.get(target), name) else pageName,
      status' = status, players' = players, used' = used, admin' = admin, coAdmins' = coAdmins, tokens' = tokens,
      nextToken' = nextToken, released' = released, reserved' = reserved, sessions' = sessions, attach' = attach,
      watching' = watching, open' = open, everIssued' = everIssued, pageToken' = pageToken,
      reconnectWanted' = reconnectWanted, reconnectGot' = reconnectGot,
      lastAction' = "rename",
    }
  }

  // @code worker/gameState.ts: case "SET_CO_ADMIN":
  // @code worker/gameLogic.ts: setCoAdmin(requesterId: string, targetId: string, enabled: boolean) {
  action setCoAdmin(s: int, target: str, on: bool): bool = {
    val p = boundTo(s)
    all {
      s.in(open), p != NONE, p == admin, target.in(players), target != admin,
      coAdmins' = if (on) coAdmins.union(Set(target)) else coAdmins.exclude(Set(target)),
      status' = status, players' = players, used' = used, nameOf' = nameOf, formerNames' = formerNames,
      admin' = admin, tokens' = tokens, nextToken' = nextToken, released' = released, reserved' = reserved,
      sessions' = sessions, attach' = attach, watching' = watching, open' = open, everIssued' = everIssued,
      pageName' = pageName, pageToken' = pageToken, reconnectWanted' = reconnectWanted, reconnectGot' = reconnectGot,
      lastAction' = "setCoAdmin",
    }
  }

  // @code worker/gameState.ts: case "START_GAME":
  action start(s: int): bool = {
    val p = boundTo(s)
    all {
      s.in(open), p != NONE, canManage(p), status == "LOBBY", players.size() >= 2,
      status' = "PLAYING",
      players' = players, used' = used, nameOf' = nameOf, formerNames' = formerNames, admin' = admin,
      coAdmins' = coAdmins, tokens' = tokens, nextToken' = nextToken, released' = released, reserved' = reserved,
      sessions' = sessions, attach' = attach, watching' = watching, open' = open, everIssued' = everIssued,
      pageName' = pageName, pageToken' = pageToken, reconnectWanted' = reconnectWanted, reconnectGot' = reconnectGot,
      lastAction' = "start",
    }
  }

  action step = {
    nondet s = PAGES.oneOf()
    nondet name = NAMES.oneOf()
    nondet id = SEATS.oneOf()
    nondet target = SEATS.oneOf()
    nondet t = 1.to(MAX_TOKENS).oneOf()
    nondet flag = Set(true, false).oneOf()
    any {
      connect(s), close(s), hibernateAndWake, watch(s),
      reconnect(s, id, flag),
      openLink(s, t, id, flag), typeName(s, name, id, flag),
      leaveLobby(s), removePlayer(s, target), releaseSeat(s, target), newLink(s, target), addSeat(s, id, name),
      rename(s, target, name), setCoAdmin(s, target, flag), start(s),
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

  // A watcher holds no seat, and its socket remembers none.
  val watchersHoldNoSeat = watching.forall(s => s.in(open) and boundTo(s) == NONE and attach.get(s) == NONE)

  // Personal links belong to seats that exist; a released seat has none (its old link is dead), and
  // nobody is on it (so JOIN's "someone's connected on it" check never sees a released seat).
  val tokensForSeats = tokens.keys().subseteq(players)
  val releasedHasNoLink = released.forall(p => not(tokens.keys().contains(p)))
  val releasedHasNoSession = released.forall(p => not(sessions.keys().contains(p)))

  // Names are unique.
  val namesUnique = players.forall(p => players.forall(q => p == q or nameOf.get(p) != nameOf.get(q)))

  // Every seat that nobody holds can be got back: by its link, or by typing its name once released.
  // (A released seat that is still "saved for someone" can't be taken by name, and has no link.)
  val everySeatReachable = players.forall(p =>
    sessions.keys().contains(p) or tokens.keys().contains(p) or (p.in(released) and not(p.in(reserved))))

  // A page that reconnects with a link that still works gets that link's seat back (not a new one),
  // even if the seat was renamed while the page was away.
  val reconnectGetsItsSeat = lastAction == "reconnect" implies (reconnectWanted == NONE or reconnectGot == reconnectWanted)

  val inv = noGhostSessions and oneSeatPerSocket and attachmentsMatchSessions and watchersHoldNoSeat
    and tokensForSeats and releasedHasNoLink and releasedHasNoSession and namesUnique and everySeatReachable
    and reconnectGetsItsSeat
}
