import { describe, expect, it } from 'vitest';
import { heapSpots, trashHeaps, type TrashGift } from '../src/components/table3d/trash';

const HW = 5, HD = 2.38, OUT = 0.85, FLOOR = -0.9;
const gifts = (n: number, prefix = 'g'): TrashGift[] =>
    Array.from({ length: n }, (_, i) => ({ id: `${prefix}${i}`, size: (['pocket', 'shoebox', 'big', 'huge'] as const)[i % 4] }));

describe('heaps of emptied gift boxes at a big party', () => {
    it('are the same from the same opened gifts (every screen alike)', () => {
        expect(trashHeaps(gifts(10), HW, HD, OUT, FLOOR)).toEqual(trashHeaps(gifts(10), HW, HD, OUT, FLOOR));
    });

    it("hold each opened gift's own box, once (none for no gifts)", () => {
        expect(trashHeaps([], HW, HD, OUT, FLOOR)).toEqual([]);
        const items = trashHeaps(gifts(8), HW, HD, OUT, FLOOR);
        expect(items.map(b => b.giftId).sort()).toEqual(gifts(8).map(g => g.id).sort());
    });

    it('lie out past the seats, on (not under) the floor, the outer ones flat and those on top tipped', () => {
        for (const b of trashHeaps(gifts(24), HW, HD, OUT, FLOOR)) {
            expect(Math.abs(b.x) > HW + OUT || Math.abs(b.z) > HD + OUT).toBe(true);
            expect(b.y).toBeGreaterThanOrEqual(FLOOR);
            expect(Math.abs(b.tiltX)).toBeLessThan(0.55);
        }
        // (On a phone, all behind the far row, where its camera sees floor.)
        for (const b of trashHeaps(gifts(24), HW, HD, OUT, FLOOR, false)) expect(b.z).toBeLessThan(-(HD + OUT));
    });

    it('spread over all four heaps, and a heap rises as gifts are opened', () => {
        const all = trashHeaps(gifts(24), HW, HD, OUT, FLOOR);
        for (const h of [0, 1, 2, 3]) expect(all.some(b => b.heap === h)).toBe(true);
        const top = (items: ReturnType<typeof trashHeaps>) => Math.max(...items.map(b => b.y));
        expect(top(all)).toBeGreaterThan(top(trashHeaps(gifts(4), HW, HD, OUT, FLOOR)));
        expect(heapSpots(HW, HD, OUT)).toHaveLength(4);
    });
});
