import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { GameLogic } from '../worker/gameLogic';
import {
    CROWDS, GETAWAYS, REACTIONS, SHOWS, PLAIN_FLAIR, dealt, flairFromEvents, heatLevel, soundsFragile, stealFlair, type StealFacts,
} from '../shared/stealFlair';

// Steals that don't all look the same (shared/stealFlair.ts): the look is dealt from decks shuffled per
// game, from facts the server stamps on each steal's event.

const facts = (n: number, more: Partial<StealFacts> = {}): StealFacts => ({ giftId: 'g', fromId: 'v', n, seed: 1234, heat: 1, ...more });

describe('dealing from a deck', () => {
    it('is the same every time for the same seed and steal', () => {
        fc.assert(fc.property(fc.integer({ min: 0, max: 2 ** 31 }), fc.nat(500), (seed, n) => {
            expect(stealFlair(facts(n, { seed }))).toEqual(stealFlair(facts(n, { seed })));
        }));
    });
    it('never deals the same card twice running, and deals every card each time round', () => {
        fc.assert(fc.property(fc.integer({ min: 0, max: 2 ** 31 }), seed => {
            for (const values of [GETAWAYS, REACTIONS, CROWDS, SHOWS] as const) {
                const run = Array.from({ length: values.length * 4 }, (_, n) => dealt(values as readonly string[], seed, 'd', n));
                for (let i = 1; i < run.length; i++) expect(run[i]).not.toBe(run[i - 1]);
                for (let r = 0; r < 4; r++) expect(new Set(run.slice(r * values.length, (r + 1) * values.length)).size).toBe(values.length);
            }
        }));
    });
    it('shuffles differently from game to game', () => {
        const order = (seed: number) => Array.from({ length: SHOWS.length }, (_, n) => dealt(SHOWS, seed, 'show', n)).join();
        const orders = new Set(Array.from({ length: 20 }, (_, s) => order(s * 7919)));
        expect(orders.size).toBeGreaterThan(10);
    });
    it('reaches every getaway, reaction, crowd and show', () => {
        const seen = { getaway: new Set(), reaction: new Set(), crowd: new Set(), show: new Set() };
        for (let n = 0; n < 60; n++) {
            const f = stealFlair(facts(n, { size: n % 7 === 0 ? 'huge' : 'shoebox' }));
            seen.getaway.add(f.getaway); seen.reaction.add(f.reaction); seen.crowd.add(f.crowd); seen.show.add(f.show);
        }
        expect(seen.getaway.size).toBe(GETAWAYS.length);
        expect(seen.reaction.size).toBe(REACTIONS.length);
        expect(seen.crowd.size).toBe(CROWDS.length);
        expect(seen.show.size).toBe(SHOWS.length);
    });
    it('steals in a row differ in every way (getaway, reaction, crowd, show)', () => {
        for (let n = 1; n < 40; n++) {
            const a = stealFlair(facts(n - 1)), b = stealFlair(facts(n));
            // (A bowling ball always means bowled over and a STRIKE!: those two may come round again then.)
            const dims = a.getaway === 'bowl' || b.getaway === 'bowl' ? (['getaway', 'crowd'] as const) : (['getaway', 'reaction', 'crowd', 'show'] as const);
            expect(dims.filter(k => a[k] === b[k])).toEqual([]);
        }
    });
});

describe('what happened decides some of it', () => {
    it('a big gift is staggered home under; a tiny one pocketed; a breakable one juggled', () => {
        for (let n = 0; n < 10; n++) {
            expect(stealFlair(facts(n, { size: 'huge' })).getaway).toBe('stagger');
            expect(stealFlair(facts(n, { size: 'big' })).getaway).toBe('stagger');
            expect(stealFlair(facts(n, { size: 'shoebox' })).getaway).not.toBe('stagger');
        }
        expect(stealFlair(facts(0, { size: 'pocket' })).gag).toBe('pocket');
        expect(stealFlair(facts(0, { fragile: true })).gag).toBe('juggle');
        expect(stealFlair(facts(0, { fragile: true, size: 'huge' })).gag).toBeNull();
        expect(soundsFragile('A glass unicorn')).toBe(true);
        expect(soundsFragile('A world’s best boss mug')).toBe(true);
        expect(soundsFragile('A yodeling pickle')).toBe(false);
    });
    it('kickers come most telling first; the steal that locks it gets a dance (not a swap)', () => {
        expect(stealFlair(facts(0, { revenge: true, host: true, heat: 3, locks: true })).kickers).toEqual(['revenge', 'host', 'hot', 'locks']);
        expect(stealFlair(facts(0, { fresh: true })).kickers).toEqual(['fresh']);
        // A bowling ball: down like a pin, STRIKE!
        const bowled = Array.from({ length: 12 }, (_, n) => stealFlair(facts(n))).find(f => f.getaway === 'bowl')!;
        expect(bowled).toMatchObject({ reaction: 'bowled', show: 'strike' });
        expect(stealFlair(facts(0, { locks: true })).dance).toBe(true);
        expect(stealFlair(facts(0, { locks: true, swap: true })).dance).toBe(false);
        expect(stealFlair(facts(0, { wayBack: true, swap: true })).arcs).toBe(true);
    });
    it('a gift heats up the more it is stolen', () => {
        expect([1, 2, 3, 4, 9].map(heatLevel)).toEqual([0, 1, 2, 3, 3]);
    });
    it('a pinned look wins', () => {
        expect(stealFlair(facts(3, { pin: { show: 'wanted', getaway: 'moonwalk' } }))).toMatchObject({ show: 'wanted', getaway: 'moonwalk' });
    });
    it("an old game's steal (no facts) plays today's look", () => {
        expect(flairFromEvents([{ type: 'STOLEN' }])).toBeNull();
        expect(PLAIN_FLAIR).toMatchObject({ getaway: 'tiptoe', reaction: 'bowled', crowd: 'gasp', show: 'plain' });
        expect(flairFromEvents([{ type: 'STOLEN', steal: facts(2) }, { type: 'JOINED' }], 'g')).toEqual(stealFlair(facts(2)));
        expect(flairFromEvents([{ type: 'STOLEN', steal: facts(2) }], 'other')).toBeNull();
    });
});

/** p1..pN in that turn order, one gift each. */
function table(n: number, descriptions: string[] = [], steals = 3) {
    const g = new GameLogic();
    let id = 0;
    g.generateId = () => `id${++id}`;
    for (let i = 1; i <= n; i++) {
        g.addPlayer(`p${i}`, `P${i}`);
        g.addGift(descriptions[i - 1] ?? `Gift ${i}`, `p${i}`);
    }
    g.setStealsPerGift(steals, 'p1');
    g.startGame(Array.from({ length: n }, (_, i) => `p${i + 1}`), 'p1');
    return g;
}
const lastFacts = (g: GameLogic) => g.events.filter(e => e.type === 'STOLEN' || e.type === 'SWAPPED').at(-1)?.steal;
const openOne = (g: GameLogic) => {
    const w = g.gifts.find(x => !x.isUnwrapped && !x.ownerId)!;
    g.unwrapGift(g.activePlayerId!, w.id);
    return w;
};

describe('the server stamps each steal', () => {
    it('with the facts: count, heat, the host, straight after an unwrap', () => {
        const g = table(4);
        const first = openOne(g); // p1 opens
        g.stealGift('p2', first.id); // p2 takes it straight away
        expect(lastFacts(g)).toMatchObject({ giftId: first.id, fromId: 'p1', n: 0, heat: 1, fresh: true, host: true });
        expect(lastFacts(g)?.revenge).toBeUndefined();
        // p1 (robbed) goes next and opens; p3 then takes p2's: not fresh (that gift was opened a while back).
        openOne(g);
        g.stealGift('p3', first.id);
        expect(lastFacts(g)).toMatchObject({ n: 1, heat: 2 });
        expect(lastFacts(g)?.fresh).toBeUndefined();
        expect(lastFacts(g)?.host).toBeUndefined();
    });
    it('revenge: stealing from whoever robbed you', () => {
        const g = table(4);
        const a = openOne(g); // p1
        g.stealGift('p2', a.id); // p2 robs p1
        const b = openOne(g); // p1 opens another
        expect(g.activePlayerId).toBe('p3');
        g.unwrapGift('p3', g.gifts.find(x => !x.isUnwrapped && !x.ownerId)!.id);
        // p4 is up; p4 robs p1 of b, so p1 is up again and robs p2 (who robbed them): revenge.
        g.stealGift('p4', b.id);
        expect(g.activePlayerId).toBe('p1');
        g.stealGift('p1', a.id);
        expect(lastFacts(g)).toMatchObject({ fromId: 'p2', revenge: true, heat: 2 });
    });
    it('the steal that locks it, the size and a breakable gift', () => {
        const g = table(4, ['A glass vase'], 1);
        const vase = g.gifts.find(x => x.description === 'A glass vase')!;
        vase.wrap = { ...vase.wrap!, size: 'big' };
        g.unwrapGift(g.activePlayerId!, vase.id);
        const thief = g.activePlayerId!;
        g.stealGift(thief, vase.id);
        expect(lastFacts(g)).toMatchObject({ locks: true, fragile: true, size: 'big' });
        expect(stealFlair(lastFacts(g)!)).toMatchObject({ getaway: 'stagger', dance: true, gag: null });
    });
    it('is the same seed through a game, and the look is a pure function of it', () => {
        const g = table(5);
        const a = openOne(g);
        g.stealGift(g.activePlayerId!, a.id);
        const s1 = lastFacts(g)!;
        openOne(g);
        const b = openOne(g);
        g.stealGift(g.activePlayerId!, b.id);
        const s2 = lastFacts(g)!;
        expect(s2.seed).toBe(s1.seed);
        expect(s2.n).toBe(s1.n + 1);
        const f1 = stealFlair(s1), f2 = stealFlair(s2);
        expect(f1.show).not.toBe(f2.show);
        expect(f1.reaction).not.toBe(f2.reaction);
    });
});
