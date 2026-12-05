import { describe, expect, it } from 'vitest';
import { BALLS_PER_SIZE, heapSpots, trashHeaps, type TrashGift } from '../src/components/table3d/trash';

const HW = 5, HD = 2.38, OUT = 0.85, FLOOR = -0.9;
const gifts = (n: number, prefix = 'g'): TrashGift[] =>
    Array.from({ length: n }, (_, i) => ({ id: `${prefix}${i}`, size: (['pocket', 'shoebox', 'big', 'huge'] as const)[i % 4], paper: '#f00', ribbon: '#0f0' }));

describe('trash heaps at a big party', () => {
    it('are the same from the same opened gifts (every screen alike)', () => {
        expect(trashHeaps(gifts(10), HW, HD, OUT, FLOOR)).toEqual(trashHeaps(gifts(10), HW, HD, OUT, FLOOR));
    });

    it('make each gift its balls of paper, and none for no gifts', () => {
        expect(trashHeaps([], HW, HD, OUT, FLOOR)).toEqual([]);
        const g = gifts(8);
        const want = g.reduce((s, x) => s + BALLS_PER_SIZE[x.size], 0);
        expect(trashHeaps(g, HW, HD, OUT, FLOOR)).toHaveLength(want);
    });

    it('lie out past the seats, on (not under) the floor', () => {
        // (On a phone, all behind the far row, where its camera sees floor.)
        for (const b of trashHeaps(gifts(24), HW, HD, OUT, FLOOR, false)) expect(b.z).toBeLessThan(-(HD + OUT));
        for (const b of trashHeaps(gifts(24), HW, HD, OUT, FLOOR)) {
            const outside = Math.abs(b.x) > HW + OUT || Math.abs(b.z) > HD + OUT;
            expect(outside).toBe(true);
            expect(b.y - b.r * 0.8).toBeGreaterThanOrEqual(FLOOR - 1e-9);
        }
    });

    it('spread over all four heaps, and grow as gifts are opened', () => {
        const all = trashHeaps(gifts(24), HW, HD, OUT, FLOOR);
        const per = [0, 1, 2, 3].map(h => all.filter(b => b.heap === h).length);
        for (const n of per) expect(n).toBeGreaterThan(0);
        // A heap only gains balls as more gifts are opened.
        const fewer = trashHeaps(gifts(12), HW, HD, OUT, FLOOR);
        for (const h of [0, 1, 2, 3]) {
            expect(all.filter(b => b.heap === h).length).toBeGreaterThanOrEqual(fewer.filter(b => b.heap === h).length);
        }
        const spots = heapSpots(HW, HD, OUT);
        expect(spots).toHaveLength(4);
    });
});
