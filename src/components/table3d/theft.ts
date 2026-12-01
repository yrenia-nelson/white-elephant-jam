import { REST, type Pose } from './emotes';

/**
 * A steal, acted out at the table: the thief scurries round to the one being robbed, grabs the gift (it
 * lifts off their spot into the thief's hands), and dashes back with it held overhead. The one robbed is
 * bowled over as it's grabbed, and everyone else gasps. Like the emotes, it's keyframes over a run
 * (0 to 1), so it's plain numbers and easy to test; the scene moves the pawns and the gift by them.
 */
export const THEFT_MS = 1800;
/** When the thief's hands close on the gift: the robbed one topples, the others gasp, the gift lifts. */
export const THEFT_GRAB = 0.42;
const OUT_END = 0.36, BACK_START = 0.5, BACK_END = 0.86;
/** How high the thief bounds, halfway across (the table top is 0.9 above the floor). */
export const THEFT_LEAP = 1.5;
const LEAP = THEFT_LEAP;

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
    // A great bound over the table on the way (it's in the way), slapstick high.
    pose.y += Math.sin(Math.PI * travel) * LEAP;
    return { travel, facing, carrying: u >= THEFT_GRAB, pose };
}
