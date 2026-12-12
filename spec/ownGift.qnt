// The own-gift rule on the forward pass (worker/gameLogic.ts). With the host's "never your own"
// (noOwnGift) on, nobody opens or steals the gift they brought, unless opening it is the only move
// left (nothing else in the pile, nothing to steal), so the game can't get stuck. Without it, you may
// open or steal back your own. (Swaps, on the last word and boomerang mode's way back, are in
// spec/boomerang.qnt: there a swap never hands anyone the gift they brought, in either setting.)
//
// Modelled: three players in turn order, three gifts, any steals-per-gift setting (1 to 3: with at
// most a few steals per game here, 3 is as good as more), either setting, and every way the gifts
// were brought: one each, or one brought by someone not at the table (a host who only hosts, or a
// force-started game short of gifts), which is how "only your own is left" can happen at all.
// @code worker/gameLogic.ts: noOwnGift = false;
// @code shared/protocol.ts: export const STEALS_PER_GIFT_OPTIONS = [1, 2, 3, 4, 5] as const;
// Opening, stealing, the robbed player going next (and not stealing it straight back), and turns
// moving on are as in the code. Abstracted: which wrapped gift a vote or auto-play opens (any
// openable one: playForActivePlayer and applyMoveOption pick from unwrappable), and the last word
// and way back (spec/boomerang.qnt).
// @code worker/gameLogic.ts: const wrapped = this.unwrappable(targetId);
// @code worker/gameLogic.ts: else if (this.unwrappable(playerId).length > 0) options.push({ id: "unwrap", kind: "unwrap" });
// @code worker/gameState.ts: wrapped: final ? [] : this.game.unwrappable(activePlayerId),
// Checked against the code on 2026-12-08.
//
// Replayed against the code: npm run spec writes runs of this spec (scripts/spec-traces.mjs), and
// test/specReplay.test.ts plays each through GameLogic, checking the state after every step and what
// every player may do before it. A change here or there that makes them differ fails it.
//
// Each part names the code it models in an `@code <file>: <exact snippet>` line; test/specRefs.test.ts
// fails if a snippet is no longer in its file.
//
//   npx -y @informalsystems/quint@0.35.0 run spec/ownGift.qnt --invariant inv --witnesses wMustSteal wForcedOwn wOpenOwn wStealOwnBack wDone --max-samples 50000 --max-steps 12 --backend rust
module ownGift {
  pure val ORDER: List[str] = ["ann", "bob", "cat"]
  pure val PLAYERS: Set[str] = Set("ann", "bob", "cat")
  pure val GIFTS: Set[int] = Set(1, 2, 3)
  pure val NONE: str = ""
  // Brought by someone who isn't playing.
  pure val OUT: str = "out"

  var never: bool                      // the host's "never your own"
  var brought: int -> str              // who brought each gift
  var owner: int -> str                // who holds it (NONE: still wrapped in the pile)
  var stealsLeft: int -> int
  var cur: int                         // the turn order's place (3: everyone's had their turn)
  var active: str
  var status: str                      // "PLAYING", or "DONE" (on to the last word / the way back)
  var lastSteal: { gift: int, victim: str }   // gift 0: none
  // The last move, and what the step before saw, for the invariants about a step.
  var moved: { who: str, kind: str, gift: int }
  var prevOwner: int -> str
  var forcedBefore: bool               // before the move: the mover's only move was opening their own
  // Before the move, what each player was allowed to open and to steal (whoever's turn it was): what
  // test/specReplay.test.ts checks the code allows, in every state a run passes through, both ways.
  var openBefore: str -> Set[int]
  var stealBefore: str -> Set[int]

  def wrapped(g: int): bool = owner.get(g) == NONE
  def holds(p: str): bool = GIFTS.exists(g => owner.get(g) == p)

  // @code worker/gameLogic.ts: isStealable(playerId: string, gift: Gift): boolean {
  // @code worker/gameLogic.ts: if (this.noOwnGift && gift.submittedById === playerId) return false;
  def canSteal(p: str, g: int): bool =
    owner.get(g) != NONE and owner.get(g) != p and stealsLeft.get(g) > 0
    and not(lastSteal.gift == g and lastSteal.victim == p)
    and not(never and brought.get(g) == p)
  def anySteal(p: str): bool = GIFTS.exists(g => canSteal(p, g))
  // @code worker/gameLogic.ts: canUnwrap(playerId: string, gift: Gift): boolean {
  def canOpen(p: str, g: int): bool =
    wrapped(g) and (not(never) or brought.get(g) != p
      or (not(GIFTS.exists(h => wrapped(h) and brought.get(h) != p)) and not(anySteal(p))))
  // @code worker/gameLogic.ts: hasLegalMove(playerId: string): boolean {
  def opens: str -> Set[int] = PLAYERS.mapBy(p => GIFTS.filter(g => canOpen(p, g)))
  def steals: str -> Set[int] = PLAYERS.mapBy(p => GIFTS.filter(g => canSteal(p, g)))
  def hasMove(p: str): bool = GIFTS.exists(g => wrapped(g)) or anySteal(p)
  // Opening your own is your only move: nothing else in the pile, nothing to steal.
  def onlyOwn(p: str): bool = never and GIFTS.forall(g => wrapped(g) implies brought.get(g) == p)
    and GIFTS.exists(g => wrapped(g)) and not(anySteal(p))

  // advanceTurn: the next in order (from the turn order's place) with no gift and a move to make.
  // Computed on the state after the move.
  // @code worker/gameLogic.ts: if (!hasGift && this.hasLegalMove(scheduledPlayerId)) {
  pure def nextUp(own: int -> str, sl: int -> int, ls: { gift: int, victim: str }, nv: bool, br: int -> str, from: int): int =
    Set(0, 1, 2).filter(i => i >= from
      and not(GIFTS.exists(g => own.get(g) == ORDER[i]))
      and (GIFTS.exists(g => own.get(g) == NONE)
        or GIFTS.exists(g => own.get(g) != NONE and own.get(g) != ORDER[i] and sl.get(g) > 0
          and not(ls.gift == g and ls.victim == ORDER[i]) and not(nv and br.get(g) == ORDER[i]))))
      .fold(3, (a, i) => if (i < a) i else a)

  action moveOn(own: int -> str, sl: int -> int, ls: { gift: int, victim: str }, who: str, kind: str, g: int): bool = {
    val nxt = nextUp(own, sl, ls, never, brought, cur)
    all {
      owner' = own, stealsLeft' = sl, lastSteal' = ls,
      cur' = nxt,
      active' = if (nxt < 3) ORDER[nxt] else NONE,
      status' = if (nxt < 3) "PLAYING" else "DONE",
      moved' = { who: who, kind: kind, gift: g },
      prevOwner' = owner,
      forcedBefore' = onlyOwn(who),
      openBefore' = opens, stealBefore' = steals,
      never' = never, brought' = brought,
    }
  }

  action init = {
    nondet nv = Set(false, true).oneOf()
    // One gift each, in any arrangement, or one of them brought by someone not at the table.
    nondet br = GIFTS.setOfMaps(PLAYERS.union(Set(OUT))).filter(m =>
      PLAYERS.forall(p => GIFTS.filter(g => m.get(g) == p).size() <= 1)
      and GIFTS.filter(g => m.get(g) == OUT).size() <= 1).oneOf()
    nondet steals = Set(1, 2, 3).oneOf()
    all {
      never' = nv, brought' = br,
      owner' = GIFTS.mapBy(g => NONE),
      stealsLeft' = GIFTS.mapBy(g => steals),
      cur' = 0, active' = "ann", status' = "PLAYING",
      lastSteal' = { gift: 0, victim: NONE },
      moved' = { who: NONE, kind: "", gift: 0 },
      prevOwner' = GIFTS.mapBy(g => NONE),
      forcedBefore' = false,
      openBefore' = PLAYERS.mapBy(p => Set()), stealBefore' = PLAYERS.mapBy(p => Set()),
    }
  }

  // @code worker/gameLogic.ts: unwrapGift(playerId: string, giftId: string, chosen = true) {
  // @code worker/gameLogic.ts: if (!this.canUnwrap(playerId, gift)) {
  action unwrap = {
    nondet g = GIFTS.oneOf()
    all {
      status == "PLAYING",
      canOpen(active, g),
      moveOn(owner.set(g, active), stealsLeft, { gift: 0, victim: NONE }, active, "unwrap", g),
    }
  }

  // A steal: the one robbed goes next, and can't take it straight back (unless that leaves them with
  // nothing to do; if they still have nothing, turns move on).
  // @code worker/gameLogic.ts: stealGift(thiefId: string, giftId: string, chosen = true) {
  // @code worker/gameLogic.ts: // Nothing else to do (no wrapped gifts, nothing else stealable): waive the steal-back block.
  action steal = {
    nondet g = GIFTS.oneOf()
    val victim = owner.get(g)
    val own2 = owner.set(g, active)
    val sl2 = stealsLeft.set(g, stealsLeft.get(g) - 1)
    val blocked = { gift: g, victim: victim }
    // Does the victim have a move, with the block, then without it?
    val wrappedLeft = GIFTS.exists(h => own2.get(h) == NONE)
    def victimCanSteal(ls: { gift: int, victim: str }): bool = GIFTS.exists(h => own2.get(h) != NONE and own2.get(h) != victim
      and sl2.get(h) > 0 and not(ls.gift == h and ls.victim == victim) and not(never and brought.get(h) == victim))
    val ls2 = if (wrappedLeft or victimCanSteal(blocked)) blocked else { gift: 0, victim: NONE }
    val stuck = not(wrappedLeft or victimCanSteal(ls2))
    all {
      status == "PLAYING",
      canSteal(active, g),
      if (stuck) moveOn(own2, sl2, ls2, active, "steal", g)
      else all {
        owner' = own2, stealsLeft' = sl2, lastSteal' = ls2,
        cur' = cur, active' = victim, status' = "PLAYING",
        moved' = { who: active, kind: "steal", gift: g },
        prevOwner' = owner,
        forcedBefore' = false,
        openBefore' = opens, stealBefore' = steals,
        never' = never, brought' = brought,
      },
    }
  }

  action done = all {
    status == "DONE",
    owner' = owner, stealsLeft' = stealsLeft, cur' = cur, active' = active, status' = status,
    lastSteal' = lastSteal, moved' = { who: NONE, kind: "", gift: 0 }, prevOwner' = owner,
    forcedBefore' = false, never' = never, brought' = brought,
    openBefore' = opens, stealBefore' = steals,
  }

  action step = any { unwrap, steal, done }

  // ---- invariants ----
  // Nobody ever holds two gifts.
  val atMostOne: bool = PLAYERS.forall(p => GIFTS.filter(g => owner.get(g) == p).size() <= 1)
  // Never stuck: whoever is up has a move to make (an openable gift, or one to steal).
  val upCanMove: bool = status == "DONE" or GIFTS.exists(g => canOpen(active, g) or canSteal(active, g))
  // When the forward pass is over, every gift is open and everyone holds one.
  val doneAllOpen: bool = status != "DONE" or (GIFTS.forall(g => not(wrapped(g))) and PLAYERS.forall(p => holds(p)))
  // "Never your own": the only way to come to hold the gift you brought is opening it when that was
  // your only move.
  val neverOwn: bool = not(never) or GIFTS.forall(g =>
    (owner.get(g) == brought.get(g) and prevOwner.get(g) != owner.get(g))
      implies (moved.kind == "unwrap" and forcedBefore))
  // Steals never go below zero.
  val stealsOk: bool = GIFTS.forall(g => stealsLeft.get(g) >= 0)

  val inv: bool = atMostOne and upCanMove and doneAllOpen and neverOwn and stealsOk

  // ---- witnesses (each should be seen: the checks above aren't vacuous) ----
  // With the rule on, the only gift left in the pile was the mover's own, so they stole.
  val wMustSteal: bool = never and moved.kind == "steal"
    and GIFTS.exists(g => prevOwner.get(g) == NONE) and GIFTS.forall(g => prevOwner.get(g) == NONE implies brought.get(g) == moved.who)
  // With the rule on, someone had to open their own (nothing else to do).
  val wForcedOwn: bool = never and moved.kind == "unwrap" and brought.get(moved.gift) == moved.who
  // Without it, someone opened their own.
  val wOpenOwn: bool = not(never) and moved.kind == "unwrap" and brought.get(moved.gift) == moved.who
  // Without it, someone stole their own back.
  val wStealOwnBack: bool = not(never) and moved.kind == "steal" and brought.get(moved.gift) == moved.who
  // The forward pass got to the end.
  val wDone: bool = status == "DONE"
}
