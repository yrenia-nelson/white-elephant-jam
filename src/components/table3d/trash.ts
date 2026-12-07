/**
 * At a big party (13+ players) opened gifts don't stay on the table: their holder keeps what was inside
 * and the emptied box (or bag, or envelope), its paper torn off, is tossed onto a heap on the floor out
 * past the crowd, growing as the game goes on. Plain math, no three.js: where each gift's box lies, from
 * the game's state alone (which gifts are open), so every screen (and a rejoin) shows the same heaps.
 */
import type { WrapSize } from '../../../shared/wrap';

export type TrashGift = { id: string; size: WrapSize };
/** A gift's box on a heap: where it lies, how it's turned and tipped, how big it's drawn. */
export type TrashItem = { giftId: string; x: number; y: number; z: number; rotY: number; tiltX: number; tiltZ: number; scale: number; heap: number };

/** How much room each size of box takes on a heap (and how it's drawn: a heap's boxes at a big table's seat size). */
export const HEAP_ROOM: Record<WrapSize, number> = { pocket: 0.6, shoebox: 1, big: 1.35, huge: 1.7 };
export const TRASH_SCALE = 0.5;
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
 * The boxes, heap by heap: each opened gift's goes to one heap (picked from its id), as a mound that
 * spreads and rises as it grows (the first on the floor, later ones tipped over on top of them). `floor`
 * is the floor's height. Opened gifts in the order given (the game's own order, the same on every screen).
 */
export function trashHeaps(opened: TrashGift[], hw: number, hd: number, out: number, floor: number, wide = true): TrashItem[] {
    const spots = heapSpots(hw, hd, out, wide);
    // The far heaps (behind the crowd, where you look) fill twice as fast as the near ones.
    const pickHeap = (id: string) => {
        const u = hash(`heap:${id}`);
        return u < 1 / 3 ? 0 : u < 2 / 3 ? 1 : u < 5 / 6 ? 2 : 3;
    };
    const perHeap: TrashGift[][] = spots.map(() => []);
    for (const g of opened) perHeap[pickHeap(g.id)].push(g);
    const items: TrashItem[] = [];
    perHeap.forEach((gifts, h) => {
        const count = gifts.length;
        if (!count) return;
        const room = gifts.reduce((sum, g) => sum + (HEAP_ROOM[g.size] ?? 1), 0);
        // A mound: wider and taller the more there is in it.
        const radius = 0.25 + 0.33 * Math.sqrt(room);
        const height = 0.16 * Math.sqrt(room);
        gifts.forEach((g, j) => {
            const u = hash(`${g.id}:pile`), v = hash(`${g.id}:tip`);
            // Spread out over the mound; the outermost lie flat on the floor, the middle ones on top, tipped.
            const d = radius * Math.sqrt((count - j - 0.5) / count);
            const a = j * GOLDEN + h;
            const up = height * Math.max(0, 1 - (d / radius) ** 2);
            const tip = 0.15 + 0.9 * (up / Math.max(height, 0.001));
            items.push({
                giftId: g.id,
                x: spots[h].x + Math.cos(a) * d,
                z: spots[h].z + Math.sin(a) * d,
                y: floor + up,
                rotY: u * Math.PI * 2,
                tiltX: (v - 0.5) * tip,
                tiltZ: (hash(`${g.id}:roll`) - 0.5) * tip,
                scale: TRASH_SCALE,
                heap: h,
            });
        });
    });
    return items;
}
