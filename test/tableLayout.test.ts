import { describe, it, expect } from 'vitest';
import { SHAPE_DIMS, layoutTable } from '../src/components/table3d/layout';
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

    it('the same gifts always land in the same places', () => {
        const ps = players(8);
        const a = layoutTable(ps, ps.map(p => p.id), gifts(8), 'p0');
        const b = layoutTable(ps, ps.map(p => p.id), gifts(8), 'p0');
        expect(a.pile).toEqual(b.pile);
    });
});
