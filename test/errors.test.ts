import { env } from 'cloudflare:test';
import { PROTOCOL } from '../shared/version';
import { describe, it, expect } from 'vitest';
import { CloseCode } from '../shared/errors';

// The client acts on these codes, never on wording, so they are a contract: pin them here.
describe('error and close codes', () => {
    const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
    const until = async (check: () => unknown, timeoutMs = 3000) => {
        for (const start = Date.now(); !check() && Date.now() - start < timeoutMs;) await wait(20);
    };
    const latest = (m: any[]) => [...m].reverse().find(x => x.type === 'STATE_UPDATE')?.state;
    const open = async (stub: DurableObjectStub, join: Record<string, unknown>) => {
        const resp = await stub.fetch('http://localhost/', { headers: { Upgrade: 'websocket' } });
        const ws = resp.webSocket!;
        ws.accept();
        const msgs: any[] = [];
        const closes: number[] = [];
        ws.addEventListener('message', (e: any) => { msgs.push(JSON.parse(e.data as string)); });
        ws.addEventListener('close', (e: any) => { closes.push(e.code); });
        ws.send(JSON.stringify({ type: 'JOIN', protocol: PROTOCOL, ...join }));
        await until(() => msgs.some(m => m.type === 'JOINED' || m.type === 'ERROR'));
        const joined = msgs.find(m => m.type === 'JOINED');
        return { ws, msgs, closes, id: joined?.playerId as string, token: joined?.playerToken as string, error: msgs.find(m => m.type === 'ERROR') };
    };
    const game = (name: string) => env.GAME_STATE.get(env.GAME_STATE.idFromName(name));

    it('join refusals carry a code', async () => {
        expect((await open(game('codes-none'), { name: 'Sam', intent: 'join' })).error?.code).toBe('NO_SUCH_GAME');
        const stub = game('codes-join');
        const host = await open(stub, { name: 'Host', intent: 'create' });
        expect((await open(stub, { name: '   ' })).error?.code).toBe('NAME_REQUIRED');
        expect((await open(stub, { name: '', playerToken: 'not-a-real-token' })).error?.code).toBe('LINK_INVALID');
        expect((await open(stub, { name: 'Host' })).error?.code).toBe('NAME_TAKEN');
        const bob = await open(stub, { name: 'Bob' });
        for (const p of [host, bob]) { p.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: `from ${p.id}` })); p.ws.send(JSON.stringify({ type: 'SET_READY' })); }
        await until(() => latest(host.msgs)?.gifts.length === 2);
        host.ws.send(JSON.stringify({ type: 'START_GAME', turnOrder: [host.id, bob.id] }));
        await until(() => latest(host.msgs)?.status === 'PLAYING');
        expect((await open(stub, { name: 'Late Larry' })).error?.code).toBe('GAME_STARTED');
    });

    it('a page too old to play is told to update (pages that don\'t say speak protocol 1)', async () => {
        const stub = game('codes-protocol');
        await open(stub, { name: 'Host', intent: 'create' });
        expect((await open(stub, { name: 'Oldie', protocol: PROTOCOL - 1 })).error?.code).toBe('UPDATE_REQUIRED');
        expect((await open(stub, { name: 'Newbie', protocol: PROTOCOL })).id).toBeTruthy();
    });

    it('an ordinary "no" from the rules has a message but no code; a lost session has one', async () => {
        const stub = game('codes-rules');
        await open(stub, { name: 'Host', intent: 'create' });
        const bob = await open(stub, { name: 'Bob' });
        bob.ws.send(JSON.stringify({ type: 'START_GAME', turnOrder: [] }));
        await until(() => bob.msgs.filter(m => m.type === 'ERROR').length);
        const err = bob.msgs.find(m => m.type === 'ERROR');
        expect(err.message).toMatch(/host or co-host/);
        expect(err.code).toBeUndefined();

        const resp = await stub.fetch('http://localhost/', { headers: { Upgrade: 'websocket' } });
        const ws = resp.webSocket!;
        ws.accept();
        const msgs: any[] = [];
        ws.addEventListener('message', (e: any) => { msgs.push(JSON.parse(e.data as string)); });
        ws.send(JSON.stringify({ type: 'ADD_GIFT', description: 'never joined' }));
        await until(() => msgs.some(m => m.type === 'ERROR'));
        expect(msgs.find(m => m.type === 'ERROR').code).toBe('SESSION_ENDED');
    });

    it('each kind of kick has its own close code', async () => {
        const stub = game('codes-close');
        const host = await open(stub, { name: 'Host', intent: 'create' });
        const bob = await open(stub, { name: 'Bob' });
        const cat = await open(stub, { name: 'Cat' });
        const dan = await open(stub, { name: 'Dan' });

        // Same seat opened elsewhere (with the personal link).
        const phone = await open(stub, { name: '', playerToken: bob.token });
        expect(phone.id).toBe(bob.id);
        await until(() => bob.closes.length);
        expect(bob.closes).toEqual([CloseCode.REPLACED]);

        // The host releases a seat.
        host.ws.send(JSON.stringify({ type: 'RELEASE_SEAT', targetPlayerId: cat.id }));
        await until(() => cat.closes.length);
        expect(cat.closes).toEqual([CloseCode.SEAT_RELEASED]);

        // The host makes a new personal link.
        host.ws.send(JSON.stringify({ type: 'SEAT_LINK', targetPlayerId: dan.id, regenerate: true }));
        await until(() => dan.closes.length);
        expect(dan.closes).toEqual([CloseCode.LINK_REPLACED]);

        // The host removes someone (in the lobby).
        host.ws.send(JSON.stringify({ type: 'REMOVE_PLAYER', targetPlayerId: phone.id }));
        await until(() => phone.closes.length);
        expect(phone.closes).toEqual([CloseCode.REMOVED]);
    });
});
