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
};

/**
 * One step of the walk (`dt` ms) toward its goal, at most WALK_SPEED along the rug at `r` from the
 * middle; slowing for the last stretch, so they arrive gently rather than stop dead.
 */
export function stepWalk(w: Walk, dt: number, r: number): Walk {
    const s = Math.max(0, dt) / 1000;
    const d = w.goal - w.turn;
    const most = WALK_SPEED / Math.max(0.5, r);
    // The pace they'd like: full speed, easing off as they near it.
    const want = Math.sign(d) * Math.min(most, Math.abs(d) / ARRIVE_S);
    const v = w.v + (want - w.v) * easeStep(dt, ACCEL_MS);
    let turn = w.turn + v * s;
    // Never past it.
    if ((w.goal - turn) * d < 0) turn = w.goal;
    return { ...w, turn, v: turn === w.goal ? 0 : v };
}

/** Home and still: the walk is over. */
export const walkDone = (w: Walk) => w.goal === 0 && Math.abs(w.turn) < 0.002 && Math.abs(w.v) < 0.01;

/**
 * Where someone `turn` round the table from their `seat` stands: as far out from the edge (plus `clear`)
 * as the seat is, and WALK_OUT further once they're well away from it.
 */
export function walkAt(seat: XZ, turn: number, hw: number, hd: number, clear: number): XZ {
    const W = hw + clear, D = hd + clear;
    // How far the seat is from the table's edge (plus the clearance): straight out along a side, or from a corner.
    const out0 = Math.hypot(Math.max(0, Math.abs(seat.x) - W), Math.max(0, Math.abs(seat.z) - D));
    const away = Math.min(1, Math.abs(turn) / OUT_BY);
    const a = Math.atan2(seat.z, seat.x) + turn;
    const r = roundedEdge(a, W, D, out0 + WALK_OUT * away * away * (3 - 2 * away));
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

/** The walk's sway: a gentle bob and lean as they go (`pace` 0..1 of walking speed; `t` ms keeps time). */
export function walkPose(pace: number, t: number): Pose {
    const k = Math.min(1, Math.max(0, pace));
    const step = Math.abs(Math.sin(t / 170));
    return { ...REST, y: step * 0.05 * k, squash: 1 - (1 - step) * 0.04 * k, lean: 0.12 * k, tilt: Math.sin(t / 170) * 0.05 * k };
}
