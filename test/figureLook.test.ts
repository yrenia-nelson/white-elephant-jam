import { describe, expect, it } from 'vitest';
import { HAT_RISE, HEIGHT_RANGE, WIDTH_RANGE, figureLook, figureTop, nameTagY } from '../src/components/table3d/figureLook';

const ids = (n: number, prefix = 'player-') => Array.from({ length: n }, (_, i) => `${prefix}${i}`);

describe("each player's figure", () => {
    it('is the same for the same id, every time (so every screen draws them alike)', () => {
        for (const id of ids(50)) expect(figureLook(id)).toEqual(figureLook(id));
        // Real ids look like this (random ids from the server).
        expect(figureLook('k3j9x2')).toEqual(figureLook('k3j9x2'));
    });

    it('stays within its build, and its parts go together', () => {
        for (const id of ids(500)) {
            const f = figureLook(id);
            expect(f.height).toBeGreaterThanOrEqual(HEIGHT_RANGE[0]);
            expect(f.height).toBeLessThanOrEqual(HEIGHT_RANGE[1]);
            expect(f.width).toBeGreaterThanOrEqual(WIDTH_RANGE[0]);
            expect(f.width).toBeLessThanOrEqual(WIDTH_RANGE[1]);
            if (f.accessory === 'earmuffs') expect(['none', 'bow', 'beanie']).toContain(f.hat);
            if (f.accessory === 'bowtie') expect(f.scarf).toBeNull();
        }
    });

    it('varies: a table of 24 has many hats, scarves and faces, and few exact twins', () => {
        const table = ids(24, 'p').map(figureLook);
        expect(new Set(table.map(f => f.hat)).size).toBeGreaterThanOrEqual(6);
        expect(new Set(table.map(f => f.face)).size).toBeGreaterThanOrEqual(3);
        expect(table.filter(f => f.scarf).length).toBeGreaterThanOrEqual(4);
        expect(table.filter(f => f.hat === 'none').length).toBeGreaterThanOrEqual(1);
        const outfits = new Set(table.map(f => `${f.hat}|${f.hatColor}|${f.scarf}|${f.accessory}|${f.face}`));
        expect(outfits.size).toBeGreaterThanOrEqual(22);
        // Across many players every kind turns up.
        const many = ids(2000).map(figureLook);
        for (const hat of Object.keys(HAT_RISE)) expect(many.some(f => f.hat === hat)).toBe(true);
        for (const a of ['none', 'glasses', 'bowtie', 'earmuffs']) expect(many.some(f => f.accessory === a)).toBe(true);
    });

    it('puts the name tag over its head and hat (a plain figure where it always was)', () => {
        const plain = { height: 1, width: 1, hat: 'none' as const, hatColor: '#fff', scarf: null, accessory: 'none' as const, face: 'plain' as const };
        expect(nameTagY(plain)).toBeCloseTo(2.15, 5);
        for (const id of ids(200)) {
            const f = figureLook(id);
            expect(nameTagY(f)).toBeGreaterThan(figureTop(f));
            expect(figureTop(f)).toBeGreaterThan(1.5);
            expect(figureTop(f)).toBeLessThan(2.4);
        }
    });
});
