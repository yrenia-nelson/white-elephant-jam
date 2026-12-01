import { env, runInDurableObject } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { PROTOCOL } from '../shared/version';
import type { GameState } from '../worker/gameState';

// Found by the GameLogic property tests (test/gameLogic.property.test.ts), confirmed here through
// the real Durable Object: a move, then the host adds a late arrival (ADD_SEAT), then the host
// undoes that move (UNDO). The undo puts back the gifts and turn order from before the late
// arrival, so their gift is gone and they never get a turn. Marked `fails` until the behaviour
// is decided (for example: ADD_SEAT clears the undo, or an undo keeps late arrivals).

const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
const until = async (check: () => unknown, timeoutMs = 3000) => {
    for (const start = Date.now(); !check() && Date.now() - start < timeoutMs;) await wait(10);
};
const latest = (m: any[]) => [...m].reverse().find(x => x.type === 'STATE_UPDATE')?.state;

async function open(stub: DurableObjectStub, name: string) {
    const resp = await stub.fetch('http://localhost/', { headers: { Upgrade: 'websocket' } });
    const ws = resp.webSocket!;
    ws.accept();
    const msgs: any[] = [];
    ws.addEventListener('message', (e: any) => { msgs.push(JSON.parse(e.data as string)); });
    ws.send(JSON.stringify({ type: 'JOIN', protocol: PROTOCOL, name }));
    await until(() => msgs.some(m => m.type === 'JOINED'));
    return { ws, msgs, id: msgs.find(m => m.type === 'JOINED').playerId as string, send: (a: object) => ws.send(JSON.stringify(a)) };
}

describe('undo after a late arrival', () => {
    it.fails('keeps the late arrival\'s gift and turn', async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('undo-late-arrival'));
        const host = await open(stub, 'Robin');
        const sam = await open(stub, 'Sam');
        host.send({ type: 'ADD_GIFT', description: 'a mug' });
        sam.send({ type: 'ADD_GIFT', description: 'socks' });
        await until(() => latest(host.msgs)?.gifts.length === 2);
        host.send({ type: 'START_GAME', turnOrder: [host.id, sam.id] });
        await until(() => latest(host.msgs)?.activePlayerId === host.id);

        // A move the host can undo.
        host.send({ type: 'UNWRAP', giftId: latest(host.msgs).gifts.find((g: any) => !g.isUnwrapped).id });
        await until(() => latest(host.msgs)?.undoLabel);
        // Kim arrives late with a gift.
        host.send({ type: 'ADD_SEAT', name: 'Kim', gift: 'a candle' });
        await until(() => latest(host.msgs)?.gifts.length === 3);
        const kim = latest(host.msgs).players.find((p: any) => p.name === 'Kim').id;
        // The host undoes the unwrap.
        host.send({ type: 'UNDO', expectLabel: latest(host.msgs).undoLabel });
        await until(() => latest(host.msgs)?.events.some((e: any) => e.type === 'UNDONE'));

        const state = await runInDurableObject(stub, async (inst: GameState) => {
            const g = (inst as any).game;
            return { gifts: g.gifts.length, kimHasGift: g.gifts.some((x: any) => x.submittedById === kim), turnOrder: [...g.turnOrder] };
        });
        expect(state.gifts).toBe(3);
        expect(state.kimHasGift).toBe(true);
        expect(state.turnOrder).toContain(kim);
    });
});
