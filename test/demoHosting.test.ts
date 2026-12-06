import { env, runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import { PROTOCOL } from '../shared/version';
import { describe, it, expect } from 'vitest';
import type { GameState } from '../worker/gameState';

// "Host a game": you keep the host's seat in a real lobby, bots walk in one by one (each with a
// gift, ready at once), and the real ready-up and countdown start the round.
describe('practice game as the host', () => {
    const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
    const until = async (check: () => unknown, timeoutMs = 3000) => {
        for (const start = Date.now(); !check() && Date.now() - start < timeoutMs;) await wait(10);
    };
    const latest = (m: any[]) => [...m].reverse().find(x => x.type === 'STATE_UPDATE')?.state;

    const open = async (stub: DurableObjectStub, name: string, intent?: string) => {
        const resp = await stub.fetch('http://localhost/', { headers: { Upgrade: 'websocket' } });
        const ws = resp.webSocket!;
        ws.accept();
        const msgs: any[] = [];
        ws.addEventListener('message', (e: any) => { msgs.push(JSON.parse(e.data as string)); });
        ws.send(JSON.stringify({ type: 'JOIN', protocol: PROTOCOL, name, ...(intent ? { intent } : {}) }));
        await until(() => msgs.some(m => m.type === 'JOINED'));
        return { ws, msgs, id: msgs.find(m => m.type === 'JOINED').playerId as string };
    };

    const setup = async (name: string) => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName(name));
        const me = await open(stub, 'Robin', 'create');
        const clock = { now: Date.now() };
        await runInDurableObject(stub, async (instance: GameState) => { (instance as any).now = () => clock.now; });
        me.ws.send(JSON.stringify({ type: 'START_DEMO', as: 'hosting' }));
        await until(() => latest(me.msgs)?.demoMode);
        const beat = async (ms: number) => {
            const n = me.msgs.length;
            clock.now += ms;
            await runDurableObjectAlarm(stub);
            await until(() => me.msgs.length > n, 500);
        };
        return { stub, me, clock, beat };
    };

    it('keeps you as host while bots walk in ready, then the real countdown starts the round', async () => {
        const { me, beat } = await setup('demo-hosting-flow');
        let s = latest(me.msgs);
        expect(s.status).toBe('LOBBY');
        expect(s.players.find((p: any) => p.isAdmin).id).toBe(me.id);
        expect(s.players.filter((p: any) => p.isBot)).toHaveLength(0);
        const coming = s.demoHosting.arriving;
        expect(coming).toBeGreaterThanOrEqual(2);
        // No placeholder seats: only people who are here.
        expect(s.demoLobby ?? null).toBeNull();
        expect(s.notReadyIds).toEqual([me.id]);

        // The host's tools work as in a real game.
        me.ws.send(JSON.stringify({ type: 'SET_STEALS_PER_GIFT', steals: 2 }));
        me.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: 'a jar of pickles' }));
        await until(() => latest(me.msgs)?.gifts.some((g: any) => g.submittedById === me.id));
        me.ws.send(JSON.stringify({ type: 'SET_READY', ready: true }));
        await until(() => latest(me.msgs)?.players.find((p: any) => p.id === me.id)?.ready);

        // Bots arrive one by one, each with a gift and ready; the countdown waits for the last one.
        for (let arrived = 1; arrived <= coming; arrived++) {
            await beat(4600);
            s = latest(me.msgs);
            const bots = s.players.filter((p: any) => p.isBot);
            expect(bots.length).toBeGreaterThanOrEqual(Math.min(arrived, coming));
            for (const b of bots) expect(b.ready).toBe(true);
            if (s.demoHosting && s.demoHosting.arriving > 0) expect(s.lobbyStartsAt ?? null).toBeNull();
        }
        s = latest(me.msgs);
        expect(s.players.filter((p: any) => p.isBot)).toHaveLength(coming);
        expect(s.gifts).toHaveLength(coming + 1);
        expect(s.demoHosting.arriving).toBe(0);
        await until(() => latest(me.msgs)?.lobbyStartsAt);
        s = latest(me.msgs);
        expect(s.lobbyStartsAt).toBeTruthy();

        // Un-ready stops it; ready again and it runs out: the round starts, still a practice game.
        me.ws.send(JSON.stringify({ type: 'SET_READY', ready: false }));
        await until(() => !latest(me.msgs)?.lobbyStartsAt);
        me.ws.send(JSON.stringify({ type: 'SET_READY', ready: true }));
        await until(() => latest(me.msgs)?.lobbyStartsAt);
        await beat(6000);
        await until(() => latest(me.msgs)?.status === 'PLAYING');
        s = latest(me.msgs);
        expect(s.status).toBe('PLAYING');
        expect(s.demoMode).toBe(true);
        expect(s.demoHosting ?? null).toBeNull();
        expect(s.gifts.every((g: any) => g.stealsLeft === 2)).toBe(true);
    });

    it('the host can switch to just hosting: no gift, no turn, and the bots play the whole round', async () => {
        const { me, beat } = await setup('demo-hosting-just-host');
        me.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: 'a jar of pickles' }));
        await until(() => latest(me.msgs)?.gifts.some((g: any) => g.submittedById === me.id));
        // Off: the gift leaves the pile; on again; off again for the round.
        me.ws.send(JSON.stringify({ type: 'SET_HOST_PLAYS', plays: false }));
        await until(() => latest(me.msgs)?.players.find((p: any) => p.id === me.id)?.hostOnly);
        let s = latest(me.msgs);
        expect(s.gifts.some((g: any) => g.submittedById === me.id)).toBe(false);
        expect(me.msgs.some(m => m.type === 'ERROR')).toBe(false);
        me.ws.send(JSON.stringify({ type: 'SET_HOST_PLAYS', plays: true }));
        await until(() => !latest(me.msgs)?.players.find((p: any) => p.id === me.id)?.hostOnly);
        me.ws.send(JSON.stringify({ type: 'SET_HOST_PLAYS', plays: false }));
        await until(() => latest(me.msgs)?.players.find((p: any) => p.id === me.id)?.hostOnly);
        // Just hosting, you still say when you're ready to start.
        me.ws.send(JSON.stringify({ type: 'SET_READY', ready: true }));
        await until(() => latest(me.msgs)?.players.find((p: any) => p.id === me.id)?.ready);
        for (let i = 0; i < 8 && !latest(me.msgs)?.lobbyStartsAt; i++) await beat(4600);
        expect(latest(me.msgs).lobbyStartsAt).toBeTruthy();
        await beat(6000);
        await until(() => latest(me.msgs)?.status === 'PLAYING');
        s = latest(me.msgs);
        expect(s.status).toBe('PLAYING');
        expect(s.turnOrder).not.toContain(me.id);
        // The bots play it out without you.
        for (let i = 0; i < 200 && latest(me.msgs)?.status !== 'ENDED'; i++) await beat(5000);
        expect(latest(me.msgs).status).toBe('ENDED');
        expect(me.msgs.filter(m => m.type === 'ERROR')).toEqual([]);
    }, 60_000); // a whole round of bot moves, ~5s locally

    it('just hosting, one more bot walks in so the table is still the size picked; playing again, it leaves', async () => {
        const { me, beat } = await setup('demo-hosting-table-size');
        const coming = latest(me.msgs).demoHosting.arriving;
        const playing = () => latest(me.msgs).players.filter((p: any) => !p.hostOnly).length;
        // Everyone who was coming is here: you and the bots make the table.
        for (let i = 0; i < 12 && latest(me.msgs).demoHosting?.arriving; i++) await beat(4600);
        expect(playing()).toBe(coming + 1);

        // Just hosting: a bot is on its way for your seat, then walks in, ready, with its gift.
        me.ws.send(JSON.stringify({ type: 'SET_HOST_PLAYS', plays: false }));
        await until(() => latest(me.msgs)?.demoHosting?.arriving === 1);
        await beat(2000);
        let s = latest(me.msgs);
        expect(s.demoHosting.arriving).toBe(0);
        expect(s.players.filter((p: any) => p.isBot)).toHaveLength(coming + 1);
        expect(playing()).toBe(coming + 1);
        const extra = s.players.find((p: any) => p.isBot && !p.ready);
        expect(extra).toBeUndefined();
        expect(new Set(s.players.map((p: any) => p.name)).size).toBe(s.players.length);

        // Playing again: that bot leaves, gift and all.
        const bots = new Set(s.players.filter((p: any) => p.isBot).map((p: any) => p.id));
        me.ws.send(JSON.stringify({ type: 'SET_HOST_PLAYS', plays: true }));
        await until(() => latest(me.msgs)?.players.filter((p: any) => p.isBot).length === coming);
        s = latest(me.msgs);
        expect(playing()).toBe(coming + 1);
        const gone = [...bots].filter(id => !s.players.some((p: any) => p.id === id));
        expect(gone).toHaveLength(1);
        expect(s.gifts.some((g: any) => g.submittedById === gone[0])).toBe(false);

        // Switching back before it arrives: it never comes.
        me.ws.send(JSON.stringify({ type: 'SET_HOST_PLAYS', plays: false }));
        await until(() => latest(me.msgs)?.demoHosting?.arriving === 1);
        me.ws.send(JSON.stringify({ type: 'SET_HOST_PLAYS', plays: true }));
        await until(() => latest(me.msgs)?.demoHosting?.arriving === 0);
        await beat(2000);
        expect(latest(me.msgs).players.filter((p: any) => p.isBot)).toHaveLength(coming);
        expect(me.msgs.filter(m => m.type === 'ERROR')).toEqual([]);
    });

    it('practice: a bot sent AFK in the lobby holds up the start like a person would, until you remove it', async () => {
        const { me, beat } = await setup('demo-hosting-afk-lobby');
        me.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: 'a jar of pickles' }));
        me.ws.send(JSON.stringify({ type: 'SET_READY', ready: true }));
        for (let i = 0; i < 8 && !latest(me.msgs)?.lobbyStartsAt; i++) await beat(4600);
        let s = latest(me.msgs);
        expect(s.lobbyStartsAt).toBeTruthy();
        expect(s.practice.botIds).toHaveLength(4);
        const afkId = s.practice.botIds[0];

        me.ws.send(JSON.stringify({ type: 'DEMO_BOT_AFK', targetPlayerId: afkId, afk: true }));
        await until(() => latest(me.msgs)?.practice?.afkIds.includes(afkId));
        s = latest(me.msgs);
        // It looks like a person who went quiet: not a bot, not online, not ready, and the countdown stops.
        const afk = s.players.find((p: any) => p.id === afkId);
        expect(afk.isBot).toBeUndefined();
        expect(afk.ready).toBeUndefined();
        expect(s.connectedPlayerIds).not.toContain(afkId);
        expect(s.notReadyIds).toEqual([afkId]);
        expect(s.lobbyStartsAt ?? null).toBeNull();

        // Back again: ready, and the countdown runs.
        me.ws.send(JSON.stringify({ type: 'DEMO_BOT_AFK', targetPlayerId: afkId, afk: false }));
        await until(() => latest(me.msgs)?.lobbyStartsAt);
        expect(latest(me.msgs).players.find((p: any) => p.id === afkId).isBot).toBe(true);

        // AFK again, and the host removes them, like anyone who isn't coming.
        me.ws.send(JSON.stringify({ type: 'DEMO_BOT_AFK', targetPlayerId: afkId, afk: true }));
        await until(() => !latest(me.msgs)?.lobbyStartsAt);
        me.ws.send(JSON.stringify({ type: 'REMOVE_PLAYER', targetPlayerId: afkId }));
        await until(() => latest(me.msgs)?.lobbyStartsAt);
        s = latest(me.msgs);
        expect(s.players.some((p: any) => p.id === afkId)).toBe(false);
        expect(s.practice.afkIds).toEqual([]);
        expect(me.msgs.filter(m => m.type === 'ERROR')).toEqual([]);
        // An active bot still can't be removed.
        me.ws.send(JSON.stringify({ type: 'REMOVE_PLAYER', targetPlayerId: s.practice.botIds[0] }));
        await until(() => me.msgs.some(m => m.type === 'ERROR'));
        expect(me.msgs.find(m => m.type === 'ERROR').message).toMatch(/cannot remove a bot/);
    });

    it('practice: an AFK bot stalls its turn until the host marks it away, and the round goes on', async () => {
        const { me, beat, clock } = await setup('demo-hosting-afk-turn');
        me.ws.send(JSON.stringify({ type: 'SET_HOST_PLAYS', plays: false }));
        me.ws.send(JSON.stringify({ type: 'SET_READY', ready: true }));
        for (let i = 0; i < 8 && !latest(me.msgs)?.lobbyStartsAt; i++) await beat(4600);
        await beat(6000);
        await until(() => latest(me.msgs)?.status === 'PLAYING');
        let s = latest(me.msgs);
        // Send the player up after next AFK, then let the game reach them.
        const target = s.turnOrder[1];
        me.ws.send(JSON.stringify({ type: 'DEMO_BOT_AFK', targetPlayerId: target, afk: true }));
        await until(() => latest(me.msgs)?.practice?.afkIds.includes(target));
        for (let i = 0; i < 60 && latest(me.msgs)?.activePlayerId !== target; i++) await beat(5000);
        expect(latest(me.msgs).activePlayerId).toBe(target);
        // Nothing happens on its own: it's stuck, like a turn whose player walked off.
        const before = latest(me.msgs).turnStartedAt;
        for (let i = 0; i < 10; i++) await beat(10_000);
        s = latest(me.msgs);
        expect(s.activePlayerId).toBe(target);
        expect(s.turnStartedAt).toBe(before);
        expect(s.vote ?? null).toBeNull();

        // The host marks them away: the group (just the host here) votes, and the game moves on.
        me.ws.send(JSON.stringify({ type: 'SET_AUTO_PLAY', targetPlayerId: target, enabled: true }));
        await until(() => latest(me.msgs)?.vote);
        expect(latest(me.msgs).vote).toBeTruthy();
        for (let i = 0; i < 10 && latest(me.msgs)?.activePlayerId === target; i++) await beat(10_000);
        expect(latest(me.msgs).activePlayerId).not.toBe(target);

        // Brought back, it's a bot that plays again (and no longer away).
        me.ws.send(JSON.stringify({ type: 'DEMO_BOT_AFK', targetPlayerId: target, afk: false }));
        await until(() => latest(me.msgs)?.players.find((p: any) => p.id === target)?.isBot);
        s = latest(me.msgs);
        expect(s.players.find((p: any) => p.id === target).autoPlay).toBeFalsy();
        for (let i = 0; i < 200 && latest(me.msgs)?.status !== 'ENDED'; i++) await beat(5000);
        expect(latest(me.msgs).status).toBe('ENDED');
        expect(me.msgs.filter(m => m.type === 'ERROR')).toEqual([]);
        void clock;
    }, 60_000);

    it('a stopped host demo is an ordinary lobby again', async () => {
        const { me, beat } = await setup('demo-hosting-stop');
        await beat(2600);
        me.ws.send(JSON.stringify({ type: 'STOP_DEMO' }));
        await until(() => latest(me.msgs)?.demoMode === false);
        const s = latest(me.msgs);
        expect(s.demoHosting ?? null).toBeNull();
        // Said plainly, in the host's own words.
        expect(s.events.some((e: any) => e.message === 'Robin ended the practice game.')).toBe(true);
        expect(s.demoStopReason).toBe('The practice game was ended.');
        expect(s.practice ?? null).toBeNull();
        const bots = s.players.filter((p: any) => p.isBot).length;
        await beat(20_000);
        expect(latest(me.msgs).players.filter((p: any) => p.isBot).length).toBe(bots); // nobody else arrives
    });
});
