import { env, evictDurableObject, runInDurableObject } from 'cloudflare:test';
import { describe, it, expect } from 'vitest';
import { PROTOCOL } from '../shared/version';
import type { GameState } from '../worker/gameState';

// "An eviction changes nothing the game remembers" (test/turns.property.test.ts), in the lobby:
// once everyone is ready, the countdown to the start survives the object being evicted.
describe('the lobby countdown', () => {
    const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
    const until = async (check: () => unknown, timeoutMs = 3000) => {
        for (const start = Date.now(); !check() && Date.now() - start < timeoutMs;) await wait(5);
    };
    const join = async (stub: DurableObjectStub, name: string) => {
        const ws = (await stub.fetch('http://localhost/', { headers: { Upgrade: 'websocket' } })).webSocket!;
        ws.accept();
        const msgs: any[] = [];
        ws.addEventListener('message', (e: any) => { msgs.push(JSON.parse(e.data as string)); });
        ws.send(JSON.stringify({ type: 'JOIN', protocol: PROTOCOL, name }));
        await until(() => msgs.some(m => m.type === 'JOINED'));
        return { ws, msgs };
    };

    it('keeps counting down through an eviction (it does not start over)', async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('lobby-evict'));
        const people = [await join(stub, 'Ann'), await join(stub, 'Bob')];
        for (const p of people) p.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: 'A gift' }));
        for (const p of people) p.ws.send(JSON.stringify({ type: 'SET_READY', ready: true }));
        let startsAt: number | null = null;
        for (let i = 0; i < 100 && startsAt === null; i++) {
            startsAt = await runInDurableObject(stub, async (inst: GameState) => (inst as any).lobbyStartsAt);
            if (startsAt === null) await wait(10);
        }
        expect(startsAt).not.toBeNull();
        await evictDurableObject(stub);
        expect(await runInDurableObject(stub, async (inst: GameState) => (inst as any).lobbyStartsAt)).toBe(startsAt);
    });
});
