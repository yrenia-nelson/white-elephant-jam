import { env, runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import { PROTOCOL } from '../shared/version';
import { describe, it, expect } from 'vitest';
import type { GameState } from '../worker/gameState';

// Whole demo games, with the server's clock under the test's control: bots think out loud before
// every move, and they steal from each other (not only from the person playing).
describe('demo bots at the table', () => {
    const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
    const until = async (check: () => unknown, timeoutMs = 3000) => {
        for (const start = Date.now(); !check() && Date.now() - start < timeoutMs;) await wait(10);
    };
    const latest = (m: any[]) => [...m].reverse().find(x => x.type === 'STATE_UPDATE')?.state;
    const MOVES = new Set(['UNWRAPPED', 'STOLEN', 'SWAPPED', 'PASSED_FINAL']);

    it('think it over before every move, and steal from each other', async () => {
        let botFromBot = 0;
        let thoughts = 0;
        let botMoves = 0;
        let shakes = 0;
        for (let round = 0; round < 3; round++) {
            const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName(`demo-play-${round}`));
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

            let clock = Date.now();
            await runInDurableObject(stub, async (instance: GameState) => { (instance as any).now = () => clock; });
            for (let step = 0; step < 300 && latest(msgs)?.status !== 'ENDED'; step++) {
                const s = latest(msgs);
                const n = msgs.length;
                if (s.activePlayerId === me) {
                    // The person plays plainly: unwrap if they can, else keep their gift.
                    const wrapped = s.gifts.find((g: any) => !g.isUnwrapped);
                    const stealable = s.gifts.find((g: any) => g.isUnwrapped && g.ownerId && g.ownerId !== me && g.stealsLeft > 0);
                    ws.send(JSON.stringify(s.status === 'FINAL_STEAL' ? { type: 'PASS' }
                        : wrapped ? { type: 'UNWRAP', giftId: wrapped.id } : { type: 'STEAL', giftId: stealable.id }));
                } else {
                    clock += 4500; // past the bot's next beat (a thought, a shake: up to 4.2 s)
                    await runDurableObjectAlarm(stub);
                }
                await until(() => msgs.length > n, 1000);
            }
            expect(latest(msgs).status).toBe('ENDED');

            // Every bot move came after that bot shared a thought on that turn.
            const bots = new Set(latest(msgs).players.filter((p: any) => p.isBot).map((p: any) => p.id));
            const thought = new Set<string>();
            const lastAct = new Map<string, string | undefined>();
            const seen = new Set<string>();
            for (const m of msgs) {
                if (m.type === 'BOT_THINKING') {
                    expect(bots.has(m.playerId)).toBe(true);
                    expect(m.line.length).toBeGreaterThan(2);
                    thought.add(m.playerId);
                    thoughts++;
                    // Each thought says about when the next beat is (screens time the bot's pointer by it);
                    // only a look at a wrapped gift may be a shake, and only the last thought says the move.
                    expect(m.nextMs).toBeGreaterThanOrEqual(2200);
                    expect(m.nextMs).toBeLessThanOrEqual(m.shake ? 4200 : 3200);
                    if (m.shake) {
                        expect(m.act).toBeUndefined();
                        expect(m.nextMs).toBeGreaterThanOrEqual(3200);
                        shakes++;
                    }
                    lastAct.set(m.playerId, m.act);
                }
                if (m.type !== 'STATE_UPDATE') continue;
                for (const e of m.state.events) {
                    if (seen.has(e.id)) continue;
                    seen.add(e.id);
                    if (!MOVES.has(e.type) || !bots.has(e.actorId)) continue;
                    botMoves++;
                    expect(thought.has(e.actorId)).toBe(true);
                    expect(lastAct.get(e.actorId)).toBe(({ UNWRAPPED: 'unwrap', STOLEN: 'steal', SWAPPED: 'steal', PASSED_FINAL: 'keep' } as Record<string, string>)[e.type]);
                    thought.delete(e.actorId);
                    if (e.type === 'STOLEN' && [...bots].some(b => e.message.endsWith(`from ${m.state.players.find((p: any) => p.id === b)?.name}.`))) botFromBot++;
                }
            }
        }
        expect(botMoves).toBeGreaterThan(10);
        expect(thoughts).toBeGreaterThanOrEqual(botMoves);
        expect(botFromBot).toBeGreaterThan(0);
        expect(shakes).toBeGreaterThan(0);
    }, 60_000);

    it('wait for an unwrap to finish showing before the next bot moves', async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('demo-reveal-pace'));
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
        let clock = Date.now();
        await runInDurableObject(stub, async (instance: GameState) => { (instance as any).now = () => clock; });
        // Play until a gift has just been opened and a bot is up next.
        const unwraps = () => latest(msgs).events.filter((e: any) => e.type === 'UNWRAPPED').length;
        const lastMove = () => latest(msgs).events.filter((e: any) => MOVES.has(e.type)).at(-1)?.type;
        for (let step = 0; step < 60 && (lastMove() !== 'UNWRAPPED' || latest(msgs).activePlayerId === me); step++) {
            const s = latest(msgs);
            const n = msgs.length;
            if (s.activePlayerId === me) ws.send(JSON.stringify({ type: 'UNWRAP', giftId: s.gifts.find((g: any) => !g.isUnwrapped).id }));
            else { clock += 4500; await runDurableObjectAlarm(stub); } // past a bot's next beat
            await until(() => msgs.length > n, 1000);
        }
        expect(unwraps()).toBeGreaterThan(0);
        const next = latest(msgs).activePlayerId;
        expect(next).not.toBe(me);
        // Everyone is watching the gift open: the next bot neither thinks out loud nor moves. (Let any
        // message from the last step land first, then look only at thoughts and moves.)
        await wait(150);
        const n = msgs.length;
        const moves = () => latest(msgs).events.filter((e: any) => MOVES.has(e.type)).length;
        const movesBefore = moves();
        clock += 5000;
        await runDurableObjectAlarm(stub);
        await wait(150);
        expect(msgs.slice(n).filter(m => m.type === 'BOT_THINKING')).toEqual([]);
        expect(moves()).toBe(movesBefore);
        // Once it's over, it carries on.
        clock += 3000;
        await runDurableObjectAlarm(stub);
        await until(() => msgs.length > n);
        expect(msgs.slice(n).some(m => m.type === 'BOT_THINKING' && m.playerId === next)).toBe(true);
        ws.close();
    });

    it('as a guest: a bot hosts; your gift starts a 10-second countdown while the other bots arrive and talk', async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('demo-guest'));
        const resp = await stub.fetch('http://localhost/', { headers: { Upgrade: 'websocket' } });
        const ws = resp.webSocket!;
        ws.accept();
        const msgs: any[] = [];
        ws.addEventListener('message', (e: any) => { msgs.push(JSON.parse(e.data as string)); });
        ws.send(JSON.stringify({ type: 'JOIN', protocol: PROTOCOL, name: 'Robin', intent: 'create' }));
        await until(() => msgs.some(m => m.type === 'JOINED'));
        const me = msgs.find(m => m.type === 'JOINED').playerId as string;

        let clock = Date.now();
        await runInDurableObject(stub, async (instance: GameState) => { (instance as any).now = () => clock; });
        ws.send(JSON.stringify({ type: 'START_DEMO', as: 'guest' }));
        await until(() => latest(msgs)?.demoMode);
        let s = latest(msgs);
        expect(s.status).toBe('LOBBY');
        const host = s.players.find((p: any) => p.isAdmin);
        expect(host.isBot).toBe(true); // a bot runs it
        expect(s.players.find((p: any) => p.id === me).isAdmin).toBe(false);
        expect(s.players).toHaveLength(3); // the host, one guest bot, and you
        expect(s.demoLobby).toEqual({ waitingSeats: 2, startsAt: null }); // two more seats: not here yet

        const beat = async (ms: number) => {
            const n = msgs.length;
            clock += ms;
            await runDurableObjectAlarm(stub);
            await until(() => msgs.length > n, 500);
        };
        // Nobody starts without your gift, and nobody makes you host.
        for (let i = 0; i < 4; i++) await beat(3000);
        s = latest(msgs);
        expect(s.status).toBe('LOBBY');
        expect(s.players).toHaveLength(3);
        expect(s.demoLobby.startsAt).toBeNull();

        // Your gift goes in: the countdown starts, and gifts are locked in.
        ws.send(JSON.stringify({ type: 'ADD_GIFT', description: 'a jar of pickles' }));
        await until(() => latest(msgs)?.demoLobby?.startsAt);
        expect(latest(msgs).demoLobby.startsAt).toBe(clock + 10_000);
        const myGift = latest(msgs).gifts.find((g: any) => g.submittedById === me);
        ws.send(JSON.stringify({ type: 'REMOVE_GIFT', giftId: myGift.id }));
        await until(() => msgs.some(m => m.type === 'ERROR'));
        expect(msgs.find(m => m.type === 'ERROR').message).toContain('cannot change gifts');

        // During the countdown: the other bots walk in (with gifts), and the bots talk.
        const thoughtsBefore = msgs.filter(m => m.type === 'BOT_THINKING').length;
        for (let t = 0; t < 9000; t += 1000) {
            await beat(1000);
            expect(latest(msgs).status).toBe('LOBBY');
        }
        s = latest(msgs);
        expect(s.players.filter((p: any) => p.isBot)).toHaveLength(4);
        expect(s.gifts).toHaveLength(5);
        expect(s.demoLobby.waitingSeats).toBe(0);
        // Each bot's gift is logged once, not twice.
        for (const bot of s.players.filter((p: any) => p.isBot)) {
            expect(s.events.filter((e: any) => e.type === 'GIFT_ADDED' && e.actorId === bot.id)).toHaveLength(1);
        }
        expect(s.events.some((e: any) => e.type === 'JOINED' && e.actorId !== me)).toBe(true);
        const talk = msgs.filter(m => m.type === 'BOT_THINKING').slice(thoughtsBefore);
        expect(talk.length).toBeGreaterThanOrEqual(5);
        expect(talk.at(-1)).toMatchObject({ playerId: host.id, line: expect.stringMatching(/start/i) });

        // At 0 the host starts the game.
        await beat(1000);
        s = latest(msgs);
        expect(s.status).toBe('PLAYING');
        expect(s.events.at(-1)).toMatchObject({ type: 'STARTED', actorId: host.id });
        expect(s.turnOrder).toContain(me);
        expect(s.demoMode).toBe(true);
        expect(s.demoLobby).toBeNull();
    });
});

describe('undoing the move that ended a practice game', () => {
    const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
    const until = async (check: () => unknown, timeoutMs = 3000) => {
        for (const start = Date.now(); !check() && Date.now() - start < timeoutMs;) await wait(10);
    };
    const latest = (m: any[]) => [...m].reverse().find(x => x.type === 'STATE_UPDATE')?.state;

    it('brings the practice game back, bots and all', async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('demo-undo-end'));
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

        let clock = Date.now();
        await runInDurableObject(stub, async (instance: GameState) => { (instance as any).now = () => clock; });
        const step = async () => {
            const s = latest(msgs);
            const n = msgs.length;
            if (s.activePlayerId === me) {
                const wrapped = s.gifts.find((g: any) => !g.isUnwrapped);
                const stealable = s.gifts.find((g: any) => g.isUnwrapped && g.ownerId && g.ownerId !== me && g.stealsLeft > 0);
                ws.send(JSON.stringify(s.status === 'FINAL_STEAL' ? { type: 'PASS' }
                    : wrapped ? { type: 'UNWRAP', giftId: wrapped.id } : { type: 'STEAL', giftId: stealable.id }));
            } else {
                clock += 4500;
                await runDurableObjectAlarm(stub);
            }
            await until(() => msgs.length > n, 1000);
        };
        for (let i = 0; i < 300 && latest(msgs)?.status !== 'ENDED'; i++) await step();
        // The practice game stops itself once its last move is made.
        await until(() => latest(msgs)?.status === 'ENDED' && latest(msgs)?.demoMode === false);
        const ended = latest(msgs);
        expect(ended.status).toBe('ENDED');
        expect(ended.demoMode).toBe(false);
        expect(ended.undoLabel).toBeTruthy();

        ws.send(JSON.stringify({ type: 'UNDO', expectLabel: ended.undoLabel }));
        await until(() => latest(msgs)?.events.at(-1)?.type === 'UNDONE');
        const back = latest(msgs);
        expect(back.status).not.toBe('ENDED');
        expect(back.demoMode).toBe(true);
        expect(back.demoStopReason).toBeNull();

        // And it plays on: the bots still move, through to the end again.
        for (let i = 0; i < 50 && latest(msgs)?.status !== 'ENDED'; i++) await step();
        expect(latest(msgs).status).toBe('ENDED');
        ws.close();
    }, 60000);
});
