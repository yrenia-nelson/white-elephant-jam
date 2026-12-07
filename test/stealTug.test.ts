import { describe, expect, it } from 'vitest';
import { STOP_MISS_X, STOP_SWEEP_MS, TUG, TUG_GAME, TUG_WORDS, stopMarker, tugCountdown, tugDragPull, tugHeard, tugHeave, tugLetGo, tugMash, tugMs, tugPull, tugStart, tugStep, tugStop, tugYank, type TugGame, type TugState } from '../src/components/stealTug';
import { GETAWAYS } from '../shared/stealFlair';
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

describe('the snatch as a microgame (the getaway picks which)', () => {
    /** Held, as the thief's screen, at the hold. */
    const held = (game: TugGame) => {
        const s = tugStart(true, game);
        tugStep(s, CUT.arrive, CUT.arrive, 16);
        return s;
    };
    it('every getaway has a game, and every game a word, a hint and a win', () => {
        for (const g of GETAWAYS) expect(TUG_WORDS[TUG_GAME[g]].call).toBeTruthy();
        expect(new Set(GETAWAYS.map(g => TUG_GAME[g])).size).toBe(GETAWAYS.length);
    });
    it('mash: enough quick taps snatch it; slow ones slip back', () => {
        const s = held('mash');
        let t = CUT.arrive, won = false;
        for (let i = 0; i < 12 && !won; i++) { t += 120; tugStep(s, t, t, 120); won = tugMash(s, t); }
        expect(won).toBe(true);
        const slow = held('mash');
        let u = CUT.arrive;
        for (let i = 0; i < 6; i++) { u += 600; tugStep(slow, u, u, 600); tugMash(slow, u); }
        expect(slow.yankAt).toBeNull();
    });
    it('heave: hold long enough and up it comes; let go and it sinks', () => {
        const s = held('heave');
        tugHeave(s, true, CUT.arrive);
        expect(run(s, CUT.arrive, CUT.arrive + 2000)).not.toBeNull();
        const t = held('heave');
        tugHeave(t, true, CUT.arrive);
        run(t, CUT.arrive, CUT.arrive + 600);
        const was = t.x;
        tugHeave(t, false, CUT.arrive + 600);
        run(t, CUT.arrive + 600, CUT.arrive + 700);
        expect(t.x).toBeLessThan(was);
    });
    it('stop: a tap in the gold snatches it; outside it is a near thing', () => {
        const s = held('stop');
        const mid = s.at! + STOP_SWEEP_MS / 4; // the marker's in the middle a quarter of the way through a sweep
        expect(Math.abs(stopMarker(s, mid) - 0.5)).toBeLessThan(1e-9);
        expect(tugStop(s, mid)).toBe('hit');
        const m = held('stop');
        expect(tugStop(m, m.at! + 10)).toBe('miss');
        expect(m.x).toBeGreaterThanOrEqual(STOP_MISS_X);
        expect(m.yankAt).toBeNull();
    });
    it('flick: only toward the one robbed counts, and a good flick let go is enough', () => {
        expect(tugDragPull('flick', 100, 0)).toBe(0);
        expect(tugDragPull('flick', -TUG.pullPx, 0)).toBe(1);
        expect(tugDragPull('slide', -100, 0)).toBe(0);
        expect(tugDragPull('slide', TUG.pullPx / 2, 50)).toBe(0.5);
        const s = held('flick');
        tugPull(s, tugDragPull('flick', -0.5 * TUG.pullPx, 0), CUT.arrive + 50);
        tugLetGo(s, CUT.arrive + 60);
        expect(s.yankAt).toBe(CUT.arrive + 60);
        const weak = held('flick');
        tugPull(weak, 0.2, CUT.arrive + 50);
        tugLetGo(weak, CUT.arrive + 60);
        expect(weak.yankAt).toBeNull();
    });
    it('left alone, every game is still snatched for you in the end', () => {
        for (const g of Object.values(TUG_GAME)) expect(run(held(g), CUT.arrive, CUT.arrive + TUG.idleMs + 100)).not.toBeNull();
    });
});
