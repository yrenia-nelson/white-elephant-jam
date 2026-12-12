// A steal's splash, played by hand: the thief's screen (the keeper) holds it at the snatch until the
// thief rips it free, and says so (presence messages); everyone else's screen (here, one follower)
// holds with it, going on when it hears the thief has it, or when the thief has gone quiet
// (src/components/stealTug.ts, src/components/StealReveal.tsx). And the game's one splash at a time
// (src/components/GameBoard.tsx): a new steal's splash takes over while the last one is still fading
// out (AnimatePresence keeps it mounted, its effects live, for its exit).
//
// Abstracted: how far it's pulled (only that the thief is pulling), the splash's stages after the
// snatch, the cutscene. Time goes by in ticks of 500 ms; each screen's frames are a tick action of
// its own (a background tab gets none). Presence messages may be lost (the server's rate limit, a
// dropped socket) and arrive in any order.
//
// Each part names the code it models in an `@code <file>: <exact snippet>` line. test/specRefs.test.ts
// fails if a snippet is no longer in its file: then find where that code went, check the spec still
// matches it, and update the line.
//
//   npx -y @informalsystems/quint@0.35.0 run spec/stealTug.qnt --invariant inv --max-samples 50000 --max-steps 40 --backend rust
module stealTug {
  // TUG's times, in 500 ms ticks.
  pure val IDLE: int = 10           // TUG.idleMs: left alone this long once held, snatched for the thief
  pure val MAX: int = 24            // TUG.maxMs: however it's going, snatched by now
  pure val SILENT: int = 5          // TUG.silentMs: following, the thief quiet this long since last heard
  pure val UNHEARD: int = 8         // TUG.unheardMs: following, not a word at all by this long
  pure val FOLLOW_MAX: int = 28     // TUG.maxMs + 2 s: following, however it's going

  // A screen's splash: "intro" (playing up to the hold), "hold" (held at the snatch), "on" (snatched,
  // playing out), "gone" (unmounted).
  type Keeper = { phase: str, heldT: int, idleT: int, saidYank: bool, cut: bool }
  type Follower = { phase: str, heldT: int, heard: bool, sinceHeard: int, heardYank: bool }

  var k: Keeper
  var f: Follower
  var net: Set[str]                 // presence messages on their way: "tug" (pulling), "yank" (snatched)

  // The game's splashes: which one is shown (0: none), which are fading out (mounted, effects live).
  var shown: int
  var fading: Set[int]
  var nextKey: int
  var wrongClose: bool              // a splash's end closed another (newer) splash

  var lastAction: str

  action init = all {
    k' = { phase: "intro", heldT: 0, idleT: 0, saidYank: false, cut: false },
    f' = { phase: "intro", heldT: 0, heard: false, sinceHeard: 0, heardYank: false },
    net' = Set(),
    shown' = 1, fading' = Set(), nextKey' = 2, wrongClose' = false,
    lastAction' = "init",
  }

  action keepSplashes = all { shown' = shown, fading' = fading, nextKey' = nextKey, wrongClose' = wrongClose }
  action keepTug = all { k' = k, f' = f, net' = net }

  // ---- the thief's screen ----

  // Gets to the hold (tugStep: `s.at` is set; StealReveal's frame sets `tugging`).
  // @code src/components/stealTug.ts: export function tugStep(s: TugState, revealMs: number, now: number, dt: number): boolean {
  action keeperArrives = all {
    k.phase == "intro",
    k' = { ...k, phase: "hold" },
    f' = f, net' = net, keepSplashes, lastAction' = "keeperArrives",
  }
  // The thief pulls (shared as a "tug", at most every 100 ms: one a tick).
  // @code src/components/stealTug.ts: export function tugPull(s: TugState, x: number, now: number) {
  action keeperPulls = all {
    k.phase == "hold",
    k' = { ...k, idleT: 0 },
    f' = f, net' = net.union(Set("tug")), keepSplashes, lastAction' = "keeperPulls",
  }
  // Ripped free (a full pull, a tap, "Just take it", the thief's Skip once it's held): the next frame
  // sees yankAt and sends "yank".
  // @code src/components/StealReveal.tsx: sayTakenRef.current = () => {
  action keeperYanks = all {
    k.phase == "hold",
    k' = { ...k, phase: "on", saidYank: true },
    f' = f, net' = net.union(Set("yank")), keepSplashes, lastAction' = "keeperYanks",
  }
  // A frame at the hold: left alone too long, or held too long, it's snatched for them.
  action keeperTick = all {
    k.phase == "hold",
    val heldT = k.heldT + 1
    val idleT = k.idleT + 1
    val snatched = idleT >= IDLE or heldT >= MAX
    all {
      k' = { ...k, heldT: heldT, idleT: idleT, phase: if (snatched) "on" else "hold", saidYank: (k.saidYank or snatched) },
      net' = if (snatched) net.union(Set("yank")) else net,
    },
    f' = f, keepSplashes, lastAction' = "keeperTick",
  }
  // The thief's screen goes without the thief having snatched it, and says it's snatched as it goes
  // (sayTaken; it once just went, and everyone else sat at the snatch till they gave up on the thief).
  action keeperLeavesSaying(name: str): bool = all {
    k' = { ...k, phase: "gone", saidYank: true },
    f' = f, net' = if (k.saidYank) net else net.union(Set("yank")), keepSplashes, lastAction' = name,
  }
  // Skip before the hold: not yet `tugging`, so it ends.
  // @code src/components/StealReveal.tsx: else { sayTakenRef.current(); stopSoundRef.current(); finish(); }
  action keeperSkipsEarly = all { k.phase == "intro", keeperLeavesSaying("keeperSkipsEarly") }
  // A frame that throws ends the splash.
  // @code src/components/StealReveal.tsx: try { step(); } catch (e) { console.error('steal splash frame', e); sayTakenRef.current(); finish(); }
  action keeperFrameThrows = all { k.phase == "hold", keeperLeavesSaying("keeperFrameThrows") }
  // Taken off the page some other way (the game ended, a newer steal took over): its cleanup says it
  // (once it's gone for good, not when development runs the effect again).
  // @code src/components/StealReveal.tsx: queueMicrotask(() => { if (sayTakenRef.current === say) say(); });
  action keeperUnmounted = all { k.phase.in(Set("intro", "hold")), keeperLeavesSaying("keeperUnmounted") }
  // Played out.
  action keeperEnds = all {
    k.phase == "on",
    k' = { ...k, phase: "gone" },
    f' = f, net' = net, keepSplashes, lastAction' = "keeperEnds",
  }
  // The thief's connection drops, or their tab closes: no word, whatever the code does.
  action keeperCut = all {
    k.phase != "gone",
    k' = { ...k, phase: "gone", cut: true },
    f' = f, net' = net, keepSplashes, lastAction' = "keeperCut",
  }

  // ---- the network ----

  // @code src/components/stealTug.ts: export function tugHeard(s: TugState, msg: { s: 'tug' | 'yank'; x?: number }, now: number) {
  action deliver(m: str): bool = all {
    m.in(net),
    net' = net.exclude(Set(m)),
    val yank = m == "yank"
    f' = if (f.phase == "gone") f else {
      ...f,
      heard: true, sinceHeard: 0,
      heardYank: (f.heardYank or yank),
      phase: if (yank and f.phase == "hold") "on" else f.phase,
    },
    k' = k, keepSplashes, lastAction' = "deliver",
  }
  action lose(m: str): bool = all {
    m.in(net),
    net' = net.exclude(Set(m)),
    k' = k, f' = f, keepSplashes, lastAction' = "lose",
  }

  // ---- everyone else's screen ----

  // Gets to the hold; heard the snatch already, it goes straight through.
  action followerArrives = all {
    f.phase == "intro",
    f' = { ...f, phase: if (f.heardYank) "on" else "hold" },
    k' = k, net' = net, keepSplashes, lastAction' = "followerArrives",
  }
  // A frame at the hold: gone quiet (or never heard), or held too long, it goes on.
  action followerTick = all {
    f.phase == "hold",
    val heldT = f.heldT + 1
    val sinceHeard = f.sinceHeard + 1
    val quiet = if (f.heard) sinceHeard >= SILENT else heldT >= UNHEARD
    f' = { ...f, heldT: heldT, sinceHeard: sinceHeard, phase: if (quiet or heldT >= FOLLOW_MAX) "on" else "hold" },
    k' = k, net' = net, keepSplashes, lastAction' = "followerTick",
  }
  action followerEnds = all {
    f.phase == "on",
    f' = { ...f, phase: "gone" },
    k' = k, net' = net, keepSplashes, lastAction' = "followerEnds",
  }

  // ---- the game's splashes (GameBoard) ----

  // A newer steal: its splash is shown; the last one fades out (still mounted, its timers live).
  action newSteal = all {
    nextKey <= 4,
    shown' = nextKey,
    fading' = if (shown == 0) fading else fading.union(Set(shown)),
    nextKey' = nextKey + 1,
    wrongClose' = wrongClose,
    keepTug, lastAction' = "newSteal",
  }
  // A splash ends (its timer, its frame loop, Skip): onDone is the game's closeSteal, made for that
  // splash's key, which closes it only if it's still the one shown (it once closed whichever was).
  // @code src/components/GameBoard.tsx: const closeSteal = useMemo(() => () => setStealShow(s => s?.key === stealKey ? null : s), [stealKey, setStealShow]);
  action splashDone(key: int): bool = all {
    key == shown or key.in(fading),
    key != 0,
    val after = if (shown == key) 0 else shown
    all {
      shown' = after,
      // Some other splash than the one shown closed it.
      wrongClose' = (wrongClose or (shown != 0 and shown != key and after == 0)),
    },
    fading' = fading, nextKey' = nextKey,
    keepTug, lastAction' = "splashDone",
  }
  // A faded-out splash is unmounted (its effects cleaned up).
  action fadedOut(key: int): bool = all {
    key.in(fading),
    fading' = fading.exclude(Set(key)),
    shown' = shown, nextKey' = nextKey, wrongClose' = wrongClose,
    keepTug, lastAction' = "fadedOut",
  }

  action step = {
    nondet m = Set("tug", "yank").oneOf()
    nondet key = 1.to(4).oneOf()
    any {
      keeperArrives, keeperPulls, keeperYanks, keeperTick, keeperSkipsEarly, keeperFrameThrows, keeperUnmounted, keeperEnds, keeperCut,
      deliver(m), lose(m),
      followerArrives, followerTick, followerEnds,
      newSteal, splashDone(key), fadedOut(key),
    }
  }

  // ---- what must always hold ----

  // The thief's screen never leaves without saying it's snatched (unless its connection is cut):
  // everyone else would sit at the hold, waiting on a thief who's gone, till they give up on them.
  val keeperSaysBeforeLeaving = (k.phase == "gone" and not(k.cut)) implies k.saidYank
  // Nobody's splash is held for ever: it goes on by TUG.maxMs + 2 s, whatever the thief does.
  val followerHoldIsBounded = f.heldT <= FOLLOW_MAX
  val keeperHoldIsBounded = k.heldT <= MAX
  // A splash ending closes only itself, never a newer steal's splash.
  val ownSplashOnly = not(wrongClose)

  val inv = keeperSaysBeforeLeaving and followerHoldIsBounded and keeperHoldIsBounded and ownSplashOnly
}
