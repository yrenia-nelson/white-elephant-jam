// Watching someone tear a gift's paper off live (src/components/unwrap3d/rip.ts, liveCloth.ts,
// src/components/Unwrap3DReveal.tsx): the opener's screen shares how far it's torn ('tear', a few
// times a second) and when it's off ('done'); a watcher's screen follows the bit of paper they hold,
// and pulls the rest off itself (finishing it) when it's time. It once waited for their 'done', so it
// sat fully wrapped while theirs came off, then started; and a slow device took many seconds to
// finish it (a few steps of the cloth a frame, however long the frame).
//
// Abstracted: where the paper's held; the bow and lid; the opener's own device (fast). Time goes by
// in ticks of 200 ms, one frame of a slow device (or twelve of a fast one). Messages arrive in order
// (one socket, through the server), late, or not at all.
//
// Each part names the code it models in an `@code <file>: <exact snippet>` line. test/specRefs.test.ts
// fails if a snippet is no longer in its file: then find where that code went, check the spec still
// matches it, and update the line.
//
//   npx -y @informalsystems/quint@0.35.0 run spec/ripFollow.qnt --invariant inv --max-samples 50000 --max-steps 60 --backend rust
module ripFollow {
  // Torn: tenths of the paper. RIP.liveEnough = 0.6.
  pure val ENOUGH: int = 6
  pure val DONE_MSG: int = 11
  // In ticks: RIP.idleMs (8 s); RIP_FOLLOW.graceMs (1 s).
  pure val IDLE: int = 40
  pure val GRACE: int = 5
  // In µs: a cloth step (LIVE.stepMs, 1000 / 120), and the finish (liveFinishMs: a few hands' pulls, then the fade).
  pure val STEP_US: int = 8333
  pure val FINISH_US: int = 1600000
  pure val TICK_US: int = 200000
  // Finishing takes at most this many ticks, on any device.
  pure val FINISH_TICKS_MAX: int = 10

  var t: int
  // The opener's screen.
  var oPr: int
  var oIdle: int
  var oFin: int             // finishing: the cloth's time since (µs); -1: not yet
  var oDone: bool
  var queue: List[int]      // on its way: torn (tenths) of a 'tear', or DONE_MSG
  // A watcher's screen.
  var wSlow: bool           // a slow device: one frame a tick
  var wSaid: bool           // heard anything at all
  var wPr: int              // f.pr: as of what it last heard
  var wHeardDone: bool
  var wLastHeard: int
  var wAuto: bool           // finishing it
  var wAutoAt: int
  var wFin: int
  var wDone: bool
  var wEnoughAt: int        // when it first heard they were past liveEnough (or done); -1: not yet
  var lastAction: str

  action init = all {
    t' = 0, oPr' = 0, oIdle' = 0, oFin' = -1, oDone' = false, queue' = [],
    nondet slow = Set(true, false).oneOf()
    wSlow' = slow,
    wSaid' = false, wPr' = 0, wHeardDone' = false, wLastHeard' = 0, wAuto' = false, wAutoAt' = -1, wFin' = 0,
    wDone' = false, wEnoughAt' = -1, lastAction' = "init",
  }

  // How far the watcher's cloth gets in a tick, finishing it.
  // @code src/components/unwrap3d/liveCloth.ts: const steps = Math.max(1, Math.min(s.finishAt !== null ? LIVE.finishSteps : LIVE.maxSteps, Math.round(dtMs / LIVE.stepMs)));
  // @code src/components/unwrap3d/scene.ts: const dtMs = live.lastStep ? Math.min(live.finish ? 250 : 50, now - live.lastStep) : 1000 / 60;
  pure def advance(slow: bool): int =
    if (not(slow)) TICK_US        // twelve frames, each a step or two: all of it
    else {
      val dtUs = if (TICK_US < 250000) TICK_US else 250000
      val want = (dtUs + STEP_US / 2) / STEP_US
      val steps = if (want < 30) want else 30
      steps * STEP_US
    }

  // When the watcher finishes it, each frame (ripFollowSync, then ripLiveStep's idle check).
  // @code src/components/unwrap3d/rip.ts: const theirsGoing = s.live && f.said && f.pr >= RIP.liveEnough;
  // @code src/components/unwrap3d/rip.ts: if (!s.auto && (f.done || theirsGoing || (!f.said && now - s.heldAt > RIP_FOLLOW.graceMs))) s.auto = true;
  // @code src/components/unwrap3d/rip.ts: if (!s.auto && (now - s.lastTear > RIP.idleMs || now - s.heldAt > RIP.maxHoldMs || (!following && s.progress >= RIP.liveEnough))) s.auto = true;
  def watcherFinishes: bool =
    wHeardDone or (wSaid and wPr >= ENOUGH) or (not(wSaid) and t > GRACE) or (wSaid and t - wLastHeard > IDLE)

  // The opener pulls some more off: past liveEnough, the rest is pulled off for them.
  action openerPulls = all {
    oFin < 0, oPr < 10,
    nondet more = Set(1, 2).oneOf()
    val pr = if (oPr + more > 10) 10 else oPr + more
    all {
      oPr' = pr, oIdle' = 0,
      oFin' = if (pr >= ENOUGH) 0 else -1,
      queue' = queue.append(pr),
    },
    t' = t, oDone' = oDone,
    wSlow' = wSlow, wSaid' = wSaid, wPr' = wPr, wHeardDone' = wHeardDone, wLastHeard' = wLastHeard, wAuto' = wAuto,
    wAutoAt' = wAutoAt, wFin' = wFin, wDone' = wDone, wEnoughAt' = wEnoughAt, lastAction' = "openerPulls",
  }

  // A tick: both screens' frames.
  // @code src/components/Unwrap3DReveal.tsx: if (st.doneAt !== null) { sentDone = out({ s: 'done', pr: 1 }); return; }
  action tick = {
    // The opener: left alone too long, it's finished for them; finishing, it shares how far, then 'done'.
    val oFin1 = if (oFin >= 0 and not(oDone)) oFin + TICK_US else if (oFin < 0 and oIdle + 1 >= IDLE) 0 else oFin
    val oDone1 = oDone or oFin1 >= FINISH_US
    val oPr1 = if (oDone1) 10 else if (oFin1 >= 0 and oPr < 10) oPr + 1 else oPr
    val msg = if (oDone1) DONE_MSG else oPr1
    // The watcher.
    val auto = wAuto or watcherFinishes
    val fin = if (auto and not(wDone)) wFin + advance(wSlow) else wFin
    all {
      t < 120,
      t' = t + 1,
      oFin' = oFin1, oDone' = oDone1, oPr' = oPr1, oIdle' = oIdle + 1,
      queue' = if (oDone and queue.length() > 0) queue else queue.append(msg),
      wAuto' = auto, wAutoAt' = if (auto and not(wAuto)) t else wAutoAt,
      wFin' = fin, wDone' = (wDone or fin >= FINISH_US),
      wSlow' = wSlow, wSaid' = wSaid, wPr' = wPr, wHeardDone' = wHeardDone, wLastHeard' = wLastHeard,
      wEnoughAt' = wEnoughAt, lastAction' = "tick",
    }
  }

  // The next message arrives (ripHeard: f.pr is as they have it now), or is lost.
  // @code src/components/unwrap3d/rip.ts: export function ripHeard(f: RipFollow, r: RipShare, now: number) {
  action deliver = all {
    queue.length() > 0,
    val m = queue.head()
    all {
      queue' = queue.tail(),
      wSaid' = true, wLastHeard' = t,
      wPr' = if (m == DONE_MSG) 10 else m,
      wHeardDone' = (wHeardDone or m == DONE_MSG),
      wEnoughAt' = if (wEnoughAt < 0 and m >= ENOUGH) t else wEnoughAt,
    },
    t' = t, oPr' = oPr, oIdle' = oIdle, oFin' = oFin, oDone' = oDone,
    wSlow' = wSlow, wAuto' = wAuto, wAutoAt' = wAutoAt, wFin' = wFin, wDone' = wDone, lastAction' = "deliver",
  }
  action lose = all {
    queue.length() > 0,
    queue' = queue.tail(),
    t' = t, oPr' = oPr, oIdle' = oIdle, oFin' = oFin, oDone' = oDone,
    wSlow' = wSlow, wSaid' = wSaid, wPr' = wPr, wHeardDone' = wHeardDone, wLastHeard' = wLastHeard, wAuto' = wAuto,
    wAutoAt' = wAutoAt, wFin' = wFin, wDone' = wDone, wEnoughAt' = wEnoughAt, lastAction' = "lose",
  }

  action step = any { openerPulls, tick, tick, deliver, deliver, lose }

  // ---- what must always hold ----
  // Once it's heard theirs is past the point where it's finished for them, the watcher's finishing it
  // too by its next frame (it once sat fully wrapped till their 'done').
  val goesWithThem = (wEnoughAt >= 0 and t > wEnoughAt) implies wAuto
  // Finishing it takes about as long on any device (a slow one once took many seconds).
  val finishKeepsTime = (wAuto and t - wAutoAt > FINISH_TICKS_MAX) implies wDone

  val inv = goesWithThem and finishKeepsTime
}
