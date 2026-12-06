import { describe, expect, it } from 'vitest';
import { TUG, tugGrip, tugHeard, tugHeardCount, tugMs, tugStart, tugStep, tugThief, tugVictim, tugYank, type TugState } from '../src/components/stealTug';
import { CUT } from '../src/components/cutsceneBeats';

/** Steps it a frame at a time from `from` to `to` (ms; the splash's clock is the same); when it was yanked. */
const run = (s: TugState, from: number, to: number, each?: (t: number) => void) => {
    for (let t = from + 16; t <= to; t += 16) {
        each?.(t);
        if (tugStep(s, t, t, 16)) return t;
    }
    return null;
};

describe("the steal's tug of war", () => {
    it('plays as usual up to the tug, holds there, and goes on from the snatch once yanked', () => {
        const s = tugStart(true);
        expect(tugMs(s, 500, 500)).toBe(500);
        tugStep(s, CUT.arrive, 1000, 16);
        expect(s.at).toBe(1000);
        expect(tugMs(s, CUT.arrive + 500, 1500)).toBe(CUT.arrive);
        tugYank(s, 2000);
        expect(tugMs(s, 9999, 2000)).toBe(CUT.yank);
        expect(tugMs(s, 9999, 2300)).toBe(CUT.yank + 300);
    });

    it("left alone, the thief's pull wins it in a couple of seconds", () => {
        const s = tugStart(true);
        const at = run(s, CUT.arrive - 16, 20_000)!;
        expect(at - CUT.arrive).toBeGreaterThan(1200);
        expect(at - CUT.arrive).toBeLessThan(2500);
        expect(s.x).toBe(1);
    });

    it('the thief hauling wins it sooner; the one robbed hanging on puts it off, but their grip goes and the thief always wins', () => {
        const alone = run(tugStart(true), CUT.arrive - 16, 20_000)!;
        const hauled = tugStart(true);
        const quick = run(hauled, CUT.arrive - 16, 20_000, t => { if (t % 96 < 16) tugThief(hauled); })!;
        expect(quick).toBeLessThan(alone - 300);
        // Mashing as fast as anyone could (ten a second), all along: put off, but not for long.
        const held = tugStart(true);
        const late = run(held, CUT.arrive - 16, 20_000, t => { if (t % 96 < 16) tugVictim(held, t); })!;
        expect(late).toBeGreaterThan(alone + 1000);
        expect(late - CUT.arrive).toBeLessThanOrEqual(TUG.maxMs);
        expect(held.x).toBe(1);
        // Their grip goes.
        expect(tugGrip(held, held.at!)).toBe(1);
        expect(tugGrip(held, held.at! + TUG.tireMs / 2)).toBeCloseTo(0.5);
        expect(tugGrip(held, held.at! + TUG.tireMs)).toBe(0);
        // It can only go so far their way.
        const back = tugStart(true);
        tugStep(back, CUT.arrive, CUT.arrive, 16);
        tugVictim(back, CUT.arrive, 50);
        expect(back.x).toBe(TUG.minX);
    });

    it('a bot being robbed hangs on by itself (for a while)', () => {
        const alone = run(tugStart(true), CUT.arrive - 16, 20_000)!;
        const bot = run(tugStart(true, true), CUT.arrive - 16, 20_000)!;
        expect(bot).toBeGreaterThan(alone + 500);
        expect(bot - CUT.arrive).toBeLessThan(TUG.maxMs);
    });

    it("the keeper counts the other side's hauls from their running count (a lost message loses nothing)", () => {
        const s = tugStart(true);
        tugStep(s, CUT.arrive, CUT.arrive, 16);
        const x0 = s.x;
        tugHeardCount(s, 'victim', 3, CUT.arrive);
        expect(s.victimN).toBe(3);
        expect(s.x).toBeCloseTo(x0 - 3 * TUG.victimTap);
        tugHeardCount(s, 'victim', 3, CUT.arrive); // the same again: nothing new
        tugHeardCount(s, 'victim', 2, CUT.arrive); // out of order: nothing
        expect(s.x).toBeCloseTo(x0 - 3 * TUG.victimTap);
    });

    it("following: goes where the keeper has it, yanks on their word, or once they've gone quiet", () => {
        const s = tugStart(false);
        tugStep(s, CUT.arrive, 1000, 16);
        tugHeard(s, { s: 'tug', x: -0.5 }, 1000);
        run(s, 1000, 1500);
        expect(s.x).toBeCloseTo(-0.5, 1);
        // (Your own hauls count up for sharing, but only the keeper moves it.)
        tugVictim(s, 1500);
        expect(s.victimN).toBe(1);
        expect(s.x).toBeCloseTo(-0.5, 1);
        tugHeard(s, { s: 'yank', x: 1 }, 1600);
        expect(s.yankAt).toBe(1600);

        const quiet = tugStart(false);
        tugStep(quiet, CUT.arrive, 1000, 16);
        tugHeard(quiet, { s: 'tug', x: 0 }, 1000);
        expect(run(quiet, 1000, 10_000)).toBeGreaterThanOrEqual(1000 + TUG.silentMs);

        // Never heard from at all: it goes on by itself.
        const unheard = tugStart(false);
        tugStep(unheard, CUT.arrive, 1000, 16);
        expect(run(unheard, 1000, 10_000)).toBeGreaterThanOrEqual(1000 + TUG.unheardMs);
        expect(unheard.yankAt).toBeLessThan(1000 + TUG.unheardMs + 50);
    });

    it("a page that was in the background (no frames) doesn't start an old steal's tug: it's yanked at once", () => {
        const late = tugStart(true);
        expect(tugStep(late, CUT.arrive + TUG.lateMs + 100, 5000, 16)).toBe(true);
        expect(late.yankAt).toBe(5000);
        const gap = tugStart(true);
        tugStep(gap, CUT.arrive, 1000, 16);
        expect(gap.yankAt).toBeNull();
        expect(tugStep(gap, CUT.arrive + 3000, 4000, 3000)).toBe(true);
    });
});
