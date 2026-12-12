import { giftPhrase } from '../stealBeats';
import { BEATS, CAST, PROPS, type CastId, tableAt } from './script';

/**
 * The film's activity feed: a line for each thing that happens at the table (someone joins, readies,
 * shakes, opens, steals; a gift locks), the way a game's HUD lists events as they happen. Worked out
 * from the beats, so it is right after a jump too.
 */
export type FeedKind = 'join' | 'gift' | 'ready' | 'start' | 'turn' | 'keep' | 'shake' | 'open' | 'steal' | 'swap' | 'boomerang' | 'lock';
export type FeedItem = { t: number; kind: FeedKind; who: CastId | null; text: string };

/** How long a line stays up, and how many show at once. */
export const FEED_MS = 5000;
export const FEED_MAX = 4;

const name = (id: string) => CAST.find(c => c.id === id)!.name;
const what = (gift: string) => giftPhrase(PROPS.find(p => p.id === gift)!.what);

export const FEED: FeedItem[] = BEATS.flatMap((b): FeedItem[] => {
    if (b.fling) return [{ t: b.t, kind: 'boomerang', who: null, text: 'Boomerang! Play comes back the other way' }];
    if (b.shake) return [{ t: b.t, kind: 'shake', who: b.shake.who, text: `${name(b.shake.who)} shook a gift` }];
    const m = b.move;
    if (!m) return [];
    switch (m.kind) {
        case 'join': return [{ t: b.t, kind: 'join', who: m.who, text: `${name(m.who)} joined` }];
        case 'gift': return [{ t: b.t, kind: 'gift', who: m.who, text: `${name(m.who)} added a gift` }];
        case 'ready': return [{ t: b.t, kind: 'ready', who: m.who, text: `${name(m.who)} is ready` }];
        case 'pile': return [{ t: b.t, kind: 'start', who: null, text: 'The game started' }];
        case 'turn': return [{ t: b.t, kind: 'turn', who: m.who, text: `${name(m.who)}'s turn` }];
        case 'keep': return [{ t: b.t, kind: 'keep', who: m.who, text: `${name(m.who)} kept their gift` }];
        case 'open': return [{ t: b.t, kind: 'open', who: m.who, text: `${name(m.who)} opened ${what(m.gift)}` }];
        case 'steal': {
            const from = tableAt(b.t - 1).gifts.find(g => g.id === m.gift)!.ownerId!;
            const locked = tableAt(b.t).gifts.find(g => g.id === m.gift)!.stealsLeft <= 0;
            const stole: FeedItem = { t: b.t, kind: 'steal', who: m.who, text: `${name(m.who)} stole ${what(m.gift)} from ${name(from)}` };
            return locked ? [stole, { t: b.t + 1, kind: 'lock', who: null, text: `${PROPS.find(p => p.id === m.gift)!.what.replace(/^(A|An|The) /, 'The ')} is locked` }] : [stole];
        }
        case 'swap': {
            const from = tableAt(b.t - 1).gifts.find(g => g.id === m.gift)!.ownerId!;
            return [{ t: b.t, kind: 'swap', who: m.who, text: `${name(m.who)} swapped gifts with ${name(from)}` }];
        }
        default: return [];
    }
});

/** What's showing at `ms`, newest first. */
export const feedAt = (ms: number) => FEED.filter(e => e.t <= ms && ms - e.t < FEED_MS).slice(-FEED_MAX).reverse();
