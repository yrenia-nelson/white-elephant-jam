import { describe, expect, it } from 'vitest';
import { GAZE, Gaze, aimAt, giftNear, lookFromPresence, type Seat, type Vec3 } from '../src/components/table3d/gaze';

// A seat on the near long side of the table, facing across it (+z).
const seat: Seat = { x: 0, z: -3, yaw: 0, scale: 1, floor: -0.9 };
const at = (p: Vec3) => () => p;
/** Runs a gaze for `ms` at 60 frames a second; returns the last frame. */
const run = (g: Gaze, from: number, ms: number, where: () => Vec3 | null, still = false) => {
    let out = null;
    for (let t = from; t <= from + ms; t += 1000 / 60) out = g.step(t, 1 / 60, seat, where, still);
    return out;
};

describe('aiming at a gift', () => {
    it('turns toward the side the gift is on, matching the glance at whoever is up', () => {
        expect(aimAt(seat, [2, 0, 0]).yaw).toBeGreaterThan(0.3);
        expect(aimAt(seat, [-2, 0, 0]).yaw).toBeLessThan(-0.3);
        expect(Math.abs(aimAt(seat, [0, 0, 0]).yaw)).toBeLessThan(1e-9);
    });
    it('looks down at the table, more for close gifts', () => {
        const near = aimAt(seat, [0, 0, -1.8]).pitch;
        const far = aimAt(seat, [0, 0, 3]).pitch;
        expect(far).toBeGreaterThan(0);
        expect(near).toBeGreaterThan(far);
    });
    it('only turns its head for nearby gifts, and leans in further away, up to a cap', () => {
        expect(aimAt(seat, [0.5, 0, -1.8]).lean).toBe(0);
        const mid = aimAt(seat, [0, 0, 0.5]).lean;
        const far = aimAt(seat, [0, 0, 2.5]).lean;
        expect(mid).toBeGreaterThan(0);
        expect(far).toBeGreaterThan(mid);
        expect(aimAt(seat, [0, 0, 40]).lean).toBeCloseTo(GAZE.MAX_LEAN, 6);
    });
    it('keeps the head within natural limits, even for something behind them', () => {
        for (const p of [[0, 0, -10], [10, 0, -3.1], [-10, 5, -3], [0, -5, -2.9], [0, 9, -2.5]] as Vec3[]) {
            const a = aimAt(seat, p);
            expect(Math.abs(a.yaw)).toBeLessThanOrEqual(GAZE.MAX_YAW);
            expect(a.pitch).toBeLessThanOrEqual(GAZE.MAX_PITCH);
            expect(a.pitch).toBeGreaterThanOrEqual(GAZE.MIN_PITCH);
            expect(Math.hypot(a.lean, a.tilt)).toBeLessThanOrEqual(GAZE.MAX_LEAN + 1e-9);
        }
    });
    it('leans toward the side it looks at', () => {
        const right = aimAt(seat, [4, 0, 1]);
        expect(right.yaw).toBeGreaterThan(0);
        expect(right.tilt).toBeLessThan(0); // rotation.z < 0 tips toward +x
        expect(aimAt(seat, [-4, 0, 1]).tilt).toBeGreaterThan(0);
    });
    it('with reduced motion, turns its head but never leans', () => {
        const a = aimAt(seat, [3, 0, 3], true);
        expect(a.yaw).toBeGreaterThan(0);
        expect(a.lean).toBe(0);
        expect(a.tilt).toBe(0);
    });
    it('works the same from any seat (rotated and scaled)', () => {
        const side: Seat = { x: 7, z: 0, yaw: -Math.PI / 2, scale: 0.8, floor: -0.9 };
        const a = aimAt(side, [7 - 4, 0, 1]); // ahead of them and a little to their right... or left
        expect(Math.abs(a.yaw)).toBeLessThan(0.4);
        expect(a.lean).toBeGreaterThan(0);
    });
});

describe('following a hover', () => {
    it('eases toward the gift instead of snapping, then holds it', () => {
        const g = new Gaze();
        g.set({ giftId: 'g', holdMs: GAZE.HOLD_MS }, 0);
        const first = g.step(0, 1 / 60, seat, at([3, 0, 2]))!;
        expect(first.weight).toBeLessThan(0.2);
        const later = run(g, 0, 700, at([3, 0, 2]))!;
        expect(later.weight).toBeGreaterThan(0.95);
        expect(later.yaw).toBeCloseTo(aimAt(seat, [3, 0, 2]).yaw, 2);
        expect(later.lean).toBeGreaterThan(0);
    });
    it('ignores jitter inside the dead zone', () => {
        const g = new Gaze();
        g.set({ p: [2, 0, 1] }, 0);
        run(g, 0, 600, at([2, 0, 1]));
        const goal = { ...g.goal };
        // A shaky hand: a few centimetres back and forth.
        for (let i = 0; i < 30; i++) {
            const t = 600 + i * 33;
            g.set({ p: [2 + (i % 2 ? 0.05 : -0.05), 0, 1] }, t);
            g.step(t, 1 / 30, seat, () => g.target!.p!);
        }
        expect(g.goal).toEqual(goal);
    });
    it('follows a real move past the dead zone', () => {
        const g = new Gaze();
        g.set({ p: [2, 0, 1] }, 0);
        run(g, 0, 600, at([2, 0, 1]));
        g.set({ p: [-2, 0, 1] }, 600);
        const out = run(g, 600, 800, at([-2, 0, 1]))!;
        expect(out.yaw).toBeLessThan(0);
    });
    it('a bare pointer (no gift) is followed more loosely', () => {
        const g = new Gaze();
        g.set({ p: [0, 0, 1], loose: true }, 0);
        run(g, 0, 600, at([0, 0, 1]));
        const goal = { ...g.goal };
        g.set({ p: [0.5, 0, 1], loose: true }, 600); // ~0.12 rad: past the tight zone, inside the loose one
        run(g, 600, 300, at([0.5, 0, 1]));
        expect(g.goal).toEqual(goal);
    });
    it('lets go about 1.5 s after the pointer stops, and eases back to the usual glance', () => {
        const g = new Gaze();
        g.set({ giftId: 'g' }, 0);
        expect(run(g, 0, GAZE.HOLD_MS - 50, at([3, 0, 2]))!.weight).toBeGreaterThan(0.9);
        const easing = run(g, GAZE.HOLD_MS, 200, at([3, 0, 2]))!;
        expect(easing.weight).toBeLessThan(0.9);
        expect(easing.weight).toBeGreaterThan(0);
        expect(run(g, GAZE.HOLD_MS + 200, 2500, at([3, 0, 2]))).toBeNull();
        expect(g.busy).toBe(false);
    });
    it('another update keeps the look going', () => {
        const g = new Gaze();
        g.set({ giftId: 'g' }, 0);
        run(g, 0, 1000, at([3, 0, 2]));
        g.set({ giftId: 'g' }, 1000);
        expect(run(g, 1000, 1200, at([3, 0, 2]))!.weight).toBeGreaterThan(0.9);
    });
    it('looks away when the pointer leaves, or the gift is gone', () => {
        const g = new Gaze();
        g.set({ giftId: 'g' }, 0);
        run(g, 0, 500, at([3, 0, 2]));
        g.set(null, 500);
        expect(g.target).toBeNull();
        expect(run(g, 500, 2000, at([3, 0, 2]))).toBeNull();
        g.set({ giftId: 'gone' }, 3000);
        g.step(3000, 1 / 60, seat, () => null);
        expect(g.target).toBeNull();
    });
    it('eases away while acting out a reaction, and back after it, without popping', () => {
        const g = new Gaze();
        g.set({ giftId: 'g', holdMs: 10_000 }, 0);
        run(g, 0, 700, at([3, 0, 2]));
        const first = g.step(716, 1 / 60, seat, at([3, 0, 2]), false, true)!;
        expect(first.weight).toBeGreaterThan(0.85); // no snap
        let out = null;
        for (let t = 733; t < 2000; t += 1000 / 60) out = g.step(t, 1 / 60, seat, at([3, 0, 2]), false, true);
        expect(out!.weight).toBeLessThan(0.05);
        expect(g.target).not.toBeNull();
        const back = g.step(2000, 1 / 60, seat, at([3, 0, 2]))!;
        expect(back.weight).toBeLessThan(0.2);
        expect(run(g, 2000, 700, at([3, 0, 2]))!.weight).toBeGreaterThan(0.9);
    });
    it('says which gift it is looking at', () => {
        const g = new Gaze();
        g.set({ giftId: 'g', p: [3, 0, 2] }, 0);
        expect(g.step(0, 1 / 60, seat, at([3, 0, 2]))!.giftId).toBe('g');
    });
    it('with reduced motion, turns straight there without leaning', () => {
        const g = new Gaze();
        g.set({ giftId: 'g' }, 0);
        const out = g.step(0, 1 / 60, seat, at([3, 0, 3]), true)!;
        expect(out.weight).toBe(1);
        expect(out.yaw).toBeCloseTo(aimAt(seat, [3, 0, 3]).yaw, 6);
        expect(out.lean).toBe(0);
    });
});

describe('what pointers mean for looking', () => {
    it('hovering holds a look; taps and pick-ups on a phone are a glance', () => {
        expect(lookFromPresence({ kind: 'move', pointer: 'mouse', p: [1, 0, 1] })).toMatchObject({ holdMs: GAZE.HOLD_MS });
        expect(lookFromPresence({ kind: 'tap', pointer: 'touch', p: [1, 0, 1] })).toMatchObject({ holdMs: GAZE.GLANCE_MS });
        expect(lookFromPresence({ kind: 'grab', pointer: 'touch', giftId: 'g', p: [1, 0, 1] })).toMatchObject({ giftId: 'g', holdMs: GAZE.GLANCE_MS });
        expect(lookFromPresence({ kind: 'leave', pointer: 'mouse' })).toBeNull();
        expect(lookFromPresence({ kind: 'poses', pointer: 'mouse' })).toBeUndefined();
    });
    it('finds the gift under a hover, if it is close enough', () => {
        const gifts: Array<[string, number, number]> = [['a', 0, 0], ['b', 1, 0]];
        expect(giftNear([0.8, 0, 0.1], gifts)).toBe('b');
        expect(giftNear([0.2, 0, 0], gifts)).toBe('a');
        expect(giftNear([4, 0, 4], gifts)).toBeUndefined();
    });
});
