// The table's 3D when the browser takes its WebGL context away (src/components/TableView.tsx, the
// `[glEpoch]` effect): the browser may give it back (the scene redraws); if not within 2.5 s, the table
// is built again on a fresh canvas, once the tab is being looked at; more than three of those close
// together and it's the flat view for good. Held a minute without trouble, the count starts again.
//
// Abstracted: what's drawn; time is the timers firing (2.5 s, a minute) as steps of their own, in any
// order with the browser's own (losing the context, giving it back, the tab hidden or shown).
//
// Each part names the code it models in an `@code <file>: <exact snippet>` line. test/specRefs.test.ts
// fails if a snippet is no longer in its file: then find where that code went, check the spec still
// matches it, and update the line.
//
//   npx -y @informalsystems/quint@0.35.0 run spec/tableGl.qnt --invariant inv --max-samples 50000 --max-steps 40 --backend rust
module tableGl {
  pure val MAX_REBUILDS: int = 3

  var ctx: str             // the table's context: "ok", "lost", or "none" (no scene: being built again, or the flat view)
  var flat: bool           // the flat view, for good
  var visible: bool        // the tab is being looked at
  var waitTimer: bool      // lost: the 2.5 s wait for it to be given back is on
  var waitVisible: bool    // lost and waited: waiting for the tab to be looked at
  var settledTimer: bool   // the minute's wait before the count starts again is on
  var count: int           // rebuilds after a loss, close together
  // What mustn't happen (set when it does):
  var rebuiltHealthy: bool // a table that had its context (given back) was torn down and built again
  var resetWhileLost: bool // the count started again while it was lost (it hadn't held)
  var lastAction: str

  action init = all {
    ctx' = "ok", flat' = false, visible' = true, waitTimer' = false, waitVisible' = false,
    settledTimer' = true, count' = 0, rebuiltHealthy' = false, resetWhileLost' = false, lastAction' = "init",
  }

  // A new scene on a fresh canvas (the effect runs again for the new glEpoch).
  // @code src/components/TableView.tsx: sceneRef.current = createTableScene(canvas);
  action build = all {
    ctx == "none", not(flat),
    ctx' = "ok", settledTimer' = true,
    flat' = flat, visible' = visible, waitTimer' = false, waitVisible' = false, count' = count,
    rebuiltHealthy' = rebuiltHealthy, resetWhileLost' = resetWhileLost, lastAction' = "build",
  }

  // The browser takes the context away: wait to see if it's given back; it hasn't held.
  // @code src/components/TableView.tsx: const onLost = () => {
  action lose = all {
    ctx == "ok",
    ctx' = "lost", waitTimer' = true, settledTimer' = false,
    flat' = flat, visible' = visible, waitVisible' = waitVisible, count' = count,
    rebuiltHealthy' = rebuiltHealthy, resetWhileLost' = resetWhileLost, lastAction' = "lose",
  }
  // Given back: nothing to build again, nor once the tab's looked at; the minute's wait starts again.
  // @code src/components/TableView.tsx: const onRestored = () => {
  // @code src/components/TableView.tsx: const holdOn = () => {
  action restore = all {
    ctx == "lost",
    ctx' = "ok", waitTimer' = false, waitVisible' = false, settledTimer' = true,
    flat' = flat, visible' = visible, count' = count,
    rebuiltHealthy' = rebuiltHealthy, resetWhileLost' = resetWhileLost, lastAction' = "restore",
  }

  // Built again (or, past the limit, the flat view), if it's still lost and the tab is looked at.
  // @code src/components/TableView.tsx: const lostRebuild = () => {
  // @code src/components/TableView.tsx: if (!alive || !lost) return;
  // @code src/components/TableView.tsx: if (++lostRebuilds.current > 3) {
  action lostRebuild(name: str): bool =
    if (not(visible)) all {
      waitVisible' = true,
      ctx' = ctx, flat' = flat, visible' = visible, waitTimer' = false, settledTimer' = settledTimer, count' = count,
      rebuiltHealthy' = rebuiltHealthy, resetWhileLost' = resetWhileLost, lastAction' = name,
    } else if (ctx != "lost") all {
      waitVisible' = false,
      ctx' = ctx, flat' = flat, visible' = visible, waitTimer' = false, settledTimer' = settledTimer, count' = count,
      rebuiltHealthy' = rebuiltHealthy, resetWhileLost' = resetWhileLost, lastAction' = name,
    } else all {
      // The old scene goes either way (the flat view, or a fresh canvas).
      ctx' = "none", waitTimer' = false, waitVisible' = false,
      count' = count + 1,
      flat' = count + 1 > MAX_REBUILDS,
      settledTimer' = false,
      visible' = visible,
      rebuiltHealthy' = (rebuiltHealthy or ctx == "ok"),
      resetWhileLost' = resetWhileLost, lastAction' = name,
    }

  action waitRunsOut = all { waitTimer, lostRebuild("waitRunsOut") }
  action shown = all {
    not(visible), not(waitVisible),
    visible' = true,
    ctx' = ctx, flat' = flat, waitTimer' = waitTimer, waitVisible' = waitVisible, settledTimer' = settledTimer,
    count' = count, rebuiltHealthy' = rebuiltHealthy, resetWhileLost' = resetWhileLost, lastAction' = "shown",
  }
  // (Shown with a rebuild waiting on it: lostRebuild runs as it becomes visible.)
  action shownThenRebuild = all {
    not(visible), waitVisible,
    visible' = true,
    // As lostRebuild, now visible.
    if (ctx != "lost") all {
      ctx' = ctx, flat' = flat, waitTimer' = waitTimer, waitVisible' = false, settledTimer' = settledTimer,
      count' = count, rebuiltHealthy' = rebuiltHealthy, resetWhileLost' = resetWhileLost, lastAction' = "shownNotLost",
    } else all {
      ctx' = "none", waitTimer' = false, waitVisible' = false, count' = count + 1, flat' = count + 1 > MAX_REBUILDS,
      settledTimer' = false, rebuiltHealthy' = (rebuiltHealthy or ctx == "ok"), resetWhileLost' = resetWhileLost, lastAction' = "shownRebuild",
    },
  }
  action hidden = all {
    visible,
    visible' = false,
    ctx' = ctx, flat' = flat, waitTimer' = waitTimer, waitVisible' = waitVisible, settledTimer' = settledTimer,
    count' = count, rebuiltHealthy' = rebuiltHealthy, resetWhileLost' = resetWhileLost, lastAction' = "hidden",
  }
  // Held a minute: the count starts again.
  action settles = all {
    settledTimer,
    count' = 0, settledTimer' = false,
    resetWhileLost' = (resetWhileLost or ctx == "lost"),
    ctx' = ctx, flat' = flat, visible' = visible, waitTimer' = waitTimer, waitVisible' = waitVisible,
    rebuiltHealthy' = rebuiltHealthy, lastAction' = "settles",
  }

  action step = any { build, lose, restore, waitRunsOut, shown, shownThenRebuild, hidden, settles }

  // ---- what must always hold ----
  // Only a table that's lost its context is torn down and built again.
  val onlyLostIsRebuilt = not(rebuiltHealthy)
  // The count only starts again once it's held (not while it's lost).
  val resetsOnlyWhenHeld = not(resetWhileLost)
  // It doesn't go on building tables for ever: past the limit, the flat view.
  val rebuildsAreBounded = count <= MAX_REBUILDS + 1 and (count > MAX_REBUILDS implies flat)
  // The flat view has no 3D table left running, and nothing waiting to build one.
  val flatIsFlat = flat implies (ctx == "none" and not(waitTimer) and not(waitVisible) and not(settledTimer))

  val inv = onlyLostIsRebuilt and resetsOnlyWhenHeld and rebuildsAreBounded and flatIsFlat
}
