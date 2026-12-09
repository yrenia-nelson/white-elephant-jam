import { env, runInDurableObject } from 'cloudflare:test';
import { describe, it, expect } from 'vitest';
import { BOOMERANG_MOMENT_MS, REVERSE_PASS_TIMER_SHARE } from '../shared/protocol';
import { PROTOCOL } from '../shared/version';
import { GameLogic } from '../worker/gameLogic';
import type { GameState } from '../worker/gameState';

// Cases the boomerang spec (spec/boomerang.qnt) audit turned up, checked on the real code.
describe('boomerang mode, as the spec says it should behave', () => {
    const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
    const until = async (check: () => unknown, timeoutMs = 3000) => {
        for (const start = Date.now(); !check() && Date.now() - start < timeoutMs;) await wait(10);
    };
    const latest = (m: any[]) => [...m].reverse().find(x => x.type === 'STATE_UPDATE')?.state;
    const open = async (stub: DurableObjectStub, name: string) => {
        const ws = (await stub.fetch('http://localhost/', { headers: { Upgrade: 'websocket' } })).webSocket!;
        ws.accept();
        const msgs: any[] = [];
        ws.addEventListener('message', (e: any) => { msgs.push(JSON.parse(e.data as string)); });
        ws.send(JSON.stringify({ type: 'JOIN', protocol: PROTOCOL, name }));
        await until(() => msgs.some(m => m.type === 'JOINED'));
        return { ws, msgs, id: msgs.find(m => m.type === 'JOINED').playerId as string };
    };

    // The way back's first player is usually whoever opened the last gift (last in line). Their move on
    // the way back is a new turn: a fresh turn start, and a fresh (shorter) clock that waits out the
    // "Boomerang!" moment. GameLogic.setActive leaves turnStartedAt alone when the active player doesn't
    // change, so the forward turn's start (and its clock) carries over.
    it('the last opener, first on the way back, gets a new turn (turnStartedAt moves on)', async () => {
        const g = new GameLogic();
        g.addPlayer('p1', 'P1'); g.addGift('Gift 1', 'p1');
        g.addPlayer('p2', 'P2'); g.addGift('Gift 2', 'p2');
        g.setBoomerang(true, 'p1');
        g.startGame(['p1', 'p2'], 'p1');
        // Each opens their own: had they opened each other's, any swap would hand both back, so no way back.
        g.unwrapGift('p1', g.gifts.find(x => x.submittedById === 'p1')!.id);
        const p2Start = g.turnStartedAt;
        await wait(5);
        expect(Date.now()).toBeGreaterThan(p2Start!); // (the clock does move on here)
        g.unwrapGift('p2', g.gifts.find(x => !x.ownerId)!.id);
        expect(g.status).toBe('FINAL_STEAL');
        expect(g.activePlayerId).toBe('p2');
        expect(g.turnStartedAt).toBeGreaterThan(p2Start!);
    });

    // The same root cause without boomerang mode: robbed, then opening the last gift, then the final turn.
    it('standard mode: a first player who opens the last gift gets a new turn for the final swap', async () => {
        const g = new GameLogic();
        g.addPlayer('p1', 'P1'); g.addGift('Gift 1', 'p1');
        g.addPlayer('p2', 'P2'); g.addGift('Gift 2', 'p2');
        g.startGame(['p1', 'p2'], 'p1');
        const first = g.gifts.find(x => !x.ownerId)!.id;
        g.unwrapGift('p1', first);
        g.stealGift('p2', first);
        expect(g.activePlayerId).toBe('p1');
        const p1Start = g.turnStartedAt;
        await wait(5);
        expect(Date.now()).toBeGreaterThan(p1Start!);
        g.unwrapGift('p1', g.gifts.find(x => !x.ownerId)!.id);
        expect(g.status).toBe('FINAL_STEAL');
        expect(g.activePlayerId).toBe('p1');
        expect(g.turnStartedAt).toBeGreaterThan(p1Start!);
    });

    // Without a word from his page about ripping it open (an old page, a lost message), nothing moves the
    // clock on. When the opener rips (GameState.relayRip), holdTurnClock pushes it out, which hides it.
    for (const rips of [false, true]) it(`a slow last opener still gets the way back's full turn clock (${rips ? 'ripping it open' : 'no rip'})`, async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName(`boomerang-spec-clock-${rips}`));
        const host = await open(stub, 'Host');
        const bob = await open(stub, 'Bob');
        for (const p of [host, bob]) { p.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: `from ${p.id}` })); p.ws.send(JSON.stringify({ type: 'SET_READY' })); }
        await until(() => latest(host.msgs)?.gifts.length === 2);
        host.ws.send(JSON.stringify({ type: 'SET_TURN_TIMER', limitMs: 60_000 }));
        host.ws.send(JSON.stringify({ type: 'SET_BOOMERANG', on: true }));
        await until(() => latest(host.msgs)?.boomerang === true);
        host.ws.send(JSON.stringify({ type: 'START_GAME', turnOrder: [host.id, bob.id] }));
        await until(() => latest(bob.msgs)?.status === 'PLAYING');
        let clock = Date.now();
        await runInDurableObject(stub, async (inst: GameState) => { (inst as any).now = () => clock; });

        // The host opens his own (opening Bob's would leave no swap on the way back: it would hand both back).
        host.ws.send(JSON.stringify({ type: 'UNWRAP', giftId: latest(host.msgs).gifts.find((g: any) => g.submittedById === host.id).id }));
        await until(() => latest(bob.msgs)?.activePlayerId === bob.id);
        // Bob takes his time over the last gift (55 s of his 60), then opens it.
        clock += 55_000;
        const last = latest(bob.msgs).gifts.find((g: any) => !g.isUnwrapped).id;
        bob.ws.send(JSON.stringify({ type: 'UNWRAP', giftId: last }));
        await until(() => latest(bob.msgs)?.status === 'FINAL_STEAL');
        if (rips) {
            bob.ws.send(JSON.stringify({ type: 'PRESENCE', kind: 'rip', pointer: 'mouse', giftId: last, rip: { s: 'open', pr: 1 } }));
            await until(() => host.msgs.some(m => m.type === 'PRESENCE' && m.kind === 'rip'));
        }
        const s = latest(bob.msgs);
        expect(s.reversePass.order).toEqual([bob.id, host.id]);
        expect(s.activePlayerId).toBe(bob.id);
        // His move on the way back: the Boomerang! moment, then half the host's limit, from now.
        const deadline = await runInDurableObject(stub, async (inst: GameState) => (inst as any).timer?.deadline as number);
        expect(deadline).toBeGreaterThanOrEqual(clock + BOOMERANG_MOMENT_MS + 60_000 * REVERSE_PASS_TIMER_SHARE);
    });
});
