import { describe, expect, it } from 'vitest';
import { roundedEdge, stepWalk, walkAt, walkDone, walkPose, WALK_OUT, WALK_SPEED, type Walk } from '../src/components/table3d/walk';

const HW = 3, HD = 1.6, CLEAR = 0.55;

describe("whoever's up walking round the table after their cursor", () => {
    it('stands at their seat when no way round, and keeps outside the table all the way round', () => {
        const seat = { x: 0, z: HD + 0.85 };
        const home = walkAt(seat, 0, HW, HD, CLEAR);
        expect(home.x).toBeCloseTo(seat.x);
        expect(home.z).toBeCloseTo(seat.z);
        for (let turn = -3; turn <= 3; turn += 0.1) {
            const at = walkAt(seat, turn, HW, HD, CLEAR);
            // Never over the table: outside its edge (plus the clearance) one way or the other.
            expect(Math.abs(at.x) > HW + CLEAR - 1e-6 || Math.abs(at.z) > HD + CLEAR - 1e-6).toBe(true);
        }
    });

    it('steps a little further out once away from their seat (behind the others)', () => {
        const seat = { x: 0, z: HD + 0.85 };
        const near = walkAt(seat, 0.05, HW, HD, CLEAR), away = walkAt(seat, 0.6, HW, HD, CLEAR);
        // Along the near side both are level with the table's edge: z says how far out.
        expect(near.z).toBeLessThan(seat.z + 0.05);
        expect(away.z).toBeCloseTo(seat.z + WALK_OUT, 5);
    });

    it('walks at an easy pace, eases in and out, and arrives without overshooting', () => {
        const r = 2.5;
        let w: Walk = { turn: 0, v: 0, goal: 1.2 };
        let fastest = 0, prev = 0;
        for (let i = 0; i < 400; i++) {
            w = stepWalk(w, 16, r);
            fastest = Math.max(fastest, Math.abs(w.v) * r);
            expect(w.turn).toBeLessThanOrEqual(1.2 + 1e-9);
            expect(w.turn).toBeGreaterThanOrEqual(prev); // never back and forth
            prev = w.turn;
        }
        expect(w.turn).toBeCloseTo(1.2, 3);
        expect(fastest).toBeLessThanOrEqual(WALK_SPEED + 1e-6);
        expect(fastest).toBeGreaterThan(WALK_SPEED * 0.6);
        // The first step is a gentle start, not full speed.
        expect(Math.abs(stepWalk({ turn: 0, v: 0, goal: 1.2 }, 16, r).v) * r).toBeLessThan(WALK_SPEED * 0.2);
    });

    it('heads home and is done there', () => {
        let w: Walk = { turn: -0.8, v: 0, goal: 0 };
        for (let i = 0; i < 400 && !walkDone(w); i++) w = stepWalk(w, 16, 2.5);
        expect(walkDone(w)).toBe(true);
        expect(walkDone({ turn: 0.5, v: 0, goal: 0 })).toBe(false);
        expect(walkDone({ turn: 0, v: 0, goal: 0.5 })).toBe(false);
    });

    it('sways only while walking', () => {
        const still = walkPose(0, 1234);
        expect(still.y).toBe(0);
        expect(still.lean).toBe(0);
        const going = walkPose(1, 85 * Math.PI);
        expect(going.y).toBeGreaterThan(0);
        expect(going.y).toBeLessThan(0.1); // calm: a bob, not a hop
    });
});

describe('the line round the table', () => {
    it('is the same distance from the table all the way round (and continuous)', () => {
        const w = 3.55, d = 2.15, out = 0.85;
        let prev: { x: number; z: number } | null = null;
        for (let a = 0; a < 2 * Math.PI; a += 0.01) {
            const r = roundedEdge(a, w, d, out);
            const x = Math.cos(a) * r, z = Math.sin(a) * r;
            const gap = Math.hypot(Math.max(0, Math.abs(x) - w), Math.max(0, Math.abs(z) - d));
            expect(gap).toBeCloseTo(out, 6);
            if (prev) expect(Math.hypot(x - prev.x, z - prev.z)).toBeLessThan(0.1);
            prev = { x, z };
        }
    });
});
