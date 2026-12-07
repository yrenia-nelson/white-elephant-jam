// Boomerang mode's reverse pass (worker/gameLogic.ts): once every gift is open and everyone has had
// their turn, play comes back the other way. Everyone holding a gift gets one move, Swap ⇄ (a
// one-for-one trade with anyone) or Keep, in reverse turn order, ending on the first player. A swap
// uses one of the taken gift's steals; a locked gift (no steals left) can't be taken, and its holder
// can only keep it. Whoever was swapped with doesn't move again (no chains), and can't later take
// back the gift that was swapped away from them. Someone with no swap to make is passed over.
//
// Modelled from where the forward pass ends: every gift open, one each, any steals left (0 to 2).
// Abstracted: which gift is which (four gifts, one per player), the forward pass itself
// (test/gameLogic.property.test.ts), and the moment's timing (bots and the turn clock wait it out,
// see test/boomerang.test.ts's demo game). Checked against the code on 2026-12-07.
//
// Each part names the code it models in an `@code <file>: <exact snippet>` line; test/specRefs.test.ts
// fails if a snippet is no longer in its file.
//
//   npx -y @informalsystems/quint@0.35.0 run spec/boomerang.qnt --invariant inv --max-samples 50000 --max-steps 12 --backend rust
module boomerang {
  // The forward pass's turn order: ann went first.
  pure val ORDER: List[str] = ["ann", "bob", "cat", "dan"]
  pure val PLAYERS: Set[str] = Set("ann", "bob", "cat", "dan")
  pure val GIFTS: Set[int] = Set(1, 2, 3, 4)
  pure val NONE: str = ""

  var status: str                      // "FINAL_STEAL" (the way back) or "ENDED"
  var owner: int -> str                // who holds each gift
  var stealsLeft: int -> int
  var index: int                       // whose turn it is in PASS (4: it's over)
  var active: str
  var swappedAway: str -> Set[int]
  var moved: List[str]                 // who made a move on the way back, in order
  // What the step before saw, for the invariants about a step.
  var prevOwner: int -> str
  var prevSteals: int -> int
  var prevAway: str -> Set[int]
  var taken: { who: str, gift: int }   // the last move: who took which gift (gift 0: they kept)

  // The way back: the forward order reversed, with the first player (ann) last.
  // @code worker/gameLogic.ts: private startReversePass(firstPlayerId: string | undefined): boolean {
  pure val PASS: List[str] = ["dan", "cat", "bob", "ann"]

  pure def giftIn(own: int -> str, p: str): int = GIFTS.filter(g => own.get(g) == p).fold(0, (a, g) => g)
  def giftOf(p: str): int = giftIn(owner, p)

  // isStealable on the way back: someone else's gift with steals left; yours isn't locked; it wasn't
  // swapped away from you.
  // @code worker/gameLogic.ts: isStealable(playerId: string, gift: Gift): boolean {
  pure def canTakeIn(own: int -> str, sl: int -> int, away: str -> Set[int], p: str, g: int): bool =
    own.get(g) != p and sl.get(g) > 0
    and sl.get(giftIn(own, p)) > 0
    and not(g.in(away.get(p)))
  def canTake(p: str, g: int): bool = canTakeIn(owner, stealsLeft, swappedAway, p, g)
  // The first one from `from` on the way back with a swap to make (4: nobody, it's over).
  pure def firstAble(own: int -> str, sl: int -> int, away: str -> Set[int], from: int): int =
    Set(0, 1, 2, 3).filter(i => i >= from and GIFTS.exists(g => canTakeIn(own, sl, away, PASS[i], g)))
      .fold(4, (a, i) => if (i < a) i else a)

  // nextReverseTurn: on to the next one, passing over anyone with no swap to make; after the last, it's over.
  // @code worker/gameLogic.ts: private nextReverseTurn() {
  action goOn(nextFrom: int, own: int -> str, sl: int -> int, away: str -> Set[int], who: str, got: int): bool = {
    // Computed on the state after the move (owner and steals as they now are).
    val nxt = firstAble(own, sl, away, nextFrom)
    all {
      owner' = own,
      stealsLeft' = sl,
      swappedAway' = away,
      index' = nxt,
      active' = if (nxt < 4) PASS[nxt] else NONE,
      status' = if (nxt < 4) "FINAL_STEAL" else "ENDED",
      moved' = moved.append(who),
      prevOwner' = owner,
      prevSteals' = stealsLeft,
      prevAway' = swappedAway,
      taken' = { who: who, gift: got },
    }
  }

  action init = {
    nondet sl = GIFTS.setOfMaps(Set(0, 1, 2)).oneOf()
    // Any one-each deal of the four gifts (the forward pass ended somewhere).
    nondet deal = Set(
      Map(1 -> "ann", 2 -> "bob", 3 -> "cat", 4 -> "dan"),
      Map(1 -> "bob", 2 -> "ann", 3 -> "dan", 4 -> "cat"),
      Map(1 -> "cat", 2 -> "dan", 3 -> "ann", 4 -> "bob"),
      Map(1 -> "dan", 2 -> "cat", 3 -> "bob", 4 -> "ann"),
    ).oneOf()
    val away0 = PLAYERS.mapBy(p => Set())
    val first = firstAble(deal, sl, away0, 0)
    all {
      owner' = deal,
      stealsLeft' = sl,
      swappedAway' = away0,
      index' = first,
      active' = if (first < 4) PASS[first] else NONE,
      status' = if (first < 4) "FINAL_STEAL" else "ENDED",
      moved' = [],
      prevOwner' = deal,
      prevSteals' = sl,
      prevAway' = away0,
      taken' = { who: NONE, gift: 0 },
    }
  }

  // Swap ⇄: the active player trades gifts with whoever holds `g`; play goes on to the next one.
  // @code worker/gameLogic.ts: if (this.reversePass) {
  // @code worker/gameLogic.ts: away[victimId] = [...(away[victimId] ?? []), gift.id];
  action swap = {
    nondet g = GIFTS.oneOf()
    val p = active
    val mine = giftOf(p)
    val victim = owner.get(g)
    all {
      status == "FINAL_STEAL",
      canTake(p, g),
      goOn(index + 1,
        owner.set(g, p).set(mine, victim),
        stealsLeft.set(g, stealsLeft.get(g) - 1),
        swappedAway.set(victim, swappedAway.get(victim).union(Set(g))),
        p, g),
    }
  }

  // Keep: a move too, and play goes on.
  // @code worker/gameLogic.ts: passFinalSteal(playerId: string) {
  action keep = all {
    status == "FINAL_STEAL",
    goOn(index + 1, owner, stealsLeft, swappedAway, active, 0),
  }

  action done = all {
    status == "ENDED",
    owner' = owner, stealsLeft' = stealsLeft, swappedAway' = swappedAway, index' = index,
    active' = active, status' = status, moved' = moved, prevOwner' = owner, prevSteals' = stealsLeft,
    prevAway' = swappedAway, taken' = { who: NONE, gift: 0 },
  }

  action step = any { swap, keep, done }

  // ---- invariants ----
  // Everyone holds exactly one gift, always.
  val oneEach: bool = PLAYERS.forall(p => GIFTS.filter(g => owner.get(g) == p).size() == 1)
  // A gift's steals never go below zero.
  val stealsOk: bool = GIFTS.forall(g => stealsLeft.get(g) >= 0)
  // Frozen stays frozen: a gift that was locked before the step is with the same player after it.
  val frozenStays: bool = GIFTS.forall(g => prevSteals.get(g) <= 0 implies owner.get(g) == prevOwner.get(g))
  // One move each on the way back, in the pass's order (no chains: nobody moves twice).
  val oneMoveEach: bool = moved.length() <= 4 and
    moved.indices().forall(i => moved.indices().forall(j => i < j implies moved[i] != moved[j]))
  // At most one gift changes hands twice over in a step (a swap is one-for-one).
  val oneForOne: bool = GIFTS.filter(g => owner.get(g) != prevOwner.get(g)).size().in(Set(0, 2))
  // No take-backs: nobody takes a gift that was swapped away from them on the way back.
  val noTakeBacks: bool = taken.gift == 0 or not(taken.gift.in(prevAway.get(taken.who)))
  // The way back always ends, within one move each; and player 1 (ann) is always the last who could move.
  val ends: bool = status == "ENDED" or (index < 4 and active == PASS[index])
  // Player 1 has the final word: once ann has moved, nobody moves after her.
  val finalWord: bool = moved.indices().forall(i => moved[i] == "ann" implies i == moved.length() - 1)

  val inv: bool = oneEach and stealsOk and frozenStays and oneMoveEach and oneForOne and noTakeBacks and ends and finalWord
}
