import { describe, expect, it } from 'vitest';
import {
    BOT_CURSOR_STEP_MS, ease, fidget, idleBeat, makeReach, planBeat, reachAt, reachDuration, rock, sampleBeat, tapOnlyFidget,
    type Vec3,
} from '../src/components/table3d/botCursor';

/** A repeatable random(). */
const seeded = (seed = 1) => () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
};
const near = (a: Vec3, b: Vec3, d = 1e-6) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < d;
const flat = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[2] - b[2]);
/** How far a point is to the side of the line from a to b. */
const offLine = (a: Vec3, b: Vec3, p: Vec3) => {
    const dx = b[0] - a[0], dz = b[2] - a[2];
    return Math.abs((p[0] - a[0]) * dz - (p[2] - a[2]) * dx) / Math.hypot(dx, dz);
};
/** How far along the line from a to b a point is (0 at a, 1 at b). */
const along = (a: Vec3, b: Vec3, p: Vec3) => {
    const dx = b[0] - a[0], dz = b[2] - a[2];
    return ((p[0] - a[0]) * dx + (p[2] - a[2]) * dz) / (dx * dx + dz * dz);
};

describe("a demo bot's pointer", () => {
    it('eases: starts and stops gently', () => {
        expect(ease(0)).toBe(0);
        expect(ease(1)).toBe(1);
        expect(ease(0.5)).toBeCloseTo(0.5);
        // Slow at both ends, fast in the middle.
        expect(ease(0.1)).toBeLessThan(0.02);
        expect(ease(0.9)).toBeGreaterThan(0.98);
        expect(ease(0.55) - ease(0.45)).toBeGreaterThan(0.15);
    });

    it('takes longer to go farther, but never longer than the beat allows', () => {
        const o: Vec3 = [0, 0, 0];
        expect(reachDuration(o, [3, 0, 0], 5000)).toBeGreaterThan(reachDuration(o, [1, 0, 0], 5000));
        expect(reachDuration(o, [30, 0, 0], 700)).toBe(700);
        expect(reachDuration(o, [0.01, 0, 0], 5000)).toBeGreaterThanOrEqual(320);
    });

    it('reaches a gift along a slight curve, goes a little past it, and settles exactly on it', () => {
        for (let seed = 1; seed < 40; seed++) {
            const from: Vec3 = [-2, 0.05, 1.5], to: Vec3 = [1, 0.4, -0.5];
            const r = makeReach(from, to, 1000, 900, seeded(seed));
            expect(near(reachAt(r, 1000), from, 0.001)).toBe(true);
            expect(near(reachAt(r, r.start + r.duration), to)).toBe(true);
            expect(near(reachAt(r, r.start + r.duration + 500), to)).toBe(true);
            const path: Vec3[] = [];
            for (let t = r.start; t <= r.start + r.duration; t += 10) path.push(reachAt(r, t));
            // Bowed out to one side, by a little (not a straight line, not a loop).
            const bow = Math.max(...path.map(p => offLine(from, to, p)));
            const len = flat(from, to);
            expect(bow).toBeGreaterThan(0.03 * len);
            expect(bow).toBeLessThan(0.25 * len);
            // Past the target, then back.
            const furthest = Math.max(...path.map(p => along(from, to, p)));
            expect(furthest).toBeGreaterThan(1.01);
            expect(furthest).toBeLessThan(1.1);
        }
    });

    it('moves smoothly: no jumps between updates, slow at the start and the end', () => {
        const from: Vec3 = [-2, 0, 1], to: Vec3 = [1.5, 0.3, -1];
        const r = makeReach(from, to, 0, 1000, seeded(7));
        const steps: number[] = [];
        for (let t = 0; t < r.duration; t += BOT_CURSOR_STEP_MS) steps.push(flat(reachAt(r, t), reachAt(r, t + BOT_CURSOR_STEP_MS)));
        const fastest = Math.max(...steps);
        expect(fastest).toBeLessThan(flat(from, to) * 0.3);
        expect(steps[0]).toBeLessThan(fastest / 3);
        expect(steps[steps.length - 1]).toBeLessThan(fastest / 2);
    });

    it('trembles a little while it hovers, but stays on the gift', () => {
        const beat = planBeat({ now: 0, from: [-2, 0, 0], target: [1, 0.3, 0], giftId: 'g', windowMs: 1800, random: seeded(3) });
        const arrive = beat.segments[0].end;
        const spots: Vec3[] = [];
        for (let t = arrive + 700; t < arrive + 4000; t += BOT_CURSOR_STEP_MS) spots.push(sampleBeat(beat, t).p);
        expect(new Set(spots.map(p => p.map(n => n.toFixed(3)).join())).size).toBeGreaterThan(spots.length / 2);
        for (const p of spots) expect(flat(p, [1, 0.3, 0])).toBeLessThan(0.08);
    });

    it("gets there in about the first half of the beat, then taps just before the move", () => {
        for (let seed = 1; seed < 30; seed++) {
            const beat = planBeat({ now: 10_000, from: [-3, 0, 2], target: [0.5, 0.2, 0], giftId: 'g', windowMs: 1700, act: 'unwrap', random: seeded(seed) });
            const arrive = beat.segments[0].end;
            expect(arrive - 10_000).toBeLessThanOrEqual(0.5 * 1700 + 220);
            expect(beat.tapAt).not.toBeNull();
            expect(beat.tapAt!).toBeGreaterThan(arrive);
            expect(beat.tapAt!).toBeLessThan(10_000 + 1700);
            expect(beat.tapAt!).toBeGreaterThanOrEqual(10_000 + 1700 - 200);
            // It taps on the gift.
            expect(flat(sampleBeat(beat, beat.tapAt!).p, [0.5, 0.2, 0])).toBeLessThan(0.08);
        }
    });

    it("still gets there and taps when the beat is short (it hurries)", () => {
        const beat = planBeat({ now: 0, from: [-3, 0, 2], target: [2, 0, -1], giftId: 'g', windowMs: 600, act: 'steal', random: seeded(2) });
        expect(beat.tapAt!).toBeGreaterThan(beat.segments[0].end);
        expect(near(sampleBeat(beat, beat.segments[0].end).p, [2, 0, -1])).toBe(true);
    });

    it('only taps on the beat that ends in its move', () => {
        const look = planBeat({ now: 0, from: [0, 0, 0], target: [1, 0, 1], giftId: 'g', windowMs: 1700, random: seeded(4) });
        expect(look.tapAt).toBeNull();
    });

    it('picks a wrapped gift up and shakes it side to side, then puts it down', () => {
        const target: Vec3 = [0.5, 0.3, 0];
        const beat = planBeat({ now: 0, from: [-2, 0, 1], target, giftId: 'box', windowMs: 2300, shake: true, random: seeded(5) });
        expect(beat.wiggle).not.toBeNull();
        const { start, end } = beat.wiggle!;
        expect(start).toBeGreaterThan(beat.segments[0].end);
        expect(end).toBeLessThan(2300 - 200);
        expect(end - start).toBeGreaterThanOrEqual(700);
        expect(sampleBeat(beat, start - 1).holding).toBe(false);
        // Holding it: the hand swings left and right of the gift several times.
        let flips = 0, last = 0;
        for (let t = start; t < end; t += 20) {
            const s = sampleBeat(beat, t);
            expect(s.holding).toBe(true);
            const side = Math.sign(s.p[0] - target[0]);
            if (side && last && side !== last) flips++;
            if (side) last = side;
        }
        expect(flips).toBeGreaterThanOrEqual(4);
        const after = sampleBeat(beat, end + 1);
        expect(after.holding).toBe(false);
        expect(flat(after.p, target)).toBeLessThan(0.05);
    });

    it("doesn't shake when there's no time for it, or when it's about to move", () => {
        const rushed = planBeat({ now: 0, from: [-2, 0, 1], target: [0.5, 0.3, 0], giftId: 'box', windowMs: 700, shake: true, random: seeded(5) });
        expect(rushed.wiggle).toBeNull();
        const moving = planBeat({ now: 0, from: [-2, 0, 1], target: [0.5, 0.3, 0], giftId: 'box', windowMs: 2000, shake: true, act: 'unwrap', random: seeded(5) });
        expect(moving.wiggle).toBeNull();
    });

    it('drifts about near its seat while it waits, and comes in from where it was', () => {
        const home: Vec3 = [0, 0.05, 2];
        const beat = idleBeat(0, [0, 0.05, 2.3], home, seeded(9));
        expect(near(sampleBeat(beat, 0).p, [0, 0.05, 2.3], 0.01)).toBe(true);
        const spots: Vec3[] = [];
        for (let t = 1500; t < 9000; t += 400) spots.push(sampleBeat(beat, t).p);
        for (const p of spots) expect(flat(p, home)).toBeLessThan(0.45);
        expect(Math.max(...spots.map(p => flat(p, home)))).toBeGreaterThan(0.05);
    });

    it('a new beat starts from wherever the pointer is (no jump)', () => {
        const random = seeded(11);
        const first = planBeat({ now: 0, from: [-2, 0, 1], target: [1, 0, 0], giftId: 'a', windowMs: 1700, random });
        const at = sampleBeat(first, 400).p;
        const second = planBeat({ now: 400, from: at, target: [0, 0, -1], giftId: 'b', windowMs: 1700, random });
        expect(near(sampleBeat(second, 400).p, at, 0.001)).toBe(true);
    });

    it('rocks a gift about the depth axis, keeping it a unit rotation', () => {
        const q = rock([0, 0, 0, 1], Math.PI / 2);
        expect(q[2]).toBeCloseTo(Math.SQRT1_2);
        expect(q[3]).toBeCloseTo(Math.SQRT1_2);
        const r = rock([0.1, 0.7, 0.1, 0.7], 0.3);
        expect(Math.hypot(...r)).toBeCloseTo(Math.hypot(0.1, 0.7, 0.1, 0.7));
        expect(rock([0.2, 0.3, 0.4, 0.84], 0)).toEqual([0.2, 0.3, 0.4, 0.84]);
    });
});

describe('a waiting bot fidgets', () => {
    const home: Vec3 = [0, 1, 2];
    const gifts: Vec3[] = [[0.5, 1, 0], [-0.5, 1, 0.2]];
    const seq = (...xs: number[]) => { let i = 0; return () => xs[i++ % xs.length]; };

    it('sometimes rests its hand: no pointer for a few seconds', () => {
        const f = fidget({ now: 1000, from: home, home, gifts, random: seq(0.1, 0.5) });
        expect(f.beat).toBeNull();
        expect(f.nextAt).toBeGreaterThanOrEqual(4000);
        expect(f.nextAt).toBeLessThanOrEqual(9000);
    });

    it('drifts over a gift and lingers there, sometimes tapping it', () => {
        const f = fidget({ now: 0, from: home, home, gifts, random: seq(0.4, 0.5, 0.0, 0.3, 0.5, 0.2) });
        expect(f.beat).not.toBeNull();
        const end = sampleBeat(f.beat!, f.nextAt - 1).p;
        expect(Math.hypot(end[0] - gifts[0][0], end[2] - gifts[0][2])).toBeLessThan(0.1);
        expect(f.beat!.tapAt).not.toBeNull();
        expect(f.beat!.tapAt!).toBeLessThan(f.nextAt);
        expect(f.beat!.wiggle).toBeNull();
    });

    it('otherwise wanders near its seat, coming back in from behind it after a rest', () => {
        const f = fidget({ now: 0, from: null, home, gifts, random: seq(0.9, 0.5) });
        expect(f.beat!.tapAt).toBeNull();
        const start = sampleBeat(f.beat!, 0).p;
        expect(start[2]).toBeGreaterThan(home[2]);
        const later = sampleBeat(f.beat!, f.nextAt - 1).p;
        expect(Math.hypot(later[0] - home[0], later[2] - home[2])).toBeLessThan(0.45);
    });

    it('never taps or picks up when there are no gifts to drift to', () => {
        for (let i = 0; i < 50; i++) {
            const f = fidget({ now: 0, from: home, home, gifts: [], random: Math.random });
            if (f.beat) { expect(f.beat.tapAt).toBeNull(); expect(f.beat.wiggle).toBeNull(); }
        }
    });
});

// Above 16 players a real game doesn't share anyone's hovering, only taps: a waiting bot does the same.
describe('a waiting bot at a big table', () => {
    const gifts: Vec3[] = [[0.5, 1, 0], [-0.5, 1, 0.2]];

    it('only taps now and then, at a gift, within its window', () => {
        const random = seeded(7);
        let taps = 0, now = 0;
        for (let i = 0; i < 2000; i++) {
            const f = tapOnlyFidget({ now, gifts, random });
            expect(f.nextAt - now).toBeGreaterThanOrEqual(1800);
            expect(f.nextAt - now).toBeLessThanOrEqual(4800);
            if (f.tap) {
                taps++;
                expect(gifts.some(g => near(g, f.tap!.at))).toBe(true);
                expect(f.tap.time).toBeGreaterThan(now);
                expect(f.tap.time).toBeLessThan(f.nextAt);
            }
            now = f.nextAt;
        }
        // About as often as a fidgeting bot taps (~18% of its beats): now and then, not constantly.
        expect(taps / 2000).toBeGreaterThan(0.1);
        expect(taps / 2000).toBeLessThan(0.26);
    });

    it('never taps with no gifts on the table', () => {
        const random = seeded(3);
        for (let i = 0; i < 200; i++) expect(tapOnlyFidget({ now: 0, gifts: [], random }).tap).toBeNull();
    });
});
