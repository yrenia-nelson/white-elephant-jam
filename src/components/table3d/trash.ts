/**
 * At a big party (13+ players) opened gifts don't stay on the table: their holder keeps what was inside
 * and the wrapping paper is balled up and tossed onto heaps on the floor out past the crowd, one heap
 * near each corner of the room, growing as the game goes on. Plain math, no three.js: where each
 * crumpled ball of paper lies, from the game's state alone (which gifts are open), so every screen
 * (and a rejoin) shows the same heaps.
 */
import type { WrapSize } from '../../../shared/wrap';

export type TrashGift = { id: string; size: WrapSize; paper: string; ribbon: string };
export type TrashBall = { giftId: string; x: number; y: number; z: number; r: number; color: string; spin: number; heap: number };

/** How many balls of paper each size of gift makes. */
export const BALLS_PER_SIZE: Record<WrapSize, number> = { pocket: 2, shoebox: 3, big: 4, huge: 5 };
const GOLDEN = 2.39996;

/** 0..1 from a string, well mixed (ids differing in a digit land far apart). */
const hash = (s: string) => {
    let h = 2166136261;
    for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
    h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b);
    h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
};

/**
 * Where the heaps are, past the seats (`out`: how far the seats reach beyond the table's edge, both
 * rings), where the camera sees them: on a wide screen off each corner of the table (the far two
 * first); on a narrow one (a phone: the table's framed square, with floor showing only behind the far
 * row) in a line behind the far row. In table coordinates (y up, +z toward you).
 */
export function heapSpots(hw: number, hd: number, out: number, wide = true) {
    const past = out + 1.5;
    if (!wide) return [-0.78, 0.78, -0.26, 0.26].map(k => ({ x: k * (hw + out), z: -(hd + out + 1.8) }));
    const at = (sx: number, sz: number) => ({ x: sx * (hw + past * 0.85), z: sz * (hd + past * 0.95) });
    return [at(-1, -1), at(1, -1), at(-1, 1), at(1, 1)];
}

/**
 * The balls of paper, heap by heap: each opened gift's go to one heap (picked from its id), as a mound
 * that spreads and rises as it grows. `floor` is the floor's height. Opened gifts in the order given
 * (the game's own order of its gifts, the same on every screen).
 */
export function trashHeaps(opened: TrashGift[], hw: number, hd: number, out: number, floor: number, wide = true): TrashBall[] {
    const spots = heapSpots(hw, hd, out, wide);
    // The far heaps (behind the crowd, where you look) fill twice as fast as the near ones.
    const pickHeap = (id: string) => {
        const u = hash(`heap:${id}`);
        return u < 1 / 3 ? 0 : u < 2 / 3 ? 1 : u < 5 / 6 ? 2 : 3;
    };
    const perHeap: Array<Array<{ gift: TrashGift; n: number }>> = spots.map(() => []);
    for (const g of opened) {
        const n = BALLS_PER_SIZE[g.size] ?? 3;
        for (let k = 0; k < n; k++) perHeap[pickHeap(g.id)].push({ gift: g, n: k });
    }
    const balls: TrashBall[] = [];
    perHeap.forEach((items, h) => {
        const count = items.length;
        if (!count) return;
        // A mound: wider and taller the more there is in it.
        const radius = 0.3 + 0.11 * Math.sqrt(count);
        const height = 0.08 * Math.sqrt(count);
        items.forEach(({ gift, n }, j) => {
            const u = hash(`${gift.id}:${n}`);
            const r = 0.12 + 0.07 * u;
            const d = radius * Math.sqrt((j + 0.5) / count);
            const a = j * GOLDEN + h;
            const rise = height * (1 - (d / radius) ** 2);
            balls.push({
                giftId: gift.id,
                x: spots[h].x + Math.cos(a) * d,
                z: spots[h].z + Math.sin(a) * d,
                y: floor + r * 0.8 + rise,
                r,
                // Mostly the paper; now and then a ball of its ribbon.
                color: n === 1 ? gift.ribbon : gift.paper,
                spin: u * Math.PI * 2,
                heap: h,
            });
        });
    });
    return balls;
}
