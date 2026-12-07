import { describe, expect, it } from 'vitest';
import { giftLookAt, giftLookIndex } from '../src/components/giftLook';

describe("a gift's look", () => {
    const pile = ['m4k2', 'q9x1', 'c7d3', 'x1z8'];

    it('stays put in play when a late arrival adds a gift (whatever its id sorts before)', () => {
        const before = giftLookIndex(pile, true);
        // A late arrival's gift goes on the end of the pile; its id sorts first, in the middle or last.
        for (const late of ['a000', 'n555', 'zzzz']) {
            const after = giftLookIndex([...pile, late], true);
            for (const id of pile) expect(giftLookAt(after.get(id)!), `${id} after ${late} arrives`).toEqual(giftLookAt(before.get(id)!));
        }
    });

    it('gives every gift a different paper, up to 10', () => {
        const ids = Array.from({ length: 10 }, (_, i) => `g${(i * 7919) % 1000}`);
        for (const inPlay of [false, true]) {
            const index = giftLookIndex(ids, inPlay);
            expect(new Set(ids.map(id => giftLookAt(index.get(id)!).paper)).size).toBe(10);
        }
    });

    it("in the lobby, doesn't follow the order people joined in", () => {
        expect(giftLookIndex(['b', 'a']).get('a')).toBe(0);
        expect(giftLookIndex(['a', 'b']).get('a')).toBe(0);
    });
});
