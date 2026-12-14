import { describe, expect, it } from 'vitest';
import { GameLogic } from '../worker/gameLogic';
import { endAwards } from '../src/components/awards';
import { isPitch, PITCHES } from '../shared/protocol';

function game(boomerang = false) {
    const g = new GameLogic();
    for (const id of ['a', 'b', 'c']) {
        g.addPlayer(id, id.toUpperCase());
        g.addGift(`Gift ${id}`, id);
    }
    if (boomerang) g.setBoomerang(true, 'a');
    g.startGame(['a', 'b', 'c']);
    const [a, b, c] = ['a', 'b', 'c'].map(id => g.gifts.find(gift => gift.submittedById === id)!.id);
    g.unwrapGift('a', a);
    return { g, a, b, c };
}

describe('a pitch from the holder', () => {
    it('only accepts preset ids, never display text or inherited keys', () => {
        for (const p of PITCHES) expect(isPitch(p.id)).toBe(true);
        for (const p of [1, null, {}, ['take'], 'Take me!', 'constructor', '__proto__']) expect(isPitch(p)).toBe(false);
    });

    it('requires a seat, another picker, and an open, unlocked gift in that hand', () => {
        const { g, a, c } = game();
        const gift = g.gifts.find(x => x.id === a)!;
        expect(g.pingGift('a', c)).toBe(false);
        expect(g.pingGift('c', a)).toBe(false);
        expect(g.pingGift('a', 'missing')).toBe(false);
        g.turnOrder.shift();
        expect(g.pingGift('a', a)).toBe(false);
        g.turnOrder.unshift('a');
        gift.stealsLeft = 0;
        expect(g.pingGift('a', a)).toBe(false);
        gift.stealsLeft = 1;
        g.activePlayerId = null;
        expect(g.pingGift('a', a)).toBe(false);
        g.activePlayerId = 'a';
        expect(g.pingGift('a', a)).toBe(false);
        g.activePlayerId = 'b';
        g.status = 'LOBBY';
        expect(g.pingGift('a', a)).toBe(false);
        g.status = 'ENDED';
        expect(g.pingGift('a', a)).toBe(false);
    });

    it('resets even for consecutive turns by the same player, and never carries a sale forward', () => {
        const { g, a, b, c } = game(true);
        const before = structuredClone(g.toState());
        expect(g.pingGift('a', a)).toBe(true);
        expect(g.pingGift('a', a)).toBe(false);
        expect(g.toState()).toEqual(before);
        g.unwrapGift('b', b);
        expect(g.pingGift('a', a)).toBe(true);
        expect(g.pingGift('b', b)).toBe(true);
        const start = g.turnStartedAt;
        g.unwrapGift('c', c);
        expect(g.activePlayerId).toBe('c');
        expect(g.turnStartedAt).not.toBe(start);
        expect(g.pingGift('a', a)).toBe(true);
        g.stealGift('c', b);
        expect(g.tally.sold).toEqual({});
    });

    it.each([false, true])('counts final swaps (boomerang %s), and undo rolls them back', boomerang => {
        const { g, b, c } = game(boomerang);
        g.unwrapGift('b', b);
        g.unwrapGift('c', c);
        expect(g.pingGift('b', b)).toBe(true);
        const snapshot = g.moveState();
        g.stealGift(g.activePlayerId!, b);
        expect(g.tally.sold).toEqual({ b: 1 });
        g.restoreMoveState(snapshot);
        expect(g.tally.sold).toEqual({});
        expect(g.pingGift('b', b)).toBe(true);
    });

    it('counts personal choices and votes, restores sales and awards the leader only at the end', () => {
        const { g, a, b } = game();
        g.pingGift('a', a);
        g.stealGift('b', a);
        g.unwrapGift('a', b);
        g.pingGift('a', b);
        expect(g.applyMoveOption(`steal:${b}`)).toBe(true);
        expect(g.tally.steals).toEqual({ b: 1 });
        expect(g.tally.sold).toEqual({ a: 2 });
        expect(g.getState('b').endStats).toBeUndefined();
        const restored = new GameLogic();
        const saved = JSON.parse(JSON.stringify(g.toState()));
        restored.fromState(saved);
        restored.forceEndGame('a');
        const state = restored.getState('b');
        expect(state.endStats?.sold).toEqual({ a: 2 });
        expect(endAwards(state, 'b').awards).toContainEqual(expect.objectContaining({
            title: 'Best salesperson', who: 'A', detail: 'Talked 2 gifts off their hands',
        }));
        delete saved.tally.sold;
        restored.fromState(saved);
        expect(restored.tally.sold).toEqual({});
        expect(restored.tally.steals).toEqual({ b: 1 });
    });

    it('does not credit an automatic pick', () => {
        const { g, a } = game();
        g.pingGift('a', a);
        g.stealGift('b', a, 'auto');
        expect(g.tally).toEqual({ steals: {}, robbed: { a: 1 }, sold: {} });
    });
});
