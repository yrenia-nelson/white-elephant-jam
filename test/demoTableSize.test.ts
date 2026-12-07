import { env, runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { PROTOCOL } from '../shared/version';
import { DEMO_MAX_BOTS, DEMO_SEAT_OPTIONS, demoBotCount, hoverShared, PRESENCE_HOVER_MAX_PLAYERS } from '../shared/protocol';
import { hostingArrivalGapMs, type GameState } from '../worker/gameState';

// A demo's "Table size": the people at the table, you included. The server seats everyone else as
// bots, and clamps what it's asked for: nothing sensible means the usual 4 bots, never more than 23.
describe('demo table size', () => {
    it('seats everyone but you as bots, and clamps anything odd', () => {
        expect(demoBotCount(undefined)).toBe(4);
        expect(demoBotCount(5)).toBe(4);
        expect(demoBotCount(10)).toBe(9);
        expect(demoBotCount(16)).toBe(15);
        expect(demoBotCount(24)).toBe(23);
        expect(demoBotCount(1000)).toBe(DEMO_MAX_BOTS);
        expect(demoBotCount(2)).toBe(4);
        expect(demoBotCount(-3)).toBe(4);
        expect(demoBotCount(0)).toBe(4);
        expect(demoBotCount(16.5)).toBe(4);
        expect(demoBotCount(NaN)).toBe(4);
        expect(demoBotCount(Infinity)).toBe(4);
        expect(demoBotCount('16')).toBe(4);
        expect(demoBotCount(null)).toBe(4);
        for (const n of DEMO_SEAT_OPTIONS) expect(demoBotCount(n)).toBe(n - 1);
    });

    it('shares plain hovering up to 16 players, not above', () => {
        expect(PRESENCE_HOVER_MAX_PLAYERS).toBe(16);
        expect(hoverShared(16)).toBe(true);
        expect(hoverShared(17)).toBe(false);
        expect(hoverShared(24)).toBe(false);
    });

    it("fills a big host demo's lobby in about half a minute (the usual gap for a small one)", () => {
        expect(hostingArrivalGapMs(4)).toBe(4500);
        for (const bots of [9, 15, 23]) {
            // The first walks in at 2.5 s.
            expect(2500 + (bots - 1) * hostingArrivalGapMs(bots)).toBeLessThanOrEqual(30_000);
        }
    });

    const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
    const until = async (check: () => unknown, timeoutMs = 3000) => {
        for (const start = Date.now(); !check() && Date.now() - start < timeoutMs;) await wait(10);
    };
    const latest = (m: any[]) => [...m].reverse().find(x => x.type === 'STATE_UPDATE')?.state;
    const start = async (name: string, demo: Record<string, unknown>) => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName(name));
        const ws = (await stub.fetch('http://localhost/', { headers: { Upgrade: 'websocket' } })).webSocket!;
        ws.accept();
        const msgs: any[] = [];
        ws.addEventListener('message', (e: any) => { msgs.push(JSON.parse(e.data as string)); });
        ws.send(JSON.stringify({ type: 'JOIN', protocol: PROTOCOL, name: 'Robin', intent: 'create' }));
        await until(() => msgs.some(m => m.type === 'JOINED'));
        const clock = { now: Date.now() };
        await runInDurableObject(stub, async (instance: GameState) => { (instance as any).now = () => clock.now; });
        ws.send(JSON.stringify({ type: 'START_DEMO', ...demo }));
        await until(() => latest(msgs)?.demoMode);
        return { stub, ws, msgs, clock };
    };

    for (const [seats, players] of [[16, 16], [24, 24], [undefined, 5], ['lots', 5], [3, 5], [500, 24]] as const) {
        it(`"Play a round" asked for ${JSON.stringify(seats)} seats seats ${players}, every bot with a real name and gift`, async () => {
            const { ws, msgs } = await start(`demo-size-play-${String(seats)}`, { as: 'host', ...(seats === undefined ? {} : { seats }) });
            await until(() => latest(msgs)?.status === 'PLAYING');
            const s = latest(msgs);
            expect(s.players).toHaveLength(players);
            expect(s.turnOrder).toHaveLength(players);
            const me = s.players.find((p: any) => !p.isBot).id;
            expect(s.turnOrder.indexOf(me)).toBeGreaterThanOrEqual(1);
            expect(s.turnOrder.indexOf(me)).toBeLessThanOrEqual(3);
            expect(s.gifts).toHaveLength(players);
            const bots = s.players.filter((p: any) => p.isBot);
            expect(bots).toHaveLength(players - 1);
            expect(bots.some((b: any) => /Chaos Elf/.test(b.name))).toBe(false);
            expect(new Set(bots.map((b: any) => b.name)).size).toBe(bots.length);
            ws.close();
        });
    }

    it('"Join as a guest" at 24 seats: a bot host and a guest are in, 21 more on their way', async () => {
        const { ws, msgs, stub, clock } = await start('demo-size-guest', { as: 'friends', seats: 24 });
        let s = latest(msgs);
        expect(s.players.filter((p: any) => p.isBot)).toHaveLength(2);
        expect(s.demoLobby.waitingSeats).toBe(21);
        // Your gift starts the countdown; everyone arrives in it, and not all at once with a line each.
        ws.send(JSON.stringify({ type: 'ADD_GIFT', description: 'a jar of pickles' }));
        ws.send(JSON.stringify({ type: 'DEMO_READY', ready: true }));
        await until(() => latest(msgs)?.gifts.length === 3);
        const said = () => msgs.filter(m => m.type === 'BOT_THINKING').length;
        const before = said();
        for (let i = 0; i < 30 && latest(msgs)?.status !== 'PLAYING'; i++) {
            const n = msgs.length;
            clock.now += 500;
            await runDurableObjectAlarm(stub);
            await until(() => msgs.length > n, 300);
        }
        s = latest(msgs);
        expect(s.status).toBe('PLAYING');
        expect(s.players).toHaveLength(24);
        // However big the table, the person playing goes 2nd, 3rd or 4th.
        const me = s.players.find((p: any) => !p.isBot)!.id;
        expect(s.turnOrder.indexOf(me)).toBeGreaterThanOrEqual(1);
        expect(s.turnOrder.indexOf(me)).toBeLessThanOrEqual(3);
        // 21 arrivals and some smack talk in 10 s: far fewer than one line per arrival.
        expect(said() - before).toBeLessThan(16);
        ws.close();
    });

    it('"Try being a host" at 24 seats: 23 bots walk in within half a minute', async () => {
        const { ws, msgs, stub, clock } = await start('demo-size-hosting', { as: 'hosting', seats: 24 });
        expect(latest(msgs).demoHosting.arriving).toBe(23);
        for (let t = 0; t < 30_000; t += 1000) {
            const n = msgs.length;
            clock.now += 1000;
            await runDurableObjectAlarm(stub);
            await until(() => msgs.length > n, 300);
        }
        const s = latest(msgs);
        expect(s.players.filter((p: any) => p.isBot)).toHaveLength(23);
        expect(s.demoHosting.arriving).toBe(0);
        ws.close();
    });
});

describe('a token bucket (the point budget, on the server and each screen)', () => {
    it('allows a burst, then refills at its rate, never past the burst', async () => {
        const { takeToken, POINT_BURST, POINT_PER_SECOND } = await import('../shared/protocol');
        const b = { tokens: POINT_BURST, updatedAt: 0 };
        let ok = 0;
        for (let i = 0; i < 40; i++) if (takeToken(b, 0, POINT_BURST, POINT_PER_SECOND)) ok++;
        expect(ok).toBe(POINT_BURST);
        expect(takeToken(b, 100, POINT_BURST, POINT_PER_SECOND)).toBe(false);
        expect(takeToken(b, 1000 / POINT_PER_SECOND, POINT_BURST, POINT_PER_SECOND)).toBe(true);
        // A long rest refills it only to the burst.
        takeToken(b, 60_000, POINT_BURST, POINT_PER_SECOND);
        expect(b.tokens).toBeCloseTo(POINT_BURST - 1, 5);
    });
});
