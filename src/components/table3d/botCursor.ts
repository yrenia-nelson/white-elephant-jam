/**
 * A demo bot's pointer, moving the way a person's hand does: it drifts about near its seat while it
 * thinks, then travels to a gift (a quick start and a soft stop, a slight curve, a little past it and
 * back), hovers there with a bit of tremor, picks a wrapped gift up and wiggles it, and taps to act.
 *
 * The paths are made on each screen, not sent by the server: everyone sits at the front of their own
 * table (seats are placed relative to the viewer), so a bot's seat is somewhere different in each
 * screen's world, and the server only says what the bot looks at and roughly when its next beat is.
 *
 * Pure (no three.js, no DOM): times are milliseconds on any clock, positions are table-world [x, y, z].
 */
import type { BotAct } from '../../../shared/protocol';

export type Vec3 = [number, number, number];
export type Quat = [number, number, number, number];

/** How often the pointer is updated, like a real player's (they send ~12 updates a second). */
export const BOT_CURSOR_STEP_MS = 80;
/** If the server doesn't say when the next beat is. */
export const DEFAULT_BEAT_MS = 1700;

/** Starts and stops gently (a minimum-jerk curve, the way a hand moves to a target). */
export const ease = (t: number) => {
    const x = Math.max(0, Math.min(1, t));
    return x * x * x * (10 - 15 * x + 6 * x * x);
};

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const dist = (a: Vec3, b: Vec3) => Math.hypot(b[0] - a[0], b[2] - a[2]);

/** A small, smooth tremor: a few slow sine waves with their own phases (no two bots shake alike). */
function tremor(seed: number, t: number, amount: number): [number, number] {
    const s = seed * 6.283;
    const x = Math.sin(t / 173 + s) * 0.6 + Math.sin(t / 97 + s * 1.7) * 0.4;
    const z = Math.sin(t / 151 + s * 2.3) * 0.6 + Math.sin(t / 83 + s * 0.6) * 0.4;
    return [x * amount, z * amount];
}

/** One trip from one point to another. */
export type Reach = {
    from: Vec3;
    to: Vec3;
    start: number;
    duration: number;
    /** Sideways bow of the path, as a fraction of its length (signed: left or right of the line). */
    bend: number;
    /** How far past the target it goes before settling back, as a fraction of the trip. */
    overshoot: number;
    seed: number;
};

/** How long a trip takes: longer for farther, within what the beat allows. */
export function reachDuration(from: Vec3, to: Vec3, maxMs: number): number {
    const d = dist(from, to);
    return Math.round(Math.max(Math.min(320, maxMs), Math.min(maxMs, 380 + 230 * d)));
}

export function makeReach(from: Vec3, to: Vec3, start: number, maxMs: number, random: () => number): Reach {
    return {
        from, to, start,
        duration: reachDuration(from, to, maxMs),
        bend: (random() < 0.5 ? -1 : 1) * (0.06 + random() * 0.12),
        overshoot: dist(from, to) < 0.25 ? 0 : 0.03 + random() * 0.05,
        seed: random(),
    };
}

/**
 * Where a trip has got to. It covers ~80% of its time heading a little past the target, then settles
 * back on it; the bow and the tremor fade out as it arrives, so it ends exactly on the target.
 */
export function reachAt(r: Reach, now: number): Vec3 {
    const t = r.duration > 0 ? Math.max(0, Math.min(1, (now - r.start) / r.duration)) : 1;
    const main = 0.8;
    const s = r.overshoot === 0
        ? ease(t)
        : t < main ? ease(t / main) * (1 + r.overshoot) : 1 + r.overshoot * (1 - ease((t - main) / (1 - main)));
    const [fx, fy, fz] = r.from, [tx, ty, tz] = r.to;
    const dx = tx - fx, dz = tz - fz;
    const len = Math.hypot(dx, dz) || 1;
    // Bowed out sideways, most in the middle of the trip.
    const bow = Math.sin(Math.PI * Math.min(1, s)) * r.bend * len;
    const [jx, jz] = tremor(r.seed, now, 0.02 * Math.sin(Math.PI * t));
    return [
        fx + dx * s + (-dz / len) * bow + jx,
        lerp(fy, ty, Math.min(1, s)),
        fz + dz * s + (dx / len) * bow + jz,
    ];
}

/** Hovering near a point while thinking: a slow, wandering drift (bigger when idle, small over a gift). */
export function driftAt(center: Vec3, seed: number, now: number, radius: number): Vec3 {
    const s = seed * 6.283;
    const x = Math.sin(now / 1100 + s) * 0.6 + Math.sin(now / 1730 + s * 2.1) * 0.4;
    const z = Math.sin(now / 1370 + s * 1.3) * 0.6 + Math.cos(now / 2210 + s * 0.7) * 0.4;
    const [jx, jz] = tremor(seed, now, 0.012);
    return [center[0] + x * radius + jx, center[1], center[2] + z * radius + jz];
}

/** Shaking a gift it's holding: a quick side-to-side, ~4.5 times a second, easing in and out. */
export function wiggleAt(center: Vec3, start: number, duration: number, now: number): { p: Vec3; lift: number; tilt: number } {
    const t = Math.max(0, Math.min(1, (now - start) / Math.max(1, duration)));
    const env = Math.sin(Math.PI * t);
    const swing = Math.sin(((now - start) / 1000) * 2 * Math.PI * 4.5);
    return {
        p: [center[0] + 0.14 * env * swing, center[1] + 0.25 * Math.min(1, t * 6, (1 - t) * 6), center[2]],
        lift: 0.25 * Math.min(1, t * 6, (1 - t) * 6),
        tilt: 0.22 * env * swing,
    };
}

/** Turns a resting gift's rotation a little about the table's depth axis (it rocks as it's shaken). */
export function rock(q: Quat, angle: number): Quat {
    const [bx, by, bz, bw] = q;
    const s = Math.sin(angle / 2), c = Math.cos(angle / 2);
    // (0, 0, s, c) * q
    return [c * bx - s * by, c * by + s * bx, c * bz + s * bw, c * bw - s * bz];
}

/** A part of a beat. */
export type Segment =
    | { kind: 'reach'; start: number; end: number; reach: Reach }
    | { kind: 'hover'; start: number; end: number; at: Vec3; seed: number; radius: number }
    | { kind: 'wiggle'; start: number; end: number; at: Vec3 };

/** What the pointer does between one thing a bot says and the next. */
export type Beat = {
    segments: Segment[];
    /** When it taps (to make its move), if this beat ends in one. */
    tapAt: number | null;
    /** When it holds the gift up and shakes it. */
    wiggle: { giftId: string; start: number; end: number } | null;
};

export type BeatInput = {
    now: number;
    /** Where the pointer is now. */
    from: Vec3;
    /** Where it goes: the gift it's thinking about (null: it just mulls it over where it is). */
    target: Vec3 | null;
    giftId: string | null;
    /** About when the next thing happens (another thought, or its move). */
    windowMs?: number;
    shake?: boolean;
    act?: BotAct;
    random: () => number;
};

/** How long anything lasts when it has no end (until the next beat replaces it). */
const FOREVER = 60_000;

/**
 * Plans one beat: travel there in time to linger (about the first half of the beat), shake the gift
 * if it's picking it up, and if this beat ends in its move, tap just before the move comes.
 */
export function planBeat(input: BeatInput): Beat {
    const { now, from, target, random } = input;
    const windowMs = Math.max(400, input.windowMs ?? DEFAULT_BEAT_MS);
    const seed = random();
    if (!target) {
        return { segments: [{ kind: 'hover', start: now, end: now + FOREVER, at: from, seed, radius: 0.18 }], tapAt: null, wiggle: null };
    }
    // A moment to read the thought before the hand goes (a person decides, then reaches).
    const delay = Math.round(80 + random() * 140);
    // Quicker when it's going to pick the gift up and shake it (its beat is longer, to fit the shake).
    const reach = makeReach(from, target, now + delay, windowMs * (input.shake ? 0.35 : 0.5), random);
    const arrive = reach.start + reach.duration;
    const segments: Segment[] = [{ kind: 'reach', start: now, end: arrive, reach }];
    let at = arrive;
    let wiggle: Beat['wiggle'] = null;
    const end = now + windowMs;
    if (input.shake && input.giftId && !input.act) {
        const start = at + 120;
        const length = Math.min(1000, end - 260 - start);
        if (length >= 450) {
            segments.push({ kind: 'hover', start: at, end: start, at: target, seed, radius: 0.02 });
            segments.push({ kind: 'wiggle', start, end: start + length, at: target });
            wiggle = { giftId: input.giftId, start, end: start + length };
            at = start + length;
        }
    }
    segments.push({ kind: 'hover', start: at, end: at + FOREVER, at: target, seed, radius: 0.035 });
    // The tap: just before the move comes in, but never before it's got there and settled.
    const tapAt = input.act ? Math.max(arrive + 220, end - 200) : null;
    return { segments, tapAt, wiggle };
}

/** Idling at its seat until it has something to look at. */
export function idleBeat(now: number, from: Vec3, home: Vec3, random: () => number): Beat {
    const seed = random();
    if (dist(from, home) < 0.02) return { segments: [{ kind: 'hover', start: now, end: now + FOREVER, at: home, seed, radius: 0.3 }], tapAt: null, wiggle: null };
    const reach = makeReach(from, home, now, 900, random);
    const arrive = reach.start + reach.duration;
    return {
        segments: [
            { kind: 'reach', start: now, end: arrive, reach },
            { kind: 'hover', start: arrive, end: arrive + FOREVER, at: home, seed, radius: 0.3 },
        ],
        tapAt: null, wiggle: null,
    };
}

/** Where the pointer is at a moment of a beat, and whether it's holding something. */
export function sampleBeat(beat: Beat, now: number): { p: Vec3; holding: boolean; tilt: number } {
    const seg = beat.segments.find(s => now < s.end) ?? beat.segments[beat.segments.length - 1];
    if (seg.kind === 'reach') return { p: reachAt(seg.reach, now), holding: false, tilt: 0 };
    if (seg.kind === 'wiggle') {
        const w = wiggleAt(seg.at, seg.start, seg.end - seg.start, now);
        return { p: w.p, holding: true, tilt: w.tilt };
    }
    // Eases from the exact spot it arrived at into its drift, so there's no jump.
    const settle = ease(Math.min(1, (now - seg.start) / 600));
    const d = driftAt(seg.at, seg.seed, now, seg.radius);
    return { p: [lerp(seg.at[0], d[0], settle), seg.at[1], lerp(seg.at[2], d[2], settle)], holding: false, tilt: 0 };
}

/** What a waiting bot's pointer does next, and when it picks again. */
export type Fidget = { beat: Beat | null; nextAt: number };

/**
 * A bot that's waiting its turn fidgets like a person at the table: it wanders about near its seat,
 * drifts over a gift and lingers (sometimes tapping it, the way people click while they wait), or rests
 * its hand (no pointer) for a while. `beat` null means resting. Pure: the caller asks again at `nextAt`.
 */
export function fidget(input: { now: number; from: Vec3 | null; home: Vec3; gifts: Vec3[]; random: () => number }): Fidget {
    const { now, home, gifts, random } = input;
    const roll = random();
    if (roll < 0.2) return { beat: null, nextAt: now + 3000 + random() * 5000 };
    const windowMs = 1800 + random() * 3000;
    // It comes back in from behind its seat after a rest.
    const from = input.from ?? [home[0] * 1.08, home[1], home[2] * 1.08];
    if (roll < 0.65 && gifts.length) {
        const target = gifts[Math.floor(random() * gifts.length) % gifts.length];
        const beat = planBeat({ now, from, target, giftId: null, windowMs, random });
        // Now and then it taps the gift it's over (only a ripple: it isn't its turn).
        const arrive = beat.segments[0].end;
        if (random() < 0.4) beat.tapAt = arrive + 250 + random() * Math.max(0, windowMs - arrive + now - 500);
        return { beat, nextAt: now + windowMs };
    }
    return { beat: idleBeat(now, from, home, random), nextAt: now + windowMs };
}

/** A waiting bot's tap at a gift, with no pointer shown (see tapOnlyFidget). */
export type FidgetTap = { tap: { at: Vec3; time: number } | null; nextAt: number };

/**
 * A waiting bot at a big table (more players than share their hovering: see hoverShared in
 * shared/protocol.ts). A real game that size shows nobody's pointer wandering, only their taps, so a
 * bot shows only that: now and then a tap at a gift (a faint ripple), about as often as fidget taps.
 */
export function tapOnlyFidget(input: { now: number; gifts: Vec3[]; random: () => number }): FidgetTap {
    const { now, gifts, random } = input;
    const windowMs = 1800 + random() * 3000;
    if (!gifts.length || random() >= 0.18) return { tap: null, nextAt: now + windowMs };
    const at = gifts[Math.floor(random() * gifts.length) % gifts.length];
    return { tap: { at, time: now + 300 + random() * (windowMs - 600) }, nextAt: now + windowMs };
}
