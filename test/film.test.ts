import { describe, expect, it } from 'vitest';
import { BEATS, CAST, CHAPTERS, CHAPTER_STARTS, FILM_MS, START, captionAt, chapterAt, play, tableAt } from '../src/components/film/script';
import { STEALS_PER_GIFT } from '../shared/protocol';

describe('the orientation film', () => {
    it('plays the whole game by the rules, start to end (every move is one the game allows)', () => {
        const end = tableAt(FILM_MS);
        expect(end.gifts.every(g => g.isUnwrapped && g.ownerId)).toBe(true);
        // Everyone ends up holding exactly one gift.
        expect(new Set(end.gifts.map(g => g.ownerId)).size).toBe(CAST.length);
    });

    it('a robbed participant plays next, and never steals their gift straight back', () => {
        let t = START;
        let robbed: { who: string; gift: string } | null = null;
        for (const b of BEATS) {
            if (!b.move) continue;
            if (robbed && b.move.kind === 'turn') expect(b.move.who).toBe(robbed.who);
            if (robbed && b.move.kind === 'steal' && b.move.who === robbed.who) expect(b.move.gift).not.toBe(robbed.gift);
            if (b.move.kind === 'steal') {
                const from = t.gifts.find(g => g.id === (b.move as { gift: string }).gift)!.ownerId!;
                robbed = { who: from, gift: b.move.gift };
            } else if (b.move.kind === 'open') robbed = null;
            t = play(t, b.move);
            // After a steal, the one robbed is up (the script hands them the turn on its next turn move).
        }
    });

    it(`shows a gift locking after ${STEALS_PER_GIFT} steals`, () => {
        expect(tableAt(FILM_MS).gifts.some(g => g.stealsLeft === 0)).toBe(true);
    });

    it('refuses a move the game would not allow', () => {
        const t = play(play(START, { kind: 'turn', who: 'a' }), { kind: 'open', who: 'a', gift: 'g1' });
        expect(() => play(t, { kind: 'open', who: 'b', gift: 'g2' })).toThrow(/turn/);
        expect(() => play(play(t, { kind: 'turn', who: 'b' }), { kind: 'open', who: 'b', gift: 'g1' })).toThrow(/already open/);
    });

    it('beats and captions stay inside their chapters, in order', () => {
        for (const c of CHAPTERS) {
            for (const b of c.beats) expect(b.at, c.title).toBeLessThan(c.ms);
            const at = c.captions.map(x => x.at);
            expect(at.every((x, i) => x < c.ms && (i === 0 || x > at[i - 1])), c.title).toBe(true);
            // Long enough to read: about 15 characters a second, at least 1.6 s.
            c.captions.forEach((x, i) => {
                const until = i + 1 < c.captions.length ? c.captions[i + 1].at : c.ms;
                expect(until - x.at, x.text).toBeGreaterThanOrEqual(Math.max(1600, (x.text.length / 15) * 1000));
            });
        }
    });

    it('finds the chapter and caption at any time', () => {
        expect(chapterAt(0)).toBe(0);
        expect(chapterAt(CHAPTER_STARTS[2])).toBe(2);
        expect(chapterAt(FILM_MS - 1)).toBe(CHAPTERS.length - 1);
        expect(captionAt(CHAPTER_STARTS[1])).toBe('Welcome, participant.');
    });
});
