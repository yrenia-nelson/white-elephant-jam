import { describe, expect, it } from 'vitest';
import { GameLogic } from '../worker/gameLogic';
import { endAwards } from '../src/components/awards';
import type { GameState } from '../shared/protocol';

/** Three players; a opens, b steals a's gift, a opens another, c steals from a again, then it ends. */
function playedGame() {
    const g = new GameLogic();
    for (const id of ['a', 'b', 'c']) g.addPlayer(id, id.toUpperCase());
    for (const id of ['a', 'b', 'c']) g.addGift(`Gift from ${id}`, id);
    g.stealsPerGift = 3; // (this game's steals count on three a gift)
    g.startGame(['a', 'b', 'c']);
    const wrapped = () => g.gifts.find(x => !x.isUnwrapped)!;
    g.unwrapGift('a', wrapped().id);
    const first = g.gifts.find(x => x.ownerId === 'a')!;
    g.stealGift('b', first.id); // a is robbed and goes next
    g.unwrapGift('a', wrapped().id);
    const second = g.gifts.find(x => x.ownerId === 'a')!;
    g.stealGift('c', second.id); // a again
    return g;
}

describe('end-of-game awards', () => {
    it('counts who stole and who was robbed, and only shares it once the game is over', () => {
        const g = playedGame();
        expect(g.tally).toEqual({ sold: {}, steals: { b: 1, c: 1 }, robbed: { a: 2 } });
        expect(g.getState('a').endStats).toBeUndefined();
        g.forceEndGame('a');
        const stats = g.getState('a').endStats!;
        expect(stats.steals).toEqual({ b: 1, c: 1 });
        expect(stats.robbed).toEqual({ a: 2 });
        expect(stats.startedAt).toBeTypeOf('number');
        expect(stats.endedAt).toBeGreaterThanOrEqual(stats.startedAt!);
    });

    it("ends the game's clock on its last move, not on whatever's logged after (coming back to the results, a rename)", () => {
        const g = playedGame();
        g.forceEndGame('a');
        const endedAt = g.getState('a').endStats!.endedAt!;
        g.recordEvent('REJOINED', 'b is back.', 'b');
        g.events.at(-1)!.timestamp = endedAt + 10 * 60_000;
        expect(g.getState('a').endStats!.endedAt).toBe(endedAt);
    });

    it('rolls back with an undo and survives being saved and loaded', () => {
        const g = playedGame();
        // a (just robbed by c) steals the gift b took earlier; undoing it puts the counts back.
        expect(g.activePlayerId).toBe('a');
        const snap = g.moveState();
        g.stealGift('a', g.gifts.find(x => x.ownerId === 'b')!.id);
        expect(g.tally).toEqual({ sold: {}, steals: { a: 1, b: 1, c: 1 }, robbed: { a: 2, b: 1 } });
        g.restoreMoveState(snap);
        expect(g.tally).toEqual({ sold: {}, steals: { b: 1, c: 1 }, robbed: { a: 2 } });

        const restored = new GameLogic();
        restored.fromState(JSON.parse(JSON.stringify(g.toState())));
        expect(restored.tally).toEqual(g.tally);
        expect(restored.startedAt).toBe(g.startedAt);
        // Games saved before the awards existed load with empty counts.
        const old = JSON.parse(JSON.stringify(g.toState()));
        delete old.tally;
        delete old.startedAt;
        const legacy = new GameLogic();
        legacy.fromState(old);
        expect(legacy.tally).toEqual({ sold: {}, steals: {}, robbed: {} });
        expect(legacy.startedAt).toBeNull();
    });

    it('names the most fought-over gift, the busiest thief and the most robbed (ties share it)', () => {
        const g = playedGame();
        g.forceEndGame('a');
        const state = { ...g.getState('b'), connectedPlayerIds: [] } as unknown as GameState;
        const { awards, summary } = endAwards(state, 'b');
        const byKey = Object.fromEntries(awards.map(a => [a.key, a]));
        expect(byKey.thief.who).toBe('You and C');
        expect(byKey.robbed).toMatchObject({ who: 'A', detail: 'Lost a gift twice' });
        expect(byKey.gift.detail).toBe('Changed hands once');
        const fought = g.gifts.filter(x => x.stealsLeft < 3).map(x => x.description);
        expect(fought).toHaveLength(2);
        expect(byKey.gift.who).toBe(`${fought[0]} and ${fought[1]}`);
        expect(summary).toMatch(/^3 players · (under a minute|\d+ min) · 2 steals$/);
    });

    it("doesn't credit a steal the table voted (or the host picked) for an away player", () => {
        const g = playedGame();
        // a is up after being robbed by c; the table votes a steal of b's gift on a's behalf.
        expect(g.activePlayerId).toBe('a');
        const bGift = g.gifts.find(x => x.ownerId === 'b')!;
        expect(g.applyMoveOption(`steal:${bGift.id}`)).toBe(true);
        expect(bGift.ownerId).toBe('a');
        // b still lost a gift, but a didn't choose that steal.
        expect(g.tally).toEqual({ sold: {}, steals: { b: 1, c: 1 }, robbed: { a: 2, b: 1 } });
        g.forceEndGame('a');
        const { awards, summary } = endAwards({ ...g.getState('a'), connectedPlayerIds: [] } as unknown as GameState, 'a');
        expect(awards.find(x => x.key === 'thief')!.who).toBe('B and C');
        expect(summary).toMatch(/· 3 steals$/);
    });

    it("doesn't credit a steal made by auto-play", () => {
        // Three players but only two gifts: once both are open, c's only move is a steal.
        const g = new GameLogic();
        for (const id of ['a', 'b', 'c']) g.addPlayer(id, id.toUpperCase());
        for (const id of ['a', 'b']) g.addGift(`G${id}`, id);
        g.startGame(['a', 'b', 'c'], 'a', true); // Force Start
        g.unwrapGift('a', g.gifts.find(x => !x.isUnwrapped)!.id);
        g.unwrapGift('b', g.gifts.find(x => !x.isUnwrapped)!.id);
        expect(g.status).toBe('PLAYING');
        expect(g.activePlayerId).toBe('c');
        g.playForActivePlayer();
        expect(g.gifts.some(x => x.ownerId === 'c')).toBe(true);
        expect(g.tally.steals).toEqual({});
        expect(Object.values(g.tally.robbed)).toEqual([1]);
    });

    it('skips the awards nobody earned', () => {
        const g = new GameLogic();
        for (const id of ['a', 'b']) { g.addPlayer(id, id.toUpperCase()); g.addGift(`G${id}`, id); }
        g.startGame(['a', 'b']);
        g.unwrapGift('a', g.gifts[0].id);
        g.forceEndGame('a');
        const { awards, summary } = endAwards({ ...g.getState('a'), connectedPlayerIds: [] } as unknown as GameState, 'a');
        expect(awards).toEqual([]);
        expect(summary).toMatch(/· no steals$/);
    });
});
