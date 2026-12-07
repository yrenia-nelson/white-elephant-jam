/// <reference lib="webworker" />
import type { ClothBox, Sheet } from './cloth';
import { LOOSE_DIMS } from './recipe';
import { buildLiveWrap, liveSolid, liveDone, liveFade, liveFinish, liveGrab, liveProgress, liveStart, liveStep, type LiveRecipe, type LiveState } from './liveCloth';

/**
 * Tearing the paper off yourself (liveCloth.ts), simulated off the page's thread: one of these for
 * each gift being ripped open (a box, a tube, a hatbox, a lump or a poster tube), for as long as it's being ripped. The page sends what your finger is
 * doing each frame, and gets back where the paper is now (and it doesn't send the next frame until
 * that's back, so a slow device just tears a little slower, never piles up).
 */
export type LiveIn =
    | { type: 'init'; recipe: LiveRecipe; spacing: number; solid: ClothBox }
    /** A frame: this long since the last; holding point `grab` (or not), pulled to `target`; or finish it for me. */
    | { type: 'step'; dtMs: number; grab: number | null; target?: [number, number, number]; finish?: boolean };
export type LiveOut =
    | { type: 'ready'; sheet: Sheet }
    | { type: 'frame'; pos: Float32Array; progress: number; torn: number; fade: number; done: boolean; stepMs: number };

declare const self: DedicatedWorkerGlobalScope;
let state: LiveState | null = null;
self.onmessage = (e: MessageEvent<LiveIn>) => {
    const m = e.data;
    if (m.type === 'init') {
        const wrap = buildLiveWrap(m.recipe, m.spacing, LOOSE_DIMS);
        state = liveStart(wrap, liveSolid(m.recipe, m.solid, LOOSE_DIMS));
        self.postMessage({ type: 'ready', sheet: wrap.sheet } satisfies LiveOut);
        return;
    }
    const s = state;
    if (!s) return;
    const t0 = performance.now();
    if (m.finish) liveFinish(s);
    liveGrab(s, m.grab, m.target);
    const torn = liveStep(s, m.dtMs);
    const pos = Float32Array.from(s.p);
    self.postMessage({ type: 'frame', pos, progress: liveProgress(s), torn, fade: liveFade(s), done: liveDone(s), stepMs: performance.now() - t0 } satisfies LiveOut, [pos.buffer]);
};
