/**
 * Players eyeing gifts: when someone hovers over a gift (or taps or picks one up), their avatar on
 * everyone else's screen turns its head to look at it, and leans in when it's far across the table.
 * Pure maths and a little state per player, no three.js, so it's testable on its own; scene.ts feeds
 * it targets (`setLookTarget`) and reads back how far to turn, nod and lean each frame.
 *
 * Angles are radians in the avatar's own frame: `yaw` turns the head toward +x of where it faces
 * (the same sign as the glance at whoever's up), `pitch` nods it down (+), `lean` tips the body
 * forward about the feet (+), and `tilt` rocks it sideways (three.js rotation.z, so + tips toward -x).
 */
import type { PresenceKind } from '../../../shared/protocol';

export type Vec3 = [number, number, number];
/** What a player is looking at: a gift (followed as it moves), or else a point on the table. */
export type LookTarget = { giftId?: string; p?: Vec3; /** Look away this long after the last update. */ holdMs?: number; /** Just the pointer, no gift: follow it loosely. */ loose?: boolean };
export type Aim = { yaw: number; pitch: number; lean: number; tilt: number };
/** A look this frame: the aim, how much it wins over the usual glance (0..1), and the gift it's on. */
export type Look = Aim & { weight: number; giftId?: string };
/** Where someone's seat is: on the floor at (x, z), facing `yaw` (atan2(dx, dz)), drawn at `scale`. */
export type Seat = { x: number; z: number; yaw: number; scale: number; floor: number };

export const GAZE = {
    /** The head turns at most this far either way, and nods between these (down is +). */
    MAX_YAW: 1.1,
    MIN_PITCH: -0.2,
    MAX_PITCH: 0.55,
    /** Leaning in: none up to NEAR away (a head turn is enough), the most (MAX_LEAN) from FAR on. */
    NEAR: 1.6,
    FAR: 5.5,
    MAX_LEAN: 0.24,
    /** The head's eye height above the floor, at scale 1. */
    EYE: 1.38,
    /** Small changes of aim (a jittery mouse) are ignored: the head holds still. Wider for a bare pointer. */
    DEAD_ZONE: 0.06,
    LOOSE: 2.5,
    /** How quickly the head follows (per second, exponential), and how quickly it lets go. */
    RATE: 7,
    RELAX_RATE: 4,
    /** A hover is held this long after the pointer stops; a tap or a pick-up on a phone is a glance. */
    HOLD_MS: 1500,
    GLANCE_MS: 1200,
    DROP_MS: 800,
} as const;

/** Below this much, a look that's easing away is over (too little to see). */
const SETTLED = 0.02;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
/** Shortest turn from angle a to b. */
const turnTo = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

/** How a seated player turns, nods and leans to look at a point. `still`: reduced motion (no lean). */
export function aimAt(seat: Seat, target: Vec3, still = false): Aim {
    const dx = target[0] - seat.x;
    const dz = target[2] - seat.z;
    const d = Math.hypot(dx, dz);
    const yaw = clamp(turnTo(seat.yaw, Math.atan2(dx, dz)), -GAZE.MAX_YAW, GAZE.MAX_YAW);
    const eye = seat.floor + GAZE.EYE * seat.scale;
    const pitch = clamp(Math.atan2(eye - target[1], Math.max(0.3, d)), GAZE.MIN_PITCH, GAZE.MAX_PITCH);
    if (still) return { yaw, pitch, lean: 0, tilt: 0 };
    // Further away, a bigger lean (eased in, so it grows gently past NEAR), toward where they look.
    const u = clamp((d - GAZE.NEAR) / (GAZE.FAR - GAZE.NEAR), 0, 1);
    const amount = GAZE.MAX_LEAN * u * (2 - u);
    return { yaw, pitch, lean: amount * Math.cos(yaw), tilt: -amount * Math.sin(yaw) * 0.5 };
}

/** The gift nearest a point on the table (in x and z), if one is within reach of it. */
export function giftNear(p: Vec3, gifts: Iterable<[string, number, number]>, reach = 0.7): string | undefined {
    let best: string | undefined;
    let bestD = reach;
    for (const [id, x, z] of gifts) {
        const d = Math.hypot(x - p[0], z - p[2]);
        if (d <= bestD) { best = id; bestD = d; }
    }
    return best;
}

/**
 * What a pointer message means for where that player looks: a target, null (look away now) or
 * undefined (no change: gifts moving on their own beat, say, don't count as looking).
 */
export function lookFromPresence(msg: { kind: PresenceKind; pointer: 'mouse' | 'touch'; p?: Vec3; giftId?: string }): LookTarget | null | undefined {
    switch (msg.kind) {
        case 'leave': return null;
        case 'poses': return undefined;
        case 'move': case 'point': return msg.p ? { p: msg.p, giftId: msg.giftId, holdMs: GAZE.HOLD_MS } : undefined;
        // Phones don't hover: a tap or a pick-up is a short glance at the gift.
        case 'tap': case 'grab':
            return msg.p || msg.giftId ? { p: msg.p, giftId: msg.giftId, holdMs: msg.pointer === 'touch' ? GAZE.GLANCE_MS : GAZE.HOLD_MS } : undefined;
        case 'hold': return { p: msg.p, giftId: msg.giftId, holdMs: GAZE.HOLD_MS };
        case 'drop': return { p: msg.p, giftId: msg.giftId, holdMs: GAZE.DROP_MS };
    }
}

/** Where one player is looking, smoothed: `set` a target, then `step` each frame. */
export class Gaze {
    target: (LookTarget & { until: number }) | null = null;
    /** Where the head is heading (changes only past the dead zone) and where it is now. */
    goal: Aim = { yaw: 0, pitch: 0, lean: 0, tilt: 0 };
    now: Aim = { yaw: 0, pitch: 0, lean: 0, tilt: 0 };
    /** How much this look wins over the usual glance at whoever's up: 0 not at all, 1 fully. */
    weight = 0;
    private fresh = false;

    set(target: LookTarget | null, t: number) {
        if (!target || (!target.p && !target.giftId)) { this.target = null; return; }
        if (!this.target) this.fresh = true;
        else if (target.giftId !== this.target.giftId) this.fresh = !!target.giftId;
        this.target = { ...target, until: t + (target.holdMs ?? GAZE.HOLD_MS) };
    }

    /** Whether there's anything to show (a look, or one still easing away). */
    get busy() { return !!this.target || this.weight > SETTLED; }

    /**
     * One frame: `where` resolves the target to a point (a gift's middle as it is now). Returns the aim
     * and its weight, or null once there's no look left at all. `paused`: something else has the head
     * for now (acting out a reaction): the look eases away, and back once it's done.
     */
    step(t: number, dt: number, seat: Seat, where: (target: LookTarget) => Vec3 | null, still = false, paused = false): Look | null {
        if (this.target && t >= this.target.until) this.target = null;
        const point = this.target ? where(this.target) : null;
        if (this.target && !point) this.target = null;
        if (point && this.target) {
            const aim = aimAt(seat, point, still);
            const zone = GAZE.DEAD_ZONE * (this.target.loose ? GAZE.LOOSE : 1);
            const far = Math.abs(aim.yaw - this.goal.yaw) > zone || Math.abs(aim.pitch - this.goal.pitch) > zone || Math.abs(aim.lean - this.goal.lean) > zone * 0.5;
            // Starting from the usual glance, the weight does the easing: aim straight at it underneath.
            if (this.weight < SETTLED) this.now = { ...aim };
            if (this.fresh || this.weight < SETTLED || far) this.goal = aim;
            this.fresh = false;
        }
        const looking = !!this.target && !paused;
        if (still) {
            this.now = { ...this.goal, lean: 0, tilt: 0 };
            this.weight = looking ? 1 : 0;
        } else {
            const k = 1 - Math.exp(-GAZE.RATE * dt);
            for (const key of ['yaw', 'pitch', 'lean', 'tilt'] as const) this.now[key] += (this.goal[key] - this.now[key]) * k;
            const kw = 1 - Math.exp(-(looking ? GAZE.RATE : GAZE.RELAX_RATE) * dt);
            this.weight += ((looking ? 1 : 0) - this.weight) * kw;
        }
        if (!this.target && this.weight < SETTLED) {
            this.weight = 0;
            return null;
        }
        return { ...this.now, weight: this.weight, giftId: this.target?.giftId };
    }
}
