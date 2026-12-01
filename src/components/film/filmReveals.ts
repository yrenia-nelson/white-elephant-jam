import { REVEAL_STAGES, REVEAL_TOTAL_MS } from '../giftLook';
import { STEAL_REVEAL_LOCKED_MS, STEAL_REVEAL_MS, STEAL_SPLASH_DELAY_MS, STEAL_SPLASH_FROM_MS } from '../stealBeats';
import { BEATS, type CastId, tableAt } from './script';

/**
 * The game's own big moments, played in the film sped up: every open gets the unwrapping ceremony,
 * every steal gets the theft at the table and then the steal banner (as in a game, the banner comes in
 * as the thief gets home, from the beat where the loot lands). Worked out from the beats, so a jump or
 * a scrub lands in the middle of one at the right moment.
 */
export const UNWRAP_SPEED = 3;
export const STEAL_SPEED = 1.5;

/** How long an unwrap holds the screen in the film, and when the gift pops open in it. */
export const UNWRAP_FILM_MS = Math.round(REVEAL_TOTAL_MS / UNWRAP_SPEED);
export const UNWRAP_OPEN_FILM_MS = Math.round(REVEAL_STAGES.open / UNWRAP_SPEED);
/** From the steal move to the end of its banner (the theft at the table can't be sped up: it runs first). */
export const stealFilmMs = (locks: boolean) =>
    STEAL_SPLASH_DELAY_MS + Math.round(((locks ? STEAL_REVEAL_LOCKED_MS : STEAL_REVEAL_MS) - STEAL_SPLASH_FROM_MS) / STEAL_SPEED);

export type Reveal =
    | { kind: 'open'; beat: number; start: number; end: number; gift: string; who: CastId }
    | { kind: 'steal'; beat: number; start: number; end: number; gift: string; who: CastId; from: CastId; stealsLeft: number };

export const REVEALS: Reveal[] = BEATS.flatMap((b): Reveal[] => {
    const m = b.move;
    if (m?.kind === 'open') return [{ kind: 'open', beat: b.t, start: b.t, end: b.t + UNWRAP_FILM_MS, gift: m.gift, who: m.who }];
    if (m?.kind === 'steal') {
        const from = tableAt(b.t - 1).gifts.find(g => g.id === m.gift)!.ownerId as CastId;
        const stealsLeft = tableAt(b.t).gifts.find(g => g.id === m.gift)!.stealsLeft;
        return [{ kind: 'steal', beat: b.t, start: b.t + STEAL_SPLASH_DELAY_MS, end: b.t + stealFilmMs(stealsLeft <= 0), gift: m.gift, who: m.who, from, stealsLeft }];
    }
    return [];
});

/** The reveal on screen at `ms`, if any, and how far into it (in the reveal's own sped-up ms). */
export function revealAt(ms: number): { reveal: Reveal; into: number } | null {
    for (const r of REVEALS) {
        if (ms < r.start || ms >= r.end) continue;
        const into = ms - r.start;
        return { reveal: r, into: r.kind === 'steal' ? Math.round(STEAL_SPLASH_FROM_MS / STEAL_SPEED) + into : into };
    }
    return null;
}
