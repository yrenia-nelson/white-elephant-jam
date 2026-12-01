import { env, runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { PROTOCOL } from '../shared/version';
import type { GameState } from '../worker/gameState';

// A stateful property test of the practice-with-a-friend lobby (GameState): random joins, gifts,
// readies, "don't wait", leaves, disconnects, rejoins and clock ticks, on the real Durable Object.
// After every step:
//   - the countdown starts only when every person in the room has a gift and has said they're
//     ready, or because whoever set it up (or anyone, once they've left) said not to wait;
//   - someone new walking in during the countdown holds it;
//   - the game always starts with as many gifts as players.

type Cmd =
    | { k: 'join' }
    | { k: 'gift' | 'ungift' | 'leave' | 'drop' | 'rejoin' | 'startNow'; h: number }
    | { k: 'ready'; h: number; ready: boolean }
    | { k: 'tick'; ms: number };

const cmdArb: fc.Arbitrary<Cmd> = fc.oneof(
    { weight: 2, arbitrary: fc.constant({ k: 'join' as const }) },
    { weight: 4, arbitrary: fc.record({ k: fc.constant('gift' as const), h: fc.nat(5) }) },
    { weight: 1, arbitrary: fc.record({ k: fc.constant('ungift' as const), h: fc.nat(5) }) },
    { weight: 4, arbitrary: fc.record({ k: fc.constant('ready' as const), h: fc.nat(5), ready: fc.boolean() }) },
    { weight: 1, arbitrary: fc.record({ k: fc.constant('startNow' as const), h: fc.nat(5) }) },
    { weight: 1, arbitrary: fc.record({ k: fc.constant('leave' as const), h: fc.nat(5) }) },
    { weight: 1, arbitrary: fc.record({ k: fc.constant('drop' as const), h: fc.nat(5) }) },
    { weight: 1, arbitrary: fc.record({ k: fc.constant('rejoin' as const), h: fc.nat(5) }) },
    { weight: 4, arbitrary: fc.record({ k: fc.constant('tick' as const), ms: fc.integer({ min: 200, max: 12_000 }) }) },
);

const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
const until = async (check: () => unknown, timeoutMs = 3000) => {
    for (const start = Date.now(); !check() && Date.now() - start < timeoutMs;) await wait(5);
};

/** Opens a socket and joins by name; returns the player id. */
async function join(stub: DurableObjectStub, name: string, intent?: string) {
    const resp = await stub.fetch('http://localhost/', { headers: { Upgrade: 'websocket' } });
    const ws = resp.webSocket!;
    ws.accept();
    const msgs: any[] = [];
    ws.addEventListener('message', (e: any) => { msgs.push(JSON.parse(e.data as string)); });
    ws.send(JSON.stringify({ type: 'JOIN', protocol: PROTOCOL, name, ...(intent ? { intent } : {}) }));
    await until(() => msgs.some(m => m.type === 'JOINED' || m.type === 'ERROR'));
    return msgs.find(m => m.type === 'JOINED')?.playerId as string | undefined;
}

type Snap = {
    status: string;
    startsAt: number | null;
    humans: { id: string; hasGift: boolean; ready: boolean }[];
    players: number;
    gifts: number;
    ownerId: string | null;
};

const snap = (stub: ReturnType<typeof env.GAME_STATE.get>): Promise<Snap> => runInDurableObject(stub, async (inst: GameState) => {
    const s = inst as any;
    const humans = [...s.game.players.values()].filter((p: any) => !p.isBot).map((p: any) => ({
        id: p.id,
        hasGift: s.game.gifts.some((g: any) => g.submittedById === p.id),
        ready: s.demoReady.has(p.id),
    }));
    return { status: s.game.status, startsAt: s.demoStartsAt, humans, players: s.game.players.size, gifts: s.game.gifts.length, ownerId: s.demoOwnerId } as Snap;
});

let runNo = 0;
/** What the random runs got up to, so the test can't pass by never reaching the interesting parts. */
const seen = { runs: 0, countdowns: 0, byReady: 0, byOwner: 0, holds: 0, starts: 0 };

async function runLobby(cmds: Cmd[]) {
    seen.runs++;
    const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName(`demo-lobby-prop-${runNo++}`));
    const ownerId = (await join(stub, 'Owner', 'create'))!;
    const clock = { now: Date.now() };
    await runInDurableObject(stub, async (inst: GameState) => { (inst as any).now = () => clock.now; });
    await runInDurableObject(stub, async (inst: GameState) => {
        const s = inst as any;
        await s.handleAction(s.sessions.get(ownerId).ws, { type: 'START_DEMO', as: 'friends' });
    });

    /** People who joined, by join order (names, so a dropped one can come back). */
    const people: { id: string; name: string }[] = [{ id: ownerId, name: 'Owner' }];
    let joined = 0;
    const log: string[] = [];

    const act = (playerId: string, action: object) => runInDurableObject(stub, async (inst: GameState) => {
        const s = inst as any;
        const session = s.sessions.get(playerId);
        if (!session) return false; // not connected: nothing they can send
        await s.handleAction(session.ws, action);
        return true;
    });

    // Each run ends by letting the clock run, so a countdown in progress gets to its start.
    for (const cmd of [...cmds, { k: 'tick', ms: 6000 }, { k: 'tick', ms: 6000 }] as Cmd[]) {
        const pre = await snap(stub);
        if (pre.status !== 'LOBBY') break;
        const person = 'h' in cmd ? people[cmd.h % people.length] : undefined;
        let newcomer = false;
        switch (cmd.k) {
            case 'join': {
                if (people.length >= 6) break;
                const name = `Zed${++joined}`;
                const id = await join(stub, name);
                if (id) { people.push({ id, name }); newcomer = true; }
                break;
            }
            case 'gift': await act(person!.id, { type: 'ADD_GIFT', description: `a gift from ${person!.name}` }); break;
            case 'ungift': {
                const giftId = await runInDurableObject(stub, async (inst: GameState) =>
                    (inst as any).game.gifts.find((g: any) => g.submittedById === person!.id)?.id ?? null);
                if (giftId) await act(person!.id, { type: 'REMOVE_GIFT', giftId });
                break;
            }
            case 'ready': await act(person!.id, { type: 'DEMO_READY', ready: cmd.ready }); break;
            case 'startNow': await act(person!.id, { type: 'DEMO_START_NOW' }); break;
            case 'leave':
                if (await act(person!.id, { type: 'LEAVE_LOBBY' })) people.splice(people.indexOf(person!), 1);
                if (people.length === 0) return;
                break;
            case 'drop':
                await runInDurableObject(stub, async (inst: GameState) => {
                    const s = inst as any;
                    const session = s.sessions.get(person!.id);
                    if (session) await s.webSocketClose(session.ws, 1001, 'gone');
                });
                break;
            case 'rejoin': {
                const connected = await runInDurableObject(stub, async (inst: GameState) => (inst as any).sessions.has(person!.id));
                if (!connected) await join(stub, person!.name);
                break;
            }
            case 'tick':
                clock.now += cmd.ms;
                await runDurableObjectAlarm(stub);
                break;
        }
        const post = await snap(stub);
        log.push(`${JSON.stringify(cmd)} -> ${post.status} startsAt=${post.startsAt === null ? 'null' : post.startsAt - clock.now} humans=${JSON.stringify(post.humans.map(h => `${h.hasGift ? 'G' : '-'}${h.ready ? 'R' : '-'}`))}`);
        const why = () => `\n  ${log.join('\n  ')}`;

        if (pre.status === 'LOBBY' && post.status === 'LOBBY' && pre.startsAt === null && post.startsAt !== null) {
            const everyoneReady = post.humans.length > 0 && post.humans.every(h => h.hasGift && h.ready);
            const ownerSaidGo = cmd.k === 'startNow'
                && (person!.id === pre.ownerId || !pre.humans.some(h => h.id === pre.ownerId));
            expect(everyoneReady || ownerSaidGo, `the countdown started early${why()}`).toBe(true);
            seen.countdowns++;
            if (ownerSaidGo) seen.byOwner++; else seen.byReady++;
        }
        if (newcomer && pre.startsAt !== null) {
            expect(post.startsAt, `a newcomer didn't hold the countdown${why()}`).toBeNull();
            seen.holds++;
        }
        if (pre.status === 'LOBBY' && post.status !== 'LOBBY') {
            expect(pre.startsAt, `the game started without a countdown${why()}`).not.toBeNull();
            seen.starts++;
            expect(post.gifts, `the game started with ${post.gifts} gifts for ${post.players} players${why()}`).toBe(post.players);
        }
    }
}

describe('practice-with-a-friend lobby properties (GameState)', () => {
    it('only counts down when everyone is ready (or the owner says go), and starts with a gift each', async () => {
        await fc.assert(fc.asyncProperty(fc.array(cmdArb, { minLength: 5, maxLength: 30, size: 'max' }), runLobby), { numRuns: 200 });
        // Every rule above was actually exercised.
        for (const key of ['byReady', 'byOwner', 'holds', 'starts'] as const) expect(seen[key], `${key}: ${JSON.stringify(seen)}`).toBeGreaterThan(0);
    }, 240_000);
});
