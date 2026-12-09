import { CUT } from './cutsceneBeats';
import type { Getaway } from '../../shared/stealFlair';

/**
 * Quick-fire steals: the snatch is a tiny hands-on moment, a word and a drag, like ripping a gift open.
 * The getaway decides the word (stealFlair.ts deals it); it's always easy: grab it and drag any way,
 * a short flick and let go, or just tap. Nothing to time, nothing to fail. Each fills the same pull
 * (`x`, 0 to 1), so everyone else's screen follows it the same way.
 */
export type TugGame = 'yank' | 'swipe' | 'skid' | 'heave' | 'slide';
export const TUG_GAME: Record<Getaway, TugGame> = { tiptoe: 'yank', sprint: 'swipe', skid: 'skid', stagger: 'heave', moonwalk: 'slide' };
/** Each one's word, its hint, and what pops up as it's snatched. */
export const TUG_WORDS: Record<TugGame, { call: string; hint: string }> = {
    yank: { call: 'Snatch it!', hint: 'Grab it and yank, or tap' },
    swipe: { call: 'SWIPE IT!', hint: 'Grab it and run: drag it away' },
    skid: { call: 'SKID!', hint: 'Drag it and slide on home' },
    heave: { call: 'HEAVE!', hint: "It's heavy: drag it up" },
    slide: { call: 'SLIDE!', hint: 'Drag it back to you, smooth' },
};
/** Let go after a pull this far (of a full pull: a flick will do) and it's yours. */
export const LET_GO_ENOUGH = 0.25;

/**
 * The steal's snatch, by hand: the splash holds where the thief has got both hands on the gift
 * (CUT.arrive) until the thief rips it away. It's theirs already: the one robbed can't hang on (no false
 * hope). The thief grabs it and pulls (it strains their way as far as they've pulled, and springs back
 * if they let go), and past a good pull it's ripped free; a tap snatches it at once. Left alone a few
 * seconds, it's snatched for them.
 *
 * `x` is how far it's pulled (0 to 1: 1 is ripped free). The thief's screen keeps it (`keeper`) and
 * says how far, and when it's ripped free; everyone else's follows that (TugShare).
 *
 * Plain numbers over time (ms, a monotonic clock), for tests.
 */
export const TUG = {
    /** A pull this many pixels long rips it free. */
    pullPx: 170,
    /** Let go: it springs back this fast (of the whole, a second). */
    springBack: 3,
    /** Left alone (not pulling) this long once it's held, it's snatched for you (ms). */
    idleMs: 5_000,
    /** However it's going, it's snatched by now (ms from the hold). */
    maxMs: 12_000,
    /** Shared at most this often (ms), and once a second regardless. */
    sendMs: 100,
    /** Following: the thief's gone quiet this long, and it's taken as snatched (ms). */
    silentMs: 2_500,
    /** Following, and not a word from the thief at all by this long (ms): it goes on. */
    unheardMs: 4_000,
} as const;

export type TugState = {
    /** When it got to the hold (ms), or null before. */
    at: number | null;
    x: number;
    /** The thief has hold of it (pulling): it doesn't spring back. */
    held: boolean;
    /** When the thief last pulled at it (or let go). */
    touchedAt: number;
    yankAt: number | null;
    /** This screen keeps it (the thief's). */
    keeper: boolean;
    /** Following: when the thief was last heard, and how far they had it. */
    heardAt: number | null;
    heardX: number;
    /** Following: the snatch was heard before this screen got to the hold (it goes straight through). */
    heardYank: boolean;
    /** Which quick-fire steal it is (its word; the thief's screen plays it). */
    game: TugGame;
    /** The page was in the background (hidden: no frames) since the last step (tugAway). */
    away: boolean;
};

export const tugStart = (keeper: boolean, game: TugGame = 'yank'): TugState => ({
    at: null, x: 0, held: false, touchedAt: 0, yankAt: null, keeper, heardAt: null, heardX: 0, heardYank: false, game, away: false,
});

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

/** The thief pulling it (`x`: how far, 0 to 1); all the way, and it's ripped free. */
export function tugPull(s: TugState, x: number, now: number) {
    if (!s.keeper || s.at === null || s.yankAt !== null) return;
    s.held = true;
    s.touchedAt = now;
    s.x = clamp01(x);
    if (s.x >= 1) tugYank(s, now);
}
/**
 * The thief let go of it: a pull of any size worth the name (a flick) and it's theirs; a tiny one springs back.
 * (In the plain yank it only springs back: tugging it free is the fun of it there, and a tap takes it.)
 */
export function tugLetGo(s: TugState, now: number) {
    if (!s.held) return;
    s.held = false;
    s.touchedAt = now;
    if (s.game !== 'yank' && s.x >= LET_GO_ENOUGH) tugYank(s, now);
}

/** How far a drag of (`dx`, `dy`) pixels pulls it: any way at all. */
export const tugDragPull = (dx: number, dy: number): number => Math.hypot(dx, dy) / TUG.pullPx;

/** The thief's word (following): how far it's pulled, or that it's snatched. */
export function tugHeard(s: TugState, msg: { s: 'tug' | 'yank'; x?: number }, now: number) {
    if (s.keeper) return;
    s.heardAt = now;
    if (typeof msg.x === 'number' && Number.isFinite(msg.x)) s.heardX = clamp01(msg.x);
    if (msg.s === 'yank') { s.heardYank = true; tugYank(s, now); }
}
/** Snatch it now (a tap, Skip, "Just take it", or no live snatch on this screen). */
export function tugYank(s: TugState, now: number) {
    if (s.at !== null && s.yankAt === null) { s.yankAt = now; s.x = 1; s.held = false; }
}

/**
 * The page went into the background (hidden: no frames) while it played. Back, it's snatched at once (an
 * old steal isn't live), at the hold if it hadn't got there yet. Hidden, not just slow: a long frame (a
 * phone building the cutscene's figures, say) still leaves the thief their snatch.
 */
export function tugAway(s: TugState) {
    if (s.yankAt === null) s.away = true;
}

/**
 * Moves it on to `now` (`revealMs`: the splash's own clock, unheld; `dt` since the last step). Returns
 * true the frame it's snatched.
 */
export function tugStep(s: TugState, revealMs: number, now: number, dt: number): boolean {
    if (s.yankAt !== null) return false;
    if (s.at === null) {
        if (revealMs < CUT.arrive) return false;
        s.at = now;
        s.touchedAt = now;
        if (s.heardYank) { tugYank(s, now); return true; }
    }
    if (s.away) { s.away = false; tugYank(s, now); return true; }
    const t = now - s.at, step = Math.max(0, dt) / 1000;
    if (s.keeper) {
        if (!s.held) s.x = Math.max(0, s.x - TUG.springBack * step);
        if ((!s.held && now - s.touchedAt >= TUG.idleMs) || t >= TUG.maxMs) { tugYank(s, now); return true; }
        return false;
    }
    // Following: toward how far the thief has it.
    s.x += (s.heardX - s.x) * Math.min(1, step * 12);
    const quiet = s.heardAt === null ? t >= TUG.unheardMs : now - s.heardAt >= TUG.silentMs;
    if (quiet || t >= TUG.maxMs + 2_000) { tugYank(s, now); return true; }
    return false;
}

/** How near it is to being snatched for you, left alone (0 to 1), for "Just take it" to fill up. */
export function tugCountdown(s: TugState, now: number): number {
    if (!s.keeper || s.at === null || s.yankAt !== null || s.held) return 0;
    return clamp01(Math.max((now - s.touchedAt) / TUG.idleMs, (now - s.at) / TUG.maxMs));
}

/**
 * Where to draw the splash (its ms at normal speed): as usual up to the hold, held there while the
 * thief's at it, then on from the snatch in real time.
 */
export function tugMs(s: TugState, revealMs: number, now: number) {
    if (s.at === null) return Math.min(revealMs, CUT.arrive);
    if (s.yankAt === null) return CUT.arrive;
    return CUT.yank + Math.max(0, now - s.yankAt);
}
