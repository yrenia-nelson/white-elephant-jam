import { env, evictDurableObject, runInDurableObject } from 'cloudflare:test';
import { appeal } from '../worker/demoBot';
import { hashString, seededRandom } from '../shared/stealFlair';
import { isPitch, PING_BURST, PING_PER_SECOND } from '../shared/protocol';
import type { GameState } from '../worker/gameState';
import { REVEAL_AFTER_RIP_MS, REVEAL_AFTER_LID_MS, RIP_KEEP_MS, STEAL_AFTER_YANK_MS, STEAL_MOMENT_MS, TUG_EXTRA_MAX_MS, TUG_KEEP_MS, UNWRAP_REVEAL_MS } from '../shared/protocol';
import { PROTOCOL } from '../shared/version';
import { describe, it, expect } from 'vitest';

describe('live presence (cursors, taps, gifts in hand)', () => {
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
        ws.addEventListener('message', (e: any) => { msgs.push(JSON.parse(e.data as string)); });
        ws.send(JSON.stringify({ type: 'JOIN', protocol: PROTOCOL, name, playerToken }));
        await until(() => msgs.some(m => m.type === 'JOINED'));
        const joined = msgs.find(m => m.type === 'JOINED');
        return { ws, msgs, id: joined?.playerId as string, token: joined?.playerToken as string };
    };
    const presence = (msgs: any[]) => msgs.filter(m => m.type === 'PRESENCE');

    it('is passed on to the other players only, during play, and only when it makes sense', async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('presence-relay'));
        const host = await open(stub, 'Host');
        const bob = await open(stub, 'Bob');
        const send = (m: object) => host.ws.send(JSON.stringify({ type: 'PRESENCE', ...m }));

        // Not in the lobby. The gift add is after the presence on this socket, so it has been handled.
        send({ kind: 'move', pointer: 'mouse', p: [1, 0, 1] });
        for (const p of [host, bob]) { p.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: `from ${p.id}` })); p.ws.send(JSON.stringify({ type: 'SET_READY' })); }
        await until(() => latest(host.msgs)?.gifts.length === 2);
        expect(presence(bob.msgs)).toHaveLength(0);

        host.ws.send(JSON.stringify({ type: 'START_GAME', turnOrder: [host.id, bob.id] }));
        await until(() => latest(bob.msgs)?.status === 'PLAYING');
        const giftId = latest(bob.msgs).gifts[0].id;

        send({ kind: 'move', pointer: 'mouse', p: [1.23456, 0, -2] });
        send({ kind: 'grab', pointer: 'touch', giftId, p: [0, 1.5, 0] });
        send({ kind: 'hold', pointer: 'touch', giftId, p: [999, 1.5, 0] }); // clamped
        send({ kind: 'drop', pointer: 'touch', giftId, p: [0, 1, 0] });
        // Dropped: bad kinds, bad numbers, gifts that can't be picked up.
        send({ kind: 'teleport', p: [0, 0, 0] });
        send({ kind: 'move', pointer: 'mouse', p: [0, 'x', 0] });
        send({ kind: 'grab', pointer: 'mouse', giftId: 'nope', p: [0, 0, 0] });
        await until(() => presence(bob.msgs).length >= 4);
        const got = presence(bob.msgs);
        expect(got.map(m => m.kind)).toEqual(['move', 'grab', 'hold', 'drop']);
        expect(got[0]).toEqual({ type: 'PRESENCE', playerId: host.id, kind: 'move', pointer: 'mouse', p: [1.235, 0, -2] });
        expect(got[1]).toMatchObject({ giftId, p: [0, 1.5, 0], pointer: 'touch' });
        expect(got[2].p[0]).toBe(40);
        expect(presence(host.msgs)).toHaveLength(0); // never echoed back
        // Presence doesn't spend the action budget: a real move right after still goes through.
        host.ws.send(JSON.stringify({ type: 'UNWRAP', giftId }));
        await until(() => latest(bob.msgs)?.gifts.some((g: any) => g.isUnwrapped));
        expect(latest(bob.msgs).gifts.some((g: any) => g.isUnwrapped)).toBe(true);
    });

    it('a reaction (😭 😡 …) goes to everyone else at the table, watchers too, on its own small budget', async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('presence-reaction'));
        const host = await open(stub, 'Host');
        const bob = await open(stub, 'Bob');
        for (const p of [host, bob]) { p.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: `from ${p.id}` })); p.ws.send(JSON.stringify({ type: 'SET_READY' })); }
        await until(() => latest(host.msgs)?.gifts.length === 2);
        const send = (m: object) => bob.ws.send(JSON.stringify({ type: 'PRESENCE', pointer: 'mouse', ...m }));
        // Not in the lobby.
        send({ kind: 'emote', emote: 'cry' });
        host.ws.send(JSON.stringify({ type: 'START_GAME', turnOrder: [host.id, bob.id] }));
        await until(() => latest(bob.msgs)?.status === 'PLAYING');
        const watcher = await (async () => {
            const resp = await stub.fetch('http://localhost/', { headers: { Upgrade: 'websocket' } });
            const ws = resp.webSocket!;
            ws.accept();
            const msgs: any[] = [];
            ws.addEventListener('message', (e: any) => { msgs.push(JSON.parse(e.data as string)); });
            ws.send(JSON.stringify({ type: 'WATCH', protocol: PROTOCOL }));
            await until(() => msgs.some(m => m.type === 'WATCHING'));
            return { ws, msgs };
        })();

        send({ kind: 'emote', emote: 'mad', pointer: 'touch', p: [1, 2, 3], extra: 'x' });
        send({ kind: 'emote', emote: 'dance' }); // not one of ours: dropped
        send({ kind: 'emote' }); // none: dropped
        await until(() => presence(host.msgs).length >= 1 && presence(watcher.msgs).length >= 1);
        await wait(100);
        // Only what it needs: who, and which reaction.
        const mad = { type: 'PRESENCE', playerId: bob.id, kind: 'emote', pointer: 'touch', emote: 'mad' };
        expect(presence(host.msgs)).toEqual([mad]);
        expect(presence(watcher.msgs)).toEqual([mad]);
        expect(presence(bob.msgs)).toHaveLength(0); // never echoed back
        // A watcher can't send one.
        watcher.ws.send(JSON.stringify({ type: 'PRESENCE', kind: 'emote', pointer: 'mouse', emote: 'clap' }));
        // A flood: a burst of 3 (one spent above), then one every two seconds.
        for (let i = 0; i < 10; i++) send({ kind: 'emote', emote: 'laugh' });
        await wait(300);
        expect(presence(host.msgs).filter(m => m.emote === 'laugh')).toHaveLength(2);
        expect(presence(host.msgs).some(m => m.emote === 'clap')).toBe(false);
        for (const p of [host, bob]) p.ws.close();
        watcher.ws.close();
    });

    it('relays just a validated pitch to everyone, and remembers the turn limit and sale across hibernation', async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('presence-ping'));
        const host = await open(stub, 'Host');
        const bob = await open(stub, 'Bob');
        for (const p of [host, bob]) {
            p.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: 'A gift' }));
            p.ws.send(JSON.stringify({ type: 'SET_READY' }));
        }
        await until(() => latest(host.msgs)?.gifts.length === 2);
        host.ws.send(JSON.stringify({ type: 'START_GAME', turnOrder: [host.id, bob.id] }));
        await until(() => latest(host.msgs)?.status === 'PLAYING');
        const giftId = latest(host.msgs).gifts[0].id;
        const watcher = (await stub.fetch('http://localhost/', { headers: { Upgrade: 'websocket' } })).webSocket!;
        watcher.accept();
        const seen: any[] = [];
        watcher.addEventListener('message', e => seen.push(JSON.parse(String(e.data))));
        watcher.send(JSON.stringify({ type: 'WATCH', protocol: PROTOCOL }));
        await until(() => seen.some(m => m.type === 'WATCHING'));
        const ping = { type: 'PRESENCE', kind: 'ping', giftId, pitch: 'trust', pointer: 'touch' };
        host.ws.send(JSON.stringify(ping)); // still wrapped
        host.ws.send(JSON.stringify({ type: 'UNWRAP', giftId }));
        await until(() => latest(bob.msgs)?.activePlayerId === bob.id);
        watcher.send(JSON.stringify({ ...ping, playerId: host.id }));
        bob.ws.send(JSON.stringify({ ...ping, playerId: host.id }));
        for (const pitch of [undefined, 'anything', 1, ['trust']]) host.ws.send(JSON.stringify({ ...ping, pitch }));
        host.ws.send(JSON.stringify({ ...ping, playerId: bob.id, text: 'free text', p: [2, 3, 4] }));
        await until(() => presence(seen).length);
        for (const msgs of [host.msgs, bob.msgs, seen]) expect(presence(msgs)).toEqual([{ ...ping, playerId: host.id }]);
        await evictDurableObject(stub);
        expect(await runInDurableObject(stub, async (inst: GameState) => inst.stateFor(host.id).pingedGiftId)).toBe(giftId);
        host.ws.send(JSON.stringify(ping));
        host.ws.send(JSON.stringify({ type: 'PRESENCE', kind: 'emote', emote: 'love' }));
        await until(() => presence(seen).some(m => m.kind === 'emote'));
        expect(presence(seen).map(m => m.kind)).toEqual(['ping', 'emote']);
        bob.ws.send(JSON.stringify({ type: 'STEAL', giftId }));
        await until(() => latest(host.msgs)?.activePlayerId === host.id);
        expect(await runInDurableObject(stub, async (inst: GameState) => inst.game.tally.sold)).toEqual({ [host.id]: 1 });
        for (const ws of [host.ws, bob.ws, watcher]) ws.close();
    });

    it('gives pings their own small budget, refilled with time', async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('presence-ping-rate'));
        const host = await open(stub, 'Host');
        const bob = await open(stub, 'Bob');
        await runInDurableObject(stub, async (inst: GameState) => {
            const g = inst.game;
            for (const id of [host.id, bob.id]) g.addGift('A gift', id);
            g.startGame([host.id, bob.id]);
            g.unwrapGift(host.id, g.gifts[0].id);
            const ws = inst.sessions.get(host.id)!.ws;
            let now = Date.now();
            (inst as any).now = () => now;
            const ping = (giftId: string) => inst.relayPresence(ws, JSON.stringify({ type: 'PRESENCE', kind: 'ping', pitch: 'take', giftId }));
            for (let i = 0; i < PING_BURST; i++) ping('not a gift');
            ping(g.gifts[0].id);
            expect(g.pinged.size).toBe(0);
            now += 1000 / PING_PER_SECOND;
            ping(g.gifts[0].id);
            expect(g.pinged.size).toBe(1);
        });
        host.ws.close();
        bob.ws.close();
    });

    it('a demo alarm offers one low-rated gift after the reveal, never repeats or moves for the human', async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('presence-ping-demo'));
        const host = await open(stub, 'Host');
        await runInDurableObject(stub, async (inst: GameState) => {
            const g = inst.game;
            inst.demoMode = true;
            g.addPlayer('bot', 'Bean', true);
            g.addGift('Wool socks', 'bot');
            g.addGift('Toaster', host.id);
            g.startGame(['bot', host.id]);
            const gift = g.gifts[0];
            // Pick a low-rated id and a turn seed that draws an offer.
            for (let i = 0; i < 100; i++) {
                gift.id = 'socks-' + i;
                if (appeal('bot', gift) < 0.35) break;
            }
            g.unwrapGift('bot', gift.id);
            const start = Date.now();
            for (let i = 0; i < 100; i++) {
                g.turnStartedAt = start + i;
                if (seededRandom(hashString(`${host.id}:${g.turnStartedAt}`))() < 0.25) break;
            }
            let now = start;
            (inst as any).now = () => now;
            const before = structuredClone(g.toState());
            await inst.alarm();
            expect(g.pinged.size).toBe(0);
            now += UNWRAP_REVEAL_MS + 2000;
            await inst.alarm();
            await inst.alarm();
            expect(g.toState()).toEqual(before);
            expect(g.pinged.get(gift.id)).toBe('bot');
        });
        await until(() => presence(host.msgs).length);
        expect(presence(host.msgs)).toEqual([expect.objectContaining({ playerId: 'bot', kind: 'ping' })]);
        expect(isPitch(presence(host.msgs)[0].pitch)).toBe(true);
        host.ws.close();
    });

    it('at a big table plain hovering is gathered and goes out together (but for whoever is up), and pointing on purpose goes at once (on its own, tighter budget)', async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('presence-point'));
        const people = [];
        for (let i = 0; i < 17; i++) people.push(await open(stub, `P${i}`));
        for (const p of people) { p.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: `from ${p.id}` })); p.ws.send(JSON.stringify({ type: 'SET_READY' })); }
        const [host, bob, cat] = people;
        await until(() => latest(host.msgs)?.gifts.length === 17);
        host.ws.send(JSON.stringify({ type: 'START_GAME', turnOrder: people.map(p => p.id) }));
        await until(() => latest(cat.msgs)?.status === 'PLAYING');
        const send = (m: object) => bob.ws.send(JSON.stringify({ type: 'PRESENCE', ...m }));
        // Bob is waiting his turn: at 17 his point goes out at once.
        send({ kind: 'point', pointer: 'touch', p: [2, 0, -1] });
        send({ kind: 'point', pointer: 'touch' }); // no place: dropped
        await until(() => presence(cat.msgs).length >= 1);
        await wait(100);
        expect(presence(cat.msgs)).toEqual([{ type: 'PRESENCE', playerId: bob.id, kind: 'point', pointer: 'touch', p: [2, 0, -1] }]);
        // His hovering comes a moment later, gathered with everyone's: only his latest spot, and to him too
        // (his own screen skips it).
        send({ kind: 'move', pointer: 'mouse', p: [1.5, 0, 1] });
        send({ kind: 'move', pointer: 'touch', p: [2, 0, 1] });
        cat.ws.send(JSON.stringify({ type: 'PRESENCE', kind: 'move', pointer: 'mouse', p: [-1, 0, 0] }));
        const batches = (msgs: any[]) => msgs.filter(m => m.type === 'PRESENCE_BATCH');
        await until(() => batches(cat.msgs).length >= 1 && batches(bob.msgs).length >= 1);
        const moves = batches(cat.msgs).flatMap(b => b.moves);
        expect(moves.filter(m => m.playerId === bob.id).at(-1)).toEqual({ playerId: bob.id, p: [2, 0, 1], pointer: 'touch' });
        expect(moves.filter(m => m.playerId === bob.id).length).toBeLessThan(3);
        expect(batches(bob.msgs).flatMap(b => b.moves).some(m => m.playerId === cat.id)).toBe(true);
        // Whoever's up goes straight through, on its own (their figure walks after it).
        host.ws.send(JSON.stringify({ type: 'PRESENCE', kind: 'move', pointer: 'mouse', p: [0.5, 0, 0.5] }));
        await until(() => presence(cat.msgs).some(m => m.playerId === host.id));
        expect(presence(cat.msgs).find(m => m.playerId === host.id)).toEqual(expect.objectContaining({ kind: 'move', p: [0.5, 0, 0.5] }));
        expect(batches(cat.msgs).flatMap(b => b.moves).some(m => m.playerId === host.id)).toBe(false);
        // A flood of points: a burst of 16 (two spent above, the dropped one too), then 4 a second.
        for (let i = 0; i < 40; i++) send({ kind: 'point', pointer: 'mouse', p: [i / 20, 0, 0] });
        const bobs = () => presence(cat.msgs).filter(m => m.playerId === bob.id).length;
        await until(() => bobs() >= 15);
        await wait(150);
        const n = bobs();
        expect(n).toBeGreaterThanOrEqual(15);
        expect(n).toBeLessThan(20);
        for (const p of people) p.ws.close();
    });

    it('a flood is capped', async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('presence-flood'));
        const host = await open(stub, 'Host');
        const bob = await open(stub, 'Bob');
        for (const p of [host, bob]) { p.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: `from ${p.id}` })); p.ws.send(JSON.stringify({ type: 'SET_READY' })); }
        await until(() => latest(host.msgs)?.gifts.length === 2);
        host.ws.send(JSON.stringify({ type: 'START_GAME', turnOrder: [host.id, bob.id] }));
        await until(() => latest(bob.msgs)?.status === 'PLAYING');
        for (let i = 0; i < 80; i++) host.ws.send(JSON.stringify({ type: 'PRESENCE', kind: 'move', pointer: 'mouse', p: [i / 40, 0, 0] }));
        await until(() => { const n = presence(bob.msgs).length; return n > 40 && n < 65; });
        const n = presence(bob.msgs).length;
        // A burst of 45, then 30 a second (a pointer and the gifts it moves, ~12 a second each).
        expect(n).toBeGreaterThan(40);
        expect(n).toBeLessThan(65);
    });

    it('where moved gifts are is shared, and where they come to rest is remembered for later arrivals', async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('presence-poses'));
        const host = await open(stub, 'Host');
        const bob = await open(stub, 'Bob');
        for (const p of [host, bob]) { p.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: `from ${p.id}` })); p.ws.send(JSON.stringify({ type: 'SET_READY' })); }
        await until(() => latest(host.msgs)?.gifts.length === 2);
        host.ws.send(JSON.stringify({ type: 'START_GAME', turnOrder: [host.id, bob.id] }));
        await until(() => latest(bob.msgs)?.status === 'PLAYING');
        const [g1, g2] = latest(bob.msgs).gifts.map((g: any) => g.id);
        const send = (m: object) => host.ws.send(JSON.stringify({ type: 'PRESENCE', ...m }));
        const q = [0, 0.3827, 0, 0.9239];

        // While carrying: the hand and the gifts' places go to the others, cleaned up.
        send({ kind: 'hold', pointer: 'mouse', giftId: g1, p: [0, 1.5, 0], poses: [
            { id: g1, p: [0.123456, 1.2, 0], q },
            { id: g2, p: [1, 0.4, 0], q: [0, 0, 0, 2] }, // clamped
            { id: 'nope', p: [0, 0, 0], q }, // not a gift on the pile: dropped
            { id: g2, p: [0, 'x', 0], q }, // bad numbers: dropped
        ] });
        // After letting go: places only (no hand), and the final one marked as the resting place.
        send({ kind: 'poses', pointer: 'mouse', poses: [{ id: g1, p: [0.5, 0.4, 0.5], q, rest: true }] });
        send({ kind: 'poses', pointer: 'mouse', poses: [{ id: 'nope', p: [0, 0, 0], q }] }); // nothing valid: not sent
        await until(() => presence(bob.msgs).length >= 2);
        const got = presence(bob.msgs);
        expect(got).toHaveLength(2);
        expect(got[0].poses).toEqual([{ id: g1, p: [0.123, 1.2, 0], q }, { id: g2, p: [1, 0.4, 0], q: [0, 0, 0, 1] }]);
        expect(got[1]).toEqual({ type: 'PRESENCE', playerId: host.id, kind: 'poses', pointer: 'mouse', poses: [{ id: g1, p: [0.5, 0.4, 0.5], q, rest: true }] });

        // Someone coming back (a reload, a new deploy) gets the resting places, so their pile matches.
        bob.ws.close();
        const back = await open(stub, '', bob.token);
        expect(back.id).toBe(bob.id);
        await until(() => back.msgs.some(m => m.type === 'POSES'));
        expect(back.msgs.find(m => m.type === 'POSES').poses).toEqual([{ id: g1, p: [0.5, 0.4, 0.5], q }]);
    });

    it("the opener ripping their gift open is passed on (only theirs, about that gift), and the unwrap's moment waits for them", async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('presence-rip'));
        const host = await open(stub, 'Host');
        const bob = await open(stub, 'Bob');
        for (const p of [host, bob]) { p.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: `from ${p.id}` })); p.ws.send(JSON.stringify({ type: 'SET_READY' })); }
        await until(() => latest(host.msgs)?.gifts.length === 2);
        host.ws.send(JSON.stringify({ type: 'START_GAME', turnOrder: [host.id, bob.id] }));
        await until(() => latest(bob.msgs)?.status === 'PLAYING');
        const [giftId, other] = latest(bob.msgs).gifts.map((g: any) => g.id);
        const rip = (who: typeof host, m: object) => who.ws.send(JSON.stringify({ type: 'PRESENCE', kind: 'rip', pointer: 'touch', ...m }));
        // Nothing opened yet: nothing to rip.
        rip(host, { giftId, rip: { s: 'hold', pr: 0 } });
        host.ws.send(JSON.stringify({ type: 'UNWRAP', giftId }));
        await until(() => latest(bob.msgs)?.gifts.some((g: any) => g.isUnwrapped));
        const revealEnd = () => runInDurableObject(stub, async (instance: GameState) => (instance as any).revealEndsAt() as number);
        const usual = await revealEnd();

        rip(host, { giftId, rip: { s: 'hold', pr: 0 } });
        rip(host, { giftId, rip: { s: 'tear', pr: 0.456, at: [0.1, 0.76, 99], to: [0.5, 1, 0.2] } });
        rip(host, { giftId, rip: { s: 'tear', pr: 2 } }); // clamped
        // Dropped: not the opener, another gift, a made-up state.
        rip(bob, { giftId, rip: { s: 'hold', pr: 0 } });
        rip(host, { giftId: other, rip: { s: 'hold', pr: 0 } });
        rip(host, { giftId, rip: { s: 'yank', pr: 0 } });
        await until(() => presence(bob.msgs).length >= 3);
        await wait(100);
        expect(presence(bob.msgs)).toEqual([
            { type: 'PRESENCE', playerId: host.id, kind: 'rip', pointer: 'touch', giftId, rip: { s: 'hold', pr: 0 } },
            { type: 'PRESENCE', playerId: host.id, kind: 'rip', pointer: 'touch', giftId, rip: { s: 'tear', pr: 0.46, at: [0.1, 0.76, 5], to: [0.5, 1, 0.2] } },
            { type: 'PRESENCE', playerId: host.id, kind: 'rip', pointer: 'touch', giftId, rip: { s: 'tear', pr: 1 } },
        ]);
        expect(presence(host.msgs)).toHaveLength(0);
        // While they're at it, the moment (which bots and auto-play wait out) runs on past the usual.
        const ripping = await revealEnd();
        expect(ripping).toBeGreaterThan(usual + 1000);
        expect(ripping).toBeGreaterThanOrEqual(Date.now() + RIP_KEEP_MS + REVEAL_AFTER_RIP_MS - 500);
        // Done: the lid and the rest from now, no longer.
        rip(host, { giftId, rip: { s: 'done', pr: 1 } });
        await until(() => presence(bob.msgs).length >= 4);
        const done = await revealEnd();
        expect(done).toBeLessThan(ripping);
        expect(done).toBeGreaterThanOrEqual(Math.max(usual, Date.now() + REVEAL_AFTER_RIP_MS - 500));
        // And a late word about the paper changes nothing.
        rip(host, { giftId, rip: { s: 'tear', pr: 1 } });
        await until(() => presence(bob.msgs).length >= 5);
        expect(await revealEnd()).toBe(done);
        // At the lid: it waits for them again; and once it's off, just what's inside, from now.
        rip(host, { giftId, rip: { s: 'lid', pr: 1, to: [0, 0.2, 0] } });
        await until(() => presence(bob.msgs).length >= 6);
        expect(presence(bob.msgs)[5].rip).toEqual({ s: 'lid', pr: 1, to: [0, 0.2, 0] });
        const atLid = await revealEnd();
        expect(atLid).toBeGreaterThanOrEqual(Date.now() + RIP_KEEP_MS + REVEAL_AFTER_RIP_MS - 500);
        rip(host, { giftId, rip: { s: 'open', pr: 1 } });
        await until(() => presence(bob.msgs).length >= 7);
        const opened = await revealEnd();
        expect(opened).toBeLessThan(atLid);
        expect(opened).toBeGreaterThanOrEqual(Math.max(usual, Date.now() + REVEAL_AFTER_LID_MS - 500));
        rip(host, { giftId, rip: { s: 'lid', pr: 1 } });
        await until(() => presence(bob.msgs).length >= 8);
        expect(await revealEnd()).toBe(opened);
        expect(UNWRAP_REVEAL_MS).toBeGreaterThan(REVEAL_AFTER_RIP_MS);
    });

    it("a steal's snatch by hand is passed on (only the thief's, about that gift), and the steal's moment waits for it", async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('presence-tug'));
        const host = await open(stub, 'Host');
        const bob = await open(stub, 'Bob');
        const cat = await open(stub, 'Cat');
        for (const p of [host, bob, cat]) { p.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: `from ${p.id}` })); p.ws.send(JSON.stringify({ type: 'SET_READY' })); }
        await until(() => latest(host.msgs)?.gifts.length === 3);
        host.ws.send(JSON.stringify({ type: 'SET_TURN_TIMER', limitMs: 60_000 }));
        host.ws.send(JSON.stringify({ type: 'START_GAME', turnOrder: [host.id, bob.id, cat.id] }));
        await until(() => latest(bob.msgs)?.status === 'PLAYING');
        const [giftId, other] = latest(bob.msgs).gifts.map((g: any) => g.id);
        const tug = (who: typeof host, m: object) => who.ws.send(JSON.stringify({ type: 'PRESENCE', kind: 'tug', pointer: 'mouse', ...m }));
        host.ws.send(JSON.stringify({ type: 'UNWRAP', giftId }));
        await until(() => latest(bob.msgs)?.gifts.some((g: any) => g.isUnwrapped));
        // Not a steal yet: nothing to snatch.
        tug(host, { giftId, tug: { s: 'tug', x: 0 } });
        bob.ws.send(JSON.stringify({ type: 'STEAL', giftId }));
        await until(() => latest(cat.msgs)?.gifts.find((g: any) => g.id === giftId)?.ownerId === bob.id);
        const revealEnd = () => runInDurableObject(stub, async (instance: GameState) => (instance as any).revealEndsAt() as number);
        const usual = await revealEnd();
        expect(usual).toBeLessThanOrEqual(Date.now() + STEAL_MOMENT_MS + 100);

        tug(bob, { giftId, tug: { s: 'tug', n: 3, x: 0.456 } });
        tug(bob, { giftId, tug: { s: 'tug', x: 7, at: [0.123, -9] } }); // clamped, and where their hand is
        // Dropped: the one robbed (no say in it), anyone else, another gift, a made-up state.
        tug(host, { giftId, tug: { s: 'tug', x: 0 } });
        tug(cat, { giftId, tug: { s: 'tug', x: 0 } });
        tug(bob, { giftId: other, tug: { s: 'tug', x: 0 } });
        tug(bob, { giftId, tug: { s: 'shove', x: 0 } });
        await until(() => presence(cat.msgs).length >= 2);
        await wait(100);
        expect(presence(cat.msgs)).toEqual([
            { type: 'PRESENCE', playerId: bob.id, kind: 'tug', pointer: 'mouse', giftId, tug: { s: 'tug', x: 0.46 } },
            { type: 'PRESENCE', playerId: bob.id, kind: 'tug', pointer: 'mouse', giftId, tug: { s: 'tug', x: 1, at: [0.12, -2] } },
        ]);
        // The one robbed sees it too; the thief hears nothing back.
        expect(presence(host.msgs)).toHaveLength(2);
        expect(presence(bob.msgs)).toHaveLength(0);
        // While the thief's at it, the moment runs on; once it's snatched, just the rest from now.
        const tugging = await revealEnd();
        expect(tugging).toBeGreaterThanOrEqual(Date.now() + TUG_KEEP_MS + STEAL_AFTER_YANK_MS - 500);
        // The one robbed is up next: their turn's clock starts once the tug's over, and they're told (to the second).
        await until(() => latest(host.msgs)?.turnTimer?.current?.deadline >= tugging + 59_000);
        expect(latest(host.msgs).turnTimer.current.deadline).toBeGreaterThanOrEqual(tugging + 59_000);
        expect(await runInDurableObject(stub, async (instance: GameState) => (instance as any).timer.deadline)).toBe(tugging + 60_000);
        tug(bob, { giftId, tug: { s: 'yank', x: 1 } });
        await until(() => presence(cat.msgs).length >= 3);
        const yanked = await revealEnd();
        expect(yanked).toBeLessThan(tugging);
        expect(yanked).toBeGreaterThanOrEqual(Math.max(usual, Date.now() + STEAL_AFTER_YANK_MS - 500));
        // A late word changes nothing, and however long it goes it never runs past the cap.
        tug(bob, { giftId, tug: { s: 'tug', x: 0.5 } });
        await until(() => presence(cat.msgs).length >= 4);
        expect(await revealEnd()).toBe(yanked);
        expect(yanked).toBeLessThanOrEqual(usual + TUG_EXTRA_MAX_MS);
    });
});
