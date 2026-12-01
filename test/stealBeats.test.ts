import { describe, expect, it } from 'vitest';
import {
    STEAL_REVEAL_LOCKED_MS, STEAL_REVEAL_MS, STEAL_REVEAL_REDUCED_MS, STEAL_SPLASH_DELAY_MS, STEAL_SPLASH_FROM_MS, STEAL_STAGES, giftPhrase, pickStealReveal,
    robbedLine, stealHeadline, stealRevealMs, stealStageFor, stealStages, stealsLeftLine, type StolenMoment,
} from '../src/components/stealBeats';
import { STEAL_MOMENT_MS, UNWRAP_REVEAL_MS } from '../shared/protocol';
import { faster, fasterTransition } from '../src/components/revealSpeed';
import { THEFT_GRAB, THEFT_MS, theftAt } from '../src/components/table3d/theft';

const m = (giftId: string, key: number, from: string, to: string): StolenMoment => ({ giftId, key, from, to });

describe('steal reveal banner', () => {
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
    it('is short: every beat lands before it clears, and it is well under an unwrap', () => {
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
        expect(pickStealReveal([m('g1', 3, 'ann', 'bea')], stolen, 'PLAYING')).toEqual(m('g1', 3, 'ann', 'bea'));
        expect(pickStealReveal([m('g1', 3, 'ann', 'bea')], stolen, 'FINAL_STEAL')).not.toBeNull();
    });
    it('shows nothing without a steal', () => {
        expect(pickStealReveal([], stolen, 'PLAYING')).toBeNull();
    });
    it('skips the swap that ends the game', () => {
        const swap = [m('g1', 4, 'ann', 'bea'), m('g2', 5, 'bea', 'ann')];
        expect(pickStealReveal(swap, { type: 'SWAPPED', actorId: 'bea' }, 'ENDED')).toBeNull();
        expect(pickStealReveal(swap, stolen, 'ENDED')).toBeNull();
    });
    it('skips an undone steal (the gift going back is not a steal)', () => {
        expect(pickStealReveal([m('g1', 6, 'bea', 'ann')], { type: 'UNDONE', actorId: 'host' }, 'PLAYING')).toBeNull();
    });
    it('takes the move the thief made, the newest one', () => {
        const both = [m('g1', 7, 'ann', 'bea'), m('g2', 8, 'cy', 'dee'), m('g3', 9, 'cy', 'bea')];
        expect(pickStealReveal(both, stolen, 'PLAYING')?.giftId).toBe('g3');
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
