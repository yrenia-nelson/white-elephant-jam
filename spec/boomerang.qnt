// Boomerang mode's reverse pass (worker/gameLogic.ts): once every gift is open and everyone has had
// their turn, play comes back the other way. Everyone holding a gift gets one move, Steal or Keep, in
// reverse turn order, ending on the first player. A steal on the way back takes someone's gift and hands
// them the thief's own (everyone still holds one gift), and the robbed player moves next, out of turn:
// Steal (anything but the gift just taken from them) or Keep. So steals can chain; once someone keeps
// (or a robbed player has nothing they could steal), play picks up after the one whose turn it was.
// Answering a steal (a steal or a keep) is that player's move: their own turn later on is skipped,
// unless it's the last turn. That's player 1's last word, and a steal on it ends the game with no answer.
// @code worker/gameLogic.ts: if (pass.answered.includes(id) && pass.index < pass.order.length - 1) continue;
// @code worker/gameLogic.ts: if (!pass.answering && pass.index === pass.order.length - 1) {
// A steal uses one of the taken gift's steals; a locked gift (no steals left) can't be taken, and its
// holder can only keep it. Someone with no steal to make is passed over.
// @code worker/gameLogic.ts: this.lastSteal = { giftId: gift.id, victimId };
// @code worker/gameLogic.ts: if (this.gifts.some(g => this.isStealable(victimId, g))) {
//
// The own-gift rule: a steal never hands anyone the gift they brought, and with the host's "never your
// own" (noOwnGift) nobody steals theirs either. Who brought what is any arrangement of the four
// gifts (whoever holds what), and either setting. (The forward pass's side of it: spec/ownGift.qnt.)
// @code worker/gameLogic.ts: if (mine.submittedById && mine.submittedById === gift.ownerId) return false;
//
// Modelled from where the forward pass ends: every gift open, one each, any steals left (0 to 4).
// Steals are what end the chains, so every steals-per-gift setting is finite; 0 to 4 covers chains
// longer than a run here goes. One deal is enough: gifts differ only in their steals, and every mix of
// those is tried.
// @code shared/protocol.ts: export const STEALS_PER_GIFT_OPTIONS = [1, 2, 3, 4, 5] as const;
// Abstracted: which gift is which (four gifts, one per player), the forward pass itself
// (test/gameLogic.property.test.ts), and the moment's timing (bots and the turn clock wait it out,
// see test/boomerang.test.ts's demo game). Timeouts, auto-play, Force Next and the host's Pick all
// keep (playForActivePlayer -> passFinalSteal), and a vote picks a keep or a steal, so they're the
// same two moves. Players can't leave or be removed once the game starts (leaveLobby, removePlayer).
// @code worker/gameLogic.ts: this.passFinalSteal(targetId, false);
// @code worker/gameLogic.ts: if (this.status === "FINAL_STEAL") this.playForActivePlayer();
// @code worker/gameState.ts: this.game.playForActivePlayer();
// @code worker/gameLogic.ts: if (this.status !== "LOBBY" || playerId === this.adminId) return;
// @code worker/gameLogic.ts: if (this.status !== "LOBBY") throw new Error("Cannot remove players once the game has started. Mark them away instead.");
// Checked against the code on 2026-12-16.
//
// The witnesses show the invariants aren't vacuous (each should be seen in some traces):
//   ... --witnesses wEndedFour wEndedEarly wNobody wAnnStealLast wAnswered wChain wSkippedAnswered wAnnAnsweredThenLast wPassedOverRobbed wBlockedStraightBack wLockedByMove wHandBackBlocked wStealOwnBack
//
// Replayed against the code: npm run spec writes runs of this spec (scripts/spec-traces.mjs), and
// test/specReplay.test.ts plays each through GameLogic, checking the state after every step and what
// every player may do before it. A change here or there that makes them differ fails it.
//
// Each part names the code it models in an `@code <file>: <exact snippet>` line; test/specRefs.test.ts
// fails if a snippet is no longer in its file.
//
//   npx -y @informalsystems/quint@0.35.0 run spec/boomerang.qnt --invariant inv --max-samples 50000 --max-steps 20 --backend rust
module boomerang {
  // The forward pass's turn order: ann went first.
  pure val ORDER: List[str] = ["ann", "bob", "cat", "dan"]
  pure val PLAYERS: Set[str] = Set("ann", "bob", "cat", "dan")
  pure val GIFTS: Set[int] = Set(1, 2, 3, 4)
  pure val NONE: str = ""
  // The steal-back block (lastSteal): `victim` can't take `gift` straight back. Gift 0: none.
  pure val NOBLOCK: { gift: int, victim: str } = { gift: 0, victim: NONE }

  var status: str                      // "FINAL_STEAL" (the way back) or "ENDED"
  var owner: int -> str                // who holds each gift
  var stealsLeft: int -> int
  var index: int                       // whose scheduled turn it is in PASS (4: it's over)
  var active: str                      // who's up: PASS[index], or a robbed player answering a steal
  var answering: bool                  // whoever's up was just robbed (out of turn)
  var answered: Set[str]               // who has answered a steal (their own turn is used up)
  var block: { gift: int, victim: str }
  // Every move so far: who moved, who they took from and which gift (gift 0: they kept), and
  // whether it was their scheduled turn (not answering a steal).
  var log: List[{ who: str, from: str, gift: int, sched: bool }]
  // What the step before saw, for the invariants about a step.
  var prevOwner: int -> str
  var prevSteals: int -> int
  var prevBlock: { gift: int, victim: str }
  var taken: { who: str, gift: int }   // the last move: who took which gift (gift 0: they kept)
  var brought: int -> str              // who brought each gift
  var never: bool                      // the host's "never your own"
  // Before the move, what each player was allowed to steal (whoever's turn it was): what
  // test/specReplay.test.ts checks the code allows, in every state a run passes through, both ways.
  var ableBefore: str -> Set[int]

  // The way back: the forward order reversed, with the first player (ann) last.
  // @code worker/gameLogic.ts: private startReversePass(firstPlayerId: string | undefined): boolean {
  pure val PASS: List[str] = ["dan", "cat", "bob", "ann"]

  pure def giftIn(own: int -> str, p: str): int = GIFTS.filter(g => own.get(g) == p).fold(0, (a, g) => g)
  def giftOf(p: str): int = giftIn(owner, p)

  // isStealable on the way back: someone else's gift with steals left; yours isn't locked; it isn't the
  // gift just taken from you; the steal wouldn't hand its holder the gift they brought; and with "never
  // your own", it isn't the one you brought.
  // @code worker/gameLogic.ts: isStealable(playerId: string, gift: Gift): boolean {
  // @code worker/gameLogic.ts: if (this.lastSteal && this.lastSteal.giftId === gift.id && this.lastSteal.victimId === playerId) {
  // @code worker/gameLogic.ts: if (this.noOwnGift && gift.submittedById === playerId) return false;
  pure def canTakeIn(own: int -> str, sl: int -> int, blk: { gift: int, victim: str }, br: int -> str, nv: bool, p: str, g: int): bool =
    own.get(g) != p and sl.get(g) > 0
    and sl.get(giftIn(own, p)) > 0
    and not(blk.gift == g and blk.victim == p)
    and br.get(giftIn(own, p)) != own.get(g)
    and not(nv and br.get(g) == p)
  def canTake(p: str, g: int): bool = canTakeIn(owner, stealsLeft, block, brought, never, p, g)
  def ables: str -> Set[int] = PLAYERS.mapBy(p => GIFTS.filter(g => canTake(p, g)))
  // The first one from `from` on the way back with a steal to make, and who hasn't already answered a
  // steal (unless it's the last turn) (4: nobody, it's over).
  pure def firstAble(own: int -> str, sl: int -> int, blk: { gift: int, victim: str }, br: int -> str, nv: bool, ans: Set[str], from: int): int =
    Set(0, 1, 2, 3).filter(i => i >= from and not(i < 3 and PASS[i].in(ans))
      and GIFTS.exists(g => canTakeIn(own, sl, blk, br, nv, PASS[i], g)))
      .fold(4, (a, i) => if (i < a) i else a)

  // Who has answered a steal, after `who` moves.
  def ans(who: str): Set[str] = if (answering) answered.union(Set(who)) else answered

  // The parts every step sets the same way.
  action record(own: int -> str, sl: int -> int, blk: { gift: int, victim: str }, who: str, got: int): bool = {
    val from = if (got == 0) NONE else owner.get(got)
    all {
      owner' = own,
      stealsLeft' = sl,
      block' = blk,
      log' = log.append({ who: who, from: from, gift: got, sched: not(answering) }),
      answered' = ans(who),
      prevOwner' = owner,
      prevSteals' = stealsLeft,
      prevBlock' = block,
      taken' = { who: who, gift: got },
      brought' = brought, never' = never,
      ableBefore' = ables,
    }
  }

  // nextReverseTurn: on to the next scheduled one, passing over anyone with no steal to make; after the
  // last, it's over. (The steal-back block stays as it is: whoever was robbed still can't take it straight back.)
  // @code worker/gameLogic.ts: private nextReverseTurn() {
  // @code worker/gameLogic.ts: for (pass.index++; pass.index < pass.order.length; pass.index++) {
  // @code worker/gameLogic.ts: if (!this.gifts.some(g => this.isStealable(id, g))) continue;
  action goOn(own: int -> str, sl: int -> int, blk: { gift: int, victim: str }, who: str, got: int): bool = {
    // Computed on the state after the move (owner, steals and the block as they now are).
    val nxt = firstAble(own, sl, blk, brought, never, ans(who), index + 1)
    all {
      record(own, sl, blk, who, got),
      index' = nxt,
      active' = if (nxt < 4) PASS[nxt] else NONE,
      answering' = false,
      status' = if (nxt < 4) "FINAL_STEAL" else "ENDED",
    }
  }

  action init = {
    nondet sl = GIFTS.setOfMaps(Set(0, 1, 2, 3, 4)).oneOf()
    val deal = Map(1 -> "ann", 2 -> "bob", 3 -> "cat", 4 -> "dan")
    // Who brought which: any arrangement (one each).
    nondet br = GIFTS.setOfMaps(PLAYERS).filter(m => PLAYERS.forall(p => GIFTS.exists(g => m.get(g) == p))).oneOf()
    nondet nv = Set(false, true).oneOf()
    val first = firstAble(deal, sl, NOBLOCK, br, nv, Set(), 0)
    all {
      owner' = deal,
      stealsLeft' = sl,
      block' = NOBLOCK,
      index' = first,
      active' = if (first < 4) PASS[first] else NONE,
      answering' = false,
      answered' = Set(),
      status' = if (first < 4) "FINAL_STEAL" else "ENDED",
      log' = [],
      prevOwner' = deal,
      prevSteals' = sl,
      prevBlock' = NOBLOCK,
      taken' = { who: NONE, gift: 0 },
      brought' = br, never' = nv,
      ableBefore' = PLAYERS.mapBy(p => Set()),
    }
  }

  // Steal: the active player takes `g` and its holder gets theirs; the robbed player moves next (not
  // taking it straight back), unless there's nothing they could steal: then play goes on. On the last
  // turn (player 1's last word), it ends the game.
  // @code worker/gameLogic.ts: if (this.reversePass) {
  action steal = {
    nondet g = GIFTS.oneOf()
    val p = active
    val mine = giftOf(p)
    val victim = owner.get(g)
    val own = owner.set(g, p).set(mine, victim)
    val sl = stealsLeft.set(g, stealsLeft.get(g) - 1)
    val blk = { gift: g, victim: victim }
    all {
      status == "FINAL_STEAL",
      canTake(p, g),
      if (not(answering) and index == 3) all {
        record(own, sl, NOBLOCK, p, g),
        index' = 4,
        active' = NONE,
        answering' = false,
        status' = "ENDED",
      } else if (GIFTS.exists(h => canTakeIn(own, sl, blk, brought, never, victim, h))) all {
        record(own, sl, blk, p, g),
        index' = index,
        active' = victim,
        answering' = true,
        status' = "FINAL_STEAL",
      } else goOn(own, sl, blk, p, g),
    }
  }

  // Keep: a move too (the block goes), and play goes on after whoever's scheduled turn it was.
  // @code worker/gameLogic.ts: passFinalSteal(playerId: string, chosen = true) {
  action keep = all {
    status == "FINAL_STEAL",
    goOn(owner, stealsLeft, NOBLOCK, active, 0),
  }

  action done = all {
    status == "ENDED",
    owner' = owner, stealsLeft' = stealsLeft, block' = block, index' = index, active' = active,
    answering' = answering, answered' = answered, status' = status, log' = log, prevOwner' = owner, prevSteals' = stealsLeft,
    prevBlock' = block, taken' = { who: NONE, gift: 0 },
    brought' = brought, never' = never, ableBefore' = ables,
  }

  action step = any { steal, keep, done }

  // ---- invariants ----
  // Everyone holds exactly one gift, always.
  val oneEach: bool = PLAYERS.forall(p => GIFTS.filter(g => owner.get(g) == p).size() == 1)
  // A gift's steals never go below zero.
  val stealsOk: bool = GIFTS.forall(g => stealsLeft.get(g) >= 0)
  // Frozen stays frozen: a gift that was locked before the step is with the same player after it.
  val frozenStays: bool = GIFTS.forall(g => prevSteals.get(g) <= 0 implies owner.get(g) == prevOwner.get(g))
  // Two gifts change hands in a steal, none in a keep (the robbed player gets the thief's).
  val oneForOne: bool = GIFTS.filter(g => owner.get(g) != prevOwner.get(g)).size().in(Set(0, 2))
  // No steal-backs: nobody takes the gift that was just taken from them.
  val noStraightBack: bool = taken.gift == 0 or not(prevBlock.gift == taken.gift and prevBlock.victim == taken.who)
  // The same, from the history itself: a move straight after a steal by the one it robbed never takes that gift.
  // (A keep clears the block; a robbed player passed over keeps it till the next move, which may be theirs.)
  val neverStraightBack: bool = log.indices().forall(i => (i + 1 < log.length() and log[i].gift != 0
    and log[i + 1].who == log[i].from) implies log[i + 1].gift != log[i].gift)
  // Whoever's up is either the one whose scheduled turn it is, or the one the last steal robbed.
  val rightOneUp: bool = status == "ENDED" or (index < 4 and
    (if (answering) taken.gift != 0 and active == prevOwner.get(taken.gift) else active == PASS[index]))
  // A move out of turn always answers the steal straight before it, by the player it robbed.
  val answersOnly: bool = log.indices().forall(i => not(log[i].sched) implies
    (i > 0 and log[i - 1].gift != 0 and log[i].who == log[i - 1].from))
  // Scheduled moves go the way back's order (each one comes later in PASS than the one before: nobody twice).
  pure def seat(p: str): int = Set(0, 1, 2, 3).filter(i => PASS[i] == p).fold(0, (a, i) => i)
  val passOrder: bool = log.indices().forall(i => log.indices().forall(j =>
    (i < j and log[i].sched and log[j].sched) implies seat(log[i].who) < seat(log[j].who)))
  // Player 1 has the final word: once ann has had her turn, nobody moves after her (her steal gets no answer).
  val annLast: bool = log.indices().forall(i => (log[i].sched and log[i].who == "ann") implies i == log.length() - 1)
  // Answering a steal is your move: nobody who answered one has a turn of their own after it (but ann's last word).
  val answerUsesTurn: bool = log.indices().forall(i => log.indices().forall(j =>
    (i < j and not(log[i].sched) and log[j].sched and log[j].who == log[i].who) implies log[j].who == "ann"))
  // It always ends: at most one keep per scheduled turn, and every other move uses up a steal.
  val keepsBound: bool = log.select(m => m.gift == 0).length() <= 4

  // A steal costs the taken gift exactly one steal (and nothing else's); a keep costs nothing.
  // @code worker/gameLogic.ts: gift.stealsLeft--;
  val stealCost: bool = GIFTS.forall(g =>
    stealsLeft.get(g) == prevSteals.get(g) - (if (taken.gift == g) 1 else 0))
  // Whoever is up has a steal to make (anyone without one was passed over); once it's over, nobody's up.
  val upCanSteal: bool = if (status == "ENDED") active == NONE and index == 4
    else GIFTS.exists(g => canTake(active, g))
  // Locked stays locked: steals never come back (they're only ever set when the game starts).
  // @code worker/gameLogic.ts: for (const gift of this.gifts) gift.stealsLeft = this.stealsPerGift;
  val noRefund: bool = GIFTS.forall(g => stealsLeft.get(g) <= prevSteals.get(g))

  // No steal hands anyone the gift they brought: a gift only comes to its bringer by their own move.
  val noHandBack: bool = GIFTS.forall(g =>
    (owner.get(g) != prevOwner.get(g) and owner.get(g) == brought.get(g)) implies owner.get(g) == taken.who)
  // With "never your own", nobody comes to hold the gift they brought on the way back at all.
  val neverOwn: bool = not(never) or GIFTS.forall(g =>
    (owner.get(g) != prevOwner.get(g)) implies owner.get(g) != brought.get(g))

  val inv: bool = oneEach and stealsOk and frozenStays and oneForOne and noStraightBack and neverStraightBack
    and rightOneUp and answersOnly and passOrder and annLast and answerUsesTurn and keepsBound and stealCost and upCanSteal
    and noRefund and noHandBack and neverOwn

  // ---- witnesses (each should be seen: the checks above aren't vacuous) ----
  def schedMoves: int = log.select(m => m.sched).length()
  // Everyone had their turn and it's over.
  val wEndedFour: bool = status == "ENDED" and schedMoves == 4
  // Some were passed over, and it still ended.
  val wEndedEarly: bool = status == "ENDED" and schedMoves > 0 and schedMoves < 4
  // Nobody had a steal to make: it ends without a move on the way back.
  val wNobody: bool = status == "ENDED" and log.length() == 0
  // The last word's steal ended the game (whoever ann robbed had nothing they could steal).
  val wAnnStealLast: bool = status == "ENDED" and taken.who == "ann" and taken.gift != 0
  // A robbed player answered a steal.
  val wAnswered: bool = log.indices().exists(i => not(log[i].sched))
  // A chain: a robbed player's steal was answered in turn.
  val wChain: bool = log.indices().exists(i => i > 0 and not(log[i].sched) and not(log[i - 1].sched) and log[i - 1].gift != 0)
  // Someone who answered a steal was skipped when their own turn came (it was over, and they never had it).
  val wSkippedAnswered: bool = status == "ENDED" and PLAYERS.exists(p => p != "ann" and p.in(answered)
    and seat(p) > seat(log[0].who) and not(log.select(m => m.sched and m.who == p).length() > 0))
  // Ann answered a steal, and still had her last word.
  val wAnnAnsweredThenLast: bool = "ann".in(answered) and log.length() > 0 and log[log.length() - 1].who == "ann" and log[log.length() - 1].sched
  // A robbed player had nothing they could steal, so play went on.
  val wPassedOverRobbed: bool = taken.gift != 0 and not(answering) and status == "FINAL_STEAL"
  // The player up can't take back the gift just taken from them, though it's otherwise up for grabs.
  val wBlockedStraightBack: bool = status == "FINAL_STEAL" and block.victim == active and block.gift != 0
    and owner.get(block.gift) != active and stealsLeft.get(block.gift) > 0 and stealsLeft.get(giftOf(active)) > 0
    and brought.get(giftOf(active)) != owner.get(block.gift) and not(never and brought.get(block.gift) == active)
  // A steal used a gift's last steal (it's locked now).
  val wLockedByMove: bool = GIFTS.exists(g => prevSteals.get(g) == 1 and stealsLeft.get(g) == 0)
  // The player up can't steal a gift only because it would hand its holder the gift they brought.
  val wHandBackBlocked: bool = status == "FINAL_STEAL" and GIFTS.exists(g => owner.get(g) != active
    and stealsLeft.get(g) > 0 and stealsLeft.get(giftOf(active)) > 0 and not(block.gift == g and block.victim == active)
    and brought.get(giftOf(active)) == owner.get(g))
  // Without "never your own", someone stole back the gift they brought.
  val wStealOwnBack: bool = not(never) and taken.gift != 0 and brought.get(taken.gift) == taken.who
}
