import { env } from 'cloudflare:test';
import { describe, it, expect } from 'vitest';

describe('live presence (cursors, taps, gifts in hand)', () => {
    const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
    const until = async (check: () => unknown, timeoutMs = 3000) => {
        for (const start = Date.now(); !check() && Date.now() - start < timeoutMs;) await wait(20);
    };
    const latest = (m: any[]) => [...m].reverse().find(x => x.type === 'STATE_UPDATE')?.state;
    const open = async (stub: DurableObjectStub, name: string) => {
        const resp = await stub.fetch('http://localhost/', { headers: { Upgrade: 'websocket' } });
        const ws = resp.webSocket!;
        ws.accept();
        const msgs: any[] = [];
        ws.addEventListener('message', (e: any) => { msgs.push(JSON.parse(e.data as string)); });
        ws.send(JSON.stringify({ type: 'JOIN', name }));
        await until(() => msgs.some(m => m.type === 'JOINED'));
        return { ws, msgs, id: msgs.find(m => m.type === 'JOINED')?.playerId as string };
    };
    const presence = (msgs: any[]) => msgs.filter(m => m.type === 'PRESENCE');

    it('is passed on to the other players only, during play, and only when it makes sense', async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('presence-relay'));
        const host = await open(stub, 'Host');
        const bob = await open(stub, 'Bob');
        const send = (m: object) => host.ws.send(JSON.stringify({ type: 'PRESENCE', ...m }));

        // Not in the lobby.
        send({ kind: 'move', pointer: 'mouse', p: [1, 0, 1] });
        await wait(100);
        expect(presence(bob.msgs)).toHaveLength(0);

        for (const p of [host, bob]) p.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: `from ${p.id}` }));
        await until(() => latest(host.msgs)?.gifts.length === 2);
        host.ws.send(JSON.stringify({ type: 'START_GAME', turnOrder: [host.id, bob.id] }));
        await until(() => latest(bob.msgs)?.status === 'PLAYING');
        const giftId = latest(bob.msgs).gifts[0].id;

        send({ kind: 'move', pointer: 'mouse', p: [1.23456, 0, -2] });
        send({ kind: 'grab', pointer: 'touch', giftId, pivot: [0.1, 0.2, 0.3], p: [0, 1.5, 0] });
        send({ kind: 'hold', pointer: 'touch', giftId, p: [999, 1.5, 0] }); // clamped
        send({ kind: 'drop', pointer: 'touch', giftId, p: [0, 1, 0] });
        // Dropped: bad kinds, bad numbers, gifts that can't be picked up.
        send({ kind: 'teleport', p: [0, 0, 0] });
        send({ kind: 'move', pointer: 'mouse', p: [0, 'x', 0] });
        send({ kind: 'grab', pointer: 'mouse', giftId: 'nope', pivot: [0, 0, 0], p: [0, 0, 0] });
        await until(() => presence(bob.msgs).length >= 4);
        await wait(100);
        const got = presence(bob.msgs);
        expect(got.map(m => m.kind)).toEqual(['move', 'grab', 'hold', 'drop']);
        expect(got[0]).toEqual({ type: 'PRESENCE', playerId: host.id, kind: 'move', pointer: 'mouse', p: [1.235, 0, -2] });
        expect(got[1]).toMatchObject({ giftId, pivot: [0.1, 0.2, 0.3], pointer: 'touch' });
        expect(got[2].p[0]).toBe(40);
        expect(presence(host.msgs)).toHaveLength(0); // never echoed back
        // Presence doesn't spend the action budget: a real move right after still goes through.
        host.ws.send(JSON.stringify({ type: 'UNWRAP', giftId }));
        await until(() => latest(bob.msgs)?.gifts.some((g: any) => g.isUnwrapped));
        expect(latest(bob.msgs).gifts.some((g: any) => g.isUnwrapped)).toBe(true);
    });

    it('a flood is capped', async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('presence-flood'));
        const host = await open(stub, 'Host');
        const bob = await open(stub, 'Bob');
        for (const p of [host, bob]) p.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: `from ${p.id}` }));
        await until(() => latest(host.msgs)?.gifts.length === 2);
        host.ws.send(JSON.stringify({ type: 'START_GAME', turnOrder: [host.id, bob.id] }));
        await until(() => latest(bob.msgs)?.status === 'PLAYING');
        for (let i = 0; i < 80; i++) host.ws.send(JSON.stringify({ type: 'PRESENCE', kind: 'move', pointer: 'mouse', p: [i / 40, 0, 0] }));
        await wait(300);
        const n = presence(bob.msgs).length;
        expect(n).toBeGreaterThan(20);
        expect(n).toBeLessThan(45);
    });
});
