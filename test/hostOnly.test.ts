import { env } from 'cloudflare:test';
import { PROTOCOL } from '../shared/version';
import { describe, it, expect, beforeEach } from 'vitest';
import { GameLogic } from '../worker/gameLogic';

/** A host who runs the game but doesn't play: no gift, no seat at the table, no turn. */
describe('host who only hosts', () => {
    let game: GameLogic;

    beforeEach(() => {
        game = new GameLogic();
        game.addPlayer('host', 'Hana');
        game.addPlayer('a', 'Ann');
        game.addPlayer('b', 'Bob');
    });

    it('a host plays by default', () => {
        expect(game.hostPlays).toBe(true);
        expect(game.isGifter('host')).toBe(true);
        expect(game.getState('host').players.find(p => p.id === 'host')?.hostOnly).toBeUndefined();
    });

    it('a host who only hosts cannot bring a gift, but keeps host powers', () => {
        game.setHostPlays('host', false);
        expect(() => game.addGift('Socks', 'host')).toThrow(/just hosting/);
        expect(game.canManage('host')).toBe(true);
        const me = game.getState('host').players.find(p => p.id === 'host')!;
        expect(me).toMatchObject({ isAdmin: true, hostOnly: true, hasGift: false });
    });

    it('only the host can switch, and only in the lobby', () => {
        expect(() => game.setHostPlays('a', false)).toThrow(/Only the host/);
        game.status = 'PLAYING';
        expect(() => game.setHostPlays('host', false)).toThrow(/started/);
    });

    it('switching to just hosting takes the host\'s gift off the pile', () => {
        game.addGift('Socks', 'host');
        game.addGift('Mug', 'a');
        game.setHostPlays('host', false);
        expect(game.gifts.map(g => g.description)).toEqual(['Mug']);
        expect(game.events.at(-1)).toMatchObject({ type: 'HOST_ROLE', actorId: 'host' });
        expect(game.events.at(-1)?.message).toMatch(/gift left the pile/);
        // And back again: they can bring one now.
        game.setHostPlays('host', true);
        expect(game.events.at(-1)?.message).toMatch(/playing too/);
        game.addGift('Candle', 'host');
        expect(game.gifts).toHaveLength(2);
    });

    it('a no-op switch logs nothing', () => {
        const before = game.events.length;
        game.setHostPlays('host', true);
        expect(game.events).toHaveLength(before);
    });

    it('the start needs two gifters with gifts, not counting the host', () => {
        game.setHostPlays('host', false);
        game.addGift('Mug', 'a');
        // Host + one gifter isn't a game.
        expect(() => game.startGame(undefined, 'host')).toThrow(/Every player must add a gift/);
        game.leaveLobby('b');
        expect(() => game.startGame(undefined, 'host')).toThrow(/2 or more players/);
    });

    it('starts with only the gifters in the turn order, even when the host names themself', () => {
        game.setHostPlays('host', false);
        game.addGift('Mug', 'a');
        game.addGift('Socks', 'b');
        game.startGame(['host', 'b', 'a'], 'host');
        expect(game.status).toBe('PLAYING');
        expect(game.turnOrder).toEqual(['b', 'a']);
        expect(game.activePlayerId).toBe('b');
    });

    it('a shuffled start leaves the host out too', () => {
        game.setHostPlays('host', false);
        game.addGift('Mug', 'a');
        game.addGift('Socks', 'b');
        game.startGame(undefined, 'host');
        expect([...game.turnOrder].sort()).toEqual(['a', 'b']);
    });

    it('a force start also leaves the host out', () => {
        game.setHostPlays('host', false);
        game.addGift('Mug', 'a');
        game.startGame(undefined, 'host', true);
        expect(game.turnOrder).not.toContain('host');
    });

    it('plays out among the gifters: the first gifter gets the final swap, and the host ends with nothing', () => {
        game.setHostPlays('host', false);
        game.addGift('Mug', 'a');
        game.addGift('Socks', 'b');
        game.startGame(['a', 'b'], 'host');
        game.unwrapGift('a', game.gifts.find(g => !g.ownerId)!.id);
        expect(game.activePlayerId).toBe('b');
        game.unwrapGift('b', game.gifts.find(g => !g.ownerId)!.id);
        expect(game.status).toBe('FINAL_STEAL');
        expect(game.activePlayerId).toBe('a');
        game.passFinalSteal('a');
        expect(game.status).toBe('ENDED');
        expect(game.gifts.some(g => g.ownerId === 'host' || g.submittedById === 'host')).toBe(false);
        const host = game.getState('host').players.find(p => p.id === 'host')!;
        expect(host).toMatchObject({ hostOnly: true, hasGift: false });
    });

    it('the host can still nudge a stuck turn', () => {
        game.setHostPlays('host', false);
        game.addGift('Mug', 'a');
        game.addGift('Socks', 'b');
        game.startGame(['a', 'b'], 'host');
        game.deferTurn('host');
        expect(game.activePlayerId).toBe('b');
        expect(game.turnOrder).toEqual(['b', 'a']);
    });

    it('a host who only hosts is never marked away (leaving mid-game has no turns to play for them)', () => {
        game.setHostPlays('host', false);
        game.addGift('Mug', 'a');
        game.addGift('Socks', 'b');
        game.startGame(undefined, 'host');
        const before = game.events.length;
        game.setAutoPlay('host', 'host', true);
        expect(game.players.get('host')?.autoPlay).toBeUndefined();
        expect(game.events).toHaveLength(before);
    });

    it('survives a save and reload, and older saves mean the host plays', () => {
        game.setHostPlays('host', false);
        const copy = new GameLogic();
        copy.fromState(JSON.parse(JSON.stringify(game.toState())));
        expect(copy.hostPlays).toBe(false);
        expect(copy.isGifter('host')).toBe(false);

        const legacy = JSON.parse(JSON.stringify(game.toState()));
        delete legacy.hostPlays;
        const old = new GameLogic();
        old.fromState(legacy);
        expect(old.hostPlays).toBe(true);
        // A host who plays isn't written at all (saves stay as they were).
        expect('hostPlays' in new GameLogic().toState()).toBe(false);
    });
});

// Over the wire: creating a game as a host who only hosts, and switching in the lobby.

describe('host who only hosts (server)', () => {
    const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
    const until = async (check: () => unknown, timeoutMs = 3000) => {
        for (const start = Date.now(); !check() && Date.now() - start < timeoutMs;) await wait(10);
    };
    const latest = (m: any[]) => [...m].reverse().find(x => x.type === 'STATE_UPDATE')?.state;
    const open = async (stub: DurableObjectStub) => {
        const ws = (await stub.fetch('http://localhost/', { headers: { Upgrade: 'websocket' } })).webSocket!;
        ws.accept();
        const msgs: any[] = [];
        ws.addEventListener('message', (e: any) => { msgs.push(JSON.parse(e.data as string)); });
        return { ws, msgs };
    };
    const join = async (stub: DurableObjectStub, name: string, extra: Record<string, unknown> = {}) => {
        const c = await open(stub);
        c.ws.send(JSON.stringify({ type: 'JOIN', protocol: PROTOCOL, name, ...extra }));
        await until(() => c.msgs.some(m => m.type === 'JOINED'));
        return { ...c, id: c.msgs.find(m => m.type === 'JOINED').playerId as string };
    };

    it('creates a game the host only hosts, and plays it out without them', async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('host-only-create'));
        const host = await join(stub, 'Hana', { intent: 'create', hostPlays: false });
        expect(latest(host.msgs).players[0]).toMatchObject({ isAdmin: true, hostOnly: true });

        host.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: 'Socks' }));
        await until(() => host.msgs.some(m => m.type === 'ERROR'));
        expect(host.msgs.find(m => m.type === 'ERROR').message).toMatch(/just hosting/);

        // A later joiner can't make themselves a host who only hosts.
        const ann = await join(stub, 'Ann', { intent: 'create', hostPlays: false });
        const bob = await join(stub, 'Bob');
        await until(() => latest(ann.msgs)?.players.length === 3);
        expect(latest(ann.msgs).players.find((p: any) => p.id === ann.id).hostOnly).toBeUndefined();

        ann.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: 'Mug' })); ann.ws.send(JSON.stringify({ type: 'SET_READY' }));
        bob.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: 'Candle' })); bob.ws.send(JSON.stringify({ type: 'SET_READY' }));
        await until(() => latest(host.msgs)?.gifts.length === 2);
        // A host who only hosts says they're ready too: no gift needed.
        host.ws.send(JSON.stringify({ type: 'SET_READY' }));
        host.ws.send(JSON.stringify({ type: 'START_GAME' }));
        await until(() => latest(host.msgs)?.status === 'PLAYING');
        const state = latest(host.msgs);
        expect(state.status).toBe('PLAYING');
        expect([...state.turnOrder].sort()).toEqual([ann.id, bob.id].sort());

        // The host can't switch once it's running.
        const errors = host.msgs.filter(m => m.type === 'ERROR').length;
        host.ws.send(JSON.stringify({ type: 'SET_HOST_PLAYS', plays: true }));
        await until(() => host.msgs.filter(m => m.type === 'ERROR').length > errors);
        expect(host.msgs.filter(m => m.type === 'ERROR').at(-1).message).toMatch(/started/);
    });

    it('mid-game, the host picks for a stuck player and votes on an away player\'s move', async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('host-only-midgame'));
        const host = await join(stub, 'Hana', { intent: 'create', hostPlays: false });
        const ann = await join(stub, 'Ann');
        const bob = await join(stub, 'Bob');
        const cat = await join(stub, 'Cat');
        for (const [c, gift] of [[ann, 'Mug'], [bob, 'Candle'], [cat, 'Socks']] as const) {
            c.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: gift })); c.ws.send(JSON.stringify({ type: 'SET_READY' }));
        }
        await until(() => latest(host.msgs)?.gifts.length === 3);
        host.ws.send(JSON.stringify({ type: 'SET_READY' }));
        host.ws.send(JSON.stringify({ type: 'START_GAME', turnOrder: [ann.id, bob.id, cat.id] }));
        await until(() => latest(host.msgs)?.status === 'PLAYING');

        // Ann is stuck: the host picks for her, and a gift is opened for her.
        host.ws.send(JSON.stringify({ type: 'PICK_NOW', targetPlayerId: ann.id, turnStartedAt: latest(host.msgs).turnStartedAt }));
        await until(() => latest(host.msgs)?.activePlayerId === bob.id);
        expect(latest(host.msgs).gifts.some((g: any) => g.ownerId === ann.id)).toBe(true);

        // Bob is away: the people still here vote on his move, and the host is one of them.
        host.ws.send(JSON.stringify({ type: 'SET_AUTO_PLAY', targetPlayerId: bob.id, enabled: true }));
        await until(() => latest(host.msgs)?.vote);
        const vote = latest(host.msgs).vote;
        expect(vote.forPlayerId).toBe(bob.id);
        expect(vote.canVote).toBe(true);
        expect(vote.voterCount).toBe(3); // Hana, Ann and Cat
        expect(latest(host.msgs).players.find((p: any) => p.id === host.id).autoPlay).toBeUndefined();
    });

    it('a host can step out of play in the lobby (their gift goes) and back in', async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('host-only-toggle'));
        const host = await join(stub, 'Hana', { intent: 'create' });
        host.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: 'Socks' }));
        await until(() => latest(host.msgs)?.gifts.length === 1);

        host.ws.send(JSON.stringify({ type: 'SET_HOST_PLAYS', plays: false }));
        await until(() => latest(host.msgs)?.gifts.length === 0);
        expect(latest(host.msgs).players[0].hostOnly).toBe(true);

        host.ws.send(JSON.stringify({ type: 'SET_HOST_PLAYS', plays: true }));
        await until(() => !latest(host.msgs)?.players[0].hostOnly);
        expect(latest(host.msgs).players[0].hostOnly).toBeUndefined();

        const ann = await join(stub, 'Ann');
        ann.ws.send(JSON.stringify({ type: 'SET_HOST_PLAYS', plays: false }));
        await until(() => ann.msgs.some(m => m.type === 'ERROR'));
        expect(ann.msgs.find(m => m.type === 'ERROR').message).toMatch(/Only the host/);
    });
});
