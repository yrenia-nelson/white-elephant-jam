import { env, runInDurableObject } from 'cloudflare:test';
import { PROTOCOL } from '../shared/version';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GameLogic } from '../worker/gameLogic';
import { GameState } from '../worker/gameState';

const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
const latest = (m: any[]) => [...m].reverse().find(x => x.type === 'STATE_UPDATE')?.state;
const until = async (check: () => unknown, timeoutMs = 3000) => {
    for (const start = Date.now(); !check() && Date.now() - start < timeoutMs;) await wait(20);
};
const open = async (stub: DurableObjectStub, name: string) => {
    const resp = await stub.fetch('http://localhost/', { headers: { Upgrade: 'websocket' } });
    const ws = resp.webSocket!;
    ws.accept();
    const msgs: any[] = [];
    ws.addEventListener('message', (e: any) => { msgs.push(JSON.parse(e.data as string)); });
    ws.send(JSON.stringify({ type: 'JOIN', protocol: PROTOCOL, name }));
    await until(() => msgs.some(m => m.type === 'JOINED'), 1500);
    return { ws, msgs, id: msgs.find(m => m.type === 'JOINED')?.playerId as string };
};
const send = (p: { ws: WebSocket }, action: object) => p.ws.send(JSON.stringify(action));

const LAMP = { link: 'https://shop.example.com/lava-lamp', photo: 'https://cdn.example.com/lava.jpg' };

describe('gifts as real products', () => {
    it("keeps a gift's link and photo secret until it's opened, and keeps them through an edit that doesn't send them", () => {
        const g = new GameLogic();
        g.addPlayer('a', 'A');
        g.addPlayer('b', 'B');
        const lamp = g.addGift('Lava lamp', 'a', undefined, undefined, LAMP);
        g.addGift('Socks', 'b', undefined, undefined, { link: 'javascript:alert(1)', photo: 'https://cdn.example.com/x.jpg' });
        expect(lamp).toMatchObject(LAMP);
        // A bad link is dropped, and a photo never travels without its link.
        expect(g.gifts[1].link).toBeUndefined();
        expect(g.gifts[1].photo).toBeUndefined();

        expect(JSON.stringify(g.getState('b'))).not.toContain('lava');
        expect(g.getState('a').gifts.find(x => x.id === lamp.id)).toMatchObject(LAMP);

        g.updateGift(lamp.id, 'Lava lamp (blue)', 'a'); // an older page: no product sent
        expect(lamp).toMatchObject(LAMP);
        g.updateGift(lamp.id, 'Lava lamp (blue)', 'a', undefined, undefined, { link: '', photo: '' });
        expect(lamp.link).toBeUndefined();
        expect(lamp.photo).toBeUndefined();
        g.updateGift(lamp.id, 'Lava lamp (blue)', 'a', undefined, undefined, LAMP);

        g.startGame(['b', 'a']);
        expect(JSON.stringify(g.getState('b'))).not.toContain('lava-lamp');
        g.unwrapGift('b', lamp.id);
        expect(g.getState('b').gifts.find(x => x.id === lamp.id)).toMatchObject(LAMP);
        const saved = new GameLogic();
        saved.fromState(JSON.parse(JSON.stringify(g.toState())));
        expect(saved.gifts.find(x => x.id === lamp.id)).toMatchObject(LAMP);
    });
});

describe('getting the gifts delivered', () => {
    afterEach(() => vi.restoreAllMocks());

    it("shows a player's delivery details only to whoever brought the gift they took home, and only after the game", async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('delivery-privacy'));
        const host = await open(stub, 'Host');
        const bob = await open(stub, 'Bob');
        const cat = await open(stub, 'Cat');
        const players = [host, bob, cat];
        const addr = (p: typeof host) => `${p.id.slice(0, 4)} Street\nTown ${p === host ? 'H' : p === bob ? 'B' : 'C'}`;
        for (const p of players) { send(p, { type: 'ADD_GIFT', description: `from ${p.id}`, product: LAMP }); send(p, { type: 'SET_READY' }); }
        for (const p of players) send(p, { type: 'SET_DELIVERY', text: addr(p) });
        await until(() => players.every(p => latest(p.msgs)?.delivery?.mine === addr(p)) && players.every(p => latest(p.msgs)?.gifts?.some((g: any) => g.submittedById === p.id)));
        // Real ids, while still in the lobby (once the game starts, other players' gifts hide who brought them).
        const brought = new Map(players.map(p => [p.id, latest(p.msgs).gifts.find((g: any) => g.submittedById === p.id).id as string]));
        // In the lobby each player sees only their own.
        for (const p of players) {
            const mine = latest(p.msgs).delivery;
            expect(mine).toEqual({ mine: addr(p), send: [], receive: null });
            for (const other of players.filter(o => o !== p)) expect(JSON.stringify(p.msgs)).not.toContain(addr(other));
        }

        send(host, { type: 'START_GAME', turnOrder: [bob.id, cat.id, host.id] });
        await until(() => latest(bob.msgs)?.status === 'PLAYING');
        // Cross them, so a gift always goes to someone else (add order is not the turn order).
        const cross = new Map<string, string>([
            [bob.id, brought.get(host.id)!],
            [cat.id, brought.get(bob.id)!],
            [host.id, brought.get(cat.id)!],
        ]);
        for (const p of [bob, cat, host]) {
            await until(() => latest(p.msgs)?.activePlayerId === p.id);
            const giftId = cross.get(p.id)!;
            send(p, { type: 'UNWRAP', giftId });
            await until(() => latest(p.msgs)?.gifts.some((x: any) => x.id === giftId && x.isUnwrapped));
            await runInDurableObject(stub, async (instance: GameState) => { (instance as any).revealUntil = 0; });
        }
        await until(() => latest(bob.msgs)?.status === 'FINAL_STEAL');
        send(bob, { type: 'PASS' });
        await until(() => players.every(p => latest(p.msgs)?.status === 'ENDED'));

        const end = latest(host.msgs);
        const giverOf = (giftOwner: string) => end.gifts.find((x: any) => x.ownerId === giftOwner).submittedById;
        for (const p of players) {
            const d = latest(p.msgs).delivery;
            const won = end.gifts.find((x: any) => x.ownerId === p.id);
            expect(d.receive).toEqual({ giftId: won.id, sent: false });
            // Each gift they brought that went to someone else comes with that person's details.
            const brought = end.gifts.find((x: any) => x.submittedById === p.id);
            const to = players.find(o => o.id === brought.ownerId)!;
            expect(d.send).toEqual(to === p ? [] : [{ giftId: brought.id, toPlayerId: to.id, to: addr(to), sent: false }]);
            // And nobody else's, anywhere in anything they were sent.
            for (const other of players.filter(o => o !== p && giverOf(o.id) !== p.id)) {
                expect(JSON.stringify(p.msgs)).not.toContain(addr(other));
            }
        }

        // Only the giver can mark a gift sent; the winner then sees it.
        const someone = players.find(p => latest(p.msgs).delivery.send.length > 0)!;
        const { giftId, toPlayerId } = latest(someone.msgs).delivery.send[0];
        const winner = players.find(p => p.id === toPlayerId)!;
        const bystander = players.find(p => p !== someone && p !== winner) ?? winner;
        send(bystander, { type: 'MARK_SENT', giftId, sent: true });
        await until(() => bystander.msgs.some(m => m.type === 'ERROR'));
        expect(bystander.msgs.filter(m => m.type === 'ERROR').at(-1).message).toMatch(/only mark a gift you brought/);
        send(someone, { type: 'MARK_SENT', giftId, sent: true });
        await until(() => latest(winner.msgs)?.delivery?.receive?.sent === true);
        expect(latest(someone.msgs).delivery.send[0].sent).toBe(true);

        // Saved with the game, and the game is kept for weeks so people can come back to it.
        await runInDurableObject(stub, async (instance: GameState) => {
            const stored = (await (instance as any).ctx.storage.get('game_state')) as any;
            expect(Object.keys(stored.deliveries)).toHaveLength(3);
            expect(stored.sentGiftIds).toEqual([giftId]);
            expect((instance as any).expiresAt - Date.now()).toBeGreaterThan(29 * 24 * 3600_000);
        });
        for (const p of players) p.ws.close();
    });

    it("reads a product link's page for its name and photo, and tells only the asker", async () => {
        const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(
            '<html><head><meta property="og:title" content="Lava Lamp : Target"><meta property="og:image" content="https://cdn.example.com/l.jpg"></head></html>',
            { headers: { 'content-type': 'text/html' } }));
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('link-preview'));
        const host = await open(stub, 'Host');
        const bob = await open(stub, 'Bob');
        send(host, { type: 'PREVIEW_LINK', url: 'https://www.target.com/p/lava' });
        await until(() => host.msgs.some(m => m.type === 'LINK_PREVIEW'));
        expect(host.msgs.find(m => m.type === 'LINK_PREVIEW')).toEqual({ type: 'LINK_PREVIEW', url: 'https://www.target.com/p/lava', title: 'Lava Lamp', photo: 'https://cdn.example.com/l.jpg' });
        expect(bob.msgs.some(m => m.type === 'LINK_PREVIEW')).toBe(false);
        // Asked again: answered from memory, not fetched twice. A link that points inward is never fetched.
        send(bob, { type: 'PREVIEW_LINK', url: 'https://www.target.com/p/lava' });
        send(bob, { type: 'PREVIEW_LINK', url: 'http://127.0.0.1/admin' });
        send(bob, { type: 'ADD_GIFT', description: 'probe' });
        await until(() => latest(bob.msgs)?.gifts?.some((g: any) => g.submittedById === bob.id));
        expect(fetchSpy).toHaveBeenCalledTimes(1);
        expect(bob.msgs.filter(m => m.type === 'LINK_PREVIEW')).toHaveLength(1);
        host.ws.close();
        bob.ws.close();
    });
});
