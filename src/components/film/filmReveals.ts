import { REVEAL_STAGES, REVEAL_TOTAL_MS } from '../giftLook';
import { STEAL_REVEAL_LOCKED_MS, STEAL_REVEAL_MS, STEAL_SPLASH_DELAY_MS, STEAL_SPLASH_FROM_MS } from '../stealBeats';
import { BEATS, type CastId, chapterAt, filmFlair, tableAt } from './script';
import type { StealFlair } from '../../../shared/stealFlair';

/**
 * The game's own big moments, played in the film: every open gets the unwrapping ceremony,
 * every steal gets the theft at the table and then the steal banner (as in a game, the banner comes in
 * as the thief gets home, from the beat where the loot lands). Worked out from the beats, so a jump or
 * a scrub lands in the middle of one at the right moment.
 */
/**
 * Pace. The main sections slow down enough to take each moment in (about 4 s on the opened gift, and
 * on who stole what); the opening's quick look at a whole game ("What is it?") stays quick.
 */
const QUICK_CHAPTER = 1;
const PACE = {
    quick: { unwrap: 3, steal: 1.5, hold: 0 },
    main: { unwrap: 2, steal: 1, hold: 4000 },
} as const;
const paceAt = (t: number) => (chapterAt(t) === QUICK_CHAPTER ? PACE.quick : PACE.main);

/** How long an unwrap holds the screen at time `t`: its sped-up build-up, then the opened gift for a while. */
export function unwrapFilmMs(t: number) {
    const p = paceAt(t);
    return p.hold ? Math.round(REVEAL_STAGES.open / p.unwrap) + p.hold : Math.round(REVEAL_TOTAL_MS / p.unwrap);
}
/** From a steal move to the end of its banner (the theft at the table can't be sped up: it runs first). */
export function stealFilmMs(t: number, locks: boolean) {
    const p = paceAt(t);
    const rest = Math.round(((locks ? STEAL_REVEAL_LOCKED_MS : STEAL_REVEAL_MS) - STEAL_SPLASH_FROM_MS) / p.steal);
    return STEAL_SPLASH_DELAY_MS + Math.max(rest, p.hold + (locks ? 500 : 0));
}

export type Reveal =
    | { kind: 'open'; beat: number; start: number; end: number; speed: number; gift: string; who: CastId }
    | { kind: 'steal' | 'swap'; beat: number; start: number; end: number; speed: number; gift: string; who: CastId; from: CastId; stealsLeft: number; flair: StealFlair };

export const REVEALS: Reveal[] = BEATS.flatMap((b): Reveal[] => {
    const m = b.move;
    const p = paceAt(b.t);
    if (m?.kind === 'open') return [{ kind: 'open', beat: b.t, start: b.t, end: b.t + unwrapFilmMs(b.t), speed: p.unwrap, gift: m.gift, who: m.who }];
    // A steal on boomerang mode's way back gets the same moment (with the ⇄ badge).
    if (m?.kind === 'steal' || m?.kind === 'swap') {
        const from = tableAt(b.t - 1).gifts.find(g => g.id === m.gift)!.ownerId as CastId;
        const stealsLeft = tableAt(b.t).gifts.find(g => g.id === m.gift)!.stealsLeft;
        return [{ kind: m.kind, beat: b.t, start: b.t + STEAL_SPLASH_DELAY_MS, end: b.t + stealFilmMs(b.t, stealsLeft <= 0), speed: p.steal, gift: m.gift, who: m.who, from, stealsLeft, flair: filmFlair(m) }];
    }
    return [];
});

/** The reveal on screen at `ms`, if any, and how far into it (in the reveal's own sped-up ms). */
export function revealAt(ms: number): { reveal: Reveal; into: number } | null {
    for (const r of REVEALS) {
        if (ms < r.start || ms >= r.end) continue;
        const into = ms - r.start;
        return { reveal: r, into: r.kind !== 'open' ? Math.round(STEAL_SPLASH_FROM_MS / r.speed) + into : into };
    }
    return null;
}
