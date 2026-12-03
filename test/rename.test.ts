import { env } from 'cloudflare:test';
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
