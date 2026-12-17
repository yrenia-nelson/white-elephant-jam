import { env, evictDurableObject } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { GameLogic } from '../worker/gameLogic';
import { buildBackup, parseBackup } from '../worker/backup';
import type { GameBackup } from '../shared/backup';
import { lookKey, sameLook, sanitizeLook } from '../shared/look';
import { PROTOCOL } from '../shared/version';

// Picking your own figure's look (shared/look.ts): checked and trimmed on the server, kept with the
// player through storage and backups, and on show to everyone at the table.
describe('a look as sent', () => {
    it('keeps only known parts with known values, and nothing left is no look', () => {
        expect(sanitizeLook({ hat: 'crown', hatColor: '#1e8449', scarf: 'none', accessory: 'glasses', face: 'blush' }))
            .toEqual({ hat: 'crown', hatColor: '#1e8449', scarf: 'none', accessory: 'glasses', face: 'blush' });
        expect(sanitizeLook({ hat: 'crown', hatColor: '#123456', scarf: 'javascript:', accessory: 7, mood: 'happy', body: '#fff' }))
            .toEqual({ hat: 'crown' });
        expect(sanitizeLook({ hat: 'x'.repeat(100_000) })).toBeNull();
        for (const junk of [null, undefined, 'crown', 42, [], ['crown'], {}, { hat: 'tiara' }]) expect(sanitizeLook(junk)).toBeNull();
    });

    it('compares picks, not key order', () => {
        expect(sameLook({ hat: 'santa', scarf: 'none' }, { scarf: 'none', hat: 'santa' })).toBe(true);
        expect(sameLook(null, undefined)).toBe(true);
        expect(sameLook({ hat: 'santa' }, null)).toBe(false);
        expect(lookKey({ hat: 'santa' })).not.toBe(lookKey({ hat: 'beanie' }));
    });
});

describe('GameLogic.setLook', () => {
    const game = () => {
        const g = new GameLogic();
        g.addPlayer('ann', 'Ann');
        g.addPlayer('bob', 'Bob');
        g.addPlayer('bot', 'Robo', true);
        return g;
    };

    it('stores your pick (cleaned) for everyone to see, and nothing logged', () => {
        const g = game();
        const before = g.events.length;
        expect(g.setLook('bob', { hat: 'antlers', scarf: '#d63031', extra: 'nope' })).toBe(true);
        expect(g.players.get('bob')!.look).toEqual({ hat: 'antlers', scarf: '#d63031' });
        for (const viewer of ['ann', 'bob', null]) {
            expect(g.getState(viewer).players.find(p => p.id === 'bob')!.look).toEqual({ hat: 'antlers', scarf: '#d63031' });
            expect(g.getState(viewer).players.find(p => p.id === 'ann')!.look).toBeUndefined();
        }
        expect(g.events.length).toBe(before);
    });

    it('says when nothing changed, and goes back to the automatic look with nothing (or junk)', () => {
        const g = game();
        g.setLook('ann', { hat: 'crown' });
        expect(g.setLook('ann', { hat: 'crown' })).toBe(false);
        expect(g.setLook('ann', { hat: 'crown', hatColor: 'nope' })).toBe(false);
        expect(g.setLook('ann', null)).toBe(true);
        expect('look' in g.players.get('ann')!).toBe(false);
        expect(g.setLook('ann', { nonsense: true })).toBe(false);
    });

    it("refuses bots and players who aren't in the game", () => {
        const g = game();
        expect(() => g.setLook('bot', { hat: 'crown' })).toThrow(/Player not found/);
        expect(() => g.setLook('zed', { hat: 'crown' })).toThrow(/Player not found/);
    });

    it('works mid-game too', () => {
        const g = game();
        g.addGift('Socks', 'ann');
        g.addGift('Mug', 'bob');
        g.addGift('Bolts', 'bot');
        g.startGame(['ann', 'bob', 'bot'], 'ann');
        expect(g.status).toBe('PLAYING');
        expect(g.setLook('ann', { hat: 'santa' })).toBe(true);
        expect(g.getState('bob').players.find(p => p.id === 'ann')!.look).toEqual({ hat: 'santa' });
    });

    it('survives storage, cleaned again on the way back (and never on a bot)', () => {
        const g = game();
        g.setLook('bob', { hat: 'crown', hatColor: '#8e44ad' });
        const stored = JSON.parse(JSON.stringify(g.toState()));
        stored.players.find((e: [string, unknown]) => e[0] === 'ann')[1].look = { hat: 'crown', evil: '<script>' };
        stored.players.find((e: [string, unknown]) => e[0] === 'bot')[1].look = { hat: 'crown' };
        const back = new GameLogic();
        back.fromState(stored);
        expect(back.players.get('bob')!.look).toEqual({ hat: 'crown', hatColor: '#8e44ad' });
        expect(back.players.get('ann')!.look).toEqual({ hat: 'crown' });
        expect(back.players.get('bot')!.look).toBeUndefined();
    });
});

describe('looks in backups', () => {
    const src = () => {
        const g = new GameLogic();
        g.addPlayer('ann', 'Ann');
        g.addPlayer('bob', 'Bob');
        g.setLook('bob', { hat: 'beanie', hatColor: '#2c3e8f', accessory: 'earmuffs' });
        return { game: g, details: { budget: '', notes: '', topic: '' }, turnTimerMs: 0, giversOnOpen: false, sentGiftIds: new Set<string>() };
    };

    it('go with the player through a backup and back, under their new id', () => {
        const file = JSON.parse(JSON.stringify(buildBackup(src(), 1_700_000_000_000))) as GameBackup;
        expect(file.game.players.find(p => p.name === 'Bob')!.look).toEqual({ hat: 'beanie', hatColor: '#2c3e8f', accessory: 'earmuffs' });
        expect(file.game.players.find(p => p.name === 'Ann')!.look).toBeUndefined();
        const r = parseBackup(file, { importerId: 'me', importerName: 'Ann' });
        const g = new GameLogic();
        g.fromState(r.state);
        const bob = [...g.players.values()].find(p => p.name === 'Bob')!;
        expect(bob.id).not.toBe('bob');
        expect(bob.look).toEqual({ hat: 'beanie', hatColor: '#2c3e8f', accessory: 'earmuffs' });
        expect(g.players.get('me')!.look).toBeUndefined();
    });

    it('an older backup (no looks) or a junk look still restores', () => {
        const file = JSON.parse(JSON.stringify(buildBackup(src(), 1_700_000_000_000))) as GameBackup;
        for (const p of file.game.players) delete p.look;
        expect(() => parseBackup(file, { importerId: 'me', importerName: 'Ann' })).not.toThrow();
        (file.game.players[1] as { look?: unknown }).look = { hat: 'x'.repeat(5000), scarf: 12 };
        const r = parseBackup(file, { importerId: 'me', importerName: 'Ann' });
        expect(r.state.players.every(([, p]) => !('look' in p))).toBe(true);
    });
});

describe('SET_LOOK over the wire', () => {
    const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
    const until = async (check: () => unknown, timeoutMs = 3000) => {
        for (const start = Date.now(); !check() && Date.now() - start < timeoutMs;) await wait(5);
    };
    const latest = (m: any[]) => [...m].reverse().find(x => x.type === 'STATE_UPDATE')?.state;
    const join = async (stub: DurableObjectStub, join: Record<string, unknown>) => {
        const ws = (await stub.fetch('http://localhost/', { headers: { Upgrade: 'websocket' } })).webSocket!;
        ws.accept();
        const msgs: any[] = [];
        ws.addEventListener('message', (e: any) => { msgs.push(JSON.parse(e.data as string)); });
        ws.send(JSON.stringify({ type: 'JOIN', protocol: PROTOCOL, ...join }));
        await until(() => msgs.some(m => m.type === 'JOINED' || m.type === 'ERROR'));
        const joined = msgs.find(m => m.type === 'JOINED');
        return { ws, msgs, id: joined?.playerId as string, token: joined?.playerToken as string };
    };
    const lookOf = (c: { msgs: any[] }, id: string) => latest(c.msgs)?.players.find((p: any) => p.id === id)?.look;

    it("goes to everyone, only ever for the sender's own figure, and is kept when the game wakes up again", async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('set-look'));
        const ann = await join(stub, { name: 'Ann' });
        const bob = await join(stub, { name: 'Bob' });
        bob.ws.send(JSON.stringify({ type: 'SET_LOOK', look: { hat: 'crown', hatColor: '#1e8449', junk: 1 }, targetPlayerId: ann.id }));
        await until(() => lookOf(ann, bob.id));
        expect(lookOf(ann, bob.id)).toEqual({ hat: 'crown', hatColor: '#1e8449' });
        expect(lookOf(ann, ann.id)).toBeUndefined(); // a target is ignored: it's always your own
        const n = ann.msgs.length;
        bob.ws.send(JSON.stringify({ type: 'SET_LOOK', look: { hat: 'crown', hatColor: '#1e8449' } }));
        await wait(150);
        expect(ann.msgs.slice(n).filter(m => m.type === 'STATE_UPDATE')).toHaveLength(0); // the same look again: nothing sent

        await evictDurableObject(stub);
        const again = await join(stub, { name: 'Bob', playerToken: bob.token });
        expect(again.id).toBe(bob.id);
        expect(lookOf(again, bob.id)).toEqual({ hat: 'crown', hatColor: '#1e8449' });
    });
});
