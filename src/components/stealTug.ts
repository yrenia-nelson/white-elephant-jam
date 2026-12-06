import { CUT } from './cutsceneBeats';

/**
 * The steal's tug of war, by hand: the splash holds where the thief has got both hands on the gift
 * (CUT.arrive) until it's yanked free. The thief hauls on it (taps, or drags their way), the one robbed
 * hangs on (the same), but their grip goes: the thief always wins, soon. Left alone, the thief's pull
 * alone wins it in a couple of seconds.
 *
 * `x` is where the gift is between them: -1 the one robbed's way, 0 the middle, 1 the thief's (yanked
 * free). One screen keeps score (`keeper`: the thief's, or the one robbed's if the thief is a bot) and
 * says where it is and when it's yanked; everyone else's follows that (TugShare).
 *
 * Plain numbers over time (ms, a monotonic clock), for tests.
 */
export const TUG = {
    /** The thief's steady pull, nobody touching it (x a second), growing as it goes on. */
    drift: 0.3,
    driftGrow: 0.2,
    /** Each haul by the thief, and each by the one robbed at full strength. */
    thiefTap: 0.07,
    victimTap: 0.16,
    /** The one robbed's grip is all gone after this long (ms). */
    tireMs: 7_000,
    /** However it's going, it's yanked free by now (ms from the hold). */
    maxMs: 9_000,
    /** A bot that's being robbed hangs on as hard as this (x a second, at full strength). */
    botResist: 0.7,
    /** The one robbed can drag it back only so far. */
    minX: -0.7,
    /** Dragging your way: a haul each this many pixels. */
    dragPx: 45,
    /** Shared at most this often (ms), and once a second regardless. */
    sendMs: 100,
    /** Following: the score-keeper's gone quiet this long, and it's taken as yanked (ms). */
    silentMs: 2_500,
    /** Following, and not a word from the score-keeper at all by this long (ms): it goes on. */
    unheardMs: 4_000,
    /**
     * Got to the tug this late (ms past it, on the splash's own clock), or a frame this long after the
     * last: the page was in the background (no frames). It's yanked at once: an old steal isn't a tug.
     */
    lateMs: 1_000,
} as const;

export type TugState = {
    /** When it got to the hold (ms), or null before. */
    at: number | null;
    x: number;
    /** Hauls so far, each side (from what's been heard, for the other side's). */
    thiefN: number;
    victimN: number;
    yankAt: number | null;
    /** This screen keeps score. */
    keeper: boolean;
    /** The one robbed is a bot (it hangs on by itself) or away (it doesn't). */
    botVictim: boolean;
    /** Following: when the score-keeper was last heard, and where they had it. */
    heardAt: number | null;
    heardX: number;
    /** Following: the yank was heard before this screen got to the tug (it goes straight through). */
    heardYank: boolean;
};

export const tugStart = (keeper: boolean, botVictim = false): TugState => ({
    at: null, x: 0, thiefN: 0, victimN: 0, yankAt: null, keeper, botVictim, heardAt: null, heardX: 0, heardYank: false,
});

/** How hard the one robbed can still hang on (1 at first, 0 once their grip's gone). */
export const tugGrip = (s: TugState, now: number) => (s.at === null ? 1 : Math.max(0, 1 - (now - s.at) / TUG.tireMs));

const clampX = (x: number) => Math.max(TUG.minX, Math.min(1, x));

/** A haul by the thief (keeping score: it counts; following: only your own count goes up, for sharing). */
export function tugThief(s: TugState, hauls = 1) {
    if (s.at === null || s.yankAt !== null || hauls <= 0) return;
    s.thiefN += hauls;
    if (s.keeper) s.x = clampX(s.x + TUG.thiefTap * hauls);
}
/** A haul by the one robbed, as much as their grip has left. */
export function tugVictim(s: TugState, now: number, hauls = 1) {
    if (s.at === null || s.yankAt !== null || hauls <= 0) return;
    s.victimN += hauls;
    if (s.keeper) s.x = clampX(s.x - TUG.victimTap * tugGrip(s, now) * hauls);
}
/** The other side's count, as heard (it only counts up): the new hauls in it count. */
export function tugHeardCount(s: TugState, who: 'thief' | 'victim', n: number, now: number) {
    const had = who === 'thief' ? s.thiefN : s.victimN;
    if (!(n > had)) return;
    const more = Math.min(20, Math.round(n - had));
    if (who === 'thief') tugThief(s, more); else tugVictim(s, now, more);
    // (However many it was, the count is theirs now.)
    if (who === 'thief') s.thiefN = Math.max(s.thiefN, n); else s.victimN = Math.max(s.victimN, n);
}
/** The score-keeper's word (following): where it is, or that it's yanked free. */
export function tugHeard(s: TugState, msg: { s: 'tug' | 'yank'; x?: number }, now: number) {
    if (s.keeper) return;
    s.heardAt = now;
    if (typeof msg.x === 'number' && Number.isFinite(msg.x)) s.heardX = clampX(msg.x);
    if (msg.s === 'yank') { s.heardYank = true; tugYank(s, now); }
}
/** Yank it free now (the thief's Skip, or reduced motion: no tug on this screen). */
export function tugYank(s: TugState, now: number) {
    if (s.at !== null && s.yankAt === null) { s.yankAt = now; s.x = 1; }
}

/**
 * Moves it on to `now` (`revealMs`: the splash's own clock, unheld; `dt` since the last step). Returns
 * true the frame it's yanked free.
 */
export function tugStep(s: TugState, revealMs: number, now: number, dt: number): boolean {
    if (s.yankAt !== null) return false;
    if (s.at === null) {
        if (revealMs < CUT.arrive) return false;
        s.at = now;
        if (s.heardYank || revealMs > CUT.arrive + TUG.lateMs || dt > TUG.lateMs) { tugYank(s, now); return true; }
    }
    if (dt > TUG.lateMs) { tugYank(s, now); return true; }
    const t = now - s.at, step = Math.max(0, Math.min(100, dt)) / 1000;
    if (s.keeper) {
        s.x += (TUG.drift + TUG.driftGrow * (t / 1000)) * step;
        if (s.botVictim) s.x -= TUG.botResist * tugGrip(s, now) * step;
        s.x = clampX(s.x);
        if (s.x >= 1 || t >= TUG.maxMs) { tugYank(s, now); return true; }
        return false;
    }
    // Following: toward where the score-keeper has it (or, not heard yet, their pull alone).
    const goal = s.heardAt === null ? Math.min(0.9, s.x + TUG.drift * step) : s.heardX;
    s.x += (goal - s.x) * Math.min(1, step * 12);
    const quiet = s.heardAt === null ? t >= TUG.unheardMs : now - s.heardAt >= TUG.silentMs;
    if (quiet || t >= TUG.maxMs + 2_000) { tugYank(s, now); return true; }
    return false;
}

/**
 * Where to draw the splash (its ms at normal speed): as usual up to the tug, held there while they
 * tug, then on from the yank (the snatch) in real time.
 */
export function tugMs(s: TugState, revealMs: number, now: number) {
    if (s.at === null) return Math.min(revealMs, CUT.arrive);
    if (s.yankAt === null) return CUT.arrive;
    return CUT.yank + Math.max(0, now - s.yankAt);
}
