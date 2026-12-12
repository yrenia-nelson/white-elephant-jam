import { env, evictDurableObject, runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { PROTOCOL } from '../shared/version';
import type { GameState } from '../worker/gameState';

// The invariants of spec/turns.qnt and spec/seats.qnt, checked on the real Durable Object: random
// play by three people (moves, stepping away, votes, the host's pick / back of the line / undo,
// the turn timer and its pause, sockets dropping and rejoining), with the clock moving on, the
// alarm firing, and the object evicted from memory and woken again. After every step:
//   - a vote is open exactly while an away player is up, for this turn, and nobody votes on their own move;
//   - the turn clock is for this turn, and only for a player who's here;
//   - the alarm is always booked, and no later than a running clock runs out;
//   - every live session is a seat in the game, matching the seat stored on its socket;
// and an eviction changes nothing the game remembers.

type Cmd =
    | { k: 'move' | 'close' | 'rejoin' | 'vote' | 'pick' | 'defer' | 'undo' | 'pause'; h: number }
    | { k: 'away'; h: number; t: number; on: boolean }
    | { k: 'timer'; on: boolean }
    | { k: 'tick'; ms: number }
    | { k: 'evict' };

const cmdArb: fc.Arbitrary<Cmd> = fc.oneof(
    { weight: 6, arbitrary: fc.record({ k: fc.constant('move' as const), h: fc.nat(2) }) },
    { weight: 2, arbitrary: fc.record({ k: fc.constant('close' as const), h: fc.nat(2) }) },
    { weight: 2, arbitrary: fc.record({ k: fc.constant('rejoin' as const), h: fc.nat(2) }) },
    { weight: 5, arbitrary: fc.record({ k: fc.constant('away' as const), h: fc.nat(2), t: fc.nat(2), on: fc.boolean() }) },
    { weight: 6, arbitrary: fc.record({ k: fc.constant('vote' as const), h: fc.nat(2) }) },
    { weight: 1, arbitrary: fc.record({ k: fc.constant('pick' as const), h: fc.nat(2) }) },
    { weight: 1, arbitrary: fc.record({ k: fc.constant('defer' as const), h: fc.nat(2) }) },
    { weight: 2, arbitrary: fc.record({ k: fc.constant('undo' as const), h: fc.nat(2) }) },
    { weight: 1, arbitrary: fc.record({ k: fc.constant('timer' as const), on: fc.boolean() }) },
    { weight: 1, arbitrary: fc.record({ k: fc.constant('pause' as const), h: fc.nat(2) }) },
    { weight: 4, arbitrary: fc.record({ k: fc.constant('tick' as const), ms: fc.oneof(fc.integer({ min: 500, max: 9_000 }), fc.integer({ min: 25_000, max: 200_000 })) }) },
    { weight: 2, arbitrary: fc.constant({ k: 'evict' as const }) },
);

/** More runs find more; 30 keep the suite quick. Flip STATS on to see what the runs reached. */
const RUNS = 30;
const STATS = false;

const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
const until = async (check: () => unknown, timeoutMs = 3000) => {
    for (const start = Date.now(); !check() && Date.now() - start < timeoutMs;) await wait(2);
};

type Client = { ws: WebSocket | null; msgs: any[]; id: string; token: string; name: string };

async function connect(stub: DurableObjectStub, c: Client, join: Record<string, unknown>) {
    const ws = (await stub.fetch('http://localhost/', { headers: { Upgrade: 'websocket' } })).webSocket!;
    ws.accept();
    c.ws = ws;
    c.msgs = [];
    ws.addEventListener('message', (e: any) => { c.msgs.push(JSON.parse(e.data as string)); });
    ws.send(JSON.stringify({ type: 'JOIN', protocol: PROTOCOL, ...join }));
    await until(() => c.msgs.some(m => m.type === 'JOINED' || m.type === 'ERROR'));
    const joined = c.msgs.find(m => m.type === 'JOINED');
    if (joined) { c.id = joined.playerId; c.token = joined.playerToken; }
}

/** Sends an action and waits until the object has handled it (an unknown action is answered with an error, in order). */
async function send(c: Client, action: Record<string, unknown>) {
    if (!c.ws) return;
    const before = c.msgs.length;
    c.ws.send(JSON.stringify(action));
    c.ws.send(JSON.stringify({ type: 'BARRIER' }));
    await until(() => c.msgs.slice(before).some(m => m.type === 'ERROR' && m.message === 'Unsupported action type'));
}

/** The test's clock, the object's too (and no rate limit: a fast test isn't a flood). */
async function rig(stub: DurableObjectStub, clock: { now: number }) {
    await runInDurableObject(stub, async (inst: GameState) => {
        const i = inst as any;
        i.now = () => clock.now;
        i.takeActionToken = () => true;
    });
}

/** What the game remembers, to compare across an eviction. */
const remembered = (i: any) => JSON.stringify({
    status: i.game.status, active: i.game.activePlayerId, turnStartedAt: i.game.turnStartedAt,
    away: [...i.game.players.values()].filter((p: any) => p.autoPlay).map((p: any) => p.id).sort(),
    vote: i.vote, timer: i.timer, turnTimerMs: i.turnTimerMs, undo: i.undo?.label ?? null,
    hostsAwaySince: i.hostsAwaySince, lobbyStartsAt: i.lobbyStartsAt,
    sessions: [...i.sessions.keys()].sort(), tokens: [...i.playerTokens.entries()].sort(),
});

async function checkInvariants(stub: DurableObjectStub, clock: { now: number }, log: string[]) {
    await runInDurableObject(stub, async (inst: GameState) => {
        const i = inst as any;
        const g = i.game;
        const inPlay = g.status === 'PLAYING' || g.status === 'FINAL_STEAL';
        const active = g.activePlayerId ? g.players.get(g.activePlayerId) : undefined;
        const where = `\n${log.join('\n')}`;
        // Votes (spec/turns.qnt voteIsForThisTurn, awayPlayerUpHasVote, noSelfVote).
        if (i.vote) {
            expect(inPlay && i.vote.forPlayerId === g.activePlayerId && !!active?.autoPlay && i.vote.turnStartedAt === (g.turnStartedAt ?? 0), `vote for this turn${where}`).toBe(true);
            expect(Object.keys(i.vote.ballots), `no self vote${where}`).not.toContain(i.vote.forPlayerId);
        }
        if (inPlay && active?.autoPlay) expect(i.vote, `away player up has a vote${where}`).not.toBeNull();
        // The clock (timerIsForThisTurn).
        if (i.timer) {
            expect(i.turnTimerMs > 0 && inPlay && !active?.autoPlay && i.timer.turnKey === `${g.activePlayerId}:${g.turnStartedAt ?? 0}`, `timer for this turn${where}`).toBe(true);
        }
        // The alarm (expiryBooked, runningTimerBooked).
        const alarm = await i.ctx.storage.getAlarm();
        expect(alarm, `alarm booked${where}`).not.toBeNull();
        if (i.timer && i.timer.pausedRemaining === null && i.sessions.size > 0) {
            expect(alarm, `alarm by the clock's deadline${where}`).toBeLessThanOrEqual(Math.max(i.timer.deadline, clock.now + 1000));
        }
        // Seats (spec/seats.qnt noGhostSessions, attachmentsMatchSessions).
        for (const [id, s] of i.sessions) {
            expect(g.players.has(id), `session for a seat in the game${where}`).toBe(true);
            expect((s.ws.deserializeAttachment() as any)?.playerId, `socket remembers its seat${where}`).toBe(id);
        }
    });
}

describe('turns on the real Durable Object (the turns and seats specs\' invariants)', () => {
    it('hold through random play, ticks, alarms and evictions', async () => {
        let run = 0;
        const seen: Record<string, number> = {};
        await fc.assert(fc.asyncProperty(fc.array(cmdArb, { minLength: 10, maxLength: 50 }), async (cmds) => {
            const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName(`turns-prop-${run++}`));
            const clock = { now: Date.now() };
            await rig(stub, clock);
            const people: Client[] = ['Ann', 'Bob', 'Cat'].map(name => ({ ws: null, msgs: [], id: '', token: '', name }));
            for (const c of people) {
                await connect(stub, c, { name: c.name });
                await send(c, { type: 'ADD_GIFT', description: `${c.name}'s gift` });
            }
            await send(people[0], { type: 'FORCE_START' });
            const log: string[] = [];
            for (const cmd of cmds) {
                const c = 'h' in cmd ? people[cmd.h] : people[0];
                const host = people[0];
                // What the page would see: the game as it stands.
                const view = await runInDurableObject(stub, async (inst: GameState) => {
                    const i = inst as any;
                    const g = i.game;
                    return {
                        active: g.activePlayerId as string | null, turnStartedAt: g.turnStartedAt, status: g.status as string,
                        wrapped: g.gifts.filter((x: any) => !x.isUnwrapped && !x.ownerId).map((x: any) => x.id) as string[],
                        stealable: g.activePlayerId ? g.gifts.filter((x: any) => g.isStealable(g.activePlayerId, x)).map((x: any) => x.id) as string[] : [],
                        voteId: i.vote ? i.voteId(i.vote) as string : null, options: g.moveOptions().map((o: any) => o.id) as string[],
                        turnKey: i.timer?.turnKey ?? null, paused: i.timer ? i.timer.pausedRemaining !== null : false,
                        undo: i.undo?.label ?? null,
                    };
                });
                switch (cmd.k) {
                    case 'move':
                        if (view.status === 'FINAL_STEAL') await send(c, { type: 'PASS' });
                        // Sometimes a steal when there's a choice, so robbed players come up again.
                        else if (view.stealable.length && (cmd.h === 0 || !view.wrapped.length)) await send(c, { type: 'STEAL', giftId: view.stealable[0] });
                        else if (view.wrapped.length) await send(c, { type: 'UNWRAP', giftId: view.wrapped[0] });
                        break;
                    case 'close':
                        if (c.ws) { c.ws.close(); c.ws = null; await wait(5); }
                        break;
                    case 'rejoin':
                        if (!c.ws) await connect(stub, c, { playerToken: c.token, name: c.name });
                        break;
                    case 'away': await send(c, { type: 'SET_AUTO_PLAY', targetPlayerId: people[cmd.t].id, enabled: cmd.on }); break;
                    case 'vote': if (view.voteId) await send(c, { type: 'VOTE', voteId: view.voteId, optionId: view.options[cmd.h % Math.max(1, view.options.length)] }); break;
                    case 'pick': await send(host, { type: 'PICK_NOW', targetPlayerId: view.active, turnStartedAt: view.turnStartedAt }); break;
                    case 'defer': await send(host, { type: 'DEFER_TURN', targetPlayerId: view.active }); break;
                    case 'undo': if (view.undo) await send(host, { type: 'UNDO', expectLabel: view.undo }); break;
                    case 'timer': await send(host, { type: 'SET_TURN_TIMER', limitMs: cmd.on ? 60_000 : 0 }); break;
                    case 'pause': if (view.turnKey) await send(host, { type: 'TIMER_PAUSE', turnKey: view.turnKey, paused: !view.paused }); break;
                    case 'tick':
                        clock.now += cmd.ms;
                        await runDurableObjectAlarm(stub);
                        break;
                    case 'evict': {
                        const before = await runInDurableObject(stub, async (inst: GameState) => remembered(inst));
                        await evictDurableObject(stub);
                        await rig(stub, clock);
                        const after = await runInDurableObject(stub, async (inst: GameState) => remembered(inst));
                        expect(after, `eviction changed the game\n${log.join('\n')}`).toBe(before);
                        break;
                    }
                }
                log.push(JSON.stringify(cmd));
                await checkInvariants(stub, clock, log);
            }
            if (STATS) await runInDurableObject(stub, async (inst: GameState) => {
                for (const e of (inst as any).game.events) seen[e.type] = (seen[e.type] ?? 0) + 1;
                seen[`end:${(inst as any).game.status}`] = (seen[`end:${(inst as any).game.status}`] ?? 0) + 1;
            });
            for (const c of people) c.ws?.close();
        }), { numRuns: RUNS, endOnFailure: true });
        if (STATS) console.log('TURNS_STATS', JSON.stringify(seen));
    }, 600_000);
});
