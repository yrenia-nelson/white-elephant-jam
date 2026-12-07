import { REST, type Pose } from './emotes';
import { STEAL_STAGES } from '../stealBeats';

/**
 * A steal, acted out at the table: the thief scurries round the table to the one being robbed (never over
 * it), grabs the gift (it
 * lifts off their spot into the thief's hands), and dashes back with it held overhead. The one robbed is
 * bowled over as it's grabbed, and everyone else gasps. Like the emotes, it's keyframes over a run
 * (0 to 1), so it's plain numbers and easy to test; the scene moves the pawns and the gift by them.
 */
export const THEFT_MS = 2000;
/**
 * When the thief's hands close on the gift: the robbed one topples, the others gasp, the gift lifts.
 * On the splash's snatch (STEAL_STAGES.snatch, its sound), so the table and the splash agree.
 */
export const THEFT_GRAB = STEAL_STAGES.snatch / THEFT_MS;
const OUT_END = THEFT_GRAB - 0.07, BACK_START = THEFT_GRAB + 0.08, BACK_END = 0.9;

type XZ = { x: number; z: number };
/** The angle (around the table's middle) half way round the shorter way from `a` to `b`'s difference. */
const shortestTurn = (from: number, to: number) => {
    let d = to - from;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    return d;
};

/** How far the table's edge, `out` beyond it, is from the middle in the direction `a`. */
const edgeAt = (a: number, hw: number, hd: number, out: number) =>
    1 / Math.max(Math.abs(Math.cos(a)) / (hw + out), Math.abs(Math.sin(a)) / (hd + out), 1e-6);

/** The furthest round the table a thief goes: a bit short of a whole lap. */
const MOST_TURN = 2 * Math.PI - 0.4;

/**
 * How far round the table (an angle, signed) from `seat` to `reach`. The shorter way; or, given `near`
 * (the turn it was a moment ago), the way that carries on from that, so a reach that moves past the point
 * opposite the seat doesn't flip the thief to the other side of the table: they keep going the way they set off.
 */
export function turnBetween(seat: XZ, reach: XZ, near?: number): number {
    let d = shortestTurn(Math.atan2(seat.z, seat.x), Math.atan2(reach.z, reach.x));
    if (near === undefined) return d;
    d += 2 * Math.PI * Math.round((near - d) / (2 * Math.PI));
    return Math.max(-MOST_TURN, Math.min(MOST_TURN, d));
}

/**
 * Where a thief stops to grab when they go by their cursor: level with it (the same direction from the
 * table's middle), `out` beyond the table's edge, which is where the seats are. Null if the cursor is too
 * near the middle to say which direction that is.
 */
export function cursorReach(cursor: XZ, hw: number, hd: number, out: number): XZ | null {
    if (Math.hypot(cursor.x, cursor.z) <= 0.3) return null;
    const a = Math.atan2(cursor.z, cursor.x);
    const r = edgeAt(a, hw, hd, out);
    return { x: Math.cos(a) * r, z: Math.sin(a) * r };
}

/** How much of the way to a new target to go in `dt` ms (settling in about `ms`), whatever the frame rate. */
export const easeStep = (dt: number, ms: number) => 1 - Math.exp(-Math.max(0, dt) / ms);

/**
 * Where the thief is, `travel` (0..1) of the way from their seat to beside the one robbed: round the table,
 * never across it. The shorter way, unless `turn` says how far round to go (see turnBetween). The table is
 * `hw` by `hd` (half its width and depth) about the middle; the path keeps `clear` outside its edge, and
 * follows the edge (as far out from it as the seat and the reach are), so it stays on the rug at the corners.
 */
export function aroundTable(seat: XZ, reach: XZ, travel: number, hw: number, hd: number, clear: number, turn?: number): XZ {
    const t = clamp01(travel);
    const a0 = Math.atan2(seat.z, seat.x), a1 = Math.atan2(reach.z, reach.x);
    const a = a0 + (turn ?? shortestTurn(a0, a1)) * t;
    // How far out from the edge (plus the clearance) each end is.
    const out0 = Math.hypot(seat.x, seat.z) - edgeAt(a0, hw, hd, clear);
    const out1 = Math.hypot(reach.x, reach.z) - edgeAt(a1, hw, hd, clear);
    const r = edgeAt(a, hw, hd, clear) + Math.max(0, out0 + (out1 - out0) * t);
    return { x: Math.cos(a) * r, z: Math.sin(a) * r };
}

/** Beside the one robbed, a step round the table toward the thief's side (where the thief stops to grab). */
export function besideVictim(seat: XZ, victim: XZ, step: number): XZ {
    const av = Math.atan2(victim.z, victim.x);
    const rv = Math.hypot(victim.x, victim.z) || 1;
    const turn = shortestTurn(av, Math.atan2(seat.z, seat.x));
    const a = av + Math.sign(turn || 1) * Math.min(Math.abs(turn) * 0.5, step / rv);
    return { x: Math.cos(a) * rv, z: Math.sin(a) * rv };
}

/** Eases in and out. */
const smooth = (x: number) => x * x * (3 - 2 * x);
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
/** Little hops along the way: `n` of them, `h` high, between `a` and `b`. */
const hops = (u: number, a: number, b: number, n: number, h: number) =>
    u <= a || u >= b ? 0 : Math.abs(Math.sin(((u - a) / (b - a)) * Math.PI * n)) * h;

export type TheftFrame = {
    /** How far along the way to the one robbed: 0 at the thief's seat, 1 beside the victim. */
    travel: number;
    /** Which way the thief faces: toward the victim, back toward their seat, or the table (at rest). */
    facing: 'victim' | 'seat' | 'table';
    /** The gift is in the thief's hands (it follows them, overhead). */
    carrying: boolean;
    /** The thief's body: hops, squash and lean, as an emote pose. */
    pose: Pose;
};

/** The theft at time u (0..1). */
export function theftAt(u: number): TheftFrame {
    u = clamp01(u);
    const pose: Pose = { ...REST };
    let travel = 0;
    let facing: TheftFrame['facing'] = 'table';
    if (u < 0.06) {
        // A crouch to spring from.
        pose.squash = 1 - 0.3 * smooth(u / 0.06);
        pose.eyes = 0.45;
    } else if (u < OUT_END) {
        // Scurrying over on tiptoe: quick little hops, leaning in, shifty eyes.
        travel = smooth((u - 0.06) / (OUT_END - 0.06));
        facing = 'victim';
        pose.y = hops(u, 0.06, OUT_END, 5, 0.28);
        pose.squash = 0.9 + pose.y * 0.5;
        pose.lean = 0.35;
        pose.eyes = 0.45;
    } else if (u < BACK_START) {
        // The grab: a lunge in, a squash as it's snatched up, a hop as it lifts.
        travel = 1;
        facing = 'victim';
        const g = (u - OUT_END) / (BACK_START - OUT_END);
        pose.lean = 0.35 + 0.3 * Math.sin(Math.PI * g);
        pose.squash = g < 0.5 ? 1 - 0.35 * Math.sin(Math.PI * g) : 1 + 0.25 * Math.sin(Math.PI * g);
        pose.y = g > 0.5 ? 0.35 * Math.sin(Math.PI * (g - 0.5) * 2) : 0;
        pose.eyes = 1.5;
    } else if (u < BACK_END) {
        // The dash back: bigger, faster bounds, leaning hard, eyes wide with glee.
        travel = 1 - smooth((u - BACK_START) / (BACK_END - BACK_START));
        facing = 'seat';
        pose.y = hops(u, BACK_START, BACK_END, 4, 0.45);
        pose.squash = 0.85 + pose.y * 0.6;
        pose.lean = 0.5;
        pose.eyes = 1.3;
    } else {
        // Home: a landing squash that springs back.
        const g = (u - BACK_END) / (1 - BACK_END);
        pose.squash = 1 - 0.3 * Math.sin(Math.PI * g) * (1 - g);
        pose.eyes = 0.35; // smug
    }
    return { travel, facing, carrying: u >= THEFT_GRAB, pose };
}
