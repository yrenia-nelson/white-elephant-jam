import { describe, expect, it } from 'vitest';
import { FLAP_STARTS, FLY_MS, LID, OPEN, PAPER, UNTIE, bowAt, flapAt, boxGoneAt, flyAt, lidAt, ribbonAt, shardAt, shardStart } from '../src/components/unwrap3d/timeline';
import { REVEAL_STAGES } from '../src/components/giftLook';

// The 3D unwrap prototype (dev room): its moves are plain numbers over the reveal's clock.
describe('3D unwrap timeline', () => {
    it('keeps the 2D reveal beats, so the banner and sound still line up', () => {
        expect([UNTIE, PAPER, LID, OPEN]).toEqual([REVEAL_STAGES.untie, REVEAL_STAGES.paper, REVEAL_STAGES.lid, REVEAL_STAGES.open]);
        expect(FLY_MS).toBeLessThanOrEqual(UNTIE);
    });
    it('flies in from the table and lands, spun round once', () => {
        expect(flyAt(0)).toMatchObject({ t: 0, spin: Math.PI * 2 });
        expect(flyAt(FLY_MS)).toMatchObject({ t: 1, spin: 0 });
        expect(flyAt(FLY_MS).arc).toBeCloseTo(0);
    });
    it('the bow and ribbon are on until it is untied, and gone before the paper tears', () => {
        expect(bowAt(UNTIE - 1)).toMatchObject({ lift: 0, scale: 1 });
        expect(ribbonAt(UNTIE - 1)).toMatchObject({ slide: 0, scale: 1 });
        expect(bowAt(PAPER).scale).toBe(0);
        expect(ribbonAt(PAPER).scale).toBe(0);
    });
    it('the paper tears from the top down, and every piece is gone before the lid strains', () => {
        const top = { height: 1, seed: 0.5 }, bottom = { height: 0, seed: 0.5 };
        expect(shardStart(top)).toBeLessThan(shardStart(bottom));
        expect(shardAt(PAPER - 1, top)).toMatchObject({ out: 0, up: 0, scale: 1, loose: false });
        for (const s of [top, bottom, { height: 0, seed: 1 }]) expect(shardAt(LID, s).scale).toBe(0);
    });
    it('peeling: the top rips first, then the sides; every flap lies flat until then and is gone before the lid strains', () => {
        for (const start of FLAP_STARTS.sides) expect(start).toBeGreaterThan(FLAP_STARTS.top);
        for (const start of [FLAP_STARTS.top, ...FLAP_STARTS.sides]) {
            expect(flapAt(start - 1, start)).toEqual({ curl: 0, fold: 0, drop: 0, scale: 1, loose: false });
            expect(flapAt(LID, start).scale).toBe(0);
        }
    });
    it('the lid only strains while it should, then flies off as it opens, and the box drops away', () => {
        expect(lidAt(LID - 1)).toEqual({ lift: 0, tilt: 0, glow: 0, off: 0 });
        expect(lidAt(OPEN + 1000).off).toBe(1);
        expect(boxGoneAt(OPEN)).toBe(0);
        expect(boxGoneAt(OPEN + 1000)).toBe(1);
    });
});

describe('a gift bag or paper sack is tipped out', () => {
    it('opens after the paper beat, turns over around the lid beat, and what is inside tumbles out after', async () => {
        const { flipAt } = await import('../src/components/unwrap3d/timeline');
        expect(flipAt(PAPER - 1)).toMatchObject({ unroll: 0, tip: 0, toss: 0 });
        expect(flipAt(LID - 300).unroll).toBe(1);
        expect(flipAt(LID - 300).tip).toBe(0);
        expect(flipAt(LID + 600).tip).toBeCloseTo(Math.PI); // right over, mouth down
        expect(flipAt(LID + 600).lift).toBeGreaterThan(0.9); // held up over where the gift appears
        expect(flipAt(LID + 200).toss).toBe(0);
        expect(flipAt(OPEN).toss).toBeGreaterThan(0);
        expect(flipAt(OPEN + 2000).toss).toBe(1);
    });
});
