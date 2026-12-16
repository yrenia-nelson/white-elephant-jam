import { REACHES, along, cursorPhase, minJerk } from '../src/components/film/filmCursor';
import { REVEALS, revealAt, type Reveal } from '../src/components/film/filmReveals';
import { describe, expect, it } from 'vitest';
import { BEATS, CAST, CHAPTERS, CHAPTER_STARTS, FILM_MS, LINES, START, captionAt, chapterAt, clock, lineAt, unTag, play, tableAt } from '../src/components/film/script';
import narration from '../src/components/film/narration.json';
import { BAR, LOOP_SECONDS, SCORE } from '../src/audio/filmScore';
import { GameLogic } from '../worker/gameLogic';
import { STEALS_PER_GIFT } from '../shared/protocol';

describe('the orientation film', () => {
    for (const boomerang of [false, true]) it(`replays the opener and the full game through GameLogic (boomerang: ${boomerang})`, () => {
        // The film's game is set to three steals a gift.
        const newGame = () => { const g = new GameLogic(); g.stealsPerGift = 3; return g; };
        let game = newGame();
        let t = START;
        for (const chapter of CHAPTERS) {
            // Two endings for the same forward game.
            if (chapter.title === (boomerang ? 'The end' : 'Boomerang mode')) continue;
            for (const beat of chapter.beats) {
                if (beat.shake) game.shakeGift(beat.shake.who, beat.shake.gift);
                const m = beat.move;
                if (!m) continue;
                t = play(t, m);
                if (m.kind === 'reset') game = newGame();
                else if (m.kind === 'join') game.addPlayer(m.who, m.who);
                else if (m.kind === 'gift') {
                    const prop = t.gifts.find(g => g.submittedById === m.who)!;
                    game.addGift(prop.description, m.who, prop.icon, prop.wrap).id = prop.id;
                } else if (m.kind === 'pile') {
                    game.setBoomerang(boomerang, 'a');
                    game.startGame([...t.seated], 'a');
                } else if (m.kind !== 'ready') {
                    expect(game.activePlayerId, JSON.stringify(m)).toBe(m.who);
                    if (m.kind === 'turn') continue;
                    if (m.kind === 'open') game.unwrapGift(m.who, m.gift);
                    else if (m.kind === 'keep') game.passFinalSteal(m.who);
                    else {
                        expect(game.status).toBe(m.kind === 'swap' ? 'FINAL_STEAL' : 'PLAYING');
                        expect(game.moveOptions().map(o => o.id)).toContain(`steal:${m.gift}`);
                        game.stealGift(m.who, m.gift);
                    }
                    for (const { id, ownerId, stealsLeft, isUnwrapped } of t.gifts) {
                        expect(game.gifts.find(g => g.id === id)).toMatchObject({ ownerId, stealsLeft, isUnwrapped });
                    }
                }
            }
        }
        expect(game.status).toBe('ENDED');
    });

    it('ends with one open gift per player', () => {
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
            } else if (b.move.kind === 'open' || b.move.kind === 'reset') robbed = null; // a reset ends the opening's quick game
            t = play(t, b.move);
            // After a steal, the one robbed is up (the script hands them the turn on its next turn move).
        }
    });

    it(`shows a gift locking after ${STEALS_PER_GIFT} steals`, () => {
        expect(tableAt(FILM_MS).gifts.some(g => g.stealsLeft === 0)).toBe(true);
    });

    it("plays boomerang mode's way back by its rules: reverse order ending on Gifter A, and the robbed one goes next", () => {
        const i = CHAPTERS.findIndex(c => c.title === 'Boomerang mode');
        expect(i).toBeGreaterThan(CHAPTERS.findIndex(c => c.title === 'The end'));
        const c = CHAPTERS[i];
        expect(c.beats.filter(b => b.fling)).toHaveLength(1);
        // D is skipped. C steals from A, so A answers; A steals from B, so B answers (keeps): that was B's
        // move, so B's own turn is skipped. The first gifter has the final word.
        expect(c.beats.flatMap(b => (b.move?.kind === 'turn' ? [b.move.who] : []))).toEqual(['c', 'a', 'b', 'a']);
        // D holds the locked pickle, so D keeps it; nobody's swap takes it.
        const before = tableAt(CHAPTER_STARTS[i] - 1);
        const after = tableAt(CHAPTER_STARTS[i] + c.ms - 1);
        expect(before.gifts.find(g => g.id === 'g1')!.ownerId).toBe('d');
        expect(after.gifts.find(g => g.id === 'g1')!.ownerId).toBe('d');
        expect(after.gifts.every(g => g.ownerId)).toBe(true);
        // The narrator uses the words the rules use.
        const said = c.captions.map(x => x.text).join(' ');
        for (const words of ["play comes back the other way, and everyone gets one more move", 'The first pass is a mystery; the way back is a market.', 'Early pickers finally get a real choice.', "Freezes carry over: a gift that's been fought over stays close to locked.", 'Player 1 has the final word', 'Robbed? You go next', 'Answering a steal is your move']) expect(said).toContain(words);
    });

    it('refuses a swap the way back would not allow', () => {
        const i = CHAPTERS.findIndex(c => c.title === 'Boomerang mode');
        const t = tableAt(CHAPTER_STARTS[i] - 1);
        // The locked pickle can't be taken, and its holder can't swap it away.
        expect(() => play(play(t, { kind: 'turn', who: 'c' }), { kind: 'swap', who: 'c', gift: 'g1' })).toThrow(/locked/);
        expect(() => play(play(t, { kind: 'turn', who: 'd' }), { kind: 'swap', who: 'd', gift: 'g2' })).toThrow(/locked/);
        // B's skillet came from A, so it can't be handed back to A.
        expect(() => play(play(t, { kind: 'turn', who: 'b' }), { kind: 'swap', who: 'b', gift: 'g2' })).toThrow(/own gift/);
        // A steal hands over the thief's gift: C's LEGO goes to A, who can't take Bob Ross straight back.
        const swapped = play(play(t, { kind: 'turn', who: 'c' }), { kind: 'swap', who: 'c', gift: 'g2' });
        expect(swapped.gifts.find(g => g.id === 'g2')!.ownerId).toBe('c');
        expect(swapped.gifts.find(g => g.id === 'g4')!.ownerId).toBe('a');
        expect(() => play(play(swapped, { kind: 'turn', who: 'a' }), { kind: 'swap', who: 'a', gift: 'g2' })).toThrow(/no taking it straight back/);
    });

    it('refuses a move the game would not allow', () => {
        // The lobby: the game can't start with one player, or before every gift is in.
        const one = play(START, { kind: 'join', who: 'a' });
        expect(() => play(one, { kind: 'pile' })).toThrow(/2 or more/);
        expect(() => play(one, { kind: 'join', who: 'a' })).toThrow(/twice/);
        expect(() => play(START, { kind: 'gift', who: 'b' })).toThrow(/joined/);
        const all = (['a', 'b', 'c', 'd'] as const).reduce((t, who) => play(t, { kind: 'join', who }), START);
        expect(() => play(all, { kind: 'turn', who: 'a' })).toThrow(/not started/);
        const three = (['a', 'b', 'c'] as const).reduce((t, who) => play(t, { kind: 'gift', who }), all);
        expect(() => play(three, { kind: 'pile' })).toThrow(/every gift/);
        // Everyone says they're ready once their gift is in, the host too; then the game starts itself.
        expect(() => play(three, { kind: 'ready', who: 'd' })).toThrow(/before their gift/);
        const gifts = play(three, { kind: 'gift', who: 'd' });
        const threeReady = (['b', 'c', 'd'] as const).reduce((t, who) => play(t, { kind: 'ready', who }), gifts);
        expect(() => play(threeReady, { kind: 'pile' })).toThrow(/everyone is ready/);
        const started = play(play(threeReady, { kind: 'ready', who: 'a' }), { kind: 'pile' });
        expect(() => play(started, { kind: 'gift', who: 'a' })).toThrow(/before the start/);
        const t = play(play(started, { kind: 'turn', who: 'a' }), { kind: 'open', who: 'a', gift: 'g1' });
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
        expect(clock(FILM_MS)).toMatch(/^[2-7]:\d\d$/); // a few minutes
    });

    it('finds the chapter and caption at any time', () => {
        expect(chapterAt(0)).toBe(0);
        expect(chapterAt(CHAPTER_STARTS[2])).toBe(2);
        expect(chapterAt(FILM_MS - 1)).toBe(CHAPTERS.length - 1);
        // The title card is music only; the host speaks in the lobby.
        expect(captionAt(CHAPTER_STARTS[1] - 1)).toBeNull();
        expect(captionAt(CHAPTER_STARTS[1] + 1000)).toMatch(/^Okay, gifters!/);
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

    it('opens with a few seconds of just music, speaks on the closing card too, and gets to the lobby soon', () => {
        expect(LINES[0].t).toBeGreaterThanOrEqual(3000);
        expect(LINES.at(-1)!.t).toBeGreaterThanOrEqual(CHAPTER_STARTS.at(-1)!);
        expect(CHAPTERS[0].captions).toEqual([]);
        expect(CHAPTERS[0].ms).toBeLessThanOrEqual(8000);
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

describe('the faux cursors', () => {
    it('reach like a hand: start and end on their points, and ease in and out', () => {
        const from = { x: 0, y: 0 }, to = { x: 300, y: 100 };
        expect(along(from, to, 0)).toEqual(from);
        const end = along(from, to, 1);
        expect(end.x).toBeCloseTo(300);
        expect(end.y).toBeCloseTo(100);
        // Slow at the start (a hand speeds up), and bent a little off the straight line.
        expect(minJerk(0.1)).toBeLessThan(0.1);
        const mid = along(from, to, 0.5, 1);
        expect(Math.abs(mid.y - mid.x / 3)).toBeGreaterThan(5);
    });

    it('reach for every gift a gifter opens, steals or shakes, arriving as it happens', () => {
        const acts = BEATS.filter(b => (b.move && (b.move.kind === 'open' || b.move.kind === 'steal' || b.move.kind === 'swap')) || b.shake);
        expect(REACHES).toHaveLength(acts.length);
        for (const r of REACHES) {
            expect(cursorPhase(r.arrive - 1, null)).toMatchObject({ phase: 'to', reach: { who: r.who, gift: r.gift } });
            expect(cursorPhase(r.arrive + 1, null)).toMatchObject({ phase: 'at', reach: { gift: r.gift } });
        }
        // A shake holds the gift; an open is a click.
        expect(REACHES.some(r => r.hold)).toBe(true);
        expect(REACHES.some(r => !r.hold)).toBe(true);
        // Between reaches, the cursor rests with whoever's turn it is.
        expect(cursorPhase(0, 'a')).toEqual({ phase: 'rest', who: 'a' });
    });
});

describe('the sped-up reveals', () => {
    it('unwrap every opened gift and splash every steal, each finished before the next move or section', () => {
        const moves = BEATS.filter(b => b.move);
        expect(REVEALS.filter(r => r.kind === 'open')).toHaveLength(moves.filter(b => b.move!.kind === 'open').length);
        expect(REVEALS.filter(r => r.kind === 'steal')).toHaveLength(moves.filter(b => b.move!.kind === 'steal').length);
        expect(REVEALS.filter(r => r.kind === 'swap')).toHaveLength(moves.filter(b => b.move!.kind === 'swap').length);
        for (const r of REVEALS) {
            const next = moves.find(b => b.t > r.beat);
            if (next) expect(r.end, `${r.kind} ${r.gift} at ${r.beat} runs into the next move`).toBeLessThanOrEqual(next.t);
            const ch = chapterAt(r.beat);
            expect(r.end, `${r.kind} ${r.gift} runs past its section`).toBeLessThanOrEqual(CHAPTER_STARTS[ch] + CHAPTERS[ch].ms);
        }
    });

    it('know who was robbed, and that the third steal locks the gift', () => {
        const steals = REVEALS.filter((r): r is Extract<Reveal, { kind: 'steal' | 'swap' }> => r.kind !== 'open');
        for (const s of steals) expect(s.from).not.toBe(s.who);
        expect(steals.some(s => s.stealsLeft === 0)).toBe(true);
    });

    it('cheer only once the gift is out of its box (the cheering is behind the reveal otherwise)', () => {
        for (const r of REVEALS.filter(x => x.kind === 'open')) {
            const cheer = BEATS.find(b => b.t >= r.beat && b.emote?.who === r.who && b.emote.kind === 'cheer');
            if (cheer) expect(cheer.t).toBeGreaterThanOrEqual(r.end);
        }
    });

    it('a jump into the middle of one picks it up part way', () => {
        const r = REVEALS.find(x => x.kind === 'open')!;
        expect(revealAt(r.start + 500)).toEqual({ reveal: r, into: 500 });
        expect(revealAt(r.end)).toBeNull();
    });
});

describe('the activity feed', () => {
    it('has a line for every join, open, steal and shake, one lock, and shows at most a few at once', async () => {
        const { FEED, FEED_MAX, feedAt } = await import('../src/components/film/filmFeed');
        const count = (k: string) => FEED.filter(e => e.kind === k).length;
        const moves = BEATS.filter(b => b.move).map(b => b.move!.kind);
        expect(count('open')).toBe(moves.filter(k => k === 'open').length);
        expect(count('steal')).toBe(moves.filter(k => k === 'steal').length);
        expect(count('join')).toBe(moves.filter(k => k === 'join').length);
        expect(count('shake')).toBe(BEATS.filter(b => b.shake).length);
        expect(count('lock')).toBe(1);
        expect(FEED.find(e => e.kind === 'lock')!.text).toBe('The Yodeling Pickle is locked');
        expect(FEED.some(e => e.text === 'Gifter B stole a Yodeling Pickle from Gifter A')).toBe(true);
        for (let ms = 0; ms < FILM_MS; ms += 500) expect(feedAt(ms).length).toBeLessThanOrEqual(FEED_MAX);
    });
});
