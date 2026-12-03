import { describe, expect, it } from 'vitest';
import { RIBBON_TIES, ribbonTie } from '../shared/wrapDims';
import { plansFor, buildFromRecipe } from '../src/components/unwrap3d/recipe';

describe('ribbons tied different ways', () => {
    it('each gift gets one from its ID, the same every time; every way turns up, crossed most often', () => {
        expect(ribbonTie('abc123')).toBe(ribbonTie('abc123'));
        const counts = Object.fromEntries(RIBBON_TIES.map(t => [t, 0])) as Record<string, number>;
        for (let i = 0; i < 2000; i++) counts[ribbonTie(`gift-${i.toString(36)}-${i * 7919}`)]++;
        for (const t of RIBBON_TIES) expect(counts[t]).toBeGreaterThan(200);
        expect(counts.cross).toBeGreaterThan(Math.max(counts.band, counts.bow, counts.curl));
    });

    it('the unwrap\'s ribbon follows the tie: both ways, once round, or none for a stick-on bow', () => {
        const ribbon = (shape: 'box' | 'round' | 'poster', tie?: (typeof RIBBON_TIES)[number]) => plansFor({ shape, seed: 1, quality: 'low', tie }).find(p => p.part === 'ribbon');
        expect(buildFromRecipe(ribbon('box')!.recipe)).toHaveLength(2);
        expect(buildFromRecipe(ribbon('box', 'curl')!.recipe)).toHaveLength(2);
        expect(buildFromRecipe(ribbon('box', 'band')!.recipe)).toHaveLength(1);
        expect(ribbon('box', 'bow')).toBeUndefined();
        expect(ribbon('poster', 'bow')).toBeUndefined();
        expect(ribbon('round', 'band')?.recipe.make).toBe('roundRibbon');
        // Different ties are different work, kept apart.
        expect(ribbon('box', 'band')!.key).not.toBe(ribbon('box')!.key);
    });
});
