import { env, evictDurableObject, runInDurableObject } from 'cloudflare:test';
import type { GameState } from '../worker/gameState';
import { describe, it, expect } from 'vitest';
import { PROTOCOL } from '../shared/version';

// Changing names: your own any time, or a host fixing someone's. A name stays unique, and a seat
// keeps working under its new name (rejoining, and a released seat taken back by typing it).
describe('changing names', () => {
    const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
    const until = async (check: () => unknown, timeoutMs = 3000) => {
        for (const start = Date.now(); !check() && Date.now() - start < timeoutMs;) await wait(5);
    };
    const latest = (m: any[]) => [...m].reverse().find(x => x.type === 'STATE_UPDATE')?.state;
    const join = async (stub: DurableObjectStub, join: Record<string, unknown>) => {
        const ws = (await stub.fetch('http://localhost/', { headers: { Upgrade: 'websocket' } })).webSocket!;
        ws.accept();
        const msgs: any[] = [];
        ws.addEventListener('message', (e: any) => { msgs.push(JSON.parse(e.data as string)); });
        ws.send(JSON.stringify({ type: 'JOIN', protocol: PROTOCOL, ...join }));
        await until(() => msgs.some(m => m.type === 'JOINED' || m.type === 'ERROR'));
        const joined = msgs.find(m => m.type === 'JOINED');
        return { ws, msgs, id: joined?.playerId as string, token: joined?.playerToken as string, error: msgs.find(m => m.type === 'ERROR')?.message as string | undefined };
    };
    /** Sends and waits for the answer: the next state, or an error. */
    const act = async (c: { ws: WebSocket; msgs: any[] }, action: Record<string, unknown>) => {
        const n = c.msgs.length;
        c.ws.send(JSON.stringify(action));
        await until(() => c.msgs.slice(n).some(m => m.type === 'STATE_UPDATE' || m.type === 'ERROR'));
        return c.msgs.slice(n).find(m => m.type === 'ERROR')?.message as string | undefined;
    };
    const nameOf = (c: { msgs: any[] }, id: string) => latest(c.msgs)?.players.find((p: any) => p.id === id)?.name;

    it('you can change your own name, and it says so in the log', async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('rename-self'));
        const ann = await join(stub, { name: 'Ann' });
        const bob = await join(stub, { name: 'Bob' });
        expect(await act(bob, { type: 'RENAME', name: '  Robert  ' })).toBeUndefined();
        expect(nameOf(bob, bob.id)).toBe('Robert');
        await until(() => nameOf(ann, bob.id) === 'Robert');
        expect(latest(ann.msgs).events.at(-1)).toMatchObject({ type: 'RENAMED', message: 'Bob is now Robert.' });
    });

    it('names stay unique (ignoring case), and blank names are refused', async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('rename-unique'));
        await join(stub, { name: 'Ann' });
        const bob = await join(stub, { name: 'Bob' });
        expect(await act(bob, { type: 'RENAME', name: 'ann' })).toMatch(/already has that name/);
        expect(await act(bob, { type: 'RENAME', name: '   ' })).toMatch(/Type a name/);
        expect(nameOf(bob, bob.id)).toBe('Bob');
    });

    it("a host can fix someone's name; a player can't change anyone else's, nor a co-host the host's", async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('rename-host'));
        const ann = await join(stub, { name: 'Ann' });
        const bob = await join(stub, { name: 'Bob' });
        const cat = await join(stub, { name: 'Cat' });
        expect(await act(cat, { type: 'RENAME', targetPlayerId: bob.id, name: 'Bobby' })).toMatch(/Only the host/);
        expect(await act(ann, { type: 'RENAME', targetPlayerId: bob.id, name: 'Bobby' })).toBeUndefined();
        expect(nameOf(ann, bob.id)).toBe('Bobby');
        expect(latest(ann.msgs).events.at(-1).message).toBe("Ann changed Bob's name to Bobby.");
        await act(ann, { type: 'SET_CO_ADMIN', targetPlayerId: cat.id, enabled: true });
        expect(await act(cat, { type: 'RENAME', targetPlayerId: ann.id, name: 'Annie' })).toMatch(/Only the host can change the host's name/);
    });

    it('after a rename, the seat is rejoined under its new name (the page sends it with its link)', async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('rename-rejoin'));
        const ann = await join(stub, { name: 'Ann' });
        const bob = await join(stub, { name: 'Bob' });
        await act(bob, { type: 'RENAME', name: 'Robert' });
        bob.ws.close();
        const again = await join(stub, { name: 'Robert', playerToken: bob.token });
        expect(again.id).toBe(bob.id);
        await until(() => latest(ann.msgs)?.players.length === 2);
        expect(latest(ann.msgs).players.map((p: any) => p.name).sort()).toEqual(['Ann', 'Robert']);
    });

    // spec/seats.qnt (rename, everySeatReachable): a page that was offline during the rename still
    // sends the old name with its link, and the link must still mean its own seat.
    it('renamed while away in the lobby: the link still rejoins the seat under the old name', async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('rename-offline'));
        const ann = await join(stub, { name: 'Ann' });
        const bob = await join(stub, { name: 'bbo' });
        bob.ws.close();
        await until(() => !latest(ann.msgs)?.connectedPlayerIds.includes(bob.id));
        await act(ann, { type: 'RENAME', targetPlayerId: bob.id, name: 'Bob' });
        // Away long enough that coming back is news in the log.
        await runInDurableObject(stub, async (inst: GameState) => { (inst as any).leftAt.set(bob.id, Date.now() - 3 * 60_000); });
        const again = await join(stub, { name: 'bbo', playerToken: bob.token });
        expect(again.error).toBeUndefined();
        expect(again.id).toBe(bob.id);
        await until(() => latest(ann.msgs)?.connectedPlayerIds.includes(bob.id));
        expect(latest(ann.msgs).players.map((p: any) => p.name).sort()).toEqual(['Ann', 'Bob']);
        expect(latest(ann.msgs).events.filter((e: any) => e.type === 'REJOINED').map((e: any) => e.message)).toEqual(['Bob rejoined the game.']);
    });

    it('the old name keeps working with the link after the game is evicted', async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('rename-offline-evict'));
        const ann = await join(stub, { name: 'Ann' });
        const bob = await join(stub, { name: 'bbo' });
        bob.ws.close();
        await until(() => !latest(ann.msgs)?.connectedPlayerIds.includes(bob.id));
        await act(ann, { type: 'RENAME', targetPlayerId: bob.id, name: 'Bob' });
        await evictDurableObject(stub);
        expect((await join(stub, { name: 'BBO', playerToken: bob.token })).id).toBe(bob.id);
    });

    it("a link with a name its seat never had is still someone else on a shared browser (lobby)", async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('rename-shared-browser'));
        await join(stub, { name: 'Ann' });
        const bob = await join(stub, { name: 'bbo' });
        await act(bob, { type: 'RENAME', name: 'Bob' });
        bob.ws.close();
        const cat = await join(stub, { name: 'Cat', playerToken: bob.token });
        expect(cat.error).toBeUndefined();
        expect(cat.id).not.toBe(bob.id);
    });

    it('a released seat is taken back by typing its new name', async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('rename-release'));
        const ann = await join(stub, { name: 'Ann' });
        const bob = await join(stub, { name: 'Bob' });
        await act(ann, { type: 'RENAME', targetPlayerId: bob.id, name: 'Robert' });
        await act(ann, { type: 'RELEASE_SEAT', targetPlayerId: bob.id });
        expect((await join(stub, { name: 'Bob' })).id).not.toBe(bob.id); // the old name is just a new player now
        expect((await join(stub, { name: 'Robert' })).id).toBe(bob.id);
    });
});
