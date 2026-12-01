import { env, runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import { PROTOCOL } from '../shared/version';
import { describe, it, expect } from 'vitest';
import type { GameState } from '../worker/gameState';

// "Play with a friend": a bot hosts, real people join by the invite link, and the countdown waits
// until everyone has a gift and has said they're ready. Whoever set it up can start without waiting.
describe('practice game with a friend', () => {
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
        me.ws.send(JSON.stringify({ type: 'START_DEMO', as: 'friends' }));
        await until(() => latest(me.msgs)?.demoMode);
        const beat = async (ms: number) => {
            const n = me.msgs.length;
            clock.now += ms;
            await runDurableObjectAlarm(stub);
            await until(() => me.msgs.length > n, 500);
        };
        return { stub, me, clock, beat };
    };

    it('waits for everyone to be ready, and holds the start for someone who walks in late', async () => {
        const { stub, me, clock, beat } = await setup('demo-friends-ready');
        let s = latest(me.msgs);
        expect(s.status).toBe('LOBBY');
        expect(s.players.find((p: any) => p.isAdmin).isBot).toBe(true);
        expect(s.demoLobby).toMatchObject({ withFriends: true, readyIds: [], canStartNow: true, startsAt: null });

        // A buddy opens the invite link and joins as a real player.
        const buddy = await open(stub, 'Sam');
        await until(() => latest(buddy.msgs)?.demoLobby);
        expect(latest(buddy.msgs).demoLobby.canStartNow).toBe(false); // only Robin set it up

        // Ready needs a gift first.
        me.ws.send(JSON.stringify({ type: 'DEMO_READY', ready: true }));
        await until(() => me.msgs.some(m => m.type === 'ERROR'));
        expect(me.msgs.find(m => m.type === 'ERROR').message).toContain('Add your gift first');

        // Both gifts in: still no countdown. A saved gift isn't "ready".
        me.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: 'a jar of pickles' }));
        buddy.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: 'a rubber duck' }));
        await until(() => latest(me.msgs)?.gifts.length >= 4);
        for (let i = 0; i < 3; i++) await beat(3000);
        expect(latest(me.msgs).demoLobby.startsAt).toBeNull();

        // Robin is ready; Sam isn't yet.
        me.ws.send(JSON.stringify({ type: 'DEMO_READY', ready: true }));
        await until(() => latest(me.msgs)?.demoLobby?.readyIds?.includes(me.id));
        expect(latest(me.msgs).demoLobby.startsAt).toBeNull();

        // Sam is ready: the countdown starts.
        buddy.ws.send(JSON.stringify({ type: 'DEMO_READY', ready: true }));
        await until(() => latest(me.msgs)?.demoLobby?.startsAt);
        expect(latest(me.msgs).demoLobby.startsAt).toBe(clock.now + 10_000);

        // Someone else walks in mid-countdown: it's held so they can add a gift.
        await beat(3000);
        const late = await open(stub, 'Kim');
        await until(() => latest(me.msgs)?.demoLobby?.startsAt === null);
        s = latest(me.msgs);
        expect(s.demoLobby.startsAt).toBeNull();
        expect(s.events.some((e: any) => e.message.includes('Kim just walked in'))).toBe(true);
        const botsSoFar = s.players.filter((p: any) => p.isBot).length;
        expect(botsSoFar + s.demoLobby.waitingSeats).toBe(4); // nobody lost: arrived bots stay, the rest still to come

        // Kim adds a gift and says ready: the countdown runs again, and the game starts.
        late.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: 'a mug' }));
        await until(() => latest(late.msgs)?.players.find((p: any) => p.id === late.id)?.hasGift);
        late.ws.send(JSON.stringify({ type: 'DEMO_READY', ready: true }));
        await until(() => latest(me.msgs)?.demoLobby?.startsAt);
        for (let i = 0; i < 12 && latest(me.msgs)?.status === 'LOBBY'; i++) await beat(1000);
        s = latest(me.msgs);
        expect(s.status).toBe('PLAYING');
        expect(s.players.filter((p: any) => !p.isBot)).toHaveLength(3);
        expect(s.players.filter((p: any) => p.isBot)).toHaveLength(4);
        expect(s.gifts).toHaveLength(7);
    });

    it('lets whoever set it up start without waiting, lending a gift to anyone without one', async () => {
        const { stub, me, beat } = await setup('demo-friends-override');
        const buddy = await open(stub, 'Sam');
        await until(() => latest(me.msgs)?.players.length === 4);

        // Sam can't skip the wait.
        buddy.ws.send(JSON.stringify({ type: 'DEMO_START_NOW' }));
        await until(() => buddy.msgs.some(m => m.type === 'ERROR'));
        expect(buddy.msgs.find(m => m.type === 'ERROR').message).toContain('Only whoever set up');

        // Robin says go, though nobody has a gift or is ready.
        me.ws.send(JSON.stringify({ type: 'DEMO_START_NOW' }));
        await until(() => latest(me.msgs)?.demoLobby?.startsAt);
        for (let i = 0; i < 12 && latest(me.msgs)?.status === 'LOBBY'; i++) await beat(1000);
        const s = latest(me.msgs);
        expect(s.status).toBe('PLAYING');
        expect(s.gifts).toHaveLength(s.players.length); // Robin and Sam were lent gifts
        expect(s.events.some((e: any) => e.message.includes('came without a gift'))).toBe(true);
    });

    it('a solo guest demo still starts on your gift, without a ready step', async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('demo-friends-solo'));
        const me = await open(stub, 'Robin', 'create');
        me.ws.send(JSON.stringify({ type: 'START_DEMO', as: 'guest' }));
        await until(() => latest(me.msgs)?.demoMode);
        expect(latest(me.msgs).demoLobby.withFriends).toBeUndefined();
        // The log tells it in story order: the bot host set it up, its guests came, then you walked in.
        const story = latest(me.msgs).events.map((e: any) => e.message);
        expect(story[0]).toMatch(/^\w+ set up the game\.$/);
        expect(story[2]).toMatch(/^\w+ joined the game\.$/);
        expect(story[story.length - 1]).toBe('Robin joined the game.');
        // ...over a few minutes, not all in the same second, and never in the future.
        const times = latest(me.msgs).events.map((e: any) => e.timestamp);
        expect(times).toEqual([...times].sort((a: number, b: number) => a - b));
        expect(times[times.length - 1] - times[0]).toBeGreaterThan(60_000);
        me.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: 'a jar of pickles' }));
        await until(() => latest(me.msgs)?.demoLobby?.startsAt);
        expect(latest(me.msgs).demoLobby.startsAt).not.toBeNull();
        me.ws.send(JSON.stringify({ type: 'DEMO_READY', ready: true }));
        await until(() => me.msgs.some(m => m.type === 'ERROR'));
        expect(me.msgs.find(m => m.type === 'ERROR').message).toContain('nothing to be ready for');
    });
});
