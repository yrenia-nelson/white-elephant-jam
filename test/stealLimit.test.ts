import { env, runInDurableObject } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import { GameLogic } from '../worker/gameLogic';
import { GameState } from '../worker/gameState';
import { PROTOCOL } from '../shared/version';
import { STEALS_PER_GIFT, stealsPerGiftOf, type GameState as PublicGameState } from '../shared/protocol';
import { endAwards } from '../src/components/awards';
import { rulesFor } from '../src/components/rules';
import { appeal } from '../worker/demoBot';

/** p1 hosts; p1, p2, p3 each brought one gift. */
function lobby(): GameLogic {
    const g = new GameLogic();
    for (const id of ['p1', 'p2', 'p3']) {
        g.addPlayer(id, id.toUpperCase());
        g.addGift(`G${id.slice(1)}`, id);
    }
    return g;
}
const gift = (g: GameLogic, description: string) => g.gifts.find(x => x.description === description)!;

describe('steals per gift (host setting)', () => {
    let g: GameLogic;
    beforeEach(() => { g = lobby(); });

    it('is 3 unless a host picks another number', () => {
        expect(g.stealsPerGift).toBe(STEALS_PER_GIFT);
        expect(STEALS_PER_GIFT).toBe(3);
        expect(g.gifts.every(x => x.stealsLeft === 3)).toBe(true);
        expect(g.getState('p1').stealsPerGift).toBe(3);
    });

    it('a host picks it in the lobby: gifts already in the pile and gifts added later both take it', () => {
        expect(g.setStealsPerGift(5, 'p1')).toBe(true);
        expect(g.gifts.every(x => x.stealsLeft === 5)).toBe(true);
        g.addPlayer('p4', 'P4');
        g.addGift('G4', 'p4');
        expect(gift(g, 'G4').stealsLeft).toBe(5);
        expect(g.getState('p2').stealsPerGift).toBe(5);
        // Picking the same number again changes nothing.
        expect(g.setStealsPerGift(5, 'p1')).toBe(false);
    });

    it('a co-host can pick it too, but a player can\'t', () => {
        g.coAdminIds.add('p2');
        expect(g.setStealsPerGift(2, 'p2')).toBe(true);
        expect(() => g.setStealsPerGift(4, 'p3')).toThrow(/Only a host or co-host/);
        expect(g.stealsPerGift).toBe(2);
    });

    it.each([0, 6, -1, 2.5, NaN, Infinity, '2', null, undefined, {}])('refuses %s', bad => {
        expect(() => g.setStealsPerGift(bad, 'p1')).toThrow(/Pick from 1 to 5/);
        expect(g.stealsPerGift).toBe(3);
        expect(g.gifts.every(x => x.stealsLeft === 3)).toBe(true);
    });

    it('can\'t change once the game has started', () => {
        g.setStealsPerGift(2, 'p1');
        g.startGame(['p1', 'p2', 'p3']);
        expect(() => g.setStealsPerGift(4, 'p1')).toThrow(/once the game has started/);
        expect(g.stealsPerGift).toBe(2);
        expect(g.gifts.every(x => x.stealsLeft === 2)).toBe(true);
    });

    it.each([1, 2, 4, 5])('with %i, a gift locks after exactly that many steals', limit => {
        // Five players, so a gift can keep moving: each steal sends it on to the next player.
        const game = new GameLogic();
        const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
        for (const id of ids) { game.addPlayer(id, id); game.addGift(`gift ${id}`, id); }
        game.setStealsPerGift(limit, 'a');
        game.startGame(ids);
        const hot = gift(game, 'gift a');
        game.unwrapGift('a', hot.id);
        for (let n = 1; n <= limit; n++) {
            // Whoever is up steals the hot gift; the one robbed then opens something else.
            const thief = game.activePlayerId!;
            expect(game.isStealable(thief, hot)).toBe(true);
            game.stealGift(thief, hot.id);
            expect(hot.stealsLeft).toBe(limit - n);
            const victim = game.activePlayerId!;
            const wrapped = game.gifts.find(x => !x.isUnwrapped)!;
            game.unwrapGift(victim, wrapped.id);
        }
        // Locked: nobody can take it now.
        const next = game.activePlayerId!;
        expect(next).not.toBe(hot.ownerId);
        expect(game.isStealable(next, hot)).toBe(false);
        const owner = hot.ownerId;
        game.stealGift(next, hot.id);
        expect(hot.ownerId).toBe(owner);
        expect(hot.stealsLeft).toBe(0);
        expect(game.activePlayerId).toBe(next);
    });

    it('is saved with the game, and a game saved before it existed plays with 3', () => {
        g.setStealsPerGift(1, 'p1');
        const copy = new GameLogic();
        copy.fromState(JSON.parse(JSON.stringify(g.toState())));
        expect(copy.stealsPerGift).toBe(1);

        const old = JSON.parse(JSON.stringify(lobby().toState()));
        delete old.stealsPerGift;
        const restored = new GameLogic();
        restored.fromState(old);
        expect(restored.stealsPerGift).toBe(3);
        restored.startGame(['p1', 'p2', 'p3']);
        expect(restored.gifts.every(x => x.stealsLeft === 3)).toBe(true);

        // A stored value that isn't an option is read as the default too.
        const odd = new GameLogic();
        odd.fromState({ ...old, stealsPerGift: 99 });
        expect(odd.stealsPerGift).toBe(3);
    });

    it('an older server\'s state (no stealsPerGift) reads as 3 on the page', () => {
        expect(stealsPerGiftOf({})).toBe(3);
        expect(stealsPerGiftOf(null)).toBe(3);
        expect(stealsPerGiftOf({ stealsPerGift: 4 })).toBe(4);
        expect(stealsPerGiftOf({ stealsPerGift: 0 })).toBe(3);
    });

    it('the rules, the awards and the bots count against the game\'s number', () => {
        expect(rulesFor(1).find(([t]) => t === 'Locked gifts')![1]).toMatch(/^After 1 steal, a gift locks/);
        expect(rulesFor(5).find(([t]) => t === 'Locked gifts')![1]).toMatch(/^After 5 steals/);
        expect(rulesFor().find(([t]) => t === 'Locked gifts')![1]).toMatch(/After 3 steals.*host can pick/);

        // A gift stolen once in a 5-steal game has 4 left: it changed hands once, not -1 times.
        const base = { players: [], events: [], status: 'ENDED', turnOrder: [], activePlayerId: null, currentPlayerIndex: 0 } as const;
        const once = { id: 'x', description: 'A lamp', submittedById: null, ownerId: 'p1', isUnwrapped: true, stealsLeft: 4 };
        const state = { ...base, gifts: [once], stealsPerGift: 5 } as unknown as PublicGameState;
        expect(endAwards(state, null).awards.find(a => a.key === 'gift')?.detail).toMatch(/once/);

        const fought = { ...once, stealsLeft: 0 };
        expect(appeal('bot', fought, 1) - appeal('bot', { ...fought, stealsLeft: 1 }, 1)).toBeCloseTo(0.15);
    });
});

describe('steals per gift (server)', () => {
    const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
    const latest = (m: any[]) => [...m].reverse().find(x => x.type === 'STATE_UPDATE')?.state;
    const until = async (check: () => unknown, timeoutMs = 3000) => {
        for (const start = Date.now(); !(await check()) && Date.now() - start < timeoutMs;) await wait(20);
    };
    const lastError = (m: any[]) => m.filter(x => x.type === 'ERROR').at(-1)?.message;
    const open = async (stub: DurableObjectStub, name: string) => {
        const resp = await stub.fetch('http://localhost/', { headers: { Upgrade: 'websocket' } });
        const ws = resp.webSocket!;
        ws.accept();
        const msgs: any[] = [];
        ws.addEventListener('message', (e: any) => { msgs.push(JSON.parse(e.data as string)); });
        ws.send(JSON.stringify({ type: 'JOIN', protocol: PROTOCOL, name }));
        await until(() => latest(msgs));
        const joined = msgs.find(m => m.type === 'JOINED');
        return { ws, msgs, id: joined?.playerId as string };
    };
    const errorAfter = async (p: { ws: WebSocket; msgs: any[] }, action: object) => {
        const errors = p.msgs.filter(m => m.type === 'ERROR').length;
        p.ws.send(JSON.stringify(action));
        await until(() => p.msgs.filter(m => m.type === 'ERROR').length > errors);
        return lastError(p.msgs);
    };

    it('a host sets it in the lobby; it is checked, saved, sent to everyone and locked at the start', async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('steals-per-gift'));
        const host = await open(stub, 'Host');
        const bob = await open(stub, 'Bob');
        expect(latest(bob.msgs).stealsPerGift).toBe(3);

        expect(await errorAfter(bob, { type: 'SET_STEALS_PER_GIFT', steals: 1 })).toMatch(/Only a host or co-host/);
        expect(await errorAfter(host, { type: 'SET_STEALS_PER_GIFT', steals: 9 })).toMatch(/Pick from 1 to 5/);
        expect(await errorAfter(host, { type: 'SET_STEALS_PER_GIFT', steals: 'lots' })).toMatch(/Pick from 1 to 5/);

        host.ws.send(JSON.stringify({ type: 'SET_STEALS_PER_GIFT', steals: 1 }));
        await until(() => latest(bob.msgs)?.stealsPerGift === 1);
        expect(latest(bob.msgs).events.at(-1).message).toBe('Host set gifts to lock after 1 steal.');
        await runInDurableObject(stub, async (instance: GameState) => {
            expect(((await (instance as any).ctx.storage.get('game_state')) as any).game.stealsPerGift).toBe(1);
        });

        for (const p of [host, bob]) { p.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: `from ${p.id}` })); p.ws.send(JSON.stringify({ type: 'SET_READY' })); }
        await until(() => latest(host.msgs)?.gifts.length === 2);
        expect(latest(host.msgs).gifts.every((x: any) => x.stealsLeft === 1)).toBe(true);
        host.ws.send(JSON.stringify({ type: 'START_GAME', turnOrder: [host.id, bob.id] }));
        await until(() => latest(bob.msgs)?.status === 'PLAYING');
        expect(await errorAfter(host, { type: 'SET_STEALS_PER_GIFT', steals: 3 })).toMatch(/once the game has started/);
        expect(latest(bob.msgs).stealsPerGift).toBe(1);

        // One steal locks a gift.
        const mine = latest(host.msgs).gifts.find((x: any) => !x.isUnwrapped && x.submittedById !== host.id).id;
        host.ws.send(JSON.stringify({ type: 'UNWRAP', giftId: mine }));
        await until(() => latest(bob.msgs)?.activePlayerId === bob.id);
        bob.ws.send(JSON.stringify({ type: 'STEAL', giftId: mine }));
        await until(() => latest(bob.msgs)?.gifts.find((x: any) => x.id === mine)?.ownerId === bob.id);
        expect(latest(bob.msgs).gifts.find((x: any) => x.id === mine).stealsLeft).toBe(0);
    });
});
