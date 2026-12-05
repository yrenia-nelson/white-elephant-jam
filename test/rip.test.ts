import { describe, expect, it } from 'vitest';
import { RIP, ripAuto, ripLiveStep, ripRevealMs, ripStart, ripStep, ripTear } from '../src/components/unwrap3d/rip';
import { LID, PAPER } from '../src/components/unwrap3d/timeline';

/** Steps it along from `from` to `to` (ms) a frame at a time; returns the tearing sounds due. */
const run = (s: ReturnType<typeof ripStart>, from: number, to: number, revealAt = (t: number) => t) => {
    let sounds = 0;
    for (let t = from + 16; t <= to; t += 16) sounds += ripStep(s, revealAt(t), t, 16);
    return sounds;
};

describe('ripping the paper off yourself', () => {
    it('plays as usual up to the paper beat, then holds there until you tear at it', () => {
        const s = ripStart();
        run(s, 0, PAPER - 100);
        expect(s.heldAt).toBeNull();
        expect(ripRevealMs(s, PAPER - 100, PAPER - 100)).toBe(PAPER - 100);
        run(s, PAPER - 100, PAPER + 1500);
        expect(s.heldAt).not.toBeNull();
        expect(s.progress).toBe(0);
        expect(ripRevealMs(s, PAPER + 1500, PAPER + 1500)).toBe(PAPER);
    });

    it('tears as far as you tear at it, never faster than paper tears, never backwards', () => {
        const s = ripStart();
        run(s, 0, PAPER + 20);
        const t0 = PAPER + 20;
        ripTear(s, 0.5, t0);
        ripStep(s, t0, t0 + 50, 50);
        // Not all at once: at most maxRate a second.
        expect(s.progress).toBeCloseTo(RIP.maxRate * 0.05, 5);
        run(s, t0 + 50, t0 + 1000);
        expect(s.progress).toBeCloseTo(0.5, 5);
        const at = ripRevealMs(s, 0, t0 + 1000);
        expect(at).toBeCloseTo(PAPER + 0.5 * (LID - PAPER), 5);
        // A tear never pulls it back.
        ripTear(s, -1, t0 + 1000);
        expect(s.target).toBeCloseTo(0.5, 5);
    });

    it('goes on from the lid once the paper is all off, in real time', () => {
        const s = ripStart();
        run(s, 0, PAPER + 20);
        for (let i = 0; i < Math.ceil(1 / RIP.tap); i++) ripTear(s, RIP.tap, PAPER + 20);
        const sounds = run(s, PAPER + 20, PAPER + 2000);
        expect(s.doneAt).not.toBeNull();
        expect(sounds).toBe(Math.floor(1 / RIP.soundEvery));
        expect(ripRevealMs(s, 0, s.doneAt! + 500)).toBe(LID + 500);
    });

    it('"Open it for me" finishes it at the usual pace', () => {
        const s = ripStart();
        run(s, 0, PAPER + 20);
        ripAuto(s);
        run(s, PAPER + 20, PAPER + 20 + (LID - PAPER) + 100);
        expect(s.doneAt).not.toBeNull();
    });

    it('is finished for you after a few idle seconds, or a long hold however it goes', () => {
        const idle = ripStart();
        run(idle, 0, PAPER + RIP.idleMs + (LID - PAPER) + 200);
        expect(idle.doneAt).not.toBeNull();
        // Tearing a little now and then (never idle) still ends by the cap.
        const slow = ripStart();
        run(slow, 0, PAPER + 20);
        for (let t = PAPER + 20; t < PAPER + RIP.maxHoldMs + 2000 && slow.doneAt === null; t += 16) {
            if ((t - PAPER) % 1000 < 16) ripTear(slow, 0.01, t);
            ripStep(slow, t, t + 16, 16);
        }
        expect(slow.doneAt).not.toBeNull();
        expect(slow.doneAt! - slow.heldAt!).toBeLessThan(RIP.maxHoldMs + (LID - PAPER) + 100);
    });

    describe('live (a box: the paper torn where you pull at it)', () => {
        it('holds at the paper beat, still, as the paper itself says how much is off', () => {
            const s = ripStart(true);
            expect(ripLiveStep(s, PAPER - 10, 0, 0, 0, false)).toBe(false);
            expect(s.heldAt).toBeNull();
            ripLiveStep(s, PAPER + 5, 100, 0, 0, false);
            expect(s.heldAt).toBe(100);
            ripLiveStep(s, PAPER + 500, 600, 0.3, 4, false);
            expect(s.progress).toBeCloseTo(0.3);
            // Drawn at the paper beat the whole time (the paper's moving, not the clock).
            expect(ripRevealMs(s, PAPER + 500, 600)).toBe(PAPER);
            // It never goes back (a piece that settles back counts as off still).
            ripLiveStep(s, PAPER + 600, 700, 0.2, 0, false);
            expect(s.progress).toBeCloseTo(0.3);
        });

        it('a tearing sound as it tears, but not more often than every so often', () => {
            const s = ripStart(true);
            ripLiveStep(s, PAPER, 0, 0, 0, false);
            expect(ripLiveStep(s, PAPER, 1000, 0, 2, false)).toBe(true);
            expect(ripLiveStep(s, PAPER, 1000 + RIP.liveSoundMs / 2, 0, 2, false)).toBe(false);
            expect(ripLiveStep(s, PAPER, 1000 + RIP.liveSoundMs, 0, 1, false)).toBe(true);
            expect(ripLiveStep(s, PAPER, 2000, 0, 0, false)).toBe(false);
        });

        it('finished for you when enough is off, when left alone, or after the cap; done when the paper is gone', () => {
            const enough = ripStart(true);
            ripLiveStep(enough, PAPER, 0, 0, 0, false);
            ripLiveStep(enough, PAPER, 500, RIP.liveEnough, 3, false);
            expect(enough.auto).toBe(true);

            const idle = ripStart(true);
            ripLiveStep(idle, PAPER, 0, 0, 0, false);
            ripLiveStep(idle, PAPER, RIP.idleMs - 10, 0.1, 0, false);
            expect(idle.auto).toBe(false);
            ripLiveStep(idle, PAPER, RIP.idleMs + 10, 0.1, 0, false);
            expect(idle.auto).toBe(true);

            const busy = ripStart(true);
            ripLiveStep(busy, PAPER, 0, 0, 0, false);
            for (let t = 500; t < RIP.maxHoldMs; t += 500) ripLiveStep(busy, PAPER, t, 0.1, 1, false);
            expect(busy.auto).toBe(false);
            ripLiveStep(busy, PAPER, RIP.maxHoldMs + 1, 0.1, 1, false);
            expect(busy.auto).toBe(true);

            ripLiveStep(busy, PAPER, RIP.maxHoldMs + 900, 0.9, 0, true);
            expect(busy.doneAt).toBe(RIP.maxHoldMs + 900);
            expect(busy.progress).toBe(1);
            expect(ripRevealMs(busy, 0, RIP.maxHoldMs + 1000)).toBe(LID + 100);
        });
    });
});
