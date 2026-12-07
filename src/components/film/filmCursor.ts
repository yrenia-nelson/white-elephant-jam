import { BEATS, type CastId } from './script';

/**
 * The film's faux mouse cursors: when a gifter opens, steals or shakes a gift, their cursor travels
 * to it first, the way a person's hand would: it starts and stops gently, bends a little on the
 * way, overshoots a touch and settles. Pure maths here (screen points in, screen points out); the
 * film turns gifts and seats into points.
 */

export type Pt = { x: number; y: number };

/** Minimum-jerk easing: how a hand speeds up and slows down on a reach. */
export const minJerk = (t: number) => {
    const u = Math.max(0, Math.min(1, t));
    return u * u * u * (10 - 15 * u + 6 * u * u);
};

/** A point `t` (0..1) of the way along a natural reach from `from` to `to`. */
export function along(from: Pt, to: Pt, t: number, seed = 0): Pt {
    const u = Math.max(0, Math.min(1, t));
    const e = minJerk(u);
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const len = Math.hypot(dx, dy);
    if (len < 0.5) return { ...to };
    // A gentle bend to one side (people don't move in straight lines).
    const bend = (seed % 2 ? 1 : -1) * Math.min(50, len * 0.16);
    const mx = (from.x + to.x) / 2 - (dy / len) * bend;
    const my = (from.y + to.y) / 2 + (dx / len) * bend;
    const a = (1 - e) * (1 - e), b = 2 * (1 - e) * e, c = e * e;
    // A small overshoot near the end, then settling back onto the target.
    const over = Math.sin(Math.PI * Math.max(0, Math.min(1, (u - 0.72) / 0.28))) * Math.min(8, len * 0.04);
    return {
        x: a * from.x + b * mx + c * to.x + (dx / len) * over,
        y: a * from.y + b * my + c * to.y + (dy / len) * over,
    };
}

/** A resting hand drifts a little. */
export const drift = (home: Pt, ms: number, seed = 0): Pt => ({
    x: home.x + 9 * Math.sin(ms / 950 + seed) + 3 * Math.sin(ms / 370 + seed * 3),
    y: home.y + 6 * Math.sin(ms / 1250 + seed * 2),
});

/** A reach: a gifter's cursor going to a gift (to open, steal, swap for or shake it), arriving as the move happens. */
export type Reach = { who: CastId; gift: string; start: number; arrive: number; until: number; back: number; hold: boolean };

const TRAVEL = 1100;
const RETURN = 900;

export const REACHES: Reach[] = BEATS.flatMap(b => {
    const m = b.move;
    if (m && (m.kind === 'open' || m.kind === 'steal' || m.kind === 'swap')) return [{ who: m.who, gift: m.gift, arrive: b.t, hold: false }];
    if (b.shake) return [{ who: b.shake.who, gift: b.shake.gift, arrive: b.t, hold: true }];
    return [];
}).map(r => ({ ...r, start: r.arrive - TRAVEL, until: r.arrive + (r.hold ? 900 : 450), back: r.arrive + (r.hold ? 900 : 450) + RETURN }));

/**
 * Where the cursor is in the plan at `ms`: going to a gift, at it (holding it, for a shake), coming
 * back, or resting by the gifter's seat. `who` is whoever is reaching, else the gifter whose turn it is.
 */
export type CursorPhase =
    | { phase: 'to'; reach: Reach; t: number }
    | { phase: 'at'; reach: Reach; t: number }
    | { phase: 'back'; reach: Reach; t: number }
    | { phase: 'rest'; who: string };

export function cursorPhase(ms: number, activeId: string | null): CursorPhase | null {
    // The latest reach that has started (a later one takes over from one still coming back).
    let r: Reach | undefined;
    for (const x of REACHES) if (x.start <= ms && ms < x.back) r = x;
    if (r) {
        if (ms < r.arrive) return { phase: 'to', reach: r, t: (ms - r.start) / (r.arrive - r.start) };
        if (ms < r.until) return { phase: 'at', reach: r, t: (ms - r.arrive) / (r.until - r.arrive) };
        return { phase: 'back', reach: r, t: (ms - r.until) / (r.back - r.until) };
    }
    return activeId ? { phase: 'rest', who: activeId } : null;
}
