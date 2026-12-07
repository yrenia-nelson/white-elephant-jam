import { CUT } from './cutsceneBeats';
import type { Getaway } from '../../shared/stealFlair';

/**
 * The snatch as a microgame, WarioWare style: one word, a second or two, and the getaway decides which
 * (stealFlair.ts deals it). Each is just a way to fill the same pull (`x`, 0 to 1), so everyone else's
 * screen follows it the same way:
 * - yank: grab it and pull, any way (or tap: it's yours at once). The tiptoe.
 * - mash: tap, tap, tap: each tap pulls it further (it slips back slowly between). The sprint.
 * - flick: flick it toward the one robbed, a good way, and let go: bowled! The bowling ball.
 * - stop: a marker sweeps to and fro; tap while it's in the gold. The skid.
 * - heave: press and hold; it comes up slowly (let go and it sinks). The stagger.
 * - slide: drag it back toward you, away from them, smoothly. The moonwalk.
 */
export type TugGame = 'yank' | 'mash' | 'flick' | 'stop' | 'heave' | 'slide';
export const TUG_GAME: Record<Getaway, TugGame> = { tiptoe: 'yank', sprint: 'mash', bowl: 'flick', skid: 'stop', stagger: 'heave', moonwalk: 'slide' };
/** Each game's word (the command), its hint, and what pops up when you win it. */
export const TUG_WORDS: Record<TugGame, { call: string; hint: string; win: string }> = {
    yank: { call: 'Snatch it!', hint: 'Grab it and yank, or tap', win: 'Mine!' },
    mash: { call: 'MASH!', hint: 'Tap tap tap tap!', win: 'Zoom!' },
    flick: { call: 'BOWL!', hint: 'Flick it at them', win: 'STRIKE!' },
    stop: { call: 'STOP!', hint: 'Tap when it’s in the gold', win: 'Perfect!' },
    heave: { call: 'HEAVE!', hint: 'Press and hold', win: 'Hup!' },
    slide: { call: 'SLIDE!', hint: 'Drag it back to you, smooth', win: 'Smooth.' },
};
/** Each tap of a mash pulls it this much; it slips back this fast (of the whole, a second). */
export const MASH_STEP = 0.16, MASH_SLIP = 0.5;
/** Holding, it comes up this fast (of the whole, a second). */
export const HEAVE_RATE = 0.75;
/** A flick this far (of a full pull) and let go is enough. */
export const FLICK_ENOUGH = 0.45;
/** The stop game's marker: one sweep across and back takes this long (ms); the gold is this far either side of the middle. */
export const STOP_SWEEP_MS = 1100, STOP_ZONE = 0.13;
/** A missed stop: it jumps this far (a near thing), and slips back. */
export const STOP_MISS_X = 0.35;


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
    /**
     * Got to the hold this late (ms past it, on the splash's own clock), or a frame this long after the
     * last: the page was in the background (no frames). It's snatched at once: an old steal isn't live.
     */
    lateMs: 1_000,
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
    /** Which microgame it is (the thief's screen plays it). */
    game: TugGame;
    /** Heave: pressed down, it's coming up. */
    heaving: boolean;
};

export const tugStart = (keeper: boolean, game: TugGame = 'yank'): TugState => ({
    at: null, x: 0, held: false, touchedAt: 0, yankAt: null, keeper, heardAt: null, heardX: 0, heardYank: false, game, heaving: false,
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
/** The thief let go of it (short of ripping it free): it springs back (a good flick is enough, though). */
export function tugLetGo(s: TugState, now: number) {
    s.heaving = false;
    if (!s.held) return;
    s.held = false;
    s.touchedAt = now;
    if (s.game === 'flick' && s.x >= FLICK_ENOUGH) tugYank(s, now);
}

/** How far a drag of (`dx`, `dy`) pixels pulls it, in this game: any way; toward the one robbed (left) for a flick; back (right) for a slide. */
export function tugDragPull(game: TugGame, dx: number, dy: number): number {
    const px = game === 'flick' ? Math.max(0, -dx) : game === 'slide' ? Math.max(0, dx) : Math.hypot(dx, dy);
    return px / TUG.pullPx;
}

/** Mash: one tap. True if that did it. */
export function tugMash(s: TugState, now: number): boolean {
    if (!s.keeper || s.at === null || s.yankAt !== null) return false;
    s.held = false;
    s.touchedAt = now;
    s.x = clamp01(s.x + MASH_STEP);
    if (s.x >= 1) { tugYank(s, now); return true; }
    return false;
}

/** Heave: pressed (true) or let go. */
export function tugHeave(s: TugState, on: boolean, now: number) {
    if (!s.keeper || s.at === null || s.yankAt !== null) return;
    s.heaving = on;
    s.held = on;
    s.touchedAt = now;
}

/** The stop game's marker, 0 (left) to 1 (right), sweeping to and fro from the hold. */
export function stopMarker(s: TugState, now: number): number {
    if (s.at === null) return 0;
    const k = ((now - s.at) % STOP_SWEEP_MS) / STOP_SWEEP_MS;
    return k < 0.5 ? k * 2 : 2 - k * 2;
}

/** Stop: a tap. 'hit' (in the gold: snatched), or 'miss'. */
export function tugStop(s: TugState, now: number): 'hit' | 'miss' | null {
    if (!s.keeper || s.at === null || s.yankAt !== null) return null;
    s.touchedAt = now;
    if (Math.abs(stopMarker(s, now) - 0.5) <= STOP_ZONE) { tugYank(s, now); return 'hit'; }
    s.held = false;
    s.x = Math.max(s.x, STOP_MISS_X);
    return 'miss';
}
/** The thief's word (following): how far it's pulled, or that it's snatched. */
export function tugHeard(s: TugState, msg: { s: 'tug' | 'yank'; x?: number }, now: number) {
    if (s.keeper) return;
    s.heardAt = now;
    if (typeof msg.x === 'number' && Number.isFinite(msg.x)) s.heardX = clamp01(msg.x);
    if (msg.s === 'yank') { s.heardYank = true; tugYank(s, now); }
}
/** Snatch it now (a tap, Skip, "Just take it", or no live snatch on this screen). */
export function tugYank(s: TugState, now: number) {
    if (s.at !== null && s.yankAt === null) { s.yankAt = now; s.x = 1; s.held = false; s.heaving = false; }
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
        if (s.heardYank || revealMs > CUT.arrive + TUG.lateMs || dt > TUG.lateMs) { tugYank(s, now); return true; }
    }
    if (dt > TUG.lateMs) { tugYank(s, now); return true; }
    const t = now - s.at, step = Math.max(0, dt) / 1000;
    if (s.keeper) {
        if (s.heaving) {
            s.x = clamp01(s.x + HEAVE_RATE * step);
            s.touchedAt = now;
            if (s.x >= 1) { tugYank(s, now); return true; }
        } else if (!s.held) s.x = Math.max(0, s.x - (s.game === 'mash' ? MASH_SLIP : TUG.springBack) * step);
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
