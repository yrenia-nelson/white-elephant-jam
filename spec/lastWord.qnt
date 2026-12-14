// The standard last word, starting from actual forward play (including Force Start). The forward
// pass has fixed order and no deferrals, so the first mover is ORDER[0] whenever anyone moved.
// The reverse pass replaces this turn in Boomerang games (spec/boomerang.qnt).
//
// Keep the completed forward state as the before-picture. Only the final move writes the result.
// scripts/spec-traces.mjs replays the forward actions from ownGift, not this extra move.
//
//   npx -y @informalsystems/quint@0.35.0 run spec/lastWord.qnt --invariant inv --max-samples 50000 --max-steps 19 --backend rust
module lastWord {
  import ownGift as f from "./ownGift"

  // @code worker/gameLogic.ts: this.firstMoverId ??= playerId;
  // @code worker/gameLogic.ts: const firstPlayerId = this.firstMoverId ?? this.turnOrder[0];
  pure val FIRST: str = f::ORDER[0]
  type Result = { kind: str, taken: int, owner: int -> str, stealsLeft: int -> int }
  var result: Result

  // @code worker/gameState.ts: case "FORCE_START":
  // @code worker/gameLogic.ts: this.advanceTurn();
  action init = {
    nondet n = Set(0, 1, 2, 3).oneOf()
    all {
      f::start(1.to(n)),
      result' = { kind: "", taken: 0, owner: Map(), stealsLeft: Map() },
    }
  }

  // No gift for the first mover means no last word. With one, they may always keep, even if
  // no swap is possible (unlike nextReverseTurn, which skips a player with no swap).
  // @code worker/gameLogic.ts: advanceTurn() {
  // @code worker/gameLogic.ts: } else if (this.status === "PLAYING" && firstPlayerId && this.gifts.some(g => g.ownerId === firstPlayerId)) {
  val phase: str = if (f::status == "PLAYING") "PLAYING"
    else if (f::holds(FIRST) and result.kind == "") "FINAL_STEAL"
    else "ENDED"

  // canSteal includes the target's lock and the host's own-gift setting. The outgoing gift
  // cannot go back to its giver, and a locked outgoing gift cannot be handed over at all.
  // @code worker/gameLogic.ts: isStealable(playerId: string, gift: Gift): boolean {
  // @code worker/gameLogic.ts: if (mine.submittedById && mine.submittedById === gift.ownerId) return false;
  // @code worker/gameLogic.ts: if (mine.stealsLeft <= 0) return false;
  val mine: int = f::GIFTS.filter(g => f::owner.get(g) == FIRST).fold(0, (a, g) => g)
  val targets: Set[int] = f::GIFTS.filter(g => f::canSteal(FIRST, g)
    and mine != 0 and f::stealsLeft.get(mine) > 0 and f::brought.get(mine) != f::owner.get(g))

  // @code worker/gameLogic.ts: passFinalSteal(playerId: string, chosen = true) {
  // @code worker/gameLogic.ts: if (this.status === "FINAL_STEAL") options.push({ id: "keep", kind: "keep" });
  action keep = all {
    phase == "FINAL_STEAL", f::done,
    result' = { kind: "keep", taken: 0, owner: f::owner, stealsLeft: f::stealsLeft },
  }

  // @code worker/gameLogic.ts: stealGift(thiefId: string, giftId: string, source: StealSource = "player") {
  // @code worker/gameLogic.ts: gift.stealsLeft--;
  // @code worker/gameLogic.ts: thiefGift.ownerId = victimId;
  action swap = {
    nondet g = targets.oneOf()
    all {
      phase == "FINAL_STEAL", f::done,
      result' = { kind: "swap", taken: g,
        owner: f::owner.set(g, FIRST).set(mine, f::owner.get(g)),
        stealsLeft: f::stealsLeft.set(g, f::stealsLeft.get(g) - 1) },
    }
  }

  // @code worker/gameLogic.ts: this.status = "ENDED";
  // @code worker/gameLogic.ts: this.setActive(null);
  action step = any {
    all { phase == "PLAYING", f::step, result' = result },
    keep, swap,
    all { phase == "ENDED", f::done, result' = result },
  }

  // Both choices end immediately. In a short game no other holder inherits the last word.
  val endedCorrectly: bool = (phase == "ENDED" implies ((result.kind != "") == f::holds(FIRST)))
    and (result.kind != "" implies phase == "ENDED")
  val kept: bool = result.kind != "keep" or (result.owner == f::owner and result.stealsLeft == f::stealsLeft)

  // Exactly the two partners trade. Only the taken gift pays, even if this uses its last steal.
  // Neither player receives their own under the strict rule. The passive partner never does.
  // A locked gift never leaves the first mover.
  val exchanged: bool = result.kind != "swap" or {
    val g = result.taken
    val partner = f::owner.get(g)
    partner != FIRST and result.owner.get(g) == FIRST and result.owner.get(mine) == partner
      and f::stealsLeft.get(mine) > 0 and f::brought.get(mine) != partner and (f::never implies f::brought.get(g) != FIRST)
      and f::GIFTS.filter(h => result.owner.get(h) != f::owner.get(h)) == Set(g, mine)
      and f::GIFTS.forall(h => result.stealsLeft.get(h) >= 0
        and result.stealsLeft.get(h) == f::stealsLeft.get(h) - (if (g == h) 1 else 0))
  }
  val inv: bool = f::inv and endedCorrectly and kept and exchanged

  val wEmpty: bool = phase == "ENDED" and f::GIFTS.size() == 0
  val wNoLastWord: bool = phase == "ENDED" and f::GIFTS.size() > 0 and result.kind == ""
  val wKeepOnly: bool = result.kind == "keep" and targets.size() == 0
  val wSwapLocks: bool = result.kind == "swap" and result.stealsLeft.get(result.taken) == 0
  val wLockedKeeps: bool = phase == "ENDED" and result.kind == "keep" and f::stealsLeft.get(mine) == 0
}
