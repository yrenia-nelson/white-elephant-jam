import { describe, expect, it } from 'vitest';
import { RIP, RIP_FOLLOW, ripAuto, ripBowMs, ripCountdown, ripBowOff, ripBowStep, ripDump, ripFollowStart, ripFollowSync, ripHeard, ripLiveStep, ripLidMs, ripLidOff, ripLidStep, ripLidTouch, LID_HOLD, ripRevealMs, ripStart, ripStep, ripTear } from '../src/components/unwrap3d/rip';
import { REVEAL_AFTER_RIP_MS, UNWRAP_REVEAL_MS } from '../shared/protocol';
import { FLIP, LID, OPEN, PAPER, UNTIE, flipAt } from '../src/components/unwrap3d/timeline';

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
        it('watching: finished here too once theirs is off enough to be finished for them, not only at their "done"', () => {
            const s = ripStart(true), f = ripFollowStart();
            ripLiveStep(s, PAPER, 0, 0, 0, false, true);
            ripHeard(f, { s: 'tear', pr: RIP.liveEnough - 0.1 }, 100);
            ripFollowSync(s, f, 100);
            expect(s.auto).toBe(false);
            ripHeard(f, { s: 'tear', pr: RIP.liveEnough }, 400);
            ripFollowSync(s, f, 400);
            expect(s.auto).toBe(true);
            // (A scrub, not torn live, follows their progress itself: nothing's finished for it.)
            const scrub = ripStart();
            ripStep(scrub, PAPER, 0, 16);
            ripFollowSync(scrub, f, 400);
            expect(scrub.auto).toBe(false);
        });
    });

    describe('following someone else ripping it (their RipShare, over presence)', () => {
        /** A frame of a follower's reveal (a scrub): sync with what's been heard, then step. */
        const frame = (s: ReturnType<typeof ripStart>, f: ReturnType<typeof ripFollowStart>, t: number) => { ripFollowSync(s, f, t); ripStep(s, PAPER + t, t, 16); };

        it('holds at the paper while they tear, as far along as they are, and goes on once they are done', () => {
            const s = ripStart(), f = ripFollowStart();
            ripHeard(f, { s: 'hold', pr: 0 }, 0);
            frame(s, f, 0);
            expect(s.heldAt).toBe(0);
            for (let t = 16; t < 2000; t += 16) {
                if (t % 96 === 0) ripHeard(f, { s: 'tear', pr: Math.min(0.5, t / 3000) }, t);
                frame(s, f, t);
            }
            // Theirs is a third off; so's this one (it's been going on two seconds: not idle, not finished).
            expect(s.progress).toBeCloseTo(f.pr, 1);
            expect(s.auto).toBe(false);
            expect(s.doneAt).toBeNull();
            expect(ripRevealMs(s, 99_999, 2000)).toBeLessThan(LID);
            ripHeard(f, { s: 'done', pr: 1 }, 2000);
            for (let t = 2000; t < 4000 && s.doneAt === null; t += 16) frame(s, f, t);
            expect(s.auto).toBe(true);
            expect(s.doneAt).not.toBeNull();
        });

        it("not a word from them (they aren't ripping it), and it goes on after a moment", () => {
            const s = ripStart(), f = ripFollowStart();
            for (let t = 0; t < RIP_FOLLOW.graceMs - 20; t += 16) frame(s, f, t);
            expect(s.auto).toBe(false);
            for (let t = RIP_FOLLOW.graceMs; t < RIP_FOLLOW.graceMs + 64; t += 16) frame(s, f, t);
            expect(s.auto).toBe(true);
        });

        it('they go quiet partway (gone): finished after the idle wait', () => {
            const s = ripStart(), f = ripFollowStart();
            ripHeard(f, { s: 'hold', pr: 0 }, 0);
            ripHeard(f, { s: 'tear', pr: 0.2 }, 300);
            for (let t = 0; t < 300 + RIP.idleMs - 50; t += 16) frame(s, f, t);
            expect(s.auto).toBe(false);
            for (let t = 300 + RIP.idleMs; t < 300 + RIP.idleMs + 64; t += 16) frame(s, f, t);
            expect(s.auto).toBe(true);
        });

        it('remembers the bit of paper they hold, while they hold it', () => {
            const f = ripFollowStart();
            ripHeard(f, { s: 'tear', pr: 0.1, at: [0, 1, 0], to: [1, 2, 0] }, 0);
            expect(f.at).toEqual([0, 1, 0]);
            expect(f.to).toEqual([1, 2, 0]);
            const st = ripStart();
            ripStep(st, PAPER, 0, 16);
            ripFollowSync(st, f, 0);
            ripHeard(f, { s: 'tear', pr: 0.05 }, 100);
            expect(f.at).toBeUndefined();
            ripFollowSync(st, f, 100);
            expect(st.target).toBe(0.1); // torn paper never goes back
        });

        it("a live follower's paper isn't finished by its own progress, only by them", () => {
            const s = ripStart(true);
            ripLiveStep(s, PAPER, 0, 0, 0, false, true);
            ripLiveStep(s, PAPER, 500, 0.9, 5, false, true);
            expect(s.auto).toBe(false);
        });

        it("the server's wait after the paper is the reveal's own, from the lid on", () => {
            expect(REVEAL_AFTER_RIP_MS).toBe(UNWRAP_REVEAL_MS - LID);
        });
    });

    describe('the bow first', () => {
        it('holds at the untie beat until you pull it off, then everything after comes that much later', () => {
            const s = ripStart(false, true);
            expect(ripBowStep(s, UNTIE - 10, 0)).toBe(false);
            expect(ripBowMs(s, UNTIE - 10)).toBe(UNTIE - 10);
            ripBowStep(s, UNTIE + 5, 100);
            expect(s.bowHeldAt).toBe(100);
            expect(ripBowMs(s, UNTIE + 1500)).toBe(UNTIE);
            s.lastTear = 2000; // pulling at it
            ripBowStep(s, UNTIE + 1900, 2000);
            expect(s.bowOffAt).toBeNull();
            ripBowOff(s, 2100);
            expect(s.bowOffAt).toBe(2100);
            // 2 s held: the ribbon's beat starts from the untie beat then.
            expect(ripBowMs(s, UNTIE + 5 + 2000)).toBe(UNTIE + 5);
            expect(ripBowMs(s, PAPER + 2000)).toBe(PAPER);
        });

        it("left alone, or \"Open it for me\", or the cap: it's pulled off for you", () => {
            const idle = ripStart(false, true);
            ripBowStep(idle, UNTIE, 0);
            expect(ripBowStep(idle, UNTIE, RIP.bowIdleMs - 10)).toBe(false);
            expect(ripBowStep(idle, UNTIE, RIP.bowIdleMs + 10)).toBe(true);
            // Not into ripping it: the paper's done for you too.
            expect(idle.auto).toBe(true);

            const asked = ripStart(false, true);
            ripBowStep(asked, UNTIE, 0);
            ripAuto(asked);
            expect(ripBowStep(asked, UNTIE, 16)).toBe(true);

            const busy = ripStart(false, true);
            ripBowStep(busy, UNTIE, 0);
            for (let t = 500; t < RIP.bowMaxMs; t += 500) { busy.lastTear = t; ripBowStep(busy, UNTIE, t); }
            expect(busy.bowOffAt).toBeNull();
            busy.lastTear = RIP.bowMaxMs;
            expect(ripBowStep(busy, UNTIE, RIP.bowMaxMs + 1)).toBe(true);

            const pulled = ripStart(false, true);
            ripBowStep(pulled, UNTIE, 0);
            ripBowOff(pulled, 500);
            expect(pulled.auto).toBe(false); // you pulled it off: the paper's yours to rip
        });

        it("no bow (a scrub's old way): the clock isn't touched", () => {
            const s = ripStart();
            expect(ripBowStep(s, UNTIE + 500, 500)).toBe(false);
            expect(ripBowMs(s, UNTIE + 500)).toBe(UNTIE + 500);
        });

        it("following: at the bow while they pull it, off when they've moved on", () => {
            const s = ripStart(false, true), f = ripFollowStart();
            ripHeard(f, { s: 'bow', pr: 0, to: [0.1, 0.2, 0] }, 0);
            ripBowStep(s, UNTIE, 0);
            ripFollowSync(s, f, 100);
            expect(s.bowOffAt).toBeNull();
            expect(f.bowTo).toEqual([0.1, 0.2, 0]);
            ripHeard(f, { s: 'tear', pr: 0 }, 400);
            ripFollowSync(s, f, 420);
            expect(s.bowOffAt).toBe(420);
            expect(s.auto).toBe(false);
        });

        it("following someone who never says a word: off at the usual pace, and the rest too", () => {
            const s = ripStart(false, true), f = ripFollowStart();
            ripBowStep(s, UNTIE, 0);
            ripFollowSync(s, f, RIP_FOLLOW.graceMs + 10);
            expect(s.bowOffAt).not.toBeNull();
            expect(s.auto).toBe(true);
        });
    });

    describe('tipping a gift bag (or sack) out yourself', () => {
        it('holds just as it would be turned over, turns as far as you turn it (and back), and spills once it is over', () => {
            const s = ripStart(false, false, true);
            expect(ripRevealMs(s, PAPER + 100, 0)).toBe(PAPER + 100); // the paper beat goes by (a sack's top unrolls)
            expect(ripStep(s, FLIP.tipFrom - 1, 0, 16)).toBe(0);
            expect(s.heldAt).toBeNull();
            ripStep(s, FLIP.tipFrom, 1000, 16);
            expect(s.heldAt).toBe(1000);
            // Held: it isn't turned over by itself (for a while).
            for (let t = 1016; t < 2500; t += 16) ripStep(s, FLIP.tipFrom + 500, t, 16);
            expect(ripRevealMs(s, FLIP.tipFrom + 500, 2500)).toBe(FLIP.tipFrom);
            // Turned half over: drawn half way to where it spills.
            ripDump(s, 0.5, 2500);
            for (let t = 2516; t < 3000; t += 16) ripStep(s, FLIP.tipFrom + 500, t, 16);
            expect(s.progress).toBeCloseTo(0.5, 5);
            const half = ripRevealMs(s, 0, 3000);
            expect(half).toBeCloseTo(FLIP.tipFrom + (FLIP.tossFrom - FLIP.tipFrom) / 2, 3);
            expect(flipAt(half).tip).toBeGreaterThan(0.2);
            // And back: it goes back.
            ripDump(s, 0.1, 3000);
            for (let t = 3016; t < 3500; t += 16) ripStep(s, 0, t, 16);
            expect(s.progress).toBeCloseTo(0.1, 5);
            // Right over: it spills, and goes on from there (things drop out).
            ripDump(s, 1.4, 3500);
            for (let t = 3516; t < 4000 && s.doneAt === null; t += 16) ripStep(s, 0, t, 16);
            expect(s.doneAt).not.toBeNull();
            expect(ripRevealMs(s, 0, s.doneAt! + 100)).toBe(FLIP.tossFrom + 100);
            expect(flipAt(FLIP.tossFrom + 100).toss).toBeGreaterThan(0);
        });

        it('a tap (or left alone) tips it out for you, at the usual pace', () => {
            const s = ripStart(false, false, true);
            ripStep(s, FLIP.tipFrom, 0, 16);
            ripAuto(s);
            let t = 0;
            for (; t < 3000 && s.doneAt === null; t += 16) ripStep(s, 0, t, 16);
            expect(t).toBeGreaterThan((FLIP.tossFrom - FLIP.tipFrom) * 0.8);
            expect(t).toBeLessThan((FLIP.tossFrom - FLIP.tipFrom) * 1.3);
            // Turning it yourself is over once it's being done for you.
            const idle = ripStart(false, false, true);
            ripStep(idle, FLIP.tipFrom, 0, 16);
            for (t = 16; t < RIP.idleMs + 100; t += 16) ripStep(idle, 0, t, 16);
            expect(idle.auto).toBe(true);
        });

        it('watching someone tip theirs: it turns over (and back) as theirs does, and spills when theirs does', () => {
            const s = ripStart(false, false, true), f = ripFollowStart();
            ripStep(s, FLIP.tipFrom, 0, 16);
            ripHeard(f, { s: 'tear', pr: 0.6, side: -1 }, 100);
            ripFollowSync(s, f, 100);
            for (let t = 116; t < 600; t += 16) ripStep(s, 0, t, 16);
            expect(s.progress).toBeCloseTo(0.6, 5);
            expect(f.side).toBe(-1);
            ripHeard(f, { s: 'tear', pr: 0.3, side: -1 }, 600);
            ripFollowSync(s, f, 600);
            for (let t = 616; t < 1000; t += 16) ripStep(s, 0, t, 16);
            expect(s.progress).toBeCloseTo(0.3, 5);
            ripHeard(f, { s: 'done', pr: 1 }, 1000);
            ripFollowSync(s, f, 1000);
            for (let t = 1016; t < 2000 && s.doneAt === null; t += 16) { ripFollowSync(s, f, t); ripStep(s, 0, t, 16); }
            expect(s.doneAt).not.toBeNull();
        });
    });

    describe('the lid last', () => {
        const atLid = () => {
            const s = ripStart(false, false, false, true);
            ripStep(s, PAPER, 0, 16);
            ripAuto(s); // (the paper's done for us here; the lid then goes as it always does)
            s.lidAuto = false;
            for (let t = 0; t < 2000 && s.doneAt === null; t += 16) ripStep(s, 0, t, 16);
            return s;
        };
        it('strains as usual, then waits just as it would fly, until you pull it off; then it flies', () => {
            const s = atLid();
            const done = s.doneAt!;
            const clock = (now: number) => ripRevealMs(s, 0, now);
            expect(ripLidStep(s, clock(done), done)).toBe(false);
            expect(s.lidAt).toBe(done);
            // Straining: the clock runs on, up to where it's ready to fly, and holds there.
            const strainEnd = done + (OPEN - LID) + 10;
            for (let t = done; t < strainEnd + 1500; t += 16) { ripLidTouch(s, t); expect(ripLidStep(s, clock(t), t)).toBe(false); }
            expect(ripLidMs(s, clock(strainEnd + 1500), strainEnd + 1500)).toBe(LID_HOLD);
            // Pulled off: it flies from then.
            ripLidOff(s, strainEnd + 1600);
            expect(ripLidMs(s, clock(strainEnd + 1700), strainEnd + 1700)).toBe(OPEN + 100);
        });
        it('pulled off while it strains: it flies at once', () => {
            const s = atLid();
            const t = s.doneAt! + 300;
            ripLidStep(s, ripRevealMs(s, 0, t), t);
            ripLidOff(s, t);
            expect(ripLidMs(s, ripRevealMs(s, 0, t + 50), t + 50)).toBe(OPEN + 50);
        });
        it('left alone once it is ready, or "Open it for me", it flies as it always would', () => {
            const s = atLid();
            let t = s.doneAt!;
            for (; t < s.doneAt! + 20_000 && s.lidOffAt === null; t += 16) ripLidStep(s, ripRevealMs(s, 0, t), t);
            expect(t - s.doneAt!).toBeGreaterThan(OPEN - LID + RIP.lidIdleMs - 50);
            expect(t - s.doneAt!).toBeLessThan(OPEN - LID + RIP.lidIdleMs + 200);
            const quick = atLid();
            ripAuto(quick);
            t = quick.doneAt!;
            for (; t < quick.doneAt! + 5000 && quick.lidOffAt === null; t += 16) ripLidStep(quick, ripRevealMs(quick, 0, t), t);
            expect(t - quick.doneAt!).toBeLessThan(OPEN - LID + 100);
        });
        it('the paper finished for you (60% off, or idle at the paper) is not the lid', () => {
            const s = atLid();
            expect(s.auto).toBe(true);
            expect(s.lidAuto).toBe(false);
        });
        it('watching: the lid comes off when theirs does', () => {
            const s = atLid(), f = ripFollowStart();
            const t0 = s.doneAt!;
            ripLidStep(s, ripRevealMs(s, 0, t0), t0, true);
            ripHeard(f, { s: 'lid', pr: 1, to: [0, 0.1, 0] }, t0 + 100);
            expect(f.lidTo).toEqual([0, 0.1, 0]);
            ripFollowSync(s, f, t0 + 100);
            expect(s.lidOffAt).toBeNull();
            ripHeard(f, { s: 'open', pr: 1 }, t0 + 2000);
            ripFollowSync(s, f, t0 + 2000);
            expect(s.lidOffAt).toBe(t0 + 2000);
        });
    });
});

describe('"Open it for me" counts down', () => {
    it('fills as the idle time runs out at each hold, back to empty when you touch it', () => {
        const s = ripStart(false, true, false, true);
        expect(ripCountdown(s, 0)).toBe(0);
        ripBowStep(s, UNTIE, 1000);
        expect(ripCountdown(s, 1000)).toBe(0);
        expect(ripCountdown(s, 1000 + RIP.bowIdleMs / 2)).toBeCloseTo(0.5);
        ripBowOff(s, 3000);
        ripStep(s, PAPER, 4000, 16);
        expect(ripCountdown(s, 4000 + RIP.idleMs / 4)).toBeCloseTo(0.25);
        ripTear(s, 0.1, 6000);
        expect(ripCountdown(s, 6000)).toBeCloseTo(2000 / RIP.maxHoldMs);
        ripAuto(s);
        expect(ripCountdown(s, 7000)).toBe(0);
    });
    it('the lid: only once it is ready, and not once it is going for you', () => {
        const s = ripStart(false, false, false, true);
        ripLidStep(s, LID, 0);
        expect(ripCountdown(s, 0)).toBe(0);
        ripLidStep(s, LID_HOLD, 1000);
        expect(ripCountdown(s, 1000 + RIP.lidIdleMs / 2)).toBeCloseTo(0.5);
        ripLidTouch(s, 5000);
        expect(ripCountdown(s, 5000)).toBeCloseTo(5000 / RIP.lidMaxMs);
        ripAuto(s);
        expect(ripCountdown(s, 5000)).toBe(0);
    });
});
