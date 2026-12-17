import { describe, expect, it } from 'vitest';
import { furnitureSpots } from '../src/components/table3d/furniture';
import { heapSpots } from '../src/components/table3d/trash';

const RUG = { x: 3.5, z: 3 };

describe('the room past the rug', () => {
    // Table sizes from 5 players to 60 (layout.ts), and how far their seats reach past its edge.
    for (const [hw, hd, out] of [[5, 2.3, 0.85], [5, 2.5, 0.85], [5.6, 2.8, 1.75], [7.2, 3.1, 1.75], [12.6, 3.7, 1.75]]) {
        const s = furnitureSpots(hw, hd, RUG);
        const pieces = [s.sofa, s.sideTable, ...s.chairs];
        it(`stands off the rug, so nobody walks into it (table ${hw}×${hd})`, () => {
            for (const p of pieces) {
                // Its nearest edge (it's turned to face the table, so its depth is toward it).
                const offX = Math.abs(p.x) - (p.turn ? p.d / 2 : p.w / 2), offZ = Math.abs(p.z) - (p.turn ? p.w / 2 : p.d / 2);
                expect(offX > hw + RUG.x || offZ > hd + RUG.z).toBe(true);
            }
        });
        it(`keeps clear of a big party's heaps of boxes, wide screen or phone (table ${hw}×${hd})`, () => {
            for (const wide of [true, false]) for (const h of heapSpots(hw, hd, out, wide)) {
                for (const p of pieces) expect(Math.hypot(h.x - p.x, h.z - p.z), `${wide ? 'wide' : 'phone'} heap at ${h.x.toFixed(1)},${h.z.toFixed(1)} vs ${p.x.toFixed(1)},${p.z.toFixed(1)}`).toBeGreaterThan(1.4);
            }
        });
    }
});
