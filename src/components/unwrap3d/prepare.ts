import type { Gift } from '../../../shared/protocol';
import { prepareCloth } from './clothRunner';
import { guessQuality, type ClothQuality } from './recipe';
import { knownShape } from '../../../shared/wrap';
import { ribbonTie } from '../../../shared/wrapDims';

/** A gift's own number, from its ID: the same on every screen, so everyone sees it tear the same way. */
export const seedOf = (id: string) => { let x = 7; for (const c of id) x = (x * 31 + c.charCodeAt(0)) >>> 0; return (x % 9973) + 1; };

/**
 * Work out a gift's unwrap ahead of time (when its turn comes, say), so it's ready the moment it's
 * opened, even on a slow device. Safe to call often: the results are kept.
 */
export function prepareUnwrap3D(gift: Pick<Gift, 'id' | 'wrap'>, opts: { tearSeed?: number; quality?: ClothQuality } = {}) {
    return prepareCloth({ shape: knownShape(gift.wrap?.shape), seed: opts.tearSeed ?? seedOf(gift.id), quality: opts.quality ?? guessQuality(), tie: ribbonTie(gift.id) });
}

// The 3D scene (and three.js with it) is a separate download: fetched once a game is on screen, so
// it's here by the first unwrap. Until it is, a reveal plays in 2D.
type SceneModule = typeof import('./scene');
let sceneModule: SceneModule | null = null;
let sceneLoading: Promise<SceneModule | null> | null = null;
export function loadUnwrapScene(): Promise<SceneModule | null> {
    sceneLoading ??= import('./scene').then(m => (sceneModule = m), () => { sceneLoading = null; return null; });
    return sceneLoading;
}
/** The 3D scene, if it has arrived. */
export const unwrapSceneNow = () => sceneModule;

/**
 * Get every still-wrapped gift's unwrap ready, one gift at a time, so whichever is picked waits
 * behind at most one other in the worker. Pass the gifts again when they change: the newest list wins.
 */
let warmRun = 0;
export async function prepareWrappedGifts(gifts: readonly Pick<Gift, 'id' | 'wrap'>[]) {
    const run = ++warmRun;
    for (const gift of gifts) {
        if (run !== warmRun) return;
        await prepareUnwrap3D(gift);
    }
}
