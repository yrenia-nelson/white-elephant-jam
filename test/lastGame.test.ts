import { describe, expect, it } from 'vitest';
import { forgetLastGame, LAST_GAME_MAX_AGE_MS, lastGameCard, lastGameLabel, readLastGame, rememberLastGame, updateLastGame } from '../src/context/lastGame';

/** A plain in-memory localStorage (the tests run in workerd, which has none). */
function memory() {
    const m = new Map<string, string>();
    return {
        getItem: (k: string) => m.get(k) ?? null,
        setItem: (k: string, v: string) => void m.set(k, v),
        removeItem: (k: string) => void m.delete(k),
        raw: m,
    };
}

/** Storage that throws on every call (Safari private mode, blocked cookies). */
const broken = {
    getItem: () => { throw new Error('blocked'); },
    setItem: () => { throw new Error('blocked'); },
    removeItem: () => { throw new Error('blocked'); },
};

describe('last game (front page "Back to your game")', () => {
    it('remembers the game you joined, and a later join replaces it', () => {
        const s = memory();
        expect(readLastGame(s)).toBeNull();
        rememberLastGame('abc1234', 'Ann', 1000, s);
        expect(readLastGame(s)).toEqual({ gameId: 'abc1234', name: 'Ann', joinedAt: 1000 });
        rememberLastGame('xyz9876', 'Ann B', 2000, s);
        expect(readLastGame(s)).toEqual({ gameId: 'xyz9876', name: 'Ann B', joinedAt: 2000 });
    });

    it('keeps the topic when you rejoin the same game, drops it for another game', () => {
        const s = memory();
        rememberLastGame('abc1234', 'Ann', 1000, s);
        updateLastGame('abc1234', { topic: "Call's on Zoom" }, s);
        rememberLastGame('abc1234', 'Ann', 2000, s);
        expect(readLastGame(s)?.topic).toBe("Call's on Zoom");
        rememberLastGame('xyz9876', 'Ann', 3000, s);
        expect(readLastGame(s)?.topic).toBeUndefined();
    });

    it('updates only the remembered game (a rename, the topic, the end)', () => {
        const s = memory();
        rememberLastGame('abc1234', 'Ann', 1000, s);
        updateLastGame('other00', { name: 'Zed', ended: true }, s);
        expect(readLastGame(s)).toEqual({ gameId: 'abc1234', name: 'Ann', joinedAt: 1000 });
        updateLastGame('abc1234', { name: 'Annie', topic: 'Party room', ended: true }, s);
        expect(readLastGame(s)).toEqual({ gameId: 'abc1234', name: 'Annie', joinedAt: 1000, topic: 'Party room', ended: true });
        updateLastGame('abc1234', { topic: '' }, s);
        expect(readLastGame(s)?.topic).toBeUndefined();
    });

    it('forgets it when you leave that game, not when you leave another', () => {
        const s = memory();
        rememberLastGame('abc1234', 'Ann', 1000, s);
        forgetLastGame('other00', s);
        expect(readLastGame(s)).not.toBeNull();
        forgetLastGame('abc1234', s);
        expect(readLastGame(s)).toBeNull();
    });

    it('ignores junk in storage and bad game codes', () => {
        const s = memory();
        s.raw.set('white_elephant_last_game', '{not json');
        expect(readLastGame(s)).toBeNull();
        s.raw.set('white_elephant_last_game', JSON.stringify({ gameId: '../evil', name: 'x', joinedAt: 1 }));
        expect(readLastGame(s)).toBeNull();
        rememberLastGame('NOPE', 'Ann', 1, s);
        rememberLastGame('abc1234', '', 1, s);
        expect(s.raw.get('white_elephant_last_game')).toContain('../evil');
    });

    it('never throws when storage is blocked', () => {
        expect(() => rememberLastGame('abc1234', 'Ann', 1, broken)).not.toThrow();
        expect(() => updateLastGame('abc1234', { ended: true }, broken)).not.toThrow();
        expect(() => forgetLastGame('abc1234', broken)).not.toThrow();
        expect(readLastGame(broken)).toBeNull();
        expect(readLastGame(null)).toBeNull();
    });

    it('decides the card: rejoin, a quiet "ended", or nothing', () => {
        const game = { gameId: 'abc1234', name: 'Ann', joinedAt: 1000 };
        expect(lastGameCard(null, true, 2000)).toBeNull(); // first visit
        expect(lastGameCard(game, true, 2000)).toEqual({ kind: 'rejoin', game });
        expect(lastGameCard(game, false, 2000)).toBeNull(); // the seat's secret is gone
        expect(lastGameCard(game, true, 1000 + LAST_GAME_MAX_AGE_MS + 1)).toBeNull(); // long closed
        expect(lastGameCard({ ...game, ended: true }, true, 2000)).toEqual({ kind: 'ended', game: { ...game, ended: true }, canOpen: true });
        expect(lastGameCard({ ...game, ended: true }, false, 2000)).toEqual({ kind: 'ended', game: { ...game, ended: true }, canOpen: false }); // no seat: no way back in
    });

    it('labels it by topic (shortened) or else by the game code', () => {
        expect(lastGameLabel({ gameId: 'abc1234', name: 'Ann', joinedAt: 1 })).toBe('abc1234');
        expect(lastGameLabel({ gameId: 'abc1234', name: 'Ann', joinedAt: 1, topic: '  Office   party ' })).toBe('Office party');
        const long = lastGameLabel({ gameId: 'abc1234', name: 'Ann', joinedAt: 1, topic: 'x'.repeat(100) });
        expect(long.length).toBeLessThanOrEqual(48);
        expect(long.endsWith('…')).toBe(true);
    });
});
