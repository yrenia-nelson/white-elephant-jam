import { env } from 'cloudflare:test';
import { describe, it, expect } from 'vitest';
import { PROTOCOL } from '../shared/version';

// A real game's lobby: everyone's ready, so it's counting down. Someone new walking in (no gift yet,
// not ready) stops the countdown, for everyone, until they've added a gift and said they're ready too.
describe("a real lobby's countdown", () => {
    const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
    const until = async (check: () => unknown, timeoutMs = 3000) => {
        for (const start = Date.now(); !check() && Date.now() - start < timeoutMs;) await wait(10);
    };
    const latest = (m: any[]) => [...m].reverse().find(x => x.type === 'STATE_UPDATE')?.state;
    const open = async (stub: DurableObjectStub, name: string) => {
        const ws = (await stub.fetch('http://localhost/', { headers: { Upgrade: 'websocket' } })).webSocket!;
        ws.accept();
        const msgs: any[] = [];
        ws.addEventListener('message', (e: any) => { msgs.push(JSON.parse(e.data as string)); });
        ws.send(JSON.stringify({ type: 'JOIN', protocol: PROTOCOL, name }));
        await until(() => msgs.some(m => m.type === 'JOINED') && latest(msgs));
        return { ws, msgs, id: msgs.find(m => m.type === 'JOINED').playerId as string };
    };

    it('stops when someone new joins, and starts again once they are ready', async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('lobby-countdown-join'));
        const host = await open(stub, 'Host');
        const bob = await open(stub, 'Bob');
        for (const p of [host, bob]) { p.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: `from ${p.id}` })); p.ws.send(JSON.stringify({ type: 'SET_READY' })); }
        await until(() => typeof latest(host.msgs)?.lobbyStartsAt === 'number');
        expect(latest(host.msgs).lobbyStartsAt).toBeTypeOf('number');

        const cat = await open(stub, 'Cat');
        await until(() => latest(host.msgs)?.players.length === 3 && latest(host.msgs)?.lobbyStartsAt == null);
        expect(latest(host.msgs).lobbyStartsAt ?? null).toBeNull();
        expect(latest(cat.msgs).lobbyStartsAt ?? null).toBeNull();
        expect(latest(host.msgs).notReadyIds).toEqual([cat.id]);

        cat.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: 'from Cat' }));
        cat.ws.send(JSON.stringify({ type: 'SET_READY' }));
        await until(() => typeof latest(host.msgs)?.lobbyStartsAt === 'number');
        expect(latest(host.msgs).lobbyStartsAt).toBeTypeOf('number');
        expect(latest(host.msgs).status).toBe('LOBBY');
    });
});
