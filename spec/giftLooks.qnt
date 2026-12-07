// Each gift's wrapping paper (src/components/giftLook.ts, giftLookIndex; GameBoard picks it): handed
// out in turn so gifts look different, and fixed all game, whatever the pile does (worker/gameLogic.ts):
// gifts added and taken back in the lobby, the pile shuffled as play starts, a late arrival's gift
// put on the end mid-game.
//
// Abstracted: the look itself (its position: giftLookAt gives every position under 10 its own paper);
// a gift's random ID is a number here (only how IDs sort matters).
//
// Each part names the code it models in an `@code <file>: <exact snippet>` line. test/specRefs.test.ts
// fails if a snippet is no longer in its file: then find where that code went, check the spec still
// matches it, and update the line.
//
//   npx -y @informalsystems/quint@0.35.0 run spec/giftLooks.qnt --invariant inv --max-samples 50000 --max-steps 20 --backend rust
module giftLooks {
  pure val IDS: Set[int] = 1.to(9)
  pure val MAX_GIFTS: int = 6

  var status: str           // "LOBBY" or "PLAYING"
  var pile: List[int]       // the gifts, in the server's order
  var lookAtStart: int -> int  // each gift's position once play started (or, once added, mid-game)
  var lastAction: str

  pure def has(l: List[int], x: int): bool = l.indices().exists(i => l[i] == x)
  pure def indexOf(l: List[int], x: int): int = l.indices().fold(-1, (a, i) => if (l[i] == x) i else a)
  // How many of these sort before x.
  pure def rank(l: List[int], x: int): int = l.indices().filter(i => l[i] < x).size()

  // @code src/components/giftLook.ts: export function giftLookIndex(giftIds: string[], inPlay = false): Map<string, number> {
  // @code src/components/GameBoard.tsx: const lookIndex = giftLookIndex(gameState.gifts.map(g => g.id), gameState.status !== "LOBBY");
  def lookOf(x: int): int = if (status == "LOBBY") rank(pile, x) else indexOf(pile, x)

  action init = all { status' = "LOBBY", pile' = [], lookAtStart' = Map(), lastAction' = "init" }

  // In the lobby: someone adds a gift, or takes theirs back.
  // @code worker/gameLogic.ts: removeGift(giftId: string, submittedById: string) {
  action add(x: int): bool = all {
    status == "LOBBY", not(has(pile, x)), pile.length() < MAX_GIFTS,
    pile' = pile.append(x), status' = status, lookAtStart' = lookAtStart, lastAction' = "add",
  }
  action takeBack(x: int): bool = all {
    status == "LOBBY", has(pile, x),
    pile' = pile.select(y => y != x), status' = status, lookAtStart' = lookAtStart, lastAction' = "takeBack",
  }
  // Play starts: the pile is shuffled (here, any order: reversed or rotated).
  // @code worker/gameLogic.ts: this.gifts = shuffled(this.gifts);
  action start(rot: int): bool = {
    val n = pile.length()
    val p = pile.indices().fold([], (acc, i) => acc.append(pile[(i + rot) % n]))
    all {
      status == "LOBBY", n > 0, rot < n,
      status' = "PLAYING", pile' = p,
      lookAtStart' = p.indices().fold(Map(), (m, i) => m.put(p[i], i)),
      lastAction' = "start",
    }
  }
  // A late arrival brings a gift: on the end of the pile.
  // @code worker/gameLogic.ts: this.gifts.push({ id: this.generateId(), description: safeGift, submittedById: id, ownerId: null, isUnwrapped: false, stealsLeft: this.stealsPerGift, ...(safeIcon ? { icon: safeIcon } : {}), wrap: sanitizeWrap(wrap) ?? guessWrap(safeGift).wrap });
  action lateArrival(x: int): bool = all {
    status == "PLAYING", not(has(pile, x)), pile.length() < MAX_GIFTS + 2,
    pile' = pile.append(x), status' = status,
    lookAtStart' = lookAtStart.put(x, pile.length()),
    lastAction' = "lateArrival",
  }

  action step = {
    nondet x = IDS.oneOf()
    nondet rot = 0.to(MAX_GIFTS).oneOf()
    any { add(x), takeBack(x), start(rot), lateArrival(x) }
  }

  // ---- what must always hold ----
  // In play, a gift's paper never changes (a late arrival's gift once re-wrapped every gift whose ID
  // sorted after it).
  val looksStayPut = status == "PLAYING" implies pile.indices().forall(i => lookOf(pile[i]) == lookAtStart.get(pile[i]))
  // No two gifts share a position (so, up to 10, a paper).
  val looksDiffer = pile.indices().forall(i => pile.indices().forall(j => i == j or lookOf(pile[i]) != lookOf(pile[j])))

  val inv = looksStayPut and looksDiffer
}
