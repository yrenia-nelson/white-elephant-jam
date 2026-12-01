import { env, runInDurableObject } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { PROTOCOL } from '../shared/version';
import type { GameState } from '../worker/gameState';

// Found by the GameLogic property tests (test/gameLogic.property.test.ts): a move, then the host
// adds a late arrival (ADD_SEAT), then the host undoes that move (UNDO). The undo put back the gifts
// and turn order from before the late arrival, so their gift was gone and they never got a turn.
// Now a late arrival clears the undo: there's nothing to undo, and the late player keeps both.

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
    it('can\'t take away a late arrival\'s gift and turn', async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('undo-late-arrival'));
        const host = await open(stub, 'Robin');
        const sam = await open(stub, 'Sam');
        host.send({ type: 'ADD_GIFT', description: 'a mug' });
        sam.send({ type: 'ADD_GIFT', description: 'socks' });
        await until(() => latest(host.msgs)?.gifts.length === 2);
        // Real games ready up before they start, the host included.
        host.send({ type: 'SET_READY' });
        sam.send({ type: 'SET_READY' });
        await until(() => latest(host.msgs)?.players.find((p: any) => p.id === sam.id)?.ready);
        host.send({ type: 'START_GAME', turnOrder: [host.id, sam.id] });
        await until(() => latest(host.msgs)?.activePlayerId === host.id);

        // A move the host can undo.
        host.send({ type: 'UNWRAP', giftId: latest(host.msgs).gifts.find((g: any) => !g.isUnwrapped).id });
        await until(() => latest(host.msgs)?.undoLabel);
        // Kim arrives late with a gift.
        host.send({ type: 'ADD_SEAT', name: 'Kim', gift: 'a candle' });
        await until(() => latest(host.msgs)?.gifts.length === 3);
        const kim = latest(host.msgs).players.find((p: any) => p.name === 'Kim').id;
        // The undo is gone, so the host can't undo the unwrap any more.
        expect(latest(host.msgs).undoLabel ?? null).toBeNull();
        host.send({ type: 'UNDO' });
        await until(() => host.msgs.some(m => m.type === 'ERROR'));
        expect(host.msgs.find(m => m.type === 'ERROR').message).toContain('nothing to undo');

        const state = await runInDurableObject(stub, async (inst: GameState) => {
            const g = (inst as any).game;
            return { gifts: g.gifts.length, kimHasGift: g.gifts.some((x: any) => x.submittedById === kim), turnOrder: [...g.turnOrder] };
        });
        expect(state.gifts).toBe(3);
        expect(state.kimHasGift).toBe(true);
        expect(state.turnOrder).toContain(kim);
    });
});
