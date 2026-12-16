import { describe, expect, it } from 'vitest';
import { footfall, headingRound, pathStretch, makeRoom, roundedEdge, RUN_FROM, RUN_SPEED, stepWalk, walkAt, walkDone, walkPose, WALK_OUT, WALK_SPEED, type Walk } from '../src/components/table3d/walk';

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
        // (Not far: 2 along the rug, a walk.)
        let w: Walk = { turn: 0, v: 0, goal: 0.8 };
        let fastest = 0, prev = 0;
        for (let i = 0; i < 400; i++) {
            w = stepWalk(w, 16, r);
            fastest = Math.max(fastest, Math.abs(w.v) * r);
            expect(w.turn).toBeLessThanOrEqual(0.8 + 1e-9);
            expect(w.running).toBeFalsy();
            expect(w.turn).toBeGreaterThanOrEqual(prev); // never back and forth
            prev = w.turn;
        }
        expect(w.turn).toBeCloseTo(0.8, 3);
        expect(fastest).toBeLessThanOrEqual(WALK_SPEED + 1e-6);
        expect(fastest).toBeGreaterThan(WALK_SPEED * 0.6);
        // The first step is a gentle start, not full speed.
        expect(Math.abs(stepWalk({ turn: 0, v: 0, goal: 0.8 }, 16, r).v) * r).toBeLessThan(WALK_SPEED * 0.2);
    });

    it('runs a long way round, slowing to a walk for the last of it', () => {
        const r = 2.5;
        let w: Walk = { turn: 0, v: 0, goal: -2.4 }; // 6 along the rug
        let fastest = 0, ranAt = -1, walkedAt = -1;
        for (let i = 0; i < 600 && w.turn !== w.goal; i++) {
            w = stepWalk(w, 16, r);
            fastest = Math.max(fastest, Math.abs(w.v) * r);
            if (w.running && ranAt < 0) ranAt = i;
            if (ranAt >= 0 && !w.running && walkedAt < 0) walkedAt = i;
            expect(w.turn).toBeGreaterThanOrEqual(-2.4 - 1e-9);
        }
        expect(ranAt).toBe(0);
        expect(fastest).toBeGreaterThan(WALK_SPEED * 1.5);
        expect(fastest).toBeLessThanOrEqual(RUN_SPEED + 1e-6);
        // A walk for the last stretch (under RUN_FROM to go), and there.
        expect(walkedAt).toBeGreaterThan(0);
        expect(w.turn).toBeCloseTo(-2.4, 3);
        // Not far enough to run.
        expect(stepWalk({ turn: 0, v: 0, goal: (RUN_FROM * 0.9) / r }, 16, r).running).toBe(false);
    });

    it('a seated figure makes room for someone going right past, and none for someone well away', () => {
        expect(makeRoom(0, 1.5)).toBe(1);
        expect(makeRoom(1.5, 1.5)).toBe(0);
        expect(makeRoom(3, 1.5)).toBe(0);
        expect(makeRoom(0.5, 1.5)).toBeGreaterThan(makeRoom(1, 1.5));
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
        // Running: bouncier, quicker steps, leaning in.
        const run = RUN_SPEED / WALK_SPEED;
        expect(walkPose(run, 85 * Math.PI).y).toBeGreaterThan(going.y);
        expect(walkPose(run, 0).lean).toBeGreaterThan(walkPose(1, 0).lean);
        expect(footfall(run, 1000)).toBeGreaterThan(footfall(1, 1000));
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

describe('a chase sets off round the table, not over it', () => {
    const hw = 3, hd = 1.6, clear = 0.55, out = 0.9;
    const seatAt = (a: number) => { const r = roundedEdge(a, hw, hd, out); return { x: Math.cos(a) * r, z: Math.sin(a) * r }; };
    const onTable = (p: { x: number; z: number }) => Math.abs(p.x) < hw && Math.abs(p.z) < hd;
    it('a chase step (1.1 along its heading) never lands on the table, for anyone chasing anyone', () => {
        for (let i = 0; i < 24; i++) for (let j = 0; j < 24; j++) {
            if (i === j) continue;
            const seat = seatAt((i / 24) * 2 * Math.PI), them = seatAt((j / 24) * 2 * Math.PI);
            const h = headingRound(seat, them, hw, hd, clear);
            if (!h) continue; // a neighbour: straight at them
            const n = Math.hypot(h.x, h.z);
            for (const k of [0.25, 0.5, 0.75, 1]) expect(onTable({ x: seat.x + (h.x / n) * 1.1 * k, z: seat.z + (h.z / n) * 1.1 * k })).toBe(false);
        }
    });
    it('straight across is the case it fixes: the straight line would cross the table', () => {
        const seat = seatAt(Math.PI / 2), them = seatAt(-Math.PI / 2);
        const n = Math.hypot(them.x - seat.x, them.z - seat.z);
        expect(onTable({ x: seat.x + ((them.x - seat.x) / n) * 1.1, z: seat.z + ((them.z - seat.z) / n) * 1.1 })).toBe(true);
        expect(headingRound(seat, them, hw, hd, clear)).not.toBeNull();
    });
    it('a neighbour gets no detour', () => {
        expect(headingRound(seatAt(0), seatAt(0.15), hw, hd, clear)).toBeNull();
    });
});

describe('an even pace all the way round', () => {
    it('a full-speed step covers the same length of rug wherever they are round the table', () => {
        const seat = { x: 0, z: 1.6 + 0.85 };
        const lens: number[] = [];
        for (let turn = -2.8; turn <= 2.8; turn += 0.2) {
            const r = pathStretch(seat, turn, 3, 1.6, 0.55);
            const dθ = (RUN_SPEED / r) * 0.016; // a frame at full run
            const a = walkAt(seat, turn, 3, 1.6, 0.55), b = walkAt(seat, turn + dθ, 3, 1.6, 0.55);
            lens.push(Math.hypot(b.x - a.x, b.z - a.z) / 0.016);
        }
        for (const v of lens) expect(v).toBeLessThan(RUN_SPEED * 1.1);
        expect(Math.max(...lens) / Math.min(...lens)).toBeLessThan(1.25);
    });
});
