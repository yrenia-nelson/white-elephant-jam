import { describe, expect, it } from 'vitest';
import { BEATS, CAST, CHAPTERS, CHAPTER_STARTS, FILM_MS, LINES, START, captionAt, chapterAt, clock, lineAt, unTag, play, tableAt } from '../src/components/film/script';
import narration from '../src/components/film/narration.json';
import { BAR, LOOP_SECONDS, SCORE } from '../src/audio/filmScore';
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

    it('shows its clock like a player does', () => {
        expect(clock(0)).toBe('0:00');
        expect(clock(9_999)).toBe('0:09');
        expect(clock(61_000)).toBe('1:01');
        expect(clock(FILM_MS)).toMatch(/^[12]:\d\d$/); // about two minutes
    });

    it('finds the chapter and caption at any time', () => {
        expect(chapterAt(0)).toBe(0);
        expect(chapterAt(CHAPTER_STARTS[2])).toBe(2);
        expect(chapterAt(FILM_MS - 1)).toBe(CHAPTERS.length - 1);
        expect(captionAt(CHAPTER_STARTS[1])).toMatch(/^Welcome, everyone\./);
    });
});

describe('the narrator', () => {
    const clips: Record<string, { text: string; ms: number; file: string }> = narration.lines;

    it('has a clip for every caption, saying what the caption says (re-run scripts/narration/render-narration.mjs if not)', () => {
        for (const l of LINES) expect(clips[l.key]?.text, l.key).toBe(l.text);
        expect(Object.keys(clips).sort()).toEqual(LINES.map(l => l.key).sort());
    });

    it('finishes every line before the next caption, with a breath to spare', () => {
        for (const l of LINES) expect(clips[l.key].ms + 250, l.text).toBeLessThanOrEqual(l.until - l.t);
    });

    it('opens with a few seconds of just music, speaks on the title cards too, and gets to the table soon', () => {
        expect(LINES[0].t).toBeGreaterThanOrEqual(3000);
        expect(LINES.at(-1)!.t).toBeGreaterThanOrEqual(CHAPTER_STARTS.at(-1)!);
        expect(CHAPTERS[0].ms).toBeLessThanOrEqual(15_000);
    });

    it('says what the caption says (the voice tags aside)', () => {
        for (const l of LINES) expect(unTag(l.say), l.key).toBe(l.text);
    });

    it('picks the line being said at any moment, mid-line after a jump, and nothing between lines', () => {
        const len = () => 2000;
        const first = LINES[1];
        expect(lineAt(first.t, len)).toEqual({ line: first, offset: 0 });
        expect(lineAt(first.t + 1500, len)).toEqual({ line: first, offset: 1500 });
        expect(lineAt(first.t + 2000, len)?.line.key).not.toBe(first.key);
        expect(lineAt(0, len)).toBeNull(); // the title card's line starts a moment in
        expect(lineAt(first.t, () => undefined)).toBeNull(); // a missing clip is just silence
    });
});

describe('the film music', () => {
    it('is an eight-bar loop whose tune stays inside each bar', () => {
        expect(SCORE).toHaveLength(8);
        expect(LOOP_SECONDS).toBeCloseTo(8 * BAR);
        for (const bar of SCORE) {
            for (const n of bar.tune) expect(n.at + n.len).toBeLessThanOrEqual(4);
            expect(bar.chord.length).toBeGreaterThanOrEqual(3);
        }
    });
});
