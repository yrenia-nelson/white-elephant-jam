// Boomerang mode's reverse pass (worker/gameLogic.ts): once every gift is open and everyone has had
// their turn, play comes back the other way. Everyone holding a gift gets one move, Swap ⇄ (a
// one-for-one trade with anyone) or Keep, in reverse turn order, ending on the first player. A swap
// uses one of the taken gift's steals; a locked gift (no steals left) can't be taken, and its holder
// can only keep it. Whoever was swapped with doesn't move again (no chains), and can't later take
// back the gift that was swapped away from them. Someone with no swap to make is passed over.
//
// The own-gift rule: a swap never hands anyone the gift they brought, and with the host's "never your
// own" (noOwnGift) nobody swaps for theirs either. Who brought what is any arrangement of the four
// gifts (whoever holds what), and either setting. (The forward pass's side of it: spec/ownGift.qnt.)
// @code worker/gameLogic.ts: if (mine.submittedById && mine.submittedById === gift.ownerId) return false;
//
// Modelled from where the forward pass ends: every gift open, one each, any steals left (0 to 4: with
// four moves on the way back, 4 or more is as good as unlimited, so this covers every steals-per-gift
// setting). One deal is enough: gifts differ only in their steals, and every mix of those is tried.
// @code shared/protocol.ts: export const STEALS_PER_GIFT_OPTIONS = [1, 2, 3, 4, 5] as const;
// Abstracted: which gift is which (four gifts, one per player), the forward pass itself
// (test/gameLogic.property.test.ts), and the moment's timing (bots and the turn clock wait it out,
// see test/boomerang.test.ts's demo game). Timeouts, auto-play, Force Next and the host's Pick all
// keep (playForActivePlayer -> passFinalSteal), and a vote picks a keep or a swap, so they're the
// same two moves. Players can't leave or be removed once the game starts (leaveLobby, removePlayer).
// @code worker/gameLogic.ts: this.passFinalSteal(targetId, false);
// @code worker/gameLogic.ts: if (this.status === "FINAL_STEAL") this.playForActivePlayer();
// @code worker/gameState.ts: this.game.playForActivePlayer();
// @code worker/gameLogic.ts: if (this.status !== "LOBBY" || playerId === this.adminId) return;
// @code worker/gameLogic.ts: if (this.status !== "LOBBY") throw new Error("Cannot remove players once the game has started. Mark them away instead.");
// Checked against the code on 2026-12-08.
//
// The witnesses show the invariants aren't vacuous (each should be seen in some traces):
//   ... --witnesses wEndedFour wEndedEarly wNobody wAnnSwapLast wBlockedByAway wLockedByMove wHandBackBlocked wSwapOwnBack
//
// Replayed against the code: npm run spec writes runs of this spec (scripts/spec-traces.mjs), and
// test/specReplay.test.ts plays each through GameLogic, checking the state after every step and what
// every player may do before it. A change here or there that makes them differ fails it.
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
  // Every swap so far, who took which gift from whom: kept apart from swappedAway, so the no-take-backs
  // check doesn't lean on the bookkeeping it checks.
  var swaps: List[{ who: str, from: str, gift: int }]
  var brought: int -> str              // who brought each gift
  var never: bool                      // the host's "never your own"
  // Before the move, what each player was allowed to swap for (whoever's turn it was): what
  // test/specReplay.test.ts checks the code allows, in every state a run passes through, both ways.
  var ableBefore: str -> Set[int]

  // The way back: the forward order reversed, with the first player (ann) last.
  // @code worker/gameLogic.ts: private startReversePass(firstPlayerId: string | undefined): boolean {
  pure val PASS: List[str] = ["dan", "cat", "bob", "ann"]

  pure def giftIn(own: int -> str, p: str): int = GIFTS.filter(g => own.get(g) == p).fold(0, (a, g) => g)
  def giftOf(p: str): int = giftIn(owner, p)

  // isStealable on the way back: someone else's gift with steals left; yours isn't locked; it wasn't
  // swapped away from you; the swap wouldn't hand its holder the gift they brought; and with "never
  // your own", it isn't the one you brought.
  // @code worker/gameLogic.ts: isStealable(playerId: string, gift: Gift): boolean {
  // @code worker/gameLogic.ts: if (this.noOwnGift && gift.submittedById === playerId) return false;
  pure def canTakeIn(own: int -> str, sl: int -> int, away: str -> Set[int], br: int -> str, nv: bool, p: str, g: int): bool =
    own.get(g) != p and sl.get(g) > 0
    and sl.get(giftIn(own, p)) > 0
    and not(g.in(away.get(p)))
    and br.get(giftIn(own, p)) != own.get(g)
    and not(nv and br.get(g) == p)
  def canTake(p: str, g: int): bool = canTakeIn(owner, stealsLeft, swappedAway, brought, never, p, g)
  def ables: str -> Set[int] = PLAYERS.mapBy(p => GIFTS.filter(g => canTake(p, g)))
  // The first one from `from` on the way back with a swap to make (4: nobody, it's over).
  pure def firstAble(own: int -> str, sl: int -> int, away: str -> Set[int], br: int -> str, nv: bool, from: int): int =
    Set(0, 1, 2, 3).filter(i => i >= from and GIFTS.exists(g => canTakeIn(own, sl, away, br, nv, PASS[i], g)))
      .fold(4, (a, i) => if (i < a) i else a)

  // nextReverseTurn: on to the next one, passing over anyone with no swap to make; after the last, it's over.
  // @code worker/gameLogic.ts: private nextReverseTurn() {
  action goOn(nextFrom: int, own: int -> str, sl: int -> int, away: str -> Set[int], who: str, got: int): bool = {
    val from = if (got == 0) NONE else owner.get(got)
    // Computed on the state after the move (owner and steals as they now are).
    val nxt = firstAble(own, sl, away, brought, never, nextFrom)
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
      swaps' = if (got == 0) swaps else swaps.append({ who: who, from: from, gift: got }),
      brought' = brought, never' = never,
      ableBefore' = ables,
    }
  }

  action init = {
    nondet sl = GIFTS.setOfMaps(Set(0, 1, 2, 3, 4)).oneOf()
    val deal = Map(1 -> "ann", 2 -> "bob", 3 -> "cat", 4 -> "dan")
    // Who brought which: any arrangement (one each).
    nondet br = GIFTS.setOfMaps(PLAYERS).filter(m => PLAYERS.forall(p => GIFTS.exists(g => m.get(g) == p))).oneOf()
    nondet nv = Set(false, true).oneOf()
    val away0 = PLAYERS.mapBy(p => Set())
    val first = firstAble(deal, sl, away0, br, nv, 0)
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
      swaps' = [],
      brought' = br, never' = nv,
      ableBefore' = PLAYERS.mapBy(p => Set()),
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
  // @code worker/gameLogic.ts: passFinalSteal(playerId: string, chosen = true) {
  action keep = all {
    status == "FINAL_STEAL",
    goOn(index + 1, owner, stealsLeft, swappedAway, active, 0),
  }

  action done = all {
    status == "ENDED",
    owner' = owner, stealsLeft' = stealsLeft, swappedAway' = swappedAway, index' = index,
    active' = active, status' = status, moved' = moved, prevOwner' = owner, prevSteals' = stealsLeft,
    prevAway' = swappedAway, taken' = { who: NONE, gift: 0 }, swaps' = swaps,
    brought' = brought, never' = never, ableBefore' = ables,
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

  // A swap costs the taken gift exactly one steal (and nothing else's); a keep costs nothing.
  // @code worker/gameLogic.ts: gift.stealsLeft--;
  val swapCost: bool = GIFTS.forall(g =>
    stealsLeft.get(g) == prevSteals.get(g) - (if (taken.gift == g) 1 else 0))
  // @code worker/gameLogic.ts: if (this.reversePass.swappedAway[playerId]?.includes(gift.id)) return false;
  // No take-backs, from the history itself: nobody ever takes a gift that an earlier swap took from them.
  val neverTakenBack: bool = swaps.indices().forall(i => swaps.indices().forall(j =>
    i < j implies not(swaps[j].who == swaps[i].from and swaps[j].gift == swaps[i].gift)))
  // @code worker/gameLogic.ts: for (pass.index++; pass.index < pass.order.length; pass.index++) {
  // Moves go the way back's order (each mover comes later in PASS than the one before).
  pure def seat(p: str): int = Set(0, 1, 2, 3).filter(i => PASS[i] == p).fold(0, (a, i) => i)
  val passOrder: bool = moved.indices().forall(i => moved.indices().forall(j => i < j implies seat(moved[i]) < seat(moved[j])))
  // @code worker/gameLogic.ts: if (!this.gifts.some(g => this.isStealable(id, g))) continue;
  // Whoever is up has a swap to make (anyone without one was passed over); once it's over, nobody's up.
  val upCanSwap: bool = if (status == "ENDED") active == NONE and index == 4
    else GIFTS.exists(g => canTake(active, g))
  // Locked stays locked: steals never come back (they're only ever set when the game starts).
  // @code worker/gameLogic.ts: for (const gift of this.gifts) gift.stealsLeft = this.stealsPerGift;
  val noRefund: bool = GIFTS.forall(g => stealsLeft.get(g) <= prevSteals.get(g))

  // No swap hands anyone the gift they brought: a gift only comes to its bringer by their own move.
  val noHandBack: bool = GIFTS.forall(g =>
    (owner.get(g) != prevOwner.get(g) and owner.get(g) == brought.get(g)) implies owner.get(g) == taken.who)
  // With "never your own", nobody comes to hold the gift they brought on the way back at all.
  val neverOwn: bool = not(never) or GIFTS.forall(g =>
    (owner.get(g) != prevOwner.get(g)) implies owner.get(g) != brought.get(g))

  val inv: bool = oneEach and stealsOk and frozenStays and oneMoveEach and oneForOne and noTakeBacks and ends and finalWord
    and swapCost and neverTakenBack and passOrder and upCanSwap and noRefund and noHandBack and neverOwn

  // ---- witnesses (each should be seen: the checks above aren't vacuous) ----
  // Everyone moved and it's over.
  val wEndedFour: bool = status == "ENDED" and moved.length() == 4
  // Some were passed over, and it still ended.
  val wEndedEarly: bool = status == "ENDED" and moved.length() > 0 and moved.length() < 4
  // Nobody had a swap to make: it ends without a move on the way back.
  val wNobody: bool = status == "ENDED" and moved.length() == 0
  // The last word's swap ended the game.
  val wAnnSwapLast: bool = status == "ENDED" and taken.who == "ann" and taken.gift != 0
  // The player up can't take back a gift that's otherwise up for grabs.
  val wBlockedByAway: bool = status == "FINAL_STEAL" and GIFTS.exists(g => g.in(swappedAway.get(active))
    and owner.get(g) != active and stealsLeft.get(g) > 0 and stealsLeft.get(giftOf(active)) > 0)
  // A swap used a gift's last steal (it's locked now).
  val wLockedByMove: bool = GIFTS.exists(g => prevSteals.get(g) == 1 and stealsLeft.get(g) == 0)
  // The player up can't swap for a gift only because it would hand its holder the gift they brought.
  val wHandBackBlocked: bool = status == "FINAL_STEAL" and GIFTS.exists(g => owner.get(g) != active
    and stealsLeft.get(g) > 0 and stealsLeft.get(giftOf(active)) > 0 and not(g.in(swappedAway.get(active)))
    and brought.get(giftOf(active)) == owner.get(g))
  // Without "never your own", someone swapped to get back the gift they brought.
  val wSwapOwnBack: bool = not(never) and taken.gift != 0 and brought.get(taken.gift) == taken.who
}
