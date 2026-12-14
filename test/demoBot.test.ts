import { describe, it, expect } from 'vitest';
import { appeal, botLines, botThoughtLine, planBotPing, planBotTurn, shortName, WAY_BACK_SWAP_MARGIN } from '../worker/demoBot';
import { ARRIVAL_LINES, LOBBY_ASIDES, lobbyGiftLines, lobbyRivalLines, lobbySmackLines } from '../worker/gameState';
import { isPitch, type Gift } from '../shared/protocol';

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

    it('only pitches a low-rated unlocked gift, at most occasionally for the whole table', () => {
        const pool = Array.from({ length: 60 }, (_, i) => gift(String(i), `p${i}`, true));
        const offers = pool.filter(g => appeal(g.ownerId!, g) < 0.35);
        expect(offers.length).toBeGreaterThan(1);
        expect(planBotPing(pool.filter(g => !offers.includes(g)), 3, () => 0)).toBeNull();
        expect(planBotPing([{ ...offers[0], isUnwrapped: false }, { ...offers[1], stealsLeft: 0 }], 3, () => 0)).toBeNull();
        const pitches = Array.from({ length: 500 }, (_, i) => planBotPing(pool, 3, seeded(i))).filter(p => !!p);
        expect(pitches.length).toBeGreaterThan(60);
        expect(pitches.length).toBeLessThan(170);
        for (const p of pitches) {
            expect(isPitch(p.pitch)).toBe(true);
            expect(offers.some(g => g.id === p.giftId && g.ownerId === p.playerId)).toBe(true);
        }
    });

    it('can mutter about a pitch during deliberation, leaving its last word and choice alone', () => {
        const thought = { giftId: 'vinyl', line: 'Hmm…' };
        expect(botThoughtLine(thought, 'Kai', false)).toContain('Kai really wants rid');
        expect(botThoughtLine(thought, undefined, false)).toBe('Hmm…');
        expect(botThoughtLine(thought, 'Kai', true)).toBe('Hmm…');
    });

    it("never open the gift they brought, unless it's the only move left", () => {
        const mine = { ...gift('mine', null, false), submittedById: 'bot' };
        const pile = [mine, gift('w1', null, false), gift('w2', null, false)];
        for (let seed = 1; seed <= 200; seed++) {
            const d = planBotTurn({ botId: 'bot', gifts: [...opened, ...pile], stealable: opened, wrapped: pile, final: false, nameOf, random: seeded(seed) });
            if (d.kind === 'unwrap') expect(d.giftId).not.toBe('mine');
        }
        // Only their own left wrapped: they steal if they can...
        for (let seed = 1; seed <= 50; seed++) {
            expect(planBotTurn({ botId: 'bot', gifts: [...opened, mine], stealable: opened, wrapped: [mine], final: false, nameOf, random: seeded(seed) }).kind).toBe('steal');
        }
        // ...and open it only with nothing to steal.
        const d = planBotTurn({ botId: 'bot', gifts: [mine], stealable: [], wrapped: [mine], final: false, nameOf, random: seeded(1) });
        expect(d).toMatchObject({ kind: 'unwrap', giftId: 'mine' });
    });

    it('steal often mid-game, always the gift they like best, and think it over first', () => {
        let steals = 0;
        const favourite = [...opened].sort((a, b) => appeal('bot', b) - appeal('bot', a))[0];
        for (let seed = 1; seed <= 400; seed++) {
            const d = planBotTurn({ botId: 'bot', gifts, stealable: opened, wrapped, final: false, nameOf, random: seeded(seed) });
            // Picky: it looks over a few gifts before deciding.
            expect(d.ponder.length).toBeGreaterThanOrEqual(3);
            expect(d.ponder.length).toBeLessThanOrEqual(6);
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

    it('on boomerang mode\'s way back, trade for any gift they like a bit more (a market), else keep', () => {
        let swaps = 0;
        for (let i = 0; i < 40; i++) {
            const mine = gift(`mine${i}`, 'bot', true);
            const all = [mine, ...opened];
            const best = [...opened].sort((a, b) => appeal('bot', b) - appeal('bot', a))[0];
            const d = planBotTurn({ botId: 'bot', gifts: all, stealable: opened, wrapped: [], final: true, wayBack: true, nameOf, random: seeded(i) });
            const gain = appeal('bot', best) - appeal('bot', mine);
            if (gain > WAY_BACK_SWAP_MARGIN) {
                expect(d).toMatchObject({ kind: 'steal', giftId: best.id });
                swaps++;
            } else expect(d.kind).toBe('keep');
        }
        // More trades than the last word's "much more" would make (and some keeps).
        expect(swaps).toBeGreaterThan(10);
        expect(swaps).toBeLessThan(40);
    });

    it('name gifts the way people do', () => {
        expect(shortName('A retro vinyl of synthwave holiday covers')).toBe('retro vinyl');
        expect(shortName('The plush wolf that howls when you clap')).toBe('plush wolf');
        expect(shortName('Socks')).toBe('socks');
        expect(shortName('🎁')).toBe('that one');
    });
});

describe('bot lines', () => {
    const giftName = 'yodeling pickle';
    const who = 'Emerson';
    const box = 'the little gift bag';
    // Was 3, 2, 2, 2, 3, 2, 2, 4, 3, 3, 2, 4.
    const pools = [
        botLines.finalOwn,
        botLines.finalEye(giftName),
        botLines.finalSwap(who),
        botLines.finalTempt(giftName),
        botLines.finalKeep,
        botLines.glanceOpen(giftName),
        botLines.glanceWrapped(box),
        botLines.eyeSteal(giftName),
        botLines.stealSorry(who),
        botLines.consider(giftName, who),
        botLines.whichWrapped,
        botLines.takeWrapped(box),
    ];

    it('has about twice as many short lines for each beat', () => {
        expect(pools.map(p => p.length)).toEqual([6, 4, 4, 4, 6, 4, 7, 8, 6, 6, 4, 8]);
        for (const pool of pools) {
            expect(new Set(pool).size).toBe(pool.length);
            for (const line of pool) {
                expect(line.length).toBeLessThanOrEqual(50);
                expect(line).toMatch(/^[^\s].*\S$/);
                expect(line).not.toMatch(/undefined|null/);
            }
        }
        // The last thing it says when it takes a gift has to name the owner.
        for (const line of [...botLines.stealSorry('Kai'), ...botLines.finalSwap('Kai')]) {
            expect(line).toContain('Kai');
        }
    });

    it('actually says those lines, not a shorter list', () => {
        const nameOf = (id: string | null) => ({ bot: 'Avery', p1: 'Kai' }[id ?? ''] ?? 'someone');
        const opened = [gift('vinyl', 'p1', true)];
        const wrapped = [gift('w1', null, false), gift('w2', null, false)];
        const seen = new Set<string>();
        for (let seed = 1; seed <= 200; seed++) {
            const d = planBotTurn({
                botId: 'bot', gifts: [...opened, ...wrapped], stealable: opened, wrapped, final: false, nameOf, random: seeded(seed),
            });
            for (const t of d.ponder) seen.add(t.line);
        }
        // The old mid-game pools could only produce 16 distinct lines for this pile.
        expect(seen.size).toBeGreaterThan(16);
    });

    it('has about twice as many short lobby lines', () => {
        expect(ARRIVAL_LINES).toHaveLength(8);
        expect(LOBBY_ASIDES).toHaveLength(6);
        expect(lobbyRivalLines('Kai')).toHaveLength(6);
        expect(lobbyGiftLines('Mug')).toHaveLength(4);
        const title = 'Exploding Kittens Party Pack';
        const longClaims = new Set([
            `Whoever brought "${title}": that one's MINE.`,
            `I'm stealing "${title}". Just so you know.`,
        ]);
        for (const line of lobbyGiftLines(title)) {
            expect(line.length).toBeLessThanOrEqual(longClaims.has(line) ? 70 : 50);
        }
        for (const line of [...ARRIVAL_LINES, ...LOBBY_ASIDES, ...lobbyRivalLines('Emerson')]) {
            expect(line.length).toBeLessThanOrEqual(50);
            expect(line).toMatch(/^[^\s].*\S$/);
        }
        expect(lobbySmackLines(null, null)).toEqual([...LOBBY_ASIDES]);
        expect(lobbySmackLines('Mug', 'Kai').some(l => l.includes('Mug') && l.includes('Kai'))).toBe(false);
        expect(lobbySmackLines('Mug', null).some(l => l.includes('Mug'))).toBe(true);
        expect(lobbySmackLines(null, 'Kai').every(l => !l.includes('Mug'))).toBe(true);
    });
});
