import { env, evictDurableObject, runInDurableObject } from 'cloudflare:test';
import { PROTOCOL } from '../shared/version';
import type { GameState } from '../worker/gameState';
import { describe, it, expect } from 'vitest';

// Watching a game from outside: a socket that sees what any non-player would (live), holds no
// seat, and can't change anything.
describe('watching a game', () => {
    const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
    const until = async (check: () => unknown, timeoutMs = 3000) => {
        for (const start = Date.now(); !check() && Date.now() - start < timeoutMs;) await wait(10);
    };
    const latest = (m: any[]) => [...m].reverse().find(x => x.type === 'STATE_UPDATE')?.state;

    const open = async (stub: DurableObjectStub) => {
        const ws = (await stub.fetch('http://localhost/', { headers: { Upgrade: 'websocket' } })).webSocket!;
        ws.accept();
        const msgs: any[] = [];
        ws.addEventListener('message', (e: any) => { msgs.push(JSON.parse(e.data as string)); });
        return { ws, msgs };
    };

    it('shows the game live, without secrets, and refuses moves', async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('watch-live'));
        const host = await open(stub);
        host.ws.send(JSON.stringify({ type: 'JOIN', protocol: PROTOCOL, name: 'Ann' }));
        await until(() => host.msgs.some(m => m.type === 'JOINED'));
        host.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: 'A secret skillet', product: { link: 'https://www.amazon.com/dp/B00006JSUA', photo: 'https://m.media-amazon.com/images/I/x.jpg' } }));
        await until(() => latest(host.msgs)?.gifts.length === 1);

        const watcher = await open(stub);
        watcher.ws.send(JSON.stringify({ type: 'WATCH', protocol: PROTOCOL }));
        await until(() => latest(watcher.msgs));
        expect(watcher.msgs.some(m => m.type === 'WATCHING')).toBe(true);
        expect(watcher.msgs.some(m => m.type === 'JOINED')).toBe(false);
        const seen = latest(watcher.msgs);
        expect(seen.players.map((p: any) => p.name)).toEqual(['Ann']);
        // The wrapped gift's contents stay hidden, as for any non-player.
        expect(seen.gifts[0]).toEqual(expect.objectContaining({ description: '' }));
        expect(seen.gifts[0].link).toBeUndefined();
        expect(seen.gifts[0].photo).toBeUndefined();
        expect(seen.undoLabel).toBeNull();
        // Watchers aren't players: they don't show as connected, and they can't act.
        expect(seen.connectedPlayerIds).toEqual([latest(host.msgs).players[0].id]);
        watcher.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: 'sneaky' }));
        await until(() => watcher.msgs.some(m => m.type === 'ERROR'));
        expect(watcher.msgs.find(m => m.type === 'ERROR').message).toContain('watching');

        // Updates keep coming as the game changes.
        const bob = await open(stub);
        bob.ws.send(JSON.stringify({ type: 'JOIN', protocol: PROTOCOL, name: 'Bob' }));
        await until(() => latest(watcher.msgs)?.players.length === 2);
        expect(latest(watcher.msgs).players.map((p: any) => p.name)).toEqual(['Ann', 'Bob']);
        expect(latest(host.msgs).gifts).toHaveLength(1);
    });

    it('keeps watching after the game object sleeps and wakes', async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('watch-wake'));
        const host = await open(stub);
        host.ws.send(JSON.stringify({ type: 'JOIN', protocol: PROTOCOL, name: 'Ann' }));
        await until(() => host.msgs.some(m => m.type === 'JOINED'));
        const watcher = await open(stub);
        watcher.ws.send(JSON.stringify({ type: 'WATCH', protocol: PROTOCOL }));
        await until(() => latest(watcher.msgs));
        await evictDurableObject(stub); // hibernate: the sockets stay open
        await runInDurableObject(stub, async (instance: GameState) => {
            const inst = instance as any;
            expect(inst.watchers.size).toBe(1);
            expect(inst.sessions.size).toBe(1);
        });
    });

    it("lets watchers hear the bots' lobby trash talk, like anyone else in the room", async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('watch-smack'));
        const guest = await open(stub);
        guest.ws.send(JSON.stringify({ type: 'JOIN', protocol: PROTOCOL, name: 'Sam' }));
        await until(() => guest.msgs.some(m => m.type === 'JOINED'));
        guest.ws.send(JSON.stringify({ type: 'START_DEMO', as: 'guest' }));
        await until(() => latest(guest.msgs)?.demoMode);
        guest.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: 'A secret yodeling pickle' }));
        await until(() => latest(guest.msgs)?.gifts.some((g: any) => g.description === 'A secret yodeling pickle'));
        const watcher = await open(stub);
        watcher.ws.send(JSON.stringify({ type: 'WATCH', protocol: PROTOCOL }));
        await until(() => latest(watcher.msgs));
        const names = await runInDurableObject(stub, async (instance: GameState) => {
            const inst = instance as any;
            for (let i = 0; i < 60; i++) inst.botSmackTalk();
            return (inst.game.gifts as any[]).map(g => g.description.toLowerCase().slice(0, 12));
        });
        await wait(50);
        const heard = (m: any[]) => m.filter(x => x.type === 'BOT_THINKING').map(x => String(x.line).toLowerCase());
        expect(heard(watcher.msgs).length).toBeGreaterThanOrEqual(60);
        // The same lines as the players, gift-naming jokes and all.
        expect(heard(watcher.msgs).slice(-60)).toEqual(heard(guest.msgs).slice(-60));
        expect(heard(watcher.msgs).some(l => names.some(n => l.includes(n)))).toBe(true);
    });

    it("can't watch a game that doesn't exist", async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('watch-nothing'));
        const watcher = await open(stub);
        watcher.ws.send(JSON.stringify({ type: 'WATCH', protocol: PROTOCOL }));
        await until(() => watcher.msgs.some(m => m.type === 'ERROR'));
        expect(watcher.msgs.find(m => m.type === 'ERROR').code).toBe('NO_SUCH_GAME');
    });
});
