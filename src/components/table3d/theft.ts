import { REST, type Pose } from './emotes';
import { STEAL_STAGES } from '../stealBeats';
import type { Getaway, StealFlair } from '../../../shared/stealFlair';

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
    /** The gift, carried: how far above (or below) where it usually rides, and a spin (a juggle). */
    giftLift: number;
    giftSpin: number;
    /** Kicking up dust (a sprint) or skidding (marks on the rug) this frame. */
    dust: boolean;
    skid: boolean;
    /**
     * A bowling ball (the `bowl` getaway): how far along the way to the one robbed it's rolled (0..1, like
     * `travel`), and whether it's still in the thief's hand; null when there's none.
     */
    ball: { travel: number; held: boolean } | null;
};
/** Bowled: the ball leaves the thief's hand, and gets there on the grab (it bowls them over). */
const BOWL_SWING = 0.07, BOWL_RELEASE = 0.17;

/** The getaway's own way home: the travel back (1 at the victim, 0 home) and pose, `k` (0..1) of the way through the dash. */
function dashBack(getaway: Getaway, u: number, k: number, pose: Pose): { travel: number; facing: TheftFrame['facing']; dust: boolean; skid: boolean } {
    switch (getaway) {
        case 'sprint': {
            // Flat out: home in the first three quarters of the dash, quick low strides, leaning hard, dust behind.
            const g = clamp01(k / 0.78);
            pose.y = hops(k, 0, 0.78, 8, 0.18);
            pose.squash = 0.9 + pose.y * 0.6;
            pose.lean = 0.75;
            pose.eyes = 1.5;
            if (k >= 0.78) { pose.lean = 0.75 * (1 - smooth((k - 0.78) / 0.22)); pose.y = 0; }
            return { travel: 1 - (1 - (1 - g) * (1 - g)), facing: 'seat', dust: k < 0.8, skid: false };
        }
        case 'skid': {
            // Runs, then slides the last stretch on their heels, leaning back, wobbling to a stop.
            const travel = 1 - (k < 0.55 ? 0.62 * (k / 0.55) : 0.62 + 0.38 * (1 - (1 - (k - 0.55) / 0.45) ** 2));
            if (k < 0.55) {
                pose.y = hops(k, 0, 0.55, 3, 0.4);
                pose.squash = 0.85 + pose.y * 0.6;
                pose.lean = 0.5;
            } else {
                const g = (k - 0.55) / 0.45;
                pose.lean = -0.4 * (1 - g * g);
                pose.squash = 0.88;
                pose.tilt = g > 0.7 ? Math.sin((g - 0.7) / 0.3 * Math.PI * 3) * 0.18 * (1 - g) * 3 : 0;
            }
            pose.eyes = 1.6;
            return { travel, facing: 'seat', dust: false, skid: k >= 0.55 && k < 0.98 };
        }
        case 'moonwalk': {
            // Backwards, smooth as anything: a glide, a bob in the shoulders, a smug look.
            pose.squash = 1 + Math.sin(k * Math.PI * 8) * 0.05;
            pose.headTilt = Math.sin(k * Math.PI * 4) * 0.2;
            pose.lean = -0.12;
            pose.eyes = 0.3;
            return { travel: 1 - k, facing: 'victim', dust: false, skid: false };
        }
        case 'stagger': {
            // Weighed down: lurching steps, sagging under it, tottering side to side.
            const lurch = k + Math.sin(k * Math.PI * 6) * 0.035 * Math.sin(k * Math.PI);
            pose.squash = 0.8 + Math.abs(Math.sin(k * Math.PI * 6)) * 0.06;
            pose.tilt = Math.sin(k * Math.PI * 3) * 0.28;
            pose.lean = 0.15;
            pose.eyes = 1.3;
            pose.y = hops(k, 0, 1, 6, 0.06);
            return { travel: 1 - clamp01(smooth(lurch)), facing: 'seat', dust: false, skid: false };
        }
        default: {
            // The dash back: bigger, faster bounds, leaning hard, eyes wide with glee.
            pose.y = hops(u, BACK_START, BACK_END, 4, 0.45);
            pose.squash = 0.85 + pose.y * 0.6;
            pose.lean = 0.5;
            pose.eyes = 1.3;
            return { travel: 1 - smooth(k), facing: 'seat', dust: false, skid: false };
        }
    }
}

/**
 * The theft at time u (0..1). `flair` (stealFlair.ts) says how the thief gets home and what happens to the
 * gift on the way (juggled, pocketed); without it, it's the tiptoe over and the bounding dash back.
 */
export function theftAt(u: number, flair?: Pick<StealFlair, 'getaway' | 'gag'>): TheftFrame {
    u = clamp01(u);
    const pose: Pose = { ...REST };
    let travel = 0;
    let facing: TheftFrame['facing'] = 'table';
    let dust = false, skid = false, giftLift = 0, giftSpin = 0;
    let ball: TheftFrame['ball'] = null;
    const bowl = flair?.getaway === 'bowl';
    if (u < 0.06) {
        // A crouch to spring from.
        pose.squash = 1 - 0.3 * smooth(u / 0.06);
        pose.eyes = 0.45;
    } else if (bowl && u < BOWL_RELEASE) {
        // Lining up the shot: a step back, a long swing, and it's away.
        const g = (u - BOWL_SWING + 0.01) / (BOWL_RELEASE - BOWL_SWING + 0.01);
        facing = 'victim';
        pose.lean = g < 0.5 ? -0.25 * smooth(g / 0.5) : -0.25 + 0.85 * smooth((g - 0.5) / 0.5);
        pose.squash = 1 - 0.25 * Math.sin(Math.PI * clamp01(g));
        pose.eyes = 0.45;
        ball = { travel: 0, held: true };
    } else if (bowl && u < OUT_END) {
        // A casual stroll over behind the ball, smug, while it does the work.
        travel = smooth((u - BOWL_RELEASE) / (OUT_END - BOWL_RELEASE)) * 0.92;
        facing = 'victim';
        pose.squash = 1 + Math.sin(u * Math.PI * 22) * 0.04;
        pose.lean = -0.08;
        pose.eyes = 0.35;
        pose.headTilt = 0.2;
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
        const k = (u - BACK_START) / (BACK_END - BACK_START);
        ({ travel, facing, dust, skid } = dashBack(flair?.getaway ?? 'tiptoe', u, k, pose));
        if (flair?.gag === 'juggle') {
            // Tossed up and caught, over and over, spinning.
            giftLift = Math.abs(Math.sin(k * Math.PI * 4)) * 0.7;
            giftSpin = k * Math.PI * 4;
        }
    } else {
        // Home: a landing squash that springs back.
        const g = (u - BACK_END) / (1 - BACK_END);
        pose.squash = 1 - 0.3 * Math.sin(Math.PI * g) * (1 - g);
        pose.eyes = 0.35; // smug
    }
    if (bowl && u >= BOWL_RELEASE && u < THEFT_GRAB + 0.06) {
        // Rolling over, faster as it goes, to land on the grab; then on past them a little.
        const k = (u - BOWL_RELEASE) / (THEFT_GRAB - BOWL_RELEASE);
        ball = { travel: k <= 1 ? k * (0.6 + 0.4 * k) : 1 + (k - 1) * 0.6, held: false };
    }
    // A tiny one is tucked away at the hip, not held up high.
    if (flair?.gag === 'pocket' && u >= THEFT_GRAB) giftLift = -0.9;
    return { travel, facing, carrying: u >= THEFT_GRAB, pose, giftLift, giftSpin, dust, skid, ball };
}
