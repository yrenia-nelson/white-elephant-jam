import { describe, expect, it } from 'vitest';
import {
    STEAL_REVEAL_LOCKED_MS, STEAL_REVEAL_MS, STEAL_REVEAL_REDUCED_MS, STEAL_SPLASH_DELAY_MS, STEAL_SPLASH_FROM_MS, STEAL_STAGES, endedOnAMove, giftPhrase, pickStealReveal,
    robbedLine, stealHeadline, swapHeadline, swappedLine, stealRevealMs, stealStageFor, stealStages, stealsLeftLine, type StolenMoment,
} from '../src/components/stealBeats';
import { STEAL_MOMENT_MS, UNWRAP_REVEAL_MS } from '../shared/protocol';
import { faster, fasterTransition } from '../src/components/revealSpeed';
import { THEFT_GRAB, THEFT_MS, aroundTable, besideVictim, theftAt } from '../src/components/table3d/theft';
import { CROWD_DELAY, CUT, crowdAt, crowdMix, crowdSpots, cutsceneAt } from '../src/components/cutsceneBeats';

const m = (giftId: string, key: number, from: string, to: string): StolenMoment => ({ giftId, key, from, to });

describe('steal reveal banner', () => {
    it("says the last word's swap is a swap, not a steal", () => {
        expect(swapHeadline({ name: 'Bea' }, 'A yodeling pickle')).toBe('Bea swapped for a yodeling pickle.');
        expect(swappedLine({ name: 'Ann' }, { name: 'Bea' })).toBe("Ann gets Bea's gift instead.");
        expect(swappedLine({ name: 'Ann', isMe: true }, { name: 'Bea' })).toBe("You get Bea's gift instead.");
        expect(swappedLine({ name: 'Ann' }, { name: 'Bea', isMe: true })).toBe('Ann gets your gift instead.');
    });
    it('names the thief and the gift, then the one robbed', () => {
        expect(stealHeadline({ name: 'Bea' }, 'A yodeling pickle')).toBe('Bea stole a yodeling pickle.');
        expect(stealHeadline({ name: 'Bea' }, 'Lava lamp')).toBe('Bea stole Lava lamp.');
        expect(robbedLine({ name: 'Ann' })).toBe('Ann has been robbed.');
    });
    it('speaks to you when you are in it', () => {
        expect(stealHeadline({ name: 'Bea', isMe: true }, 'The cactus')).toBe('You stole the cactus.');
        expect(robbedLine({ name: 'Ann', isMe: true })).toBe("You've been robbed!");
    });
    it("doesn't double up the gift's own punctuation", () => {
        expect(stealHeadline({ name: 'Bea' }, 'Mystery box!')).toBe('Bea stole Mystery box!');
    });
    it('only lowers a leading article', () => {
        expect(giftPhrase('Another mug')).toBe('Another mug');
        expect(giftPhrase('Anchovies')).toBe('Anchovies');
        expect(giftPhrase('Some socks')).toBe('some socks');
    });
});

describe('steal reveal count', () => {
    it('says how many are left, or that it is locked', () => {
        expect(stealsLeftLine(2)).toBe('2 steals left');
        expect(stealsLeftLine(1)).toBe('1 steal left');
        expect(stealsLeftLine(0)).toBe('Locked');
        expect(stealsLeftLine(-1)).toBe('Locked');
    });
});

describe('steal reveal timing', () => {
    it('runs its beats in order, and only locks when the steal locks it', () => {
        expect(stealStages(false)).not.toContain('lock');
        expect(stealStages(true).at(-1)).toBe('lock');
        const times = stealStages(true).slice(1).map(s => STEAL_STAGES[s as keyof typeof STEAL_STAGES]);
        expect([...times].sort((a, b) => a - b)).toEqual(times);
    });
    it('finds the beat at a moment', () => {
        expect(stealStageFor(0, true)).toBe('present');
        expect(stealStageFor(STEAL_STAGES.snatch + 1, true)).toBe('snatch');
        expect(stealStageFor(STEAL_STAGES.lock, true)).toBe('lock');
        expect(stealStageFor(STEAL_STAGES.lock + 500, false)).toBe('count');
    });
    it('every beat lands well before it clears, and it is still under an unwrap', () => {
        expect(STEAL_STAGES.count).toBeLessThan(STEAL_REVEAL_MS - 1000);
        expect(STEAL_STAGES.lock).toBeLessThan(STEAL_REVEAL_LOCKED_MS - 1000);
        expect(STEAL_REVEAL_LOCKED_MS).toBeLessThan(UNWRAP_REVEAL_MS);
        // The banner stays up long enough to read (about 3.5 s once the loot lands), and the whole moment
        // fits in the time bots and auto-play wait for it.
        expect(STEAL_REVEAL_MS - STEAL_SPLASH_FROM_MS).toBeGreaterThanOrEqual(3400);
        expect(STEAL_SPLASH_DELAY_MS + STEAL_REVEAL_LOCKED_MS - STEAL_SPLASH_FROM_MS).toBeLessThanOrEqual(STEAL_MOMENT_MS);
        expect(stealRevealMs(false, false)).toBe(STEAL_REVEAL_MS);
        expect(stealRevealMs(true, false)).toBe(STEAL_REVEAL_LOCKED_MS);
        expect(stealRevealMs(true, true)).toBe(STEAL_REVEAL_REDUCED_MS);
    });
});

describe('which steal gets the reveal', () => {
    const stolen = { type: 'STOLEN' as const, actorId: 'bea' };
    it('shows a steal in play', () => {
        expect(pickStealReveal([m('g1', 3, 'ann', 'bea')], stolen)).toEqual(m('g1', 3, 'ann', 'bea'));
    });
    it('shows nothing without a steal', () => {
        expect(pickStealReveal([], stolen)).toBeNull();
    });
    it('shows the swap that ends the game: the gift the swapper took', () => {
        const swap = [m('g1', 4, 'ann', 'bea'), m('g2', 5, 'bea', 'ann')];
        expect(pickStealReveal(swap, { type: 'SWAPPED', actorId: 'bea' })).toEqual({ ...m('g1', 4, 'ann', 'bea'), swap: true });
    });
    it('shows nothing when the game ends another way', () => {
        const swap = [m('g1', 4, 'ann', 'bea')];
        expect(pickStealReveal(swap, { type: 'PASSED_FINAL', actorId: 'bea' })).toBeNull();
        expect(pickStealReveal(swap, { type: 'FORCED_END_GAME', actorId: 'host' })).toBeNull();
    });
    it('skips an undone steal (the gift going back is not a steal)', () => {
        expect(pickStealReveal([m('g1', 6, 'bea', 'ann')], { type: 'UNDONE', actorId: 'host' })).toBeNull();
    });
    it('takes the move the thief made, the newest one', () => {
        const both = [m('g1', 7, 'ann', 'bea'), m('g2', 8, 'cy', 'dee'), m('g3', 9, 'cy', 'bea')];
        expect(pickStealReveal(both, stolen)?.giftId).toBe('g3');
    });
});

describe('playing a reveal faster', () => {
    it('divides every time in a transition, at any depth, and keeps the rest', () => {
        const v = { on: { x: [0, 1], transition: { duration: 2, delay: 1, ease: 'easeOut', y: { duration: 4, repeat: Infinity, repeatDelay: 2 } } }, off: { opacity: 0 } };
        const f = faster(v, 2);
        expect(f.on.transition).toEqual({ duration: 1, delay: 0.5, ease: 'easeOut', y: { duration: 2, repeat: Infinity, repeatDelay: 1 } });
        expect(f.on.x).toEqual([0, 1]);
        expect(f.off).toEqual({ opacity: 0 });
        expect(v.on.transition.duration).toBe(2); // the original is untouched
    });
    it('gives back the same object each time (so a move is not restarted)', () => {
        const v = { a: { transition: { duration: 1 } } };
        expect(faster(v, 2)).toBe(faster(v, 2));
        expect(faster(v, 1)).toBe(v);
        expect(fasterTransition({ duration: 0.6, type: 'spring' }, 3).duration).toBeCloseTo(0.2);
    });
});

describe('the theft at the table', () => {
    it('runs over, grabs the gift, and runs back home', () => {
        expect(theftAt(0).travel).toBe(0);
        expect(theftAt(THEFT_GRAB).travel).toBe(1);
        expect(theftAt(THEFT_GRAB).facing).toBe('victim');
        expect(theftAt(0.7).facing).toBe('seat');
        expect(theftAt(1).travel).toBe(0);
        expect(theftAt(1).facing).toBe('table');
    });
    it('carries the gift only once it has grabbed it', () => {
        expect(theftAt(THEFT_GRAB - 0.01).carrying).toBe(false);
        expect(theftAt(THEFT_GRAB).carrying).toBe(true);
        expect(theftAt(1).carrying).toBe(true);
    });
    it('moves smoothly (no jumps in where the thief is)', () => {
        for (let u = 0; u < 1; u += 0.01) expect(Math.abs(theftAt(u + 0.01).travel - theftAt(u).travel)).toBeLessThan(0.08);
    });
    it('hops along the way, and ends at rest', () => {
        const ys = Array.from({ length: 100 }, (_, i) => theftAt(i / 100).pose.y);
        expect(Math.max(...ys)).toBeGreaterThan(0.2);
        expect(theftAt(1).pose.y).toBe(0);
        expect(theftAt(1).pose.squash).toBeCloseTo(1);
    });
    it('is quick: about two seconds', () => {
        expect(THEFT_MS).toBeGreaterThanOrEqual(1500);
        expect(THEFT_MS).toBeLessThanOrEqual(2000);
    });
});

describe('the thief goes round the table, not over it', () => {
    const hw = 3, hd = 2, clear = 0.5;
    // Seats round a 6 x 4 table, about a step back from its edge.
    const seats = Array.from({ length: 8 }, (_, i) => {
        const a = (i / 8) * 2 * Math.PI;
        const edge = 1 / Math.max(Math.abs(Math.cos(a)) / hw, Math.abs(Math.sin(a)) / hd);
        return { x: Math.cos(a) * (edge + 1), z: Math.sin(a) * (edge + 1) };
    });
    it('stays outside the table every step of the way, from its seat to beside the one robbed', () => {
        for (const seat of seats) for (const victim of seats) {
            if (seat === victim) continue;
            const reach = besideVictim(seat, victim, 1);
            const start = aroundTable(seat, reach, 0, hw, hd, clear);
            expect(start.x).toBeCloseTo(seat.x);
            expect(start.z).toBeCloseTo(seat.z);
            // It ends beside the one robbed (pushed out a little if that spot is near a corner).
            const end = aroundTable(seat, reach, 1, hw, hd, clear);
            expect(Math.hypot(end.x - reach.x, end.z - reach.z)).toBeLessThan(clear + 0.01);
            for (let t = 0; t <= 1; t += 0.05) {
                const p = aroundTable(seat, reach, t, hw, hd, clear);
                expect(Math.abs(p.x) > hw + clear - 1e-6 || Math.abs(p.z) > hd + clear - 1e-6).toBe(true);
            }
        }
    });
    it('stops beside the one robbed, on the thief\'s side', () => {
        const reach = besideVictim(seats[0], seats[2], 1);
        const toThief = Math.hypot(reach.x - seats[0].x, reach.z - seats[0].z);
        expect(toThief).toBeLessThan(Math.hypot(seats[2].x - seats[0].x, seats[2].z - seats[0].z));
    });
});

describe('endedOnAMove', () => {
    it('holds the end screen for a move that plays out on the board', () => {
        for (const type of ['UNWRAPPED', 'STOLEN', 'SWAPPED'] as const) expect(endedOnAMove({ type })).toBe(true);
    });
    it('goes straight to the results after End Game, keeping your gift, or with no events', () => {
        for (const type of ['FORCED_END_GAME', 'PASSED_FINAL', 'RESTORED'] as const) expect(endedOnAMove({ type })).toBe(false);
        expect(endedOnAMove(undefined)).toBe(false);
    });
});

describe('the steal splash cutscene (the two figures)', () => {
    const R = 3, GAP = 1;
    it('grabs on the snatch: the table theft and the splash pull it at the same moment as its sound', () => {
        expect(THEFT_GRAB * THEFT_MS).toBeCloseTo(STEAL_STAGES.snatch, 5);
        expect(CUT.yank).toBe(STEAL_STAGES.snatch);
        expect(CUT.home).toBe(STEAL_STAGES.land);
    });
    it('starts with each at home, the one robbed holding the gift up', () => {
        const f = cutsceneAt(0, R, GAP);
        expect(f.thief.x).toBe(R);
        expect(f.victim.x).toBe(-R);
        expect(f.victim.hands).toBe(1);
    });
    it('sends the thief over to grab it (facing the one robbed), and back home with it held up', () => {
        const tug = cutsceneAt((CUT.arrive + CUT.yank) / 2, R, GAP);
        expect(Math.abs(tug.thief.x - (-R + GAP))).toBeLessThan(0.3);
        expect(tug.thief.yaw).toBeLessThan(0); // toward -x, where the one robbed is
        expect(tug.victim.yaw).toBeGreaterThan(0); // and they face each other
        expect(tug.thief.hands).toBe(1);
        const home = cutsceneAt(CUT.home + 50, R, GAP);
        expect(home.thief.x).toBeCloseTo(R, 5);
        expect(home.thief.hands).toBe(1);
        const running = cutsceneAt((CUT.yank + CUT.home) / 2, R, GAP);
        expect(running.thief.yaw).toBeGreaterThan(0); // heading home, toward +x
    });
    it('moves smoothly: no jumps in where either one is', () => {
        for (let ms = 0; ms < 3500; ms += 10) {
            const a = cutsceneAt(ms, R, GAP), b = cutsceneAt(ms + 10, R, GAP);
            expect(Math.abs(b.thief.x - a.thief.x)).toBeLessThan(0.25);
            expect(Math.abs(b.victim.x - a.victim.x)).toBeLessThan(0.25);
        }
    });
    it('knocks the one robbed over on the yank, and they get up again before the splash ends', () => {
        expect(Math.abs(cutsceneAt(CUT.yank - 20, R, GAP).victim.pose.tilt)).toBeLessThan(0.3);
        expect(Math.abs(cutsceneAt(CUT.yank + 500, R, GAP).victim.pose.tilt)).toBeGreaterThan(1.2);
        expect(Math.abs(cutsceneAt(CUT.yank + 2100, R, GAP).victim.pose.tilt)).toBeLessThan(0.05);
        expect(CUT.yank + 2100).toBeLessThan(STEAL_REVEAL_MS);
    });
    it('with reduced motion is a still of how it ends', () => {
        expect(cutsceneAt(0, R, GAP, true)).toEqual(cutsceneAt(2000, R, GAP, true));
        expect(cutsceneAt(0, R, GAP, true).thief.x).toBe(R);
    });
    it('keeps them on the stage either side (the bubble sits over each in turn)', () => {
        for (let ms = 0; ms < 5000; ms += 25) {
            const f = cutsceneAt(ms, R, GAP);
            expect(f.thief.x).toBeGreaterThanOrEqual(-R);
            expect(f.thief.x).toBeLessThanOrEqual(R + 1e-9);
            expect(f.victim.x).toBeGreaterThanOrEqual(-R - 0.5);
        }
    });
});

describe("the splash's back row: the onlookers doing the steal's crowd thing", () => {
    it('stands one to three of them across the middle, clear of the two at the front', () => {
        for (const n of [1, 2, 3]) {
            const spots = crowdSpots(n);
            expect(spots).toHaveLength(n);
            for (const x of spots) expect(Math.abs(x)).toBeLessThan(0.7);
        }
        expect(crowdSpots(0)).toEqual([]);
        expect(crowdSpots(5)).toHaveLength(3);
    });
    it('a crowd, not a chorus line: each does something different, and not all at once', () => {
        const kinds = [0, 1, 2].map(i => crowdMix('photo', i));
        expect(kinds[0]).toBe('photo');
        expect(new Set(kinds).size).toBe(3);
        expect(new Set(CROWD_DELAY).size).toBe(CROWD_DELAY.length);
        // The second is later to gasp than the first.
        expect(crowdAt(CUT.yank + 100, 'gasp', 0, 0).hands).toBeGreaterThan(0.5);
        expect(crowdAt(CUT.yank + 100, 'gasp', 0, 1).hands).toBe(0);
    });
    it('a gasp: watching, then hands up on the snatch', () => {
        expect(crowdAt(CUT.yank - 100, 'gasp', 0, 0).hands).toBe(0);
        expect(crowdAt(CUT.yank + 300, 'gasp', 0, 0).hands).toBeGreaterThan(0.9);
    });
    it('popcorn the whole show; phones up and flashing on the snatch; a slow clap once home', () => {
        expect(crowdAt(100, 'popcorn', 0, 0).prop).toBe('popcorn');
        expect(crowdAt(100, 'photo', 0, 0).prop).toBeNull();
        expect(crowdAt(CUT.yank + 20, 'photo', 0, 0)).toMatchObject({ prop: 'phone' });
        expect(crowdAt(CUT.yank + 20, 'photo', 0, 0).flash).toBeGreaterThan(0.8);
        expect(crowdAt(CUT.yank + 250, 'photo', 0, 0).flash).toBe(0);
        expect(crowdAt(CUT.home - 50, 'slowclap', 0, 0).clap).toBe(0);
        expect(Math.max(...[100, 150, 200].map(d => crowdAt(CUT.home + d, 'slowclap', 0, 0).clap))).toBeGreaterThan(0.9);
    });
    it('they face the middle, and reduced motion holds them still, in the act', () => {
        expect(crowdAt(0, 'gasp', -2, 0).yaw).toBeGreaterThan(0);
        expect(crowdAt(0, 'gasp', 2, 0).yaw).toBeLessThan(0);
        expect(crowdAt(0, 'photo', 0, 0, true)).toMatchObject({ prop: 'phone', flash: 0 });
        expect(crowdAt(5000, 'popcorn', 0, 0, true)).toEqual(crowdAt(0, 'popcorn', 0, 0, true));
    });
});
