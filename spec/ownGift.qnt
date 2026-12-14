// The own-gift rule on the forward pass (worker/gameLogic.ts). With the host's "never your own"
// (noOwnGift) on, nobody opens or steals the gift they brought, unless opening it is the only move
// left (nothing else in the pile, nothing to steal), so the game can't get stuck. Without it, you may
// open or steal back your own. See spec/lastWord.qnt for the standard final turn and
// spec/boomerang.qnt for the reverse pass.
//
// Three players in fixed turn order, either setting, all five steal limits. Force Start can leave
// one or two gifts for three players. Only then can someone be robbed with the pile already empty.
// At most one gift per player, plus at most one anonymous gift ("out" in the replay).
// @code worker/gameLogic.ts: noOwnGift = false;
// @code shared/protocol.ts: export const STEALS_PER_GIFT_OPTIONS = [1, 2, 3, 4, 5] as const;
// Opening, stealing, the robbed player going next (and not stealing it straight back), and turns
// moving on are as in the code. Abstracted: which wrapped gift a vote or auto-play opens (any
// openable one: playForActivePlayer and applyMoveOption pick from unwrappable).
// @code worker/gameLogic.ts: const wrapped = this.unwrappable(targetId);
// @code worker/gameLogic.ts: else if (this.unwrappable(playerId).length > 0) options.push({ id: "unwrap", kind: "unwrap" });
// @code worker/gameState.ts: wrapped: final ? [] : this.game.unwrappable(activePlayerId),
//
// Replayed against the code: npm run spec writes runs of this spec (scripts/spec-traces.mjs), and
// test/specReplay.test.ts plays each through GameLogic, checking the state after every step and what
// every player may do before it. A change here or there that makes them differ fails it.
//
// Each part names the code it models in an `@code <file>: <exact snippet>` line; test/specRefs.test.ts
// fails if a snippet is no longer in its file.
//
//   npx -y @informalsystems/quint@0.35.0 run spec/ownGift.qnt --invariant inv --max-samples 50000 --max-steps 18 --backend rust
module ownGift {
  pure val ORDER: List[str] = ["ann", "bob", "cat"]
  pure val PLAYERS: Set[str] = Set("ann", "bob", "cat")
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
  var prevSteals: int -> int
  var forcedBefore: bool               // before the move: the mover's only move was opening their own
  // Before the move, what each player was allowed to open and to steal (whoever's turn it was): what
  // test/specReplay.test.ts checks the code allows, in every state a run passes through, both ways.
  var openBefore: str -> Set[int]
  var stealBefore: str -> Set[int]

  val GIFTS: Set[int] = brought.keys()
  def wrapped(g: int): bool = owner.get(g) == NONE
  def holds(p: str): bool = GIFTS.exists(g => owner.get(g) == p)

  // @code worker/gameLogic.ts: isStealable(playerId: string, gift: Gift): boolean {
  // @code worker/gameLogic.ts: if (this.noOwnGift && gift.submittedById === playerId) return false;
  def canStealIn(own: int -> str, sl: int -> int, ls: { gift: int, victim: str }, p: str, g: int): bool =
    own.get(g) != NONE and own.get(g) != p and sl.get(g) > 0
    and not(ls.gift == g and ls.victim == p)
    and not(never and brought.get(g) == p)
  def canSteal(p: str, g: int): bool = canStealIn(owner, stealsLeft, lastSteal, p, g)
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
  def nextUp(own: int -> str, sl: int -> int, ls: { gift: int, victim: str }, from: int): int =
    Set(0, 1, 2).filter(i => i >= from
      and not(GIFTS.exists(g => own.get(g) == ORDER[i]))
      and (GIFTS.exists(g => own.get(g) == NONE)
        or GIFTS.exists(g => canStealIn(own, sl, ls, ORDER[i], g))))
      .fold(3, (a, i) => if (i < a) i else a)

  action moveOn(own: int -> str, sl: int -> int, ls: { gift: int, victim: str }, who: str, kind: str, g: int): bool = {
    val nxt = nextUp(own, sl, ls, cur)
    all {
      owner' = own, stealsLeft' = sl, lastSteal' = ls,
      cur' = nxt,
      active' = if (nxt < 3) ORDER[nxt] else NONE,
      status' = if (nxt < 3) "PLAYING" else "DONE",
      moved' = { who: who, kind: kind, gift: g },
      prevOwner' = owner, prevSteals' = stealsLeft,
      forcedBefore' = onlyOwn(who),
      openBefore' = opens, stealBefore' = steals,
      never' = never, brought' = brought,
    }
  }

  // @code worker/gameState.ts: case "FORCE_START":
  // @code worker/gameLogic.ts: startGame(customOrder?: string[], requesterId?: string, force = false,
  // @code worker/gameLogic.ts: for (const gift of this.gifts) gift.stealsLeft = this.stealsPerGift;
  action start(pile: Set[int]): bool = {
    nondet nv = Set(false, true).oneOf()
    val givers = PLAYERS.union(Set(OUT))
    nondet br = pile.setOfMaps(givers).filter(m =>
      givers.forall(p => pile.filter(g => m.get(g) == p).size() <= 1)).oneOf()
    nondet limit = Set(1, 2, 3, 4, 5).oneOf()
    val empty = pile.size() == 0
    all {
      never' = nv, brought' = br,
      owner' = pile.mapBy(g => NONE),
      stealsLeft' = pile.mapBy(g => limit),
      cur' = if (empty) 3 else 0, active' = if (empty) NONE else ORDER[0],
      status' = if (empty) "DONE" else "PLAYING",
      lastSteal' = { gift: 0, victim: NONE },
      moved' = { who: NONE, kind: "", gift: 0 },
      prevOwner' = pile.mapBy(g => NONE), prevSteals' = pile.mapBy(g => limit),
      forcedBefore' = false,
      openBefore' = PLAYERS.mapBy(p => Set()), stealBefore' = PLAYERS.mapBy(p => Set()),
    }
  }

  // Replay reads the steal limit from gift 1. lastWord also runs start with no gifts.
  action init = {
    nondet n = Set(1, 2, 3).oneOf()
    start(1.to(n))
  }

  // @code worker/gameLogic.ts: unwrapGift(playerId: string, giftId: string, chosen = true) {
  // @code worker/gameLogic.ts: if (!this.canUnwrap(playerId, gift)) {
  action unwrap = {
    nondet g = GIFTS.filter(h => canOpen(active, h)).oneOf()
    all {
      status == "PLAYING",
      moveOn(owner.set(g, active), stealsLeft, { gift: 0, victim: NONE }, active, "unwrap", g),
    }
  }

  // A steal: the one robbed goes next, and can't take it straight back (unless that leaves them with
  // nothing to do; if they still have nothing, turns move on).
  // @code worker/gameLogic.ts: stealGift(thiefId: string, giftId: string, source: StealSource = "player") {
  // @code worker/gameLogic.ts: // Nothing else to do (no wrapped gifts, nothing else stealable): waive the steal-back block.
  action steal = {
    nondet g = GIFTS.filter(h => canSteal(active, h)).oneOf()
    val victim = owner.get(g)
    val own2 = owner.set(g, active)
    val sl2 = stealsLeft.set(g, stealsLeft.get(g) - 1)
    val blocked = { gift: g, victim: victim }
    // Does the victim have a move, with the block, then without it?
    val wrappedLeft = GIFTS.exists(h => own2.get(h) == NONE)
    def victimCanSteal(ls: { gift: int, victim: str }): bool = GIFTS.exists(h => canStealIn(own2, sl2, ls, victim, h))
    val ls2 = if (wrappedLeft or victimCanSteal(blocked)) blocked else { gift: 0, victim: NONE }
    val stuck = not(wrappedLeft or victimCanSteal(ls2))
    all {
      status == "PLAYING",
      if (stuck) moveOn(own2, sl2, ls2, active, "steal", g)
      else all {
        owner' = own2, stealsLeft' = sl2, lastSteal' = ls2,
        cur' = cur, active' = victim, status' = "PLAYING",
        moved' = { who: active, kind: "steal", gift: g },
        prevOwner' = owner, prevSteals' = stealsLeft,
        forcedBefore' = false,
        openBefore' = opens, stealBefore' = steals,
        never' = never, brought' = brought,
      },
    }
  }

  action done = all {
    status == "DONE",
    owner' = owner, stealsLeft' = stealsLeft, cur' = cur, active' = active, status' = status,
    lastSteal' = lastSteal, moved' = { who: NONE, kind: "", gift: 0 }, prevOwner' = owner, prevSteals' = stealsLeft,
    forcedBefore' = false, never' = never, brought' = brought,
    openBefore' = opens, stealBefore' = steals,
  }

  action step = any { unwrap, steal, done }

  // ---- invariants ----
  // Nobody ever holds two gifts.
  val atMostOne: bool = PLAYERS.forall(p => GIFTS.filter(g => owner.get(g) == p).size() <= 1)
  // Never stuck: whoever is up has a move to make (an openable gift, or one to steal).
  val upCanMove: bool = status == "DONE" or (active.in(PLAYERS) and not(holds(active))
    and GIFTS.exists(g => canOpen(active, g) or canSteal(active, g)))
  // Even with too few gifts, they all find distinct holders. A full table still gets one each.
  // @code worker/gameLogic.ts: advanceTurn() {
  val doneAllOpen: bool = status != "DONE" or (active == NONE and cur == ORDER.length()
    and GIFTS.forall(g => owner.get(g).in(PLAYERS)) and PLAYERS.filter(p => holds(p)).size() == GIFTS.size())
  // "Never your own": the only way to come to hold the gift you brought is opening it when that was
  // your only move.
  val neverOwn: bool = not(never) or GIFTS.forall(g =>
    (owner.get(g) == brought.get(g) and prevOwner.get(g) != owner.get(g))
      implies (moved.kind == "unwrap" and forcedBefore))
  // @code worker/gameLogic.ts: gift.stealsLeft--;
  val stealsOk: bool = GIFTS.forall(g => stealsLeft.get(g) >= 0
    and stealsLeft.get(g) == prevSteals.get(g) - (if (moved.kind == "steal" and moved.gift == g) 1 else 0)
    and (prevSteals.get(g) == 0 implies owner.get(g) == prevOwner.get(g)))

  // Check the victim's options independently of lastSteal. With another move they must play
  // next, blocked. With only the stolen gift left they may take it back, unless locked or their
  // own under the strict rule. With no move at all, the schedule resumes without a stale block.
  // @code worker/gameLogic.ts: this.setActive(victimId);
  // @code worker/gameLogic.ts: if (!this.hasLegalMove(victimId)) {
  val victimTurn: bool = moved.kind != "steal" or {
    val g = moved.gift
    val victim = prevOwner.get(g)
    val choices = GIFTS.filter(h => wrapped(h) or
      (stealsLeft.get(h) > 0 and not(never and brought.get(h) == victim)))
    if (choices.exclude(Set(g)).size() > 0)
      active == victim and lastSteal == { gift: g, victim: victim } and not(canSteal(victim, g))
    else if (g.in(choices))
      active == victim and lastSteal.gift == 0 and canSteal(victim, g)
    else active != victim and lastSteal.gift == 0
  }

  val inv: bool = atMostOne and upCanMove and doneAllOpen and neverOwn and stealsOk and victimTurn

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
  val wWaived: bool = moved.kind == "steal" and lastSteal.gift == 0 and active == prevOwner.get(moved.gift)
  val wStuck: bool = moved.kind == "steal" and lastSteal.gift == 0 and active != prevOwner.get(moved.gift)
  val wOwnBlocksReturn: bool = wStuck and never and stealsLeft.get(moved.gift) > 0
    and brought.get(moved.gift) == prevOwner.get(moved.gift)
}
