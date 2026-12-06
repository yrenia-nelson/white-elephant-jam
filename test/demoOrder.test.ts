import { env } from 'cloudflare:test';
import { PROTOCOL } from '../shared/version';
import { describe, it, expect } from 'vitest';

// The host's demo: where you go in line (a random spot, never first), and the dev tools' "Me next".
describe('the host demo turn order', () => {
    const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
    const until = async (check: () => unknown, timeoutMs = 3000) => {
        for (const start = Date.now(); !check() && Date.now() - start < timeoutMs;) await wait(10);
    };
    const latest = (m: any[]) => [...m].reverse().find(x => x.type === 'STATE_UPDATE')?.state;
    const startDemo = async (name: string) => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName(name));
        const resp = await stub.fetch('http://localhost/', { headers: { Upgrade: 'websocket' } });
        const ws = resp.webSocket!;
        ws.accept();
        const msgs: any[] = [];
        ws.addEventListener('message', (e: any) => { msgs.push(JSON.parse(e.data as string)); });
        ws.send(JSON.stringify({ type: 'JOIN', protocol: PROTOCOL, name: 'Host' }));
        await until(() => msgs.some(m => m.type === 'JOINED'));
        const me = msgs.find(m => m.type === 'JOINED').playerId as string;
        ws.send(JSON.stringify({ type: 'START_DEMO' }));
        await until(() => latest(msgs)?.status === 'PLAYING');
        return { ws, msgs, me };
    };

    it('puts you at a random spot in line, but never first', async () => {
        const spots = new Set<number>();
        for (let i = 0; i < 12; i++) {
            const { ws, msgs, me } = await startDemo(`demo-order-${i}`);
            const order: string[] = latest(msgs).turnOrder;
            const at = order.indexOf(me);
            expect(at).toBeGreaterThan(0);
            spots.add(at);
            ws.close();
        }
        // Not always the same spot (last, as it used to be): 12 tries all landing on one is ~1 in a billion.
        expect(spots.size).toBeGreaterThan(1);
    });

    it('"Me next" moves you up to play straight after the turn being played', async () => {
        const { ws, msgs, me } = await startDemo('demo-me-next');
        let s = latest(msgs);
        const was = s.turnOrder.indexOf(me);
        const n = msgs.length;
        ws.send(JSON.stringify({ type: 'DEMO_ME_NEXT' }));
        if (was === s.currentPlayerIndex + 1) {
            // Next already: nothing to do.
            await wait(100);
            expect(latest(msgs).turnOrder.indexOf(me)).toBe(was);
        } else {
            await until(() => msgs.length > n && latest(msgs).turnOrder.indexOf(me) !== was);
            s = latest(msgs);
            expect(s.turnOrder.indexOf(me)).toBe(s.currentPlayerIndex + 1);
            expect(new Set(s.turnOrder).size).toBe(s.turnOrder.length);
        }
        expect(msgs.slice(n).some(m => m.type === 'ERROR')).toBe(false);
        ws.close();
    });
});
