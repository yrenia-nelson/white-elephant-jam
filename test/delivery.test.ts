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

    it("lets the giver and the winner of a gift let each other know, privately, after the game, and keeps no addresses", async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('delivery-privacy'));
        const host = await open(stub, 'Host');
        const bob = await open(stub, 'Bob');
        const cat = await open(stub, 'Cat');
        const players = [host, bob, cat];
        for (const p of players) { send(p, { type: 'ADD_GIFT', description: `from ${p.id}`, product: LAMP }); send(p, { type: 'SET_READY' }); }
        await until(() => players.every(p => latest(p.msgs)?.gifts?.some((g: any) => g.submittedById === p.id)));
        // Real ids, while still in the lobby (once the game starts, other players' gifts hide who brought them).
        const brought = new Map(players.map(p => [p.id, latest(p.msgs).gifts.find((g: any) => g.submittedById === p.id).id as string]));
        // Nothing to deliver in the lobby; and an address can't be saved any more (an older page's action is refused).
        for (const p of players) expect(latest(p.msgs).delivery).toEqual({ send: [], receive: null });
        send(bob, { type: 'SET_DELIVERY', text: '12 Oak St' });
        await until(() => bob.msgs.some(m => m.type === 'ERROR'));

        send(host, { type: 'START_GAME', turnOrder: [bob.id, cat.id, host.id] });
        await until(() => latest(bob.msgs)?.status === 'PLAYING');
        // Not before the game is over.
        send(bob, { type: 'LET_KNOW', giftId: brought.get(bob.id) });
        await until(() => bob.msgs.filter(m => m.type === 'ERROR').length > 1);
        expect(bob.msgs.filter(m => m.type === 'ERROR').at(-1).message).toMatch(/once the game is over/);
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
        for (const p of players) {
            const d = latest(p.msgs).delivery;
            const won = end.gifts.find((x: any) => x.ownerId === p.id);
            expect(d).toEqual({
                send: [{ giftId: brought.get(p.id), toPlayerId: end.gifts.find((x: any) => x.id === brought.get(p.id)).ownerId, sent: false, told: false, heard: false }],
                receive: { giftId: won.id, sent: false, told: false, heard: false },
            });
        }

        // Bob brought the gift Cat took home. Bob lets Cat know; only Cat hears it.
        const bobsGift = brought.get(bob.id)!;
        send(bob, { type: 'LET_KNOW', giftId: bobsGift });
        await until(() => latest(cat.msgs)?.delivery?.receive?.heard === true);
        expect(latest(bob.msgs).delivery.send[0]).toMatchObject({ giftId: bobsGift, told: true, heard: false });
        expect(latest(cat.msgs).delivery.receive).toMatchObject({ giftId: bobsGift, told: false, heard: true });
        // Host neither brought nor took it home: they can't, and hear nothing of it.
        expect(latest(host.msgs).delivery.send[0].heard).toBe(false);
        expect(latest(host.msgs).delivery.receive.heard).toBe(false);
        const errors = host.msgs.filter(m => m.type === 'ERROR').length;
        send(host, { type: 'LET_KNOW', giftId: bobsGift });
        await until(() => host.msgs.filter(m => m.type === 'ERROR').length > errors);
        expect(host.msgs.filter(m => m.type === 'ERROR').at(-1).message).toMatch(/Only whoever brought that gift/);
        // Cat lets Bob know back.
        send(cat, { type: 'LET_KNOW', giftId: bobsGift });
        await until(() => latest(bob.msgs)?.delivery?.send?.[0]?.heard === true);
        expect(latest(cat.msgs).delivery.receive).toMatchObject({ told: true, heard: true });
        // It's not in the activity log.
        expect(JSON.stringify(latest(host.msgs).events)).not.toMatch(/let .* know/i);

        // Only the giver can mark a gift sent; the winner then sees it.
        send(host, { type: 'MARK_SENT', giftId: bobsGift, sent: true });
        await until(() => host.msgs.filter(m => m.type === 'ERROR').length > errors + 1);
        expect(host.msgs.filter(m => m.type === 'ERROR').at(-1).message).toMatch(/only mark a gift you brought/);
        send(bob, { type: 'MARK_SENT', giftId: bobsGift, sent: true });
        await until(() => latest(cat.msgs)?.delivery?.receive?.sent === true);

        // Saved with the game (and no addresses), and the game is kept for weeks so people can come back to it.
        await runInDurableObject(stub, async (instance: GameState) => {
            const stored = (await (instance as any).ctx.storage.get('game_state')) as any;
            expect(stored.deliveries).toBeUndefined();
            expect([...stored.letKnow].sort()).toEqual([`${bobsGift}:${bob.id}:${cat.id}`, `${bobsGift}:${cat.id}:${bob.id}`].sort());
            expect(stored.sentGiftIds).toEqual([bobsGift]);
            expect((instance as any).expiresAt - Date.now()).toBeGreaterThan(29 * 24 * 3600_000);
        });
        for (const p of players) p.ws.close();
    });

    it("drops the addresses a game stored before (they're no longer kept)", async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('delivery-old-addresses'));
        const host = await open(stub, 'Host');
        send(host, { type: 'ADD_GIFT', description: 'x' });
        await until(() => latest(host.msgs)?.gifts?.length === 1);
        host.ws.close();
        await runInDurableObject(stub, async (instance: GameState) => {
            const ctx = (instance as any).ctx;
            const stored = (await ctx.storage.get('game_state')) as any;
            await ctx.storage.put('game_state', { ...stored, deliveries: { [host.id]: '12 Oak St' } });
            // The same game, loaded again from storage (as after the object sleeps), then saved.
            const again = new (instance.constructor as any)(ctx, (instance as any).env);
            await ctx.blockConcurrencyWhile(async () => {});
            expect(again.deliveries).toBeUndefined();
            await again.persistMeta();
            expect(((await ctx.storage.get('game_state')) as any).deliveries).toBeUndefined();
        });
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
