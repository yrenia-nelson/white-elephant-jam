import { env } from 'cloudflare:test';
import { PROTOCOL } from '../shared/version';
import { describe, it, expect } from 'vitest';
import { demoTurnOrder } from '../worker/gameState';

// Where people go in a demo's line: a random turn from the 2nd to the 4th, however big the table.
describe('demoTurnOrder', () => {
    const bots = (n: number) => Array.from({ length: n }, (_, i) => `bot${i}`);
    it('puts you at turn 2, 3 or 4 at a table of 24, each of them sometimes, and keeps everyone once', () => {
        const seen = new Set<number>();
        for (let i = 0; i < 200; i++) {
            const order = demoTurnOrder(bots(23), ['me']);
            expect(order).toHaveLength(24);
            expect(new Set(order).size).toBe(24);
            const at = order.indexOf('me');
            expect(at).toBeGreaterThanOrEqual(1);
            expect(at).toBeLessThanOrEqual(3);
            seen.add(at);
        }
        expect([...seen].sort()).toEqual([1, 2, 3]);
    });
    it('two friends: both by turn 4, never first', () => {
        for (let i = 0; i < 200; i++) {
            const order = demoTurnOrder(bots(22), ['me', 'buddy']);
            for (const who of ['me', 'buddy']) expect(order.indexOf(who)).toBeGreaterThanOrEqual(1);
            for (const who of ['me', 'buddy']) expect(order.indexOf(who)).toBeLessThanOrEqual(3);
            expect(new Set(order).size).toBe(24);
        }
    });
    it('more people than turns 2 to 4: they all go straight after the first bot', () => {
        const order = demoTurnOrder(bots(5), ['a', 'b', 'c', 'd', 'e']);
        expect(order.slice(1, 6).sort()).toEqual(['a', 'b', 'c', 'd', 'e']);
        expect(order[0]).toMatch(/^bot/);
    });
    it('a small table: never first, never past the end', () => {
        for (let i = 0; i < 50; i++) {
            const order = demoTurnOrder(bots(1), ['me']);
            expect(order).toEqual(['bot0', 'me']);
        }
        expect(demoTurnOrder([], ['me', 'you']).sort()).toEqual(['me', 'you']);
    });
});

// The host's demo: where you go in line (turn 2 to 4), and the dev tools' "Me next".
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

    it('puts you at a random spot in line from turn 2 to 4, never first', async () => {
        const spots = new Set<number>();
        for (let i = 0; i < 12; i++) {
            const { ws, msgs, me } = await startDemo(`demo-order-${i}`);
            const order: string[] = latest(msgs).turnOrder;
            const at = order.indexOf(me);
            expect(at).toBeGreaterThan(0);
            expect(at).toBeLessThanOrEqual(3);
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

    it('"Me next" survives an undo of the move before it', async () => {
        // A bot moves (the host can undo it), the host jumps the line, then undoes the bot's move:
        // the undo puts the turn order back, and the host must still be next in it.
        let ran = 0;
        for (let i = 0; i < 20 && ran === 0; i++) {
            const { ws, msgs, me } = await startDemo(`undo-me-next-${i}`);
            try {
                if (latest(msgs).turnOrder.indexOf(me) < 3) continue;
                await until(() => latest(msgs)?.undoLabel, 20000);
                const before = latest(msgs);
                if (!before?.undoLabel || before.status !== 'PLAYING') continue;
                if (before.turnOrder.indexOf(me) <= before.currentPlayerIndex + 1) continue;
                const n = msgs.length;
                ws.send(JSON.stringify({ type: 'DEMO_ME_NEXT' }));
                await until(() => { const t = latest(msgs); return t.turnOrder.indexOf(me) === t.currentPlayerIndex + 1; });
                ws.send(JSON.stringify({ type: 'UNDO', expectLabel: latest(msgs).undoLabel }));
                const undone = () => msgs.slice(n).find(m => m.type === 'STATE_UPDATE' && m.state.events.at(-1)?.type === 'UNDONE')?.state;
                await until(() => undone() || msgs.slice(n).some(m => m.type === 'ERROR'));
                // A bot moved in between (the undo was for another move by then): try a fresh game.
                const s = undone();
                if (!s) continue;
                ran++;
                // The state straight after the undo: the turn it went back to, then the host.
                expect(s.currentPlayerIndex).toBeLessThanOrEqual(before.currentPlayerIndex);
                expect(s.turnOrder.indexOf(me)).toBe(s.currentPlayerIndex + 1);
                expect(new Set(s.turnOrder).size).toBe(s.turnOrder.length);
                expect([...s.turnOrder].sort()).toEqual([...before.turnOrder].sort());
            } finally {
                ws.close();
            }
        }
        expect(ran).toBe(1);
    }, 120000);
});
