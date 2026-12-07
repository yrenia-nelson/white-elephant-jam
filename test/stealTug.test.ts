import { describe, expect, it } from 'vitest';
import { TUG, tugCountdown, tugHeard, tugLetGo, tugMs, tugPull, tugStart, tugStep, tugYank, type TugState } from '../src/components/stealTug';
import { CUT } from '../src/components/cutsceneBeats';

/** Steps it a frame at a time from `from` to `to` (ms; the splash's clock is the same); when it was snatched. */
const run = (s: TugState, from: number, to: number, each?: (t: number) => void) => {
    for (let t = from + 16; t <= to; t += 16) {
        each?.(t);
        if (tugStep(s, t, t, 16)) return t;
    }
    return null;
};

describe("the steal's snatch, by hand", () => {
    it('plays as usual up to where the thief has hold of it, holds there, and goes on from the snatch', () => {
        const s = tugStart(true);
        expect(tugMs(s, 500, 500)).toBe(500);
        tugStep(s, CUT.arrive, 1000, 16);
        expect(s.at).toBe(1000);
        expect(tugMs(s, CUT.arrive + 500, 1500)).toBe(CUT.arrive);
        tugYank(s, 2000);
        expect(tugMs(s, 9999, 2000)).toBe(CUT.yank);
        expect(tugMs(s, 9999, 2300)).toBe(CUT.yank + 300);
    });

    it('strains as far as the thief pulls, springs back if they let go, and rips free at a full pull', () => {
        const s = tugStart(true);
        tugStep(s, CUT.arrive, CUT.arrive, 16);
        tugPull(s, 0.6, CUT.arrive + 100);
        expect(s.x).toBe(0.6);
        // Held: it stays.
        run(s, CUT.arrive + 100, CUT.arrive + 600);
        expect(s.x).toBe(0.6);
        tugLetGo(s, CUT.arrive + 600);
        run(s, CUT.arrive + 600, CUT.arrive + 1000);
        expect(s.x).toBe(0);
        expect(s.yankAt).toBeNull();
        tugPull(s, 1.4, CUT.arrive + 1100);
        expect(s.yankAt).toBe(CUT.arrive + 1100);
        expect(s.x).toBe(1);
    });

    it("left alone, it's snatched for the thief after a few seconds; however it goes, by the cap", () => {
        const s = tugStart(true);
        expect(run(s, CUT.arrive - 16, 60_000)! - CUT.arrive).toBeCloseTo(TUG.idleMs, -2);
        // Pulling at it (and letting go) puts that off, but not past the cap.
        const busy = tugStart(true);
        const at = run(busy, CUT.arrive - 16, 60_000, t => {
            if (t % 800 < 16) tugPull(busy, 0.5, t);
            else if (t % 800 < 32) tugLetGo(busy, t);
        })!;
        expect(at - CUT.arrive).toBeGreaterThan(TUG.idleMs);
        expect(at - CUT.arrive).toBeLessThanOrEqual(TUG.maxMs + 16);
    });

    it('"Just take it" fills as the time runs out (not while it\'s being pulled)', () => {
        const s = tugStart(true);
        expect(tugCountdown(s, 0)).toBe(0);
        tugStep(s, CUT.arrive, 1000, 16);
        expect(tugCountdown(s, 1000 + TUG.idleMs / 2)).toBeCloseTo(0.5);
        tugPull(s, 0.3, 4000);
        expect(tugCountdown(s, 4000)).toBe(0);
        tugLetGo(s, 4000);
        expect(tugCountdown(s, 4000)).toBeCloseTo(3000 / TUG.maxMs);
        // Only the thief's screen has it to fill.
        const watching = tugStart(false);
        tugStep(watching, CUT.arrive, 1000, 16);
        expect(tugCountdown(watching, 3000)).toBe(0);
    });

    it("following: only the thief moves it; it's snatched on their word, or once they've gone quiet", () => {
        const s = tugStart(false);
        tugStep(s, CUT.arrive, 1000, 16);
        tugPull(s, 0.8, 1000); // (not the thief's screen: nothing)
        expect(s.x).toBe(0);
        tugHeard(s, { s: 'tug', x: 0.5 }, 1000);
        run(s, 1000, 1500);
        expect(s.x).toBeCloseTo(0.5, 1);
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

        // The snatch heard before getting there: straight through.
        const early = tugStart(false);
        tugHeard(early, { s: 'yank', x: 1 }, 500);
        expect(tugStep(early, CUT.arrive, 800, 16)).toBe(true);
    });

    it("a page that was in the background (no frames) doesn't start an old steal's snatch: it's snatched at once", () => {
        const late = tugStart(true);
        expect(tugStep(late, CUT.arrive + TUG.lateMs + 100, 5000, 16)).toBe(true);
        expect(late.yankAt).toBe(5000);
        const gap = tugStart(true);
        tugStep(gap, CUT.arrive, 1000, 16);
        expect(gap.yankAt).toBeNull();
        expect(tugStep(gap, CUT.arrive + 3000, 4000, 3000)).toBe(true);
    });
});
