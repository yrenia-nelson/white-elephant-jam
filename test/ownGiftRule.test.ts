import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { GameLogic } from '../worker/gameLogic';
import { buildBackup, parseBackup } from '../worker/backup';

// Who can end up with the gift they brought. Always: no swap hands someone their own gift. With the
// host's "never your own" rule (noOwnGift), nobody opens, steals or swaps for it either, unless it's
// the only move left. See spec/ownGift.qnt.

/** p1..pN in that turn order, one gift each ("Gift i" brought by pi). */
function table(n: number, opts: { noOwnGift?: boolean; boomerang?: boolean; steals?: number } = {}) {
    const g = new GameLogic();
    let id = 0;
    g.generateId = () => `id${++id}`;
    for (let i = 1; i <= n; i++) {
        g.addPlayer(`p${i}`, `P${i}`);
        g.addGift(`Gift ${i}`, `p${i}`);
    }
    g.setStealsPerGift(opts.steals ?? 3, 'p1');
    if (opts.boomerang) g.setBoomerang(true, 'p1');
    if (opts.noOwnGift) g.setNoOwnGift(true, 'p1');
    g.startGame(Array.from({ length: n }, (_, i) => `p${i + 1}`), 'p1');
    return g;
}
const brought = (g: GameLogic, p: string) => g.gifts.find(x => x.submittedById === p)!;
const held = (g: GameLogic, p: string) => g.gifts.find(x => x.ownerId === p)!;

describe('the own-gift rule setting', () => {
    it('is off unless a host turns it on, in the lobby only, and is logged', () => {
        const g = new GameLogic();
        g.addPlayer('p1', 'P1');
        g.addPlayer('p2', 'P2');
        expect(g.noOwnGift).toBe(false);
        expect(g.getState('p1').noOwnGift).toBeUndefined();
        expect(() => g.setNoOwnGift(true, 'p2')).toThrow(/host/);
        expect(g.setNoOwnGift(true, 'p1')).toBe(true);
        expect(g.setNoOwnGift(true, 'p1')).toBe(false);
        expect(g.events.at(-1)?.type).toBe('OWN_GIFT_SET');
        expect(g.getState('p2').noOwnGift).toBe(true);
        g.addGift('a', 'p1'); g.addGift('b', 'p2');
        g.startGame(['p1', 'p2'], 'p1');
        expect(() => g.setNoOwnGift(false, 'p1')).toThrow(/started/);
    });

    it('survives storage and a backup', () => {
        const g = table(3, { noOwnGift: true });
        const copy = new GameLogic();
        copy.fromState(JSON.parse(JSON.stringify(g.toState())));
        expect(copy.noOwnGift).toBe(true);
        const src = { game: g, turnTimerMs: 0, giversOnOpen: false, details: { budget: '', notes: '', topic: '' }, sentGiftIds: new Set<string>() };
        const restored = parseBackup(JSON.parse(JSON.stringify(buildBackup(src as never))), { importerId: 'me', importerName: 'P1' });
        const back = new GameLogic();
        back.fromState(restored.state);
        expect(back.noOwnGift).toBe(true);
        const off = new GameLogic();
        off.fromState(JSON.parse(JSON.stringify(table(2).toState())));
        expect(off.noOwnGift).toBe(false);
    });
});

describe('always: no swap hands anyone the gift they brought', () => {
    it('hidden givers: only the acting player gets legal targets, nobody gets a giver-specific exclusion', () => {
        const g = table(4);
        for (const [who, from] of ['12', '23', '34', '41']) g.unwrapGift('p' + who, brought(g, 'p' + from).id);
        for (const viewer of ['p1', 'p2', 'p3', 'p4', null]) {
            const s = g.getState(viewer, { giversOnOpen: false });
            expect(s).not.toHaveProperty('noHandBack');
            if (viewer === 'p1') expect(s.swapTargets?.sort()).toEqual([held(g, 'p3').id, held(g, 'p4').id].sort());
            else expect(s).not.toHaveProperty('swapTargets');
            if (viewer) expect(s.gifts.find(x => x.ownerId === viewer)?.submittedById).toBeNull();
        }
    });

    it("on the final turn, the first player can't swap with whoever brought the gift they hold", () => {
        const g = table(2);
        g.unwrapGift('p1', brought(g, 'p2').id);
        g.unwrapGift('p2', brought(g, 'p1').id);
        expect(g.status).toBe('FINAL_STEAL');
        // p1 holds p2's gift: swapping with p2 would hand it straight back.
        expect(g.isStealable('p1', held(g, 'p2'))).toBe(false);
        expect(g.getState('p1').swapTargets).toEqual([]);
        g.stealGift('p1', held(g, 'p2').id);
        expect(g.status).toBe('FINAL_STEAL'); // nothing happened
        expect(g.moveOptions().map(o => o.kind)).toEqual(['keep']);
    });

    it("on boomerang mode's way back a steal is a trade, and it may hand the one robbed the gift they brought", () => {
        const g = table(3, { boomerang: true });
        // p1 opens p2's, p2 opens p3's, p3 opens p1's.
        g.unwrapGift('p1', brought(g, 'p2').id);
        g.unwrapGift('p2', brought(g, 'p3').id);
        g.unwrapGift('p3', brought(g, 'p1').id);
        expect(g.reversePass).not.toBeNull();
        expect(g.activePlayerId).toBe('p3');
        // p3 holds p1's gift: stealing from p1 hands p1 back the gift they brought, which the way back allows.
        // p2 holds p3's own gift: taking it back is allowed too (the light rule; it hands p1's to p2).
        expect(g.isStealable('p3', held(g, 'p1'))).toBe(true);
        expect(g.isStealable('p3', held(g, 'p2'))).toBe(true);
        expect(g.getState('p3').swapTargets?.sort()).toEqual([held(g, 'p1').id, held(g, 'p2').id].sort());
        g.stealGift('p3', held(g, 'p1').id);
        expect(held(g, 'p1').submittedById).toBe('p1');
    });

    it('opening or stealing back your own gift is still allowed (the light rule)', () => {
        const g = table(3);
        g.unwrapGift('p1', brought(g, 'p1').id);
        expect(held(g, 'p1').submittedById).toBe('p1');
        g.unwrapGift('p2', brought(g, 'p3').id);
        // p3 steals their own gift back from p2.
        g.stealGift('p3', brought(g, 'p3').id);
        expect(held(g, 'p3').submittedById).toBe('p3');
    });
});

describe('with "never your own" on', () => {
    it("you can't open the gift you brought while there's another one to open", () => {
        const g = table(3, { noOwnGift: true });
        expect(g.canUnwrap('p1', brought(g, 'p1'))).toBe(false);
        expect(() => g.unwrapGift('p1', brought(g, 'p1').id)).toThrow(/you brought/);
        expect(g.unwrappable('p1').map(x => x.submittedById).sort()).toEqual(['p2', 'p3']);
        expect(g.getState('p1').gifts.find(x => x.submittedById === 'p1')?.ownerId).toBeNull();
    });

    it('when yours is the last one in the pile, you steal instead', () => {
        const g = table(3, { noOwnGift: true });
        g.unwrapGift('p1', brought(g, 'p2').id);
        g.unwrapGift('p2', brought(g, 'p1').id);
        expect(g.activePlayerId).toBe('p3');
        expect(g.unwrappable('p3')).toEqual([]);
        expect(g.moveOptions().map(o => o.kind)).toEqual(['steal', 'steal']);
        // Auto-play (and a group vote) steals too.
        g.playForActivePlayer();
        expect(g.gifts.filter(x => !x.isUnwrapped)).toHaveLength(1);
        expect(g.tally.robbed.p1 ?? g.tally.robbed.p2).toBe(1);
    });

    it("but if there's nothing to steal either, you may open it (the game never gets stuck)", () => {
        // With everyone's gift in the pile this can't happen (whoever opened the others had a choice), but
        // a force-started game can be short of gifts: here only p1 brought one.
        const g = new GameLogic();
        g.addPlayer('p1', 'P1'); g.addPlayer('p2', 'P2');
        g.addGift('Gift 1', 'p1');
        g.setNoOwnGift(true, 'p1');
        g.startGame(['p1', 'p2'], 'p1', true);
        expect(g.activePlayerId).toBe('p1');
        expect(g.unwrappable('p1').map(x => x.submittedById)).toEqual(['p1']);
        g.unwrapGift('p1', brought(g, 'p1').id);
        expect(held(g, 'p1').submittedById).toBe('p1');
    });

    it("you can't steal or swap for your own gift", () => {
        const g = table(3, { noOwnGift: true });
        g.unwrapGift('p1', brought(g, 'p3').id);
        expect(g.isStealable('p3', brought(g, 'p3'))).toBe(false);
        g.unwrapGift('p2', brought(g, 'p1').id);
        g.stealGift('p3', brought(g, 'p3').id);
        expect(held(g, 'p3')).toBeUndefined(); // nothing happened
    });
});

/**
 * Plays a random game to the end through moveOptions (what a vote or auto-play could do). `check`
 * sees who moved, what they could open just before, and who held what before the move.
 */
function playRandomly(g: GameLogic, picks: number[], check: (mover: string, couldOpen: string[], couldSteal: number, before: Map<string, string | null>) => void) {
    for (let step = 0; step < 200 && g.status !== 'ENDED'; step++) {
        const options = g.moveOptions();
        if (options.length === 0) break;
        const mover = g.activePlayerId!;
        const couldOpen = g.unwrappable(mover).map(x => x.id);
        const couldSteal = g.gifts.filter(x => g.isStealable(mover, x)).length;
        const before = new Map(g.gifts.map(x => [x.id, x.ownerId]));
        g.applyMoveOption(options[picks[step % picks.length] % options.length].id);
        check(mover, couldOpen, couldSteal, before);
    }
}

describe('in any game', () => {
    const settings = fc.record({
        n: fc.integer({ min: 2, max: 6 }),
        steals: fc.integer({ min: 1, max: 5 }),
        boomerang: fc.boolean(),
        noOwnGift: fc.boolean(),
        picks: fc.array(fc.nat(), { minLength: 1, maxLength: 60 }),
    });

    it('only boomerang\'s way back hands someone their own gift (in a trade), and with "never your own" you only take yours when it was the only move', () => {
        fc.assert(fc.property(settings, ({ n, steals, boomerang, noOwnGift, picks }) => {
            const g = table(n, { steals, boomerang, noOwnGift });
            playRandomly(g, picks, (mover, couldOpen, couldSteal, before) => {
                for (const gift of g.gifts) {
                    const now = gift.ownerId;
                    if (!now || now === before.get(gift.id) || now !== gift.submittedById) continue;
                    // `now` just came to hold the gift they brought.
                    // The way back's steals are trades: one may hand the one robbed the gift they brought.
                    if (now !== mover) {
                        if (!g.reversePass) throw new Error(`a swap handed ${now} their own gift`);
                        continue;
                    }
                    if (noOwnGift && !(couldOpen.length === 1 && couldOpen[0] === gift.id && couldSteal === 0)) {
                        throw new Error(`${now} got their own gift back with other moves open`);
                    }
                }
            });
            expect(g.status).toBe('ENDED');
        }), { numRuns: 500 });
    });
});
