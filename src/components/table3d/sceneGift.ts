/**
 * What the 3D table needs to draw a gift, from the gift and its look: the shape (an unknown one is a
 * box), its colors (a paper sack has its own), its own slight stretch, and once it's opened, what
 * turned out to be inside. Shared by the game's table, the film and the dev room's gallery.
 */
import { insideOf, knownShape, type VisibleWrap } from '../../../shared/wrap';
import { ribbonTie, wrapJitter } from '../../../shared/wrapDims';
import type { GiftLook } from '../giftLook';
import { SIZE_K } from './layout';
import type { SceneGift } from './scene';

export function sceneLook(gift: { id: string; wrap?: VisibleWrap }, look: GiftLook): Pick<SceneGift, 'shape' | 'paper' | 'ribbon' | 'jitter' | 'sack' | 'pattern' | 'tie'> {
    const shape = knownShape(gift.wrap?.shape);
    const sack = shape === 'sack';
    return {
        shape,
        paper: sack ? look.sack.bg : look.paper.bg,
        ribbon: sack ? look.sack.accent : look.paper.ribbon,
        jitter: wrapJitter(gift.id),
        tie: ribbonTie(gift.id),
        ...(sack ? { sack: { closure: look.sack.closure, mark: look.sack.mark } } : {}),
        ...(sack || shape === 'card' ? {} : { pattern: { kind: look.pattern, fg: look.paper.fg } }),
    };
}

/** An opened gift's inside, for the table (at the table's scale for its size). */
export function sceneInside(wrap: VisibleWrap | undefined): NonNullable<SceneGift['inside']> {
    const inside = insideOf(wrap);
    return { shape: inside.shape, k: SIZE_K[inside.size], kind: inside.kind };
}
