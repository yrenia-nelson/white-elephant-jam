import { env, runInDurableObject } from 'cloudflare:test';
import { describe, it, expect } from 'vitest';
import { PROTOCOL } from '../shared/version';
import { GameState } from '../worker/gameState';

/**
 * Ready-up in a real game's lobby: each gifter adds a gift and presses "I'm ready", and the host's
 * Start waits for that. The host never needs to say it (pressing Start is how they say it), nor does
 * a host who only hosts, nor a seat the host saved and filled for someone who hasn't shown up yet.
 */
describe('ready-up before a real game starts', () => {
    const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
    const until = async (check: () => unknown, timeoutMs = 3000) => {
        for (const start = Date.now(); !check() && Date.now() - start < timeoutMs;) await wait(10);
    };
    const latest = (m: any[]) => [...m].reverse().find(x => x.type === 'STATE_UPDATE')?.state;
    const errors = (c: { msgs: any[] }) => c.msgs.filter(m => m.type === 'ERROR');
    const join = async (stub: DurableObjectStub, name: string, extra: Record<string, unknown> = {}) => {
        const ws = (await stub.fetch('http://localhost/', { headers: { Upgrade: 'websocket' } })).webSocket!;
        ws.accept();
        const msgs: any[] = [];
        ws.addEventListener('message', (e: any) => { msgs.push(JSON.parse(e.data as string)); });
        ws.send(JSON.stringify({ type: 'JOIN', protocol: PROTOCOL, name, ...extra }));
        await until(() => msgs.some(m => m.type === 'JOINED'));
        const joined = msgs.find(m => m.type === 'JOINED');
        return { ws, msgs, id: joined.playerId as string, token: joined.playerToken as string };
    };
    type Client = Awaited<ReturnType<typeof join>>;
    const send = (c: Client, action: object) => c.ws.send(JSON.stringify(action));
    /** Sends an action and waits for the error it should get. */
    const refused = async (c: Client, action: object) => {
        const before = errors(c).length;
        send(c, action);
        await until(() => errors(c).length > before);
        return errors(c).at(-1)?.message as string | undefined;
    };
    const me = (c: Client, of: Client = c) => latest(c.msgs)?.players.find((p: any) => p.id === of.id);
    const game = (name: string) => env.GAME_STATE.get(env.GAME_STATE.idFromName(name));

    it('the host waits for every gifter to say they\'re ready; an edit or a retraction takes it back', async () => {
        const stub = game('ready-basic');
        const host = await join(stub, 'Hana', { intent: 'create' });
        const ann = await join(stub, 'Ann');
        const bob = await join(stub, 'Bob');

        // No gift, no ready.
        expect(await refused(ann, { type: 'SET_READY' })).toMatch(/Add your gift first/);

        for (const [c, gift] of [[host, 'Socks'], [ann, 'Mug'], [bob, 'Candle']] as const) send(c, { type: 'ADD_GIFT', description: gift });
        await until(() => latest(host.msgs)?.gifts.length === 3);
        // Everyone else is still to say it; the host never has to.
        expect([...latest(host.msgs).notReadyIds].sort()).toEqual([ann.id, bob.id].sort());
        expect(await refused(host, { type: 'START_GAME' })).toMatch(/Waiting for (Ann, Bob|Bob, Ann) to say they're ready/);

        send(ann, { type: 'SET_READY' });
        await until(() => me(host, ann)?.ready);
        expect(me(host, ann).ready).toBe(true);
        expect(latest(host.msgs).notReadyIds).toEqual([bob.id]);
        expect(await refused(host, { type: 'START_GAME' })).toMatch(/Waiting for Bob to say/);

        // Saving the gift unchanged keeps Ann ready; changing it doesn't.
        const annGift = latest(ann.msgs).gifts.find((g: any) => g.submittedById === ann.id);
        const seen = host.msgs.length;
        send(ann, { type: 'UPDATE_GIFT', giftId: annGift.id, description: 'Mug', icon: annGift.icon ?? '', wrap: annGift.wrap });
        send(ann, { type: 'PING' });
        send(bob, { type: 'SET_READY' });
        await until(() => me(host, bob)?.ready && host.msgs.length > seen);
        expect(me(host, ann).ready).toBe(true);
        send(ann, { type: 'UPDATE_GIFT', giftId: annGift.id, description: 'A bigger mug' });
        await until(() => !me(host, ann)?.ready);
        expect(latest(host.msgs).notReadyIds).toEqual([ann.id]);

        // Taking a gift back un-readies too, and ready can be taken back by hand.
        send(ann, { type: 'SET_READY' });
        await until(() => me(host, ann)?.ready);
        const bobGift = latest(bob.msgs).gifts.find((g: any) => g.submittedById === bob.id);
        send(bob, { type: 'REMOVE_GIFT', giftId: bobGift.id });
        await until(() => !me(host, bob)?.ready);
        expect(me(host, bob).ready).toBeUndefined();
        send(bob, { type: 'ADD_GIFT', description: 'Candle again' });
        send(bob, { type: 'SET_READY' });
        await until(() => me(host, bob)?.ready);
        send(ann, { type: 'SET_READY', ready: false });
        await until(() => !me(host, ann)?.ready);
        expect(await refused(host, { type: 'START_GAME' })).toMatch(/Waiting for Ann/);

        send(ann, { type: 'SET_READY' });
        await until(() => latest(host.msgs)?.notReadyIds?.length === 0);
        send(host, { type: 'START_GAME' });
        await until(() => latest(host.msgs)?.status === 'PLAYING');
        expect(latest(host.msgs).status).toBe('PLAYING');
        // Once it's running there's nothing left to be ready for.
        expect(latest(host.msgs).notReadyIds).toBeUndefined();
        expect(latest(host.msgs).players.some((p: any) => p.ready)).toBe(false);
        expect(await refused(ann, { type: 'SET_READY' })).toMatch(/already started/);
    });

    it('Force Start skips the wait', async () => {
        const stub = game('ready-force');
        const host = await join(stub, 'Hana', { intent: 'create' });
        const ann = await join(stub, 'Ann');
        for (const c of [host, ann]) send(c, { type: 'ADD_GIFT', description: `from ${c.id}` });
        await until(() => latest(host.msgs)?.gifts.length === 2);
        expect(await refused(host, { type: 'START_GAME' })).toMatch(/Waiting for Ann/);
        send(host, { type: 'FORCE_START' });
        await until(() => latest(host.msgs)?.status === 'PLAYING');
        expect(latest(host.msgs).status).toBe('PLAYING');
    });

    it('a co-host who starts counts as ready; others still have to say it', async () => {
        const stub = game('ready-cohost');
        const host = await join(stub, 'Hana', { intent: 'create' });
        const cody = await join(stub, 'Cody');
        const ann = await join(stub, 'Ann');
        send(host, { type: 'SET_CO_ADMIN', targetPlayerId: cody.id, enabled: true });
        for (const c of [host, cody, ann]) send(c, { type: 'ADD_GIFT', description: `from ${c.id}` });
        await until(() => latest(cody.msgs)?.gifts.length === 3 && me(cody)?.isCoAdmin);
        expect(await refused(cody, { type: 'START_GAME' })).toMatch(/Waiting for Ann to say/); // not "Cody"
        send(ann, { type: 'SET_READY' });
        await until(() => me(cody, ann)?.ready);
        send(cody, { type: 'START_GAME' });
        await until(() => latest(cody.msgs)?.status === 'PLAYING');
        expect(latest(cody.msgs).status).toBe('PLAYING');
    });

    it('a host who only hosts needs no gift and no ready; switching roles takes the host\'s ready back', async () => {
        const stub = game('ready-host-only');
        const host = await join(stub, 'Hana', { intent: 'create', hostPlays: false });
        const ann = await join(stub, 'Ann');
        const bob = await join(stub, 'Bob');
        expect(await refused(host, { type: 'SET_READY' })).toMatch(/just hosting/);
        for (const c of [ann, bob]) { send(c, { type: 'ADD_GIFT', description: `from ${c.id}` }); send(c, { type: 'SET_READY' }); }
        await until(() => latest(host.msgs)?.notReadyIds?.length === 0 && latest(host.msgs)?.gifts.length === 2);
        expect(latest(host.msgs).notReadyIds).toEqual([]);
        expect(me(host).ready).toBeUndefined();
        send(host, { type: 'START_GAME' });
        await until(() => latest(host.msgs)?.status === 'PLAYING');
        expect([...latest(host.msgs).turnOrder].sort()).toEqual([ann.id, bob.id].sort());
    });

    it('a saved seat the host brought a gift for doesn\'t hold up the start, until its player shows up', async () => {
        const stub = game('ready-saved-seat');
        const host = await join(stub, 'Hana', { intent: 'create' });
        const ann = await join(stub, 'Ann');
        send(host, { type: 'ADD_SEAT', name: 'Grandpa', gift: 'A jar of pickles' });
        await until(() => host.msgs.some(m => m.type === 'SEAT_LINK'));
        const link = host.msgs.find(m => m.type === 'SEAT_LINK');
        for (const c of [host, ann]) { send(c, { type: 'ADD_GIFT', description: `from ${c.id}` }); }
        send(ann, { type: 'SET_READY' });
        await until(() => latest(host.msgs)?.gifts.length === 3 && me(host, ann)?.ready);
        expect(latest(host.msgs).notReadyIds).toEqual([]);

        // Grandpa opens his link after all: now he says for himself when he's ready.
        const grandpa = await join(stub, '', { playerToken: link.token });
        expect(grandpa.id).toBe(link.playerId);
        await until(() => latest(host.msgs)?.notReadyIds?.includes(grandpa.id));
        expect(latest(host.msgs).notReadyIds).toEqual([grandpa.id]);
        expect(await refused(host, { type: 'START_GAME' })).toMatch(/Waiting for Grandpa/);
        send(grandpa, { type: 'SET_READY' });
        await until(() => latest(host.msgs)?.notReadyIds?.length === 0);
        send(host, { type: 'START_GAME' });
        await until(() => latest(host.msgs)?.status === 'PLAYING');
        expect(latest(host.msgs).status).toBe('PLAYING');
    });

    it('ready is remembered when the game is loaded back from storage', async () => {
        const stub = game('ready-stored');
        const host = await join(stub, 'Hana', { intent: 'create' });
        const ann = await join(stub, 'Ann');
        const bob = await join(stub, 'Bob');
        for (const c of [host, ann, bob]) send(c, { type: 'ADD_GIFT', description: `from ${c.id}` });
        send(ann, { type: 'SET_READY' });
        await until(() => me(host, ann)?.ready && latest(host.msgs)?.gifts.length === 3);
        await runInDurableObject(stub, async (_instance: GameState, state) => {
            const stored: any = await state.storage.get('game_state');
            expect(stored.lobbyReady).toEqual([ann.id]);
            const reloaded = new GameState(state, env as any);
            await until(() => reloaded.game.players.size === 3);
            expect([...reloaded.lobbyReady]).toEqual([ann.id]);
            expect(reloaded.notReadyIds()).toEqual([bob.id]);
        });
    });

    it('practice games keep their own ready-up', async () => {
        const stub = game('ready-demo');
        const host = await join(stub, 'Hana', { intent: 'create' });
        send(host, { type: 'START_DEMO', as: 'friends' });
        await until(() => latest(host.msgs)?.demoMode);
        expect(latest(host.msgs).notReadyIds).toBeUndefined();
        expect(await refused(host, { type: 'SET_READY' })).toMatch(/nothing to be ready for/);
    });
});
