import { env, runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import { GameLogic } from '../worker/gameLogic';
import { GameState } from '../worker/gameState';
import { ANYONE_CAN_NUDGE_MS, STAND_IN_HOST_AFTER_MS } from '../shared/protocol';

/** A started 3-player game: a goes first, then b, then c. Each brought one gift. */
function threePlayerGame(): GameLogic {
    const g = new GameLogic();
    for (const id of ['a', 'b', 'c']) {
        g.addPlayer(id, id.toUpperCase());
        g.addGift(`gift ${id}`, id);
    }
    g.startGame(['a', 'b', 'c'], 'a');
    return g;
}
const wrapped = (g: GameLogic) => g.gifts.filter(x => !x.isUnwrapped && !x.ownerId);
const playToEnd = (g: GameLogic) => {
    for (let i = 0; i < 50 && g.status !== 'ENDED'; i++) g.playForActivePlayer();
};

describe('drop-out recovery (game rules)', () => {
    let g: GameLogic;
    beforeEach(() => {
        g = threePlayerGame();
    });

    it('letting a player go last keeps them in the game: everyone still ends with a gift', () => {
        g.unwrapGift('a', wrapped(g)[0].id);
        expect(g.activePlayerId).toBe('b');
        g.deferTurn('a');
        expect(g.turnOrder).toEqual(['a', 'c', 'b']);
        expect(g.activePlayerId).toBe('c');
        g.unwrapGift('c', wrapped(g)[0].id);
        expect(g.activePlayerId).toBe('b'); // b's turn comes back around
        g.unwrapGift('b', wrapped(g)[0].id);
        expect(g.status).toBe('FINAL_STEAL');
        g.passFinalSteal('a');
        expect(['a', 'b', 'c'].every(id => g.gifts.some(x => x.ownerId === id))).toBe(true);
    });

    it('deferring a robbed player (out of order) still gives them a later turn', () => {
        g.unwrapGift('a', wrapped(g)[0].id);
        const aGift = g.gifts.find(x => x.ownerId === 'a')!;
        g.stealGift('b', aGift.id);
        expect(g.activePlayerId).toBe('a');
        g.deferTurn('a');
        expect(g.activePlayerId).toBe('c');
        g.unwrapGift('c', wrapped(g)[0].id);
        expect(g.activePlayerId).toBe('a');
        g.unwrapGift('a', wrapped(g)[0].id);
        expect(['a', 'b', 'c'].every(id => g.gifts.some(x => x.ownerId === id))).toBe(true);
    });

    it('only hosts can move a turn along, unless the turn is stuck (override)', () => {
        expect(() => g.deferTurn('c')).toThrow(/Only admin/);
        g.deferTurn('c', true);
        expect(g.activePlayerId).toBe('b');
    });

    it('auto-play: anyone can step away themselves; others need host powers or a stuck turn', () => {
        g.setAutoPlay('c', 'c', true);
        expect(g.players.get('c')!.autoPlay).toBe(true);
        expect(() => g.setAutoPlay('c', 'b', true)).toThrow(/Only admin/);
        expect(() => g.setAutoPlay('c', 'b', true, true)).toThrow(/Only admin/); // b isn't up
        g.setAutoPlay('c', 'a', true, true); // a is up and stuck
        expect(g.players.get('a')!.autoPlay).toBe(true);
        g.setAutoPlay('a', 'a', false);
        expect(g.players.get('a')!.autoPlay).toBeUndefined();
    });

    it('playing for someone opens a gift, and on the final turn keeps', () => {
        g.playForActivePlayer();
        expect(g.gifts.filter(x => x.ownerId === 'a')).toHaveLength(1);
        playToEnd(g);
        expect(g.status).toBe('ENDED');
        expect(g.events.some(e => e.type === 'PASSED_FINAL')).toBe(true);
        expect(['a', 'b', 'c'].every(id => g.gifts.filter(x => x.ownerId === id).length === 1)).toBe(true);
    });

    it('removing players is lobby-only, takes their gift, and never the host', () => {
        const lobby = new GameLogic();
        for (const id of ['h', 'x', 'y']) {
            lobby.addPlayer(id, id);
            lobby.addGift(`gift ${id}`, id);
        }
        lobby.setCoAdmin('h', 'x', true);
        expect(() => lobby.removePlayer('y', 'x')).toThrow(/Only admin/);
        expect(() => lobby.removePlayer('x', 'h')).toThrow(/host/);
        lobby.removePlayer('x', 'y');
        expect(lobby.players.has('y')).toBe(false);
        expect(lobby.gifts.map(x => x.submittedById)).toEqual(['h', 'x']);
        lobby.startGame(undefined, 'h'); // a gift per player again: a normal start works
        expect(lobby.status).toBe('PLAYING');
        expect(() => lobby.removePlayer('h', 'x')).toThrow(/auto-play/);
    });

    it('turn timer and auto-play survive a save/restore', () => {
        g.setAutoPlay('a', 'b', true);
        const copy = new GameLogic();
        copy.fromState(JSON.parse(JSON.stringify(g.toState())));
        expect(copy.players.get('b')!.autoPlay).toBe(true);
        expect(copy.turnStartedAt).toBe(g.turnStartedAt);
    });
});

describe('drop-out recovery (server)', () => {
    const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
    const latest = (m: any[]) => [...m].reverse().find(x => x.type === 'STATE_UPDATE')?.state;
    const open = async (stub: DurableObjectStub, name: string, playerToken?: string) => {
        const resp = await stub.fetch('http://localhost/', { headers: { Upgrade: 'websocket' } });
        const ws = resp.webSocket!;
        ws.accept();
        const msgs: any[] = [];
        const closes: number[] = [];
        ws.addEventListener('message', (e: any) => msgs.push(JSON.parse(e.data as string)));
        ws.addEventListener('close', (e: any) => closes.push(e.code));
        ws.send(JSON.stringify({ type: 'JOIN', name, playerToken }));
        await wait(80);
        const joined = msgs.find(m => m.type === 'JOINED');
        return { ws, msgs, closes, id: joined?.playerId as string, token: joined?.playerToken as string };
    };
    const startThree = async (name: string) => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName(name));
        const host = await open(stub, 'Host');
        const bob = await open(stub, 'Bob');
        const cat = await open(stub, 'Cat');
        for (const p of [host, bob, cat]) p.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: `from ${p.id}` }));
        await wait(80);
        host.ws.send(JSON.stringify({ type: 'START_GAME', turnOrder: [bob.id, cat.id, host.id] }));
        await wait(80);
        return { stub, host, bob, cat };
    };

    it('an auto-played player gets a gift opened for them automatically', async () => {
        const { stub, host, bob } = await startThree('recovery-autoplay');
        expect(latest(host.msgs).activePlayerId).toBe(bob.id);
        host.ws.send(JSON.stringify({ type: 'SET_AUTO_PLAY', targetPlayerId: bob.id, enabled: true }));
        await wait(80);
        await runDurableObjectAlarm(stub);
        await wait(50);
        const s = latest(host.msgs);
        expect(s.gifts.filter((g: any) => g.ownerId === bob.id)).toHaveLength(1);
        expect(s.players.find((p: any) => p.id === bob.id).autoPlay).toBe(true);
    });

    it('a stuck turn can be moved along by any player once the host is unresponsive', async () => {
        const { stub, bob, cat } = await startThree('recovery-anyone-nudge');
        cat.ws.send(JSON.stringify({ type: 'DEFER_TURN' }));
        await wait(80);
        expect(cat.msgs.filter(m => m.type === 'ERROR').at(-1)?.message).toMatch(/Only admin/);
        await runInDurableObject(stub, async (instance: GameState) => {
            (instance as any).game.turnStartedAt = Date.now() - ANYONE_CAN_NUDGE_MS - 1000;
        });
        cat.ws.send(JSON.stringify({ type: 'SET_AUTO_PLAY', targetPlayerId: bob.id, enabled: true }));
        await wait(80);
        expect(latest(cat.msgs).players.find((p: any) => p.id === bob.id).autoPlay).toBe(true);
    });

    it('coming back takes a player off auto-play', async () => {
        const { stub, host, cat } = await startThree('recovery-come-back');
        host.ws.send(JSON.stringify({ type: 'SET_AUTO_PLAY', targetPlayerId: cat.id, enabled: true }));
        await wait(80);
        cat.ws.close();
        await wait(80);
        const back = await open(stub, 'Cat', cat.token);
        expect(back.id).toBe(cat.id);
        expect(latest(back.msgs).players.find((p: any) => p.id === cat.id).autoPlay).toBeUndefined();
    });

    it('when every host is gone for a while, a connected player stands in as host', async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('recovery-stand-in'));
        const host = await open(stub, 'Host');
        const bob = await open(stub, 'Bob');
        await open(stub, 'Cat');
        host.ws.close();
        await wait(80);
        await runInDurableObject(stub, async (instance: GameState) => {
            const inst = instance as any;
            expect(inst.hostsAwaySince).not.toBeNull();
            inst.hostsAwaySince = Date.now() - STAND_IN_HOST_AFTER_MS - 1000;
        });
        await runDurableObjectAlarm(stub);
        await wait(50);
        const s = latest(bob.msgs);
        expect(s.coAdminIds).toEqual([bob.id]); // Bob joined before Cat
        expect(s.events.at(-1).type).toBe('STAND_IN_HOST');
    });

    it('the host can remove a lobby player, who is disconnected and cannot sneak back with the old token', async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('recovery-remove'));
        const host = await open(stub, 'Host');
        const gone = await open(stub, 'Ghost');
        gone.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: 'boo' }));
        await wait(80);
        host.ws.send(JSON.stringify({ type: 'REMOVE_PLAYER', targetPlayerId: gone.id }));
        await wait(100);
        const s = latest(host.msgs);
        expect(s.players.map((p: any) => p.name)).toEqual(['Host']);
        expect(s.gifts).toHaveLength(0);
        expect(gone.closes).toContain(4002);
        const again = await open(stub, 'Ghost', gone.token);
        expect(again.id).not.toBe(gone.id); // a fresh seat, not the removed one
    });
});
