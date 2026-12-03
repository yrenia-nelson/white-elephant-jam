import { env, evictDurableObject, runInDurableObject } from 'cloudflare:test';
import { describe, it, expect } from 'vitest';
import { PROTOCOL } from '../shared/version';
import type { GameState } from '../worker/gameState';

// Cases the seat spec (spec/seats.qnt) turned up, checked on the real Durable Object.
describe('seats, as the spec says they should behave', () => {
    const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
    const until = async (check: () => unknown, timeoutMs = 3000) => {
        for (const start = Date.now(); !check() && Date.now() - start < timeoutMs;) await wait(10);
    };
    const open = async (stub: DurableObjectStub) => {
        const ws = (await stub.fetch('http://localhost/', { headers: { Upgrade: 'websocket' } })).webSocket!;
        ws.accept();
        const msgs: any[] = [];
        ws.addEventListener('message', (e: any) => { msgs.push(JSON.parse(e.data as string)); });
        return { ws, msgs };
    };
    const join = async (stub: DurableObjectStub, name: string) => {
        const c = await open(stub);
        c.ws.send(JSON.stringify({ type: 'JOIN', protocol: PROTOCOL, name }));
        await until(() => c.msgs.some(m => m.type === 'JOINED' || m.type === 'ERROR'));
        return c;
    };

    // invariant attachmentsMatchSessions / noGhostSessions: leaving the lobby must also clear the
    // seat remembered on the socket, or a wake from hibernation hands the gone seat back to it.
    it('someone who left the lobby stays gone after the game wakes from hibernation', async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('spec-ghost'));
        await join(stub, 'Ann');
        const bob = await join(stub, 'Bob');
        bob.ws.send(JSON.stringify({ type: 'LEAVE_LOBBY' }));
        await runInDurableObject(stub, async (inst: GameState) => { await until(() => !(inst as any).sessions.size || (inst as any).sessions.size === 1); });
        // Bob's page should close the socket now; this one doesn't (a lost close, or a modified page).
        await evictDurableObject(stub);
        bob.msgs.length = 0;
        bob.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: 'A gift from nobody' }));
        await until(() => bob.msgs.some(m => m.type === 'ERROR' || m.type === 'STATE_UPDATE'));
        await runInDurableObject(stub, async (inst: GameState) => {
            const i = inst as any;
            expect([...i.sessions.keys()].every((id: string) => i.game.players.has(id))).toBe(true);
            expect(i.game.gifts.map((g: any) => g.description)).not.toContain('A gift from nobody');
        });
        expect(bob.msgs.find(m => m.type === 'ERROR')?.code).toBe('SESSION_ENDED');
    });

    // invariant everySeatReachable: a seat the host saved, then released, can be taken by its name.
    it('a saved seat that the host releases can be taken by typing its name', async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('spec-saved'));
        const ann = await join(stub, 'Ann');
        ann.ws.send(JSON.stringify({ type: 'ADD_SEAT', name: 'Cat' }));
        await until(() => ann.msgs.some(m => m.type === 'SEAT_LINK'));
        const catId = ann.msgs.find(m => m.type === 'SEAT_LINK').playerId;
        ann.ws.send(JSON.stringify({ type: 'RELEASE_SEAT', targetPlayerId: catId }));
        await runInDurableObject(stub, async (inst: GameState) => { await until(() => (inst as any).releasedSeatIds.has(catId)); });
        const cat = await join(stub, 'Cat');
        expect(cat.msgs.find(m => m.type === 'ERROR')?.message).toBeUndefined();
        expect(cat.msgs.find(m => m.type === 'JOINED')?.playerId).toBe(catId);
    });
});
