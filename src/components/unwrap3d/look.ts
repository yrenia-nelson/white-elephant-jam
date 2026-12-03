import { insideOf, knownShape, type VisibleWrap } from '../../../shared/wrap';
import { ribbonTie, wrapJitter } from '../../../shared/wrapDims';
import { SIZE_SCALE, type GiftLook } from '../giftLook';
import type { Unwrap3DOptions } from './scene';

/**
 * The parts of the 3D unwrap that come from the gift and its look: its shape (an unknown one is a
 * box), colors (a paper sack's own), its own stretch, and what's inside when that differs.
 */
export function unwrapLook(gift: { id: string; wrap?: VisibleWrap }, look: GiftLook): Pick<Unwrap3DOptions, 'shape' | 'paper' | 'ribbon' | 'jitter' | 'sack' | 'inside' | 'pattern' | 'tie'> {
    const shape = knownShape(gift.wrap?.shape);
    const sack = shape === 'sack';
    const inside = insideOf(gift.wrap);
    return {
        shape,
        paper: sack ? look.sack.bg : look.paper.bg,
        ribbon: sack ? look.sack.accent : look.paper.ribbon,
        jitter: wrapJitter(gift.id),
        tie: ribbonTie(gift.id),
        ...(sack ? { sack: { closure: look.sack.closure, mark: look.sack.mark } } : {}),
        ...(sack || shape === 'card' ? {} : { pattern: { kind: look.pattern, fg: look.paper.fg } }),
        inside: { shape: inside.shape, kind: inside.kind, scale: Math.min(1, SIZE_SCALE[inside.size] / SIZE_SCALE[gift.wrap?.size ?? 'shoebox']) },
    };
}
