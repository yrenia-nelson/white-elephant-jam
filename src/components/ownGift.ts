import type { Gift } from '../../shared/protocol';
import { knownShape, shakeLine, shapeLabel, sizeLabel, soundOf } from '../../shared/wrap';
import { displayGiftText } from '../../shared/text';

/**
 * What the giver knows about the wrapped gift they brought: what's inside, how they wrapped it, and
 * what anyone shaking it will feel. The server sends these only to the giver (and to everyone once
 * it's opened), so for anyone else this is null.
 */
export function ownGiftNotes(gift: Gift, playerId: string | null): { name: string; wrapped: string; shaken: string | null } | null {
    if (!playerId || gift.isUnwrapped || gift.submittedById !== playerId || !gift.description) return null;
    const wrap = gift.wrap;
    return {
        name: displayGiftText(gift.description),
        wrapped: wrap ? `${sizeLabel(wrap.size)} · ${shapeLabel(wrap.shape)}${wrap.nested ? ' · box in a box' : ''}` : 'Wrapped gift',
        // The very line a player gets when they shake it (it's picked by gift, so it's the same for everyone).
        shaken: wrap?.weight ? shakeLine(wrap.weight, gift.id, knownShape(wrap.shape), soundOf(wrap)) : null,
    };
}
