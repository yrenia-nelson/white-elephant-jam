import { describe, it, expect } from 'vitest';
import { OPENED_GAP, SHAPE_DIMS, SPOT_IN, layoutTable, litterOnTable } from '../src/components/table3d/layout';
import type { Gift } from '../shared/protocol';
import { WRAP_SHAPES, type WrapShape, type WrapSize } from '../shared/wrap';

const players = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `p${i}` }));
const SHAPES: WrapShape[] = [...WRAP_SHAPES];
const SIZES: WrapSize[] = ['pocket', 'shoebox', 'big', 'huge'];
const gifts = (n: number): Gift[] => Array.from({ length: n }, (_, i) => ({
    id: `g${i}`, description: '', submittedById: null, ownerId: null, isUnwrapped: false, stealsLeft: 3,
    wrap: { size: SIZES[(i * 7) % 4], shape: SHAPES[(i * 3) % SHAPES.length] },
}));

describe('3D table layout', () => {
    it('you sit at the front, everyone else around the table in turn order', () => {
        const ps = players(5);
        const l = layoutTable(ps, ps.map(p => p.id), gifts(5), 'p2');
        const me = l.seats.find(s => s.playerId === 'p2')!;
        expect(Math.abs(me.x)).toBeLessThan(1e-9);
        expect(me.z).toBeGreaterThan(0); // toward the camera
        expect(l.seats).toHaveLength(5);
        expect(l.dense).toBe(false);
        for (const s of l.seats) expect(l.spots.get(s.playerId)).toBeDefined();
    });

    it('the table is a long rectangle: seats stand around its edge, opened gifts just inside it', () => {
        for (const n of [2, 4, 8, 12]) {
            const ps = players(n);
            const l = layoutTable(ps, ps.map(p => p.id), [], 'p0');
            expect(l.hw).toBeGreaterThan(l.hd * 1.9); // a folding table's proportions
            for (const s of l.seats) {
                // Outside the table, about the same distance out from its nearest edge.
                const out = Math.hypot(Math.max(0, Math.abs(s.x) - l.hw), Math.max(0, Math.abs(s.z) - l.hd));
                expect(out).toBeCloseTo(0.85, 5);
                const spot = l.spots.get(s.playerId)!;
                expect(Math.abs(spot.x)).toBeLessThan(l.hw - 0.3);
                expect(Math.abs(spot.z)).toBeLessThan(l.hd - 0.3);
            }
        }
        // Two players face each other across the middle.
        const two = layoutTable(players(2), ['p0', 'p1'], [], 'p0');
        expect(two.seats[1].x).toBeCloseTo(0, 5);
        expect(two.seats[1].z).toBeLessThan(0);
    });

    it('a 40-person party fits: seats in two rings, none overlapping, opened gifts ride on seats', () => {
        const ps = players(40);
        const l = layoutTable(ps, ps.map(p => p.id), gifts(40), 'p0');
        expect(l.dense).toBe(true);
        expect(new Set(l.seats.map(s => s.ring))).toEqual(new Set([0, 1]));
        let closest = Infinity;
        for (const a of l.seats) for (const b of l.seats) {
            if (a !== b) closest = Math.min(closest, Math.hypot(a.x - b.x, a.z - b.z));
        }
        // A pawn's base is ~0.96 across at full size.
        expect(closest).toBeGreaterThan(0.9 * l.seats[0].scale);
    });

    it('the pile stays on the table, and nothing rests on a bag, tube or lump', () => {
        for (const n of [1, 6, 20, 60]) {
            const ps = players(n);
            const l = layoutTable(ps, ps.map(p => p.id), gifts(n), 'p0');
            expect(l.pile).toHaveLength(n);
            for (const p of l.pile) {
                expect(Math.abs(p.x) + SHAPE_DIMS[p.shape].r * p.k).toBeLessThan(l.hw);
                expect(Math.abs(p.z) + SHAPE_DIMS[p.shape].r * p.k).toBeLessThan(l.hd);
            }
            for (const top of l.pile.filter(p => p.y > 0)) {
                const under = l.pile.filter(p => p !== top && p.y < top.y
                    && Math.hypot(p.x - top.x, p.z - top.z) < (SHAPE_DIMS[p.shape].r * p.k + SHAPE_DIMS[top.shape].r * top.k) * 0.85);
                expect(under.length).toBeGreaterThan(0);
                for (const u of under) expect(SHAPE_DIMS[u.shape].stackable).toBe(true);
            }
        }
    });

    it('the first pile: gifts side by side, and any on top sit squarely on a bigger box (never half on, tipped)', () => {
        let stackedAt = Infinity;
        for (let n = 1; n <= 40; n++) {
            const ps = players(n);
            const l = layoutTable(ps, ps.map(p => p.id), gifts(n), 'p0');
            const r = (p: (typeof l.pile)[number]) => SHAPE_DIMS[p.shape].r * p.k;
            for (const a of l.pile) for (const b of l.pile) {
                if (a === b || a.y !== b.y) continue;
                // On the same level: no overlap.
                expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThanOrEqual(r(a) + r(b) - 1e-9);
            }
            for (const top of l.pile.filter(p => p.y > 0)) {
                stackedAt = Math.min(stackedAt, n);
                const under = l.pile.find(p => p !== top && p.x === top.x && p.z === top.z && p.y < top.y);
                expect(under, `${top.giftId} at ${n}`).toBeDefined();
                expect(SHAPE_DIMS[under!.shape].stackable).toBe(true);
                expect(r(under!)).toBeGreaterThan(r(top));
            }
        }
        // A party's worth of gifts all fit on the table.
        expect(stackedAt).toBeGreaterThan(12);
    });

    it('the pile stays clear of the opened gifts in front of each seat', () => {
        for (const n of [3, 6, 10, 12]) {
            const ps = players(n);
            const l = layoutTable(ps, ps.map(p => p.id), gifts(n), 'p0');
            for (const p of l.pile) {
                for (const spot of l.spots.values()) {
                    // The open box is ~0.66 across.
                    expect(Math.hypot(p.x - spot.x, p.z - spot.z)).toBeGreaterThan(SHAPE_DIMS[p.shape].r * p.k + 0.33);
                }
            }
        }
    });

    it("opened gifts keep a box's width apart, whoever you are, and no nearer the edge", () => {
        for (let n = 2; n <= 12; n++) {
            const ps = players(n);
            for (const me of ps) {
                const l = layoutTable(ps, ps.map(p => p.id), [], me.id);
                const spots = [...l.spots.values()];
                for (const a of spots) {
                    // At a corner too (ten players put two seats either side of one: their boxes ran together).
                    for (const b of spots) if (a !== b) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(OPENED_GAP - 0.01);
                    expect(l.hw - Math.abs(a.x)).toBeGreaterThan(SPOT_IN - 1e-9);
                    expect(l.hd - Math.abs(a.z)).toBeGreaterThan(SPOT_IN - 1e-9);
                }
                // Still in front of its holder: no further along than between two seats.
                for (const s of l.seats) {
                    const spot = l.spots.get(s.playerId)!;
                    expect(Math.hypot(spot.x - s.x, spot.z - s.z)).toBeLessThan(0.85 + SPOT_IN + 0.7);
                }
            }
        }
    });

    it("an opened gift's litter stays on the table: round the gift if there's room, else in under it", () => {
        const hw = 5, hd = 2.3;
        const spots = [{ x: 0, z: hd - SPOT_IN }, { x: hw - SPOT_IN, z: hd - SPOT_IN }, { x: -(hw - SPOT_IN), z: 0.4 }, { x: 1, z: -(hd - SPOT_IN) }];
        for (const at of spots) for (const tuck of [false, true]) for (let i = 0; i < 16; i++) {
            const a = (i / 16) * Math.PI * 2, far = 0.5 + (i % 4) * 0.25, r = 0.14 + (i % 3) * 0.06;
            const off = { x: Math.cos(a) * far, z: Math.sin(a) * far };
            const to = litterOnTable(at, off, r, hw, hd, tuck);
            expect(Math.abs(at.x + to.x) + r).toBeLessThan(hw);
            expect(Math.abs(at.z + to.z) + r).toBeLessThan(hd);
            const wasOn = Math.abs(at.x + off.x) + r < hw - 0.06 && Math.abs(at.z + off.z) + r < hd - 0.06;
            if (wasOn) expect(to).toEqual(off);
            // Moved round the gift, it's as far from it as it was (so not under the box); tucked, no further.
            else if (!tuck) expect(Math.hypot(to.x, to.z)).toBeCloseTo(far, 6);
            else expect(Math.hypot(to.x, to.z)).toBeLessThanOrEqual(far);
        }
    });

    it('the same gifts always land in the same places', () => {
        const ps = players(8);
        const a = layoutTable(ps, ps.map(p => p.id), gifts(8), 'p0');
        const b = layoutTable(ps, ps.map(p => p.id), gifts(8), 'p0');
        expect(a.pile).toEqual(b.pile);
    });
});
