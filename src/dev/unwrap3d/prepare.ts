import type { Gift } from '../../../shared/protocol';
import { prepareCloth } from './clothRunner';
import { guessQuality, type ClothQuality, type GiftShape } from './recipe';

/** A gift's own number, from its ID: the same on every screen, so everyone sees it tear the same way. */
export const seedOf = (id: string) => { let x = 7; for (const c of id) x = (x * 31 + c.charCodeAt(0)) >>> 0; return (x % 9973) + 1; };

/**
 * Work out a gift's unwrap ahead of time (when its turn comes, say), so it's ready the moment it's
 * opened, even on a slow device. Safe to call often: the results are kept.
 */
export function prepareUnwrap3D(gift: Pick<Gift, 'id' | 'wrap'>, opts: { tearSeed?: number; quality?: ClothQuality } = {}) {
    prepareCloth({ shape: (gift.wrap?.shape ?? 'box') as GiftShape, seed: opts.tearSeed ?? seedOf(gift.id), quality: opts.quality ?? guessQuality() });
}
