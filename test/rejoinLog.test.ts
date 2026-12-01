import { env, runInDurableObject } from 'cloudflare:test';
import { PROTOCOL } from '../shared/version';
import { describe, it, expect } from 'vitest';
import type { GameState } from '../worker/gameState';

// "X rejoined the game" is news after a real absence, not after a reload or a new version loading.
describe('rejoin lines in the log', () => {
    const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
    const until = async (check: () => unknown, timeoutMs = 3000) => {
        for (const start = Date.now(); !check() && Date.now() - start < timeoutMs;) await wait(20);
    };
    const latest = (m: any[]) => [...m].reverse().find(x => x.type === 'STATE_UPDATE')?.state;
    const open = async (stub: DurableObjectStub, name: string, playerToken?: string) => {
        const resp = await stub.fetch('http://localhost/', { headers: { Upgrade: 'websocket' } });
        const ws = resp.webSocket!;
        ws.accept();
        const msgs: any[] = [];
        const closed = new Promise(r => ws.addEventListener('close', r));
        ws.addEventListener('message', (e: any) => { msgs.push(JSON.parse(e.data as string)); });
        ws.send(JSON.stringify({ type: 'JOIN', protocol: PROTOCOL, name, playerToken }));
        await until(() => msgs.some(m => m.type === 'JOINED'));
        const joined = msgs.find(m => m.type === 'JOINED');
        return { ws, msgs, closed, id: joined?.playerId as string, token: joined?.playerToken as string };
    };
    const rejoins = (m: any[]) => (latest(m)?.events ?? []).filter((e: any) => e.type === 'REJOINED').length;

    it('a quick reload is not logged; coming back after a while is', async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('rejoin-log'));
        const host = await open(stub, 'Host');
        const bob = await open(stub, 'Bob');

        // Bob reloads: gone and back within seconds.
        bob.ws.close();
        await until(() => { const ids = latest(host.msgs)?.connectedPlayerIds; return Array.isArray(ids) && !ids.includes(bob.id); });
        const again = await open(stub, '', bob.token);
        await until(() => latest(host.msgs)?.connectedPlayerIds?.includes(bob.id));
        expect(rejoins(host.msgs)).toBe(0);

        // Bob is away for three minutes, then comes back.
        again.ws.close();
        await until(() => { const ids = latest(host.msgs)?.connectedPlayerIds; return Array.isArray(ids) && !ids.includes(bob.id); });
        await runInDurableObject(stub, async (instance: GameState) => {
            (instance as any).leftAt.set(bob.id, Date.now() - 3 * 60_000);
        });
        await open(stub, '', bob.token);
        await until(() => rejoins(host.msgs) === 1);
        expect(rejoins(host.msgs)).toBe(1);
    });
});
