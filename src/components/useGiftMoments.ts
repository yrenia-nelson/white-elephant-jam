import { useEffect, useState } from 'react';
import type { Gift } from '../../shared/protocol';

export type GiftMoment = 'unwrapped' | 'stolen';

/**
 * Notices gifts that were just unwrapped or stolen (by diffing successive game states), so the
 * board can play a short animation for them. Moments clear themselves after a moment.
 */
/** A gift that just changed: unwrapped, or stolen (from whom, by whom). */
export type GiftMomentInfo = { kind: GiftMoment; key: number; from?: string; to?: string };

export function useGiftMoments(gifts: Gift[]): Map<string, GiftMomentInfo> {
    const [prevGifts, setPrevGifts] = useState(gifts);
    const [moments, setMoments] = useState<Map<string, GiftMomentInfo>>(new Map());
    const [counter, setCounter] = useState(0);

    if (prevGifts !== gifts) {
        const before = new Map(prevGifts.map(g => [g.id, g]));
        const next = new Map(moments);
        let n = counter;
        for (const g of gifts) {
            const old = before.get(g.id);
            if (!old) continue;
            if (!old.isUnwrapped && g.isUnwrapped) next.set(g.id, { kind: 'unwrapped', key: ++n });
            else if (old.isUnwrapped && old.ownerId && g.ownerId && old.ownerId !== g.ownerId) next.set(g.id, { kind: 'stolen', key: ++n, from: old.ownerId, to: g.ownerId });
        }
        setPrevGifts(gifts);
        if (n !== counter) {
            setCounter(n);
            setMoments(next);
        }
    }

    useEffect(() => {
        if (moments.size === 0) return;
        const t = window.setTimeout(() => setMoments(new Map()), 1800);
        return () => window.clearTimeout(t);
    }, [moments]);

    return moments;
}
