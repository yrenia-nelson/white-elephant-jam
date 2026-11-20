import { describe, it, expect } from 'vitest';
import { appeal, planBotTurn, shortName } from '../worker/demoBot';
import type { Gift } from '../shared/protocol';

// A seeded random, so the odds below are checked the same way every run.
const seeded = (seed: number) => {
    // mulberry32: well spread from the very first number, whatever the seed.
    let t = Math.imul(seed, 2654435761) >>> 0;
    return () => {
        t = (t + 0x6d2b79f5) >>> 0;
        let r = Math.imul(t ^ (t >>> 15), 1 | t);
        r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
        return ((r ^ (r >>> 14)) >>> 0) / 2 ** 32;
    };
};
const gift = (id: string, owner: string | null, opened: boolean, stealsLeft = 3): Gift =>
    ({ id, description: `A ${id} of fine quality`, submittedById: null, ownerId: owner, isUnwrapped: opened, stealsLeft, wrap: { size: 'shoebox', shape: 'box' } });

describe('demo bots', () => {
    const names: Record<string, string> = { bot: 'Avery', p1: 'Kai', p2: 'Sasha', p3: 'Riley' };
    const nameOf = (id: string | null) => names[id ?? ''] ?? 'someone';
    // Mid-game: three opened gifts (held by others), three still wrapped.
    const opened = [gift('vinyl', 'p1', true), gift('mug', 'p2', true), gift('socks', 'p3', true, 1)];
    const wrapped = [gift('w1', null, false), gift('w2', null, false), gift('w3', null, false)];
    const gifts = [...opened, ...wrapped];

    it('steal often mid-game, always the gift they like best, and think it over first', () => {
        let steals = 0;
        const favourite = [...opened].sort((a, b) => appeal('bot', b) - appeal('bot', a))[0];
        for (let seed = 1; seed <= 400; seed++) {
            const d = planBotTurn({ botId: 'bot', gifts, stealable: opened, wrapped, final: false, nameOf, random: seeded(seed) });
            expect(d.ponder.length).toBeGreaterThanOrEqual(1);
            expect(d.ponder.length).toBeLessThanOrEqual(3);
            for (const t of d.ponder) {
                expect(t.line).toMatch(/^[^\s].*\S$/);
                expect(t.line).not.toMatch(/undefined|null/);
            }
            if (d.kind === 'steal') {
                steals++;
                expect(d.giftId).toBe(favourite.id);
                expect(d.ponder.at(-1)!.line).toMatch(new RegExp(nameOf(favourite.ownerId))); // "Sorry, Kai!"
            } else {
                expect(d.kind).toBe('unwrap');
                expect(wrapped.map(g => g.id)).toContain((d as { giftId: string }).giftId);
            }
        }
        expect(steals / 400).toBeGreaterThan(0.3);
        expect(steals / 400).toBeLessThan(0.9);
    });

    it('rarely steal when almost nothing is open, and always steal when nothing is left to unwrap', () => {
        const early = [gift('vinyl', 'p1', true), ...Array.from({ length: 7 }, (_, i) => gift(`w${i}`, null, false))];
        let steals = 0;
        for (let seed = 1; seed <= 400; seed++) {
            const d = planBotTurn({ botId: 'bot', gifts: early, stealable: [early[0]], wrapped: early.slice(1), final: false, nameOf, random: seeded(seed) });
            if (d.kind === 'steal') steals++;
        }
        expect(steals / 400).toBeLessThan(0.45);
        const d = planBotTurn({ botId: 'bot', gifts: opened, stealable: opened, wrapped: [], final: false, nameOf, random: seeded(7) });
        expect(d.kind).toBe('steal');
    });

    it('on the final turn, swap only for a gift they like much more', () => {
        const mine = gift('mine', 'bot', true);
        const all = [mine, ...opened];
        const best = [...opened].sort((a, b) => appeal('bot', b) - appeal('bot', a))[0];
        const d = planBotTurn({ botId: 'bot', gifts: all, stealable: opened, wrapped: [], final: true, nameOf, random: seeded(3) });
        if (appeal('bot', best) - appeal('bot', mine) > 0.25) expect(d).toMatchObject({ kind: 'steal', giftId: best.id });
        else expect(d.kind).toBe('keep');
        expect(planBotTurn({ botId: 'bot', gifts: [mine], stealable: [], wrapped: [], final: true, nameOf, random: seeded(3) }).kind).toBe('keep');
    });

    it('name gifts the way people do', () => {
        expect(shortName('A retro vinyl of synthwave holiday covers')).toBe('retro vinyl');
        expect(shortName('The plush wolf that howls when you clap')).toBe('plush wolf');
        expect(shortName('Socks')).toBe('socks');
        expect(shortName('🎁')).toBe('that one');
    });
});
