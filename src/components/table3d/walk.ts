import { REST, type Pose } from './emotes';
import { easeStep } from './theft';

/**
 * Whoever's up, choosing a gift, strolls round the table after their cursor (every screen sees it: the
 * cursor is already shared, see TableView's cursorOf). Never across the table: round its edge, as far out
 * from it as their seat (a little further once they're away from it, so they pass behind the others).
 * Calm: an easy walking pace that eases in and out, no hops. Plain numbers, so it's easy to test; the
 * scene moves the figure by them.
 */

type XZ = { x: number; z: number };

/** Walking pace along the rug (world units a second). */
export const WALK_SPEED = 1.5;
/** Running pace, for a long way round (a scuttle, kicking up dust). */
export const RUN_SPEED = 3.4;
/** Dust only near a full run (85% of running pace, as a multiple of walking pace): never a walk or a jog. */
export const DUST_PACE = 0.85 * RUN_SPEED / WALK_SPEED;
/** How far there is to go (along the rug) before they break into a run, and how near they slow to a walk again. */
export const RUN_FROM = 4;
const RUN_UNTIL = 0.9;
/** How much further out than their seat they walk, once they're away from it (behind the others' chairs). */
export const WALK_OUT = 0.3;
/** How far round (radians) before they're out at WALK_OUT. */
const OUT_BY = 0.45;
/** Slowing down for the last of the way (seconds' worth at full pace). */
const ARRIVE_S = 0.45;
/** How quickly they get up to pace, or slow down (ms). */
const ACCEL_MS = 220;

export type Walk = {
    /** How far round the table from their seat they are (radians, signed), and going (radians a second). */
    turn: number; v: number;
    /** How far round they're heading. */
    goal: number;
    /** Running (a long way to go), not walking. */
    running?: boolean;
};

/**
 * One step of the walk (`dt` ms) toward its goal, at most WALK_SPEED along the rug at `r` from the
 * middle; slowing for the last stretch, so they arrive gently rather than stop dead.
 */
export function stepWalk(w: Walk, dt: number, r: number, walkOnly = false): Walk {
    const s = Math.max(0, dt) / 1000;
    const d = w.goal - w.turn;
    // A long way to go: they run, till they're nearly there.
    const far = Math.abs(d) * r;
    // (Going back to their seat they walk: no running, no dust.)
    const running = !walkOnly && (w.running ? far > RUN_UNTIL : far > RUN_FROM);
    const most = (running ? RUN_SPEED : WALK_SPEED) / Math.max(0.5, r);
    // The pace they'd like: full speed, easing off as they near it.
    const want = Math.sign(d) * Math.min(most, Math.abs(d) / ARRIVE_S);
    const v = w.v + (want - w.v) * easeStep(dt, ACCEL_MS);
    let turn = w.turn + v * s;
    // Never past it.
    if ((w.goal - turn) * d < 0) turn = w.goal;
    return { ...w, turn, v: turn === w.goal ? 0 : v, running: running && turn !== w.goal };
}

/** Home and still: the walk is over. */
export const walkDone = (w: Walk) => w.goal === 0 && Math.abs(w.turn) < 0.002 && Math.abs(w.v) < 0.01;

/**
 * Where someone `turn` round the table from their `seat` stands: as far out from the edge (plus `clear`)
 * as the seat is, and WALK_OUT further once they're well away from it.
 */
export function walkAt(seat: XZ, turn: number, hw: number, hd: number, clear: number, wide = 0): XZ {
    const W = hw + clear, D = hd + clear;
    // How far the seat is from the table's edge (plus the clearance): straight out along a side, or from a corner.
    const out0 = Math.hypot(Math.max(0, Math.abs(seat.x) - W), Math.max(0, Math.abs(seat.z) - D));
    const away = Math.min(1, Math.abs(turn) / OUT_BY);
    const a = Math.atan2(seat.z, seat.x) + turn;
    const r = roundedEdge(a, W, D, out0 + WALK_OUT * away * away * (3 - 2 * away) + wide);
    return { x: Math.cos(a) * r, z: Math.sin(a) * r };
}

/**
 * How far from the middle, in the direction `a`, is the line `out` from a `w` by `d` (half sizes)
 * rectangle all the way round: straight along its sides, rounded at its corners.
 */
export function roundedEdge(a: number, w: number, d: number, out: number): number {
    const c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a));
    // Through a side (along the long sides, then the ends)?
    if (s > 1e-9 && (c * (d + out)) / s <= w) return (d + out) / s;
    if (c > 1e-9 && (s * (w + out)) / c <= d) return (w + out) / c;
    // Round a corner: where the ray meets the circle `out` about it.
    const b = c * w + s * d;
    return b + Math.sqrt(Math.max(0, b * b - (w * w + d * d - out * out)));
}

/**
 * The walk's sway: a gentle bob and lean as they go (`pace`: their speed over walking speed, so 1 is a
 * walk and more is a run; `t` ms keeps time). Running, it's quicker, bouncier steps, leaning in.
 */
export function walkPose(pace: number, t: number): Pose {
    const k = Math.min(1, Math.max(0, pace));
    const run = Math.min(1, Math.max(0, (pace - 1) / (RUN_SPEED / WALK_SPEED - 1)));
    const ph = t / (170 - 60 * run);
    const step = Math.abs(Math.sin(ph));
    return {
        ...REST,
        y: step * (0.05 + 0.1 * run) * k,
        squash: 1 - (1 - step) * (0.04 + 0.08 * run) * k,
        lean: (0.12 + 0.28 * run) * k,
        tilt: Math.sin(ph) * (0.05 + 0.04 * run) * k,
        eyes: 1 + 0.3 * run,
    };
}

/** When a runner's foot comes down (`t` ms, `pace` as for walkPose): every half stride. */
export const footfall = (pace: number, t: number) => Math.floor(t / (Math.PI * (170 - 60 * Math.min(1, Math.max(0, (pace - 1) / (RUN_SPEED / WALK_SPEED - 1))))));

/**
 * How far someone sitting at `at` steps aside (in toward the table) for someone `d` away going past,
 * and how wide the one going past swings round them: nothing at `reach` or further, most when right on them.
 */
export const makeRoom = (d: number, reach: number) => {
    const k = Math.min(1, Math.max(0, 1 - d / reach));
    return k * k * (3 - 2 * k);
};
/** How far a seated figure steps in toward the table, at most, and how much wider a walker swings round them. */
export const STEP_ASIDE = 0.35, SWING_WIDE = 0.3;

/**
 * Which way to set off after someone round the table (a chase): along the edge, the shorter way round to
 * them, as an unscaled x/z direction from `seat`. Null when they're close by round the table: then
 * there's no table between, so straight at them is fine.
 */
export function headingRound(seat: XZ, them: XZ, hw: number, hd: number, clear: number): XZ | null {
    const d = Math.atan2(them.z, them.x) - Math.atan2(seat.z, seat.x);
    const turn = Math.atan2(Math.sin(d), Math.cos(d));
    if (Math.abs(turn) <= 0.25) return null;
    const ahead = walkAt(seat, Math.sign(turn) * Math.min(Math.abs(turn), 0.4), hw, hd, clear);
    return { x: ahead.x - seat.x, z: ahead.z - seat.z };
}

/**
 * How far along the walk's path (round the table, walkAt) one radian of turn goes at `turn`: the path's
 * own length per radian there, so a walker's speed can be kept even along it (a turn's worth is longer
 * on the long sides and round the ends, where the path is further out, than mid-side).
 */
export function pathStretch(seat: XZ, turn: number, hw: number, hd: number, clear: number): number {
    const e = 0.01;
    const a = walkAt(seat, turn - e, hw, hd, clear), b = walkAt(seat, turn + e, hw, hd, clear);
    return Math.max(0.5, Math.hypot(b.x - a.x, b.z - a.z) / (2 * e));
}
