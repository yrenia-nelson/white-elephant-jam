import { env, runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import { PROTOCOL } from '../shared/version';
import { describe, it, expect, beforeEach } from 'vitest';
import { GameLogic } from '../worker/gameLogic';
import { GameState, detailsChangeLine } from '../worker/gameState';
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

    it('a robbed player who is last to play can\'t be sent to the back, and the final swap stays with the first mover', () => {
        g.unwrapGift('a', wrapped(g)[0].id);
        g.unwrapGift('b', wrapped(g)[0].id);
        const aGift = g.gifts.find(x => x.ownerId === 'a')!;
        g.stealGift('c', aGift.id);
        expect(g.activePlayerId).toBe('a');
        // Nobody else is waiting: "go last" would just hand the turn straight back.
        expect(() => g.deferTurn('a')).toThrow(/Nobody else is waiting/);
        // ...and a can't take the gift straight back.
        expect(g.isStealable('a', aGift)).toBe(false);
        g.unwrapGift('a', wrapped(g)[0].id);
        expect(g.status).toBe('FINAL_STEAL');
        expect(g.activePlayerId).toBe('a');
    });

    it('the final swap goes to whoever moved first even if they were moved to the back later', () => {
        g.unwrapGift('a', wrapped(g)[0].id);
        const aGift = g.gifts.find(x => x.ownerId === 'a')!;
        g.stealGift('b', aGift.id); // a robbed, b holds a's gift; c still waiting
        g.deferTurn('a'); // order becomes b, c, a
        expect(g.turnOrder[0]).toBe('b');
        g.unwrapGift('c', wrapped(g)[0].id);
        g.unwrapGift('a', wrapped(g)[0].id);
        expect(g.status).toBe('FINAL_STEAL');
        expect(g.activePlayerId).toBe('a');
    });

    it('only hosts can move a turn along, unless the turn is stuck (override)', () => {
        expect(() => g.deferTurn('c')).toThrow(/Only a host or co-host/);
        g.deferTurn('c', true);
        expect(g.activePlayerId).toBe('b');
    });

    it('auto-play: anyone can step away themselves; others need host powers or a stuck turn', () => {
        g.setAutoPlay('c', 'c', true);
        expect(g.players.get('c')!.autoPlay).toBe(true);
        expect(() => g.setAutoPlay('c', 'b', true)).toThrow(/Only a host or co-host/);
        expect(() => g.setAutoPlay('c', 'b', true, true)).toThrow(/Only a host or co-host/); // b isn't up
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
        expect(() => lobby.removePlayer('y', 'x')).toThrow(/Only a host or co-host/);
        expect(() => lobby.removePlayer('x', 'h')).toThrow(/host/);
        lobby.removePlayer('x', 'y');
        expect(lobby.players.has('y')).toBe(false);
        expect(lobby.gifts.map(x => x.submittedById)).toEqual(['h', 'x']);
        lobby.startGame(undefined, 'h'); // a gift per player again: a normal start works
        expect(lobby.status).toBe('PLAYING');
        expect(() => lobby.removePlayer('h', 'x')).toThrow(/Mark them away/);
    });

    it('lists the moves an away player could make, including swaps on the final turn', () => {
        expect(g.moveOptions()).toEqual([{ id: 'unwrap', kind: 'unwrap' }]);
        g.unwrapGift('a', wrapped(g)[0].id);
        const aGift = g.gifts.find(x => x.ownerId === 'a')!;
        expect(g.moveOptions().map(o => o.id)).toEqual(['unwrap', `steal:${aGift.id}`]);
        expect(g.applyMoveOption(`steal:${aGift.id}`)).toBe(true);
        expect(aGift.ownerId).toBe('b');
        expect(g.applyMoveOption('steal:nope')).toBe(false);
        playToEnd(g);
        expect(g.status).toBe('ENDED');
    });

    it('undo puts gifts and turns back but keeps the activity log', () => {
        const before = g.moveState();
        g.unwrapGift('a', wrapped(g)[0].id);
        const events = g.events.length;
        g.restoreMoveState(before);
        expect(g.activePlayerId).toBe('a');
        expect(wrapped(g)).toHaveLength(3);
        expect(g.events).toHaveLength(events);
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
    /** Waits for a condition instead of a fixed time (fixed waits are flaky when the whole suite runs at once). */
    const until = async (check: () => unknown, timeoutMs = 3000) => {
        for (const start = Date.now(); !(await check()) && Date.now() - start < timeoutMs;) await wait(20);
    };
    const open = async (stub: DurableObjectStub, name: string, playerToken?: string) => {
        const resp = await stub.fetch('http://localhost/', { headers: { Upgrade: 'websocket' } });
        const ws = resp.webSocket!;
        ws.accept();
        const msgs: any[] = [];
        const closes: number[] = [];
        ws.addEventListener('message', (e: any) => { msgs.push(JSON.parse(e.data as string)); });
        ws.addEventListener('close', (e: any) => { closes.push(e.code); });
        ws.send(JSON.stringify({ type: 'JOIN', protocol: PROTOCOL, name, playerToken }));
        await until(() => msgs.some(m => m.type === 'JOINED' || m.type === 'ERROR'), 1500);
        if (msgs.some(m => m.type === 'JOINED')) await until(() => latest(msgs));
        const joined = msgs.find(m => m.type === 'JOINED');
        return { ws, msgs, closes, id: joined?.playerId as string, token: joined?.playerToken as string };
    };
    const startThree = async (name: string, rule?: 'SET_NO_OWN_GIFT' | 'SET_BOOMERANG') => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName(name));
        const host = await open(stub, 'Host');
        const bob = await open(stub, 'Bob');
        const cat = await open(stub, 'Cat');
        for (const p of [host, bob, cat]) { p.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: `from ${p.id}` })); p.ws.send(JSON.stringify({ type: 'SET_READY' })); }
        await until(() => latest(host.msgs)?.gifts.length === 3);
        if (rule) host.ws.send(JSON.stringify({ type: rule, on: true }));
        host.ws.send(JSON.stringify({ type: 'START_GAME', turnOrder: [bob.id, cat.id, host.id] }));
        await until(() => [host, bob, cat].every(p => latest(p.msgs)?.status === 'PLAYING'));
        return { stub, host, bob, cat };
    };

    it('the other players vote on an away player\'s move; it happens as soon as everyone has voted', async () => {
        const { host, bob, cat } = await startThree('recovery-vote');
        expect(latest(host.msgs).activePlayerId).toBe(bob.id);
        host.ws.send(JSON.stringify({ type: 'SET_AUTO_PLAY', targetPlayerId: bob.id, enabled: true }));
        await until(() => latest(cat.msgs)?.vote && latest(bob.msgs)?.vote);
        const vote = latest(cat.msgs).vote;
        expect(vote.forPlayerId).toBe(bob.id);
        expect(vote.canVote).toBe(true);
        expect(vote.voterCount).toBe(2);
        expect(vote.options.map((o: any) => o.id)).toEqual(['unwrap']);
        // Bob (away) can't vote on their own move.
        const voteId = vote.id;
        bob.ws.send(JSON.stringify({ type: 'VOTE', voteId, optionId: 'unwrap' }));
        await until(() => bob.msgs.some(m => m.type === 'ERROR'));
        expect(bob.msgs.filter(m => m.type === 'ERROR').at(-1)?.message).toMatch(/cannot vote/);
        host.ws.send(JSON.stringify({ type: 'VOTE', voteId, optionId: 'unwrap' }));
        await until(() => latest(cat.msgs)?.vote?.tally?.unwrap === 1 && latest(host.msgs)?.vote?.myBallot);
        expect(latest(cat.msgs).vote.tally).toEqual({ unwrap: 1 });
        expect(latest(host.msgs).vote.myBallot).toBe('unwrap');
        cat.ws.send(JSON.stringify({ type: 'VOTE', voteId, optionId: 'unwrap' }));
        await until(() => latest(host.msgs)?.gifts.some((g: any) => g.ownerId === bob.id));
        const s = latest(host.msgs);
        expect(s.gifts.filter((g: any) => g.ownerId === bob.id)).toHaveLength(1);
        expect(s.events.some((e: any) => e.type === 'VOTED_FOR' && /2 of 2 votes/.test(e.message))).toBe(true);
        // A late (double-clicked) ballot for that vote doesn't count toward any later one.
        host.ws.send(JSON.stringify({ type: 'VOTE', voteId, optionId: 'unwrap' }));
        await until(() => host.msgs.some(m => m.type === 'ERROR'));
        expect(host.msgs.filter(m => m.type === 'ERROR').at(-1)?.message).toMatch(/vote is closed/);
        expect(s.vote ?? null).toBeNull(); // Cat is up now and plays for themselves
    });

    it('a rejected or ignored move leaves the away vote running until the alarm plays for them', async () => {
        const { stub, host, bob, cat } = await startThree('away-rejected', 'SET_NO_OWN_GIFT');
        const mine = (p: typeof host) => latest(p.msgs).gifts.find((g: any) => g.submittedById === p.id).id;
        cat.ws.send(JSON.stringify({ type: 'SET_AUTO_PLAY', targetPlayerId: cat.id, enabled: true }));
        await until(() => latest(host.msgs).players.find((p: any) => p.id === cat.id).autoPlay);
        bob.ws.send(JSON.stringify({ type: 'UNWRAP', giftId: mine(host) }));
        await until(() => latest(cat.msgs).vote);
        const voteId = latest(cat.msgs).vote.id;
        cat.ws.send(JSON.stringify({ type: 'UNWRAP', giftId: mine(cat) }));
        await until(() => cat.msgs.some(m => m.type === 'ERROR'));
        expect(cat.msgs.find(m => m.type === 'ERROR')?.message).toMatch(/gift you brought/);
        await runInDurableObject(stub, async (instance: GameState) => {
            expect(instance.game.players.get(cat.id)?.autoPlay).toBe(true);
        });
        const seen = cat.msgs.length;
        cat.ws.send(JSON.stringify({ type: 'PASS' })); // ignored outside the final turn
        await until(() => cat.msgs.length > seen);
        expect(latest(cat.msgs).vote?.id).toBe(voteId);
        await runInDurableObject(stub, async (instance: GameState) => {
            (instance as any).vote.endsAt = Date.now() - 1;
            (instance as any).revealUntil = 0;
        });
        await runDurableObjectAlarm(stub);
        await until(() => latest(host.msgs).activePlayerId === host.id);
        expect(latest(host.msgs).gifts.some((g: any) => g.ownerId === cat.id)).toBe(true);
        expect(latest(host.msgs).players.find((p: any) => p.id === cat.id).autoPlay).toBe(true);
    });

    it('hidden final vote options reach voters but not other away players, and a personal keep cancels the vote', async () => {
        const { host, bob, cat } = await startThree('hidden-vote');
        host.ws.send(JSON.stringify({ type: 'SET_GIVERS_ON_OPEN', on: false }));
        await until(() => latest(bob.msgs).giversOnOpen === false);
        for (const [p, giver] of [[bob, cat], [cat, host], [host, bob]]) {
            await until(() => latest(p.msgs).activePlayerId === p.id);
            const giftId = latest(giver.msgs).gifts.find((g: any) => g.submittedById === giver.id).id;
            p.ws.send(JSON.stringify({ type: 'UNWRAP', giftId }));
        }
        await until(() => latest(host.msgs).status === 'FINAL_STEAL');
        for (const p of [cat, bob]) host.ws.send(JSON.stringify({ type: 'SET_AUTO_PLAY', targetPlayerId: p.id, enabled: true }));
        await until(() => latest(host.msgs).vote && latest(bob.msgs).vote && latest(cat.msgs).players.find((p: any) => p.id === bob.id).autoPlay);
        expect(latest(host.msgs).vote.options.map((o: any) => o.id)).toEqual(['keep', `steal:${latest(bob.msgs).swapTargets[0]}`]);
        expect(latest(cat.msgs).vote).toBeNull();
        expect(latest(cat.msgs).swapTargets).toBeUndefined();
        bob.ws.send(JSON.stringify({ type: 'PASS' }));
        await until(() => latest(host.msgs).status === 'ENDED');
        const end = latest(host.msgs);
        expect(end.events.at(-1).type).toBe('PASSED_FINAL');
        expect(end.players.find((p: any) => p.id === bob.id).autoPlay).toBeUndefined();
        expect(end.vote).toBeNull();
    });

    it('a host confirmation cannot cross into the same player’s reverse turn without a timer', async () => {
        const { host, bob, cat } = await startThree('stale-pick', 'SET_BOOMERANG');
        for (const p of [bob, cat]) {
            await until(() => latest(p.msgs).activePlayerId === p.id);
            p.ws.send(JSON.stringify({ type: 'UNWRAP', giftId: latest(p.msgs).gifts.find((g: any) => g.submittedById === p.id).id }));
        }
        await until(() => latest(host.msgs).activePlayerId === host.id);
        const s = latest(host.msgs);
        const pick = { type: 'PICK_NOW', targetPlayerId: host.id };
        host.ws.send(JSON.stringify({ type: 'UNWRAP', giftId: s.gifts.find((g: any) => !g.isUnwrapped).id }));
        await until(() => latest(host.msgs).status === 'FINAL_STEAL');
        const reverse = latest(host.msgs);
        expect(reverse.activePlayerId).toBe(host.id);
        expect(reverse.turnTimer?.current).toBeFalsy();
        expect(reverse.turnStartedAt).toBeGreaterThan(s.turnStartedAt);
        host.ws.send(JSON.stringify({ ...pick, turnStartedAt: s.turnStartedAt }));
        host.ws.send(JSON.stringify(pick));
        await until(() => host.msgs.filter(m => m.type === 'ERROR').length === 2);
        expect(host.msgs.filter(m => m.type === 'ERROR').map(m => m.message)).toEqual([
            expect.stringMatching(/turn changed/), expect.stringMatching(/turn changed/),
        ]);
        expect(latest(host.msgs).activePlayerId).toBe(host.id);
        host.ws.send(JSON.stringify({ ...pick, turnStartedAt: reverse.turnStartedAt }));
        await until(() => latest(host.msgs).activePlayerId === cat.id);
        expect(latest(host.msgs).events.at(-1).type).toBe('PASSED_FINAL');
    });

    it('the group can vote to steal for an away player, and the most votes wins', async () => {
        const { stub, host, bob, cat } = await startThree('recovery-vote-steal');
        bob.ws.send(JSON.stringify({ type: 'UNWRAP', giftId: latest(bob.msgs).gifts.find((g: any) => !g.isUnwrapped).id }));
        await until(() => latest(cat.msgs)?.gifts.some((g: any) => g.ownerId === bob.id));
        const bobGift = latest(cat.msgs).gifts.find((g: any) => g.ownerId === bob.id);
        cat.ws.send(JSON.stringify({ type: 'SET_AUTO_PLAY', targetPlayerId: cat.id, enabled: true })); // "Step away"
        await until(() => latest(host.msgs)?.vote && latest(bob.msgs)?.vote);
        const steal = `steal:${bobGift.id}`;
        expect(latest(host.msgs).vote.options.map((o: any) => o.id)).toEqual(['unwrap', steal]);
        bob.ws.send(JSON.stringify({ type: 'VOTE', voteId: latest(bob.msgs).vote.id, optionId: steal }));
        await until(() => latest(host.msgs)?.vote?.tally?.[steal] === 1);
        // Only one of two voters voted: the clock decides (and Bob's unwrap has finished showing).
        await runInDurableObject(stub, async (instance: GameState) => {
            (instance as any).vote.endsAt = Date.now() - 1;
            (instance as any).revealUntil = 0;
        });
        await runDurableObjectAlarm(stub);
        await until(() => latest(host.msgs)?.gifts.find((g: any) => g.id === bobGift.id)?.ownerId === cat.id);
        const s = latest(host.msgs);
        expect(s.gifts.find((g: any) => g.id === bobGift.id).ownerId).toBe(cat.id);
        expect(s.activePlayerId).toBe(bob.id); // robbed, so Bob goes next
    });

    it.each(['votes', 'leaves'])("the last voter %s during a reveal, and the vote goes through as soon as it ends", async action => {
        const { stub, host, bob, cat } = await startThree(`recovery-vote-during-reveal-${action}`);
        bob.ws.send(JSON.stringify({ type: 'UNWRAP', giftId: latest(bob.msgs).gifts.find((g: any) => !g.isUnwrapped).id }));
        await until(() => latest(cat.msgs)?.gifts.some((g: any) => g.ownerId === bob.id));
        cat.ws.send(JSON.stringify({ type: 'SET_AUTO_PLAY', targetPlayerId: cat.id, enabled: true }));
        await until(() => latest(host.msgs)?.vote && latest(bob.msgs)?.vote);
        const voteId = latest(host.msgs).vote.id;
        const ballot = JSON.stringify({ type: 'VOTE', voteId, optionId: 'unwrap' });
        host.ws.send(ballot);
        await until(() => latest(host.msgs)?.vote?.tally?.unwrap === 1);
        await runInDurableObject(stub, async (instance: GameState, state) => {
            // One ballot is still missing. No reason to wake at the end of this reveal yet.
            expect(await state.storage.getAlarm()).toBeGreaterThan((instance as any).revealUntil);
        });
        if (action === 'leaves') bob.ws.close();
        else bob.ws.send(ballot);
        const count = action === 'leaves' ? 1 : 2;
        await until(() => latest(host.msgs)?.vote?.voterCount === count && latest(host.msgs)?.vote?.tally?.unwrap === count);
        // Bob's gift is still opening on everyone's screen: no move yet.
        expect(latest(host.msgs).vote?.tally?.unwrap).toBe(count);
        expect(latest(host.msgs).gifts.some((g: any) => g.ownerId === cat.id)).toBe(false);
        await runInDurableObject(stub, async (instance: GameState, state) => {
            const room = instance as any;
            expect(await state.storage.getAlarm()).toBe(room.revealEndsAt());
            room.revealUntil += 2000; // the opener is still ripping at the first wake
        });
        await runDurableObjectAlarm(stub);
        await runInDurableObject(stub, async (instance: GameState, state) => {
            const room = instance as any;
            expect(await state.storage.getAlarm()).toBe(room.revealEndsAt());
            room.revealUntil = 0;
        });
        await runDurableObjectAlarm(stub);
        await until(() => latest(host.msgs)?.gifts.some((g: any) => g.ownerId === cat.id));
        expect(latest(host.msgs).events.some((e: any) => e.type === 'VOTED_FOR' && e.message.includes(`${count} of ${count} vote`))).toBe(true);
    });

    it('with nobody voting, the game opens a gift for the away player when time is up', async () => {
        const { stub, host, bob } = await startThree('recovery-vote-timeout');
        host.ws.send(JSON.stringify({ type: 'SET_AUTO_PLAY', targetPlayerId: bob.id, enabled: true }));
        await until(() => latest(host.msgs)?.vote);
        await runInDurableObject(stub, async (instance: GameState) => {
            (instance as any).vote.endsAt = Date.now() - 1;
        });
        const seen0 = host.msgs.length;
        await runDurableObjectAlarm(stub);
        await until(() => host.msgs.length > seen0);
        const s = latest(host.msgs);
        expect(s.gifts.filter((g: any) => g.ownerId === bob.id)).toHaveLength(1);
        expect(s.events.some((e: any) => e.type === 'VOTED_FOR' && /Nobody voted/.test(e.message))).toBe(true);
    });

    it('hosts can undo the last move; others cannot, and only hosts see what can be undone', async () => {
        const { host, bob, cat } = await startThree('recovery-undo');
        const giftId = latest(bob.msgs).gifts.find((g: any) => !g.isUnwrapped).id;
        bob.ws.send(JSON.stringify({ type: 'UNWRAP', giftId }));
        await until(() => latest(host.msgs)?.undoLabel && latest(cat.msgs)?.gifts.some((g: any) => g.isUnwrapped));
        expect(latest(host.msgs).undoLabel).toBe('Bob unwrapped a gift.');
        expect(latest(cat.msgs).undoLabel ?? null).toBeNull();
        cat.ws.send(JSON.stringify({ type: 'UNDO' }));
        await until(() => cat.msgs.some(m => m.type === 'ERROR'));
        expect(cat.msgs.filter(m => m.type === 'ERROR').at(-1)?.message).toMatch(/Only a host or co-host/);
        host.ws.send(JSON.stringify({ type: 'UNDO' }));
        await until(() => latest(host.msgs)?.events.at(-1)?.message?.startsWith('Host undid'));
        const s = latest(host.msgs);
        expect(s.activePlayerId).toBe(bob.id);
        expect(s.gifts.every((g: any) => !g.isUnwrapped && !g.ownerId)).toBe(true);
        expect(s.events.at(-1).message).toBe('Host undid: Bob unwrapped a gift.');
        expect(s.undoLabel ?? null).toBeNull(); // one level only
    });

    it('undo can take back the final move that ended the game', async () => {
        const { host, bob, cat } = await startThree('recovery-undo-final');
        for (const [n, p] of [bob, cat, host].entries()) {
            p.ws.send(JSON.stringify({ type: 'UNWRAP', giftId: latest(p.msgs).gifts.find((g: any) => !g.isUnwrapped).id }));
            await until(() => [host, bob, cat].every(q => latest(q.msgs)?.gifts.filter((g: any) => g.isUnwrapped).length === n + 1));
        }
        expect(latest(host.msgs).status).toBe('FINAL_STEAL');
        bob.ws.send(JSON.stringify({ type: 'PASS' }));
        await until(() => latest(host.msgs)?.status === 'ENDED');
        expect(latest(host.msgs).status).toBe('ENDED');
        host.ws.send(JSON.stringify({ type: 'UNDO' }));
        await until(() => latest(bob.msgs)?.status === 'FINAL_STEAL');
        const s = latest(bob.msgs);
        expect(s.status).toBe('FINAL_STEAL');
        expect(s.activePlayerId).toBe(bob.id);
    });

    it('a stuck turn can be moved along by any player once the host is unresponsive', async () => {
        const { stub, bob, cat } = await startThree('recovery-anyone-nudge');
        const before0 = cat.msgs.filter(m => m.type === 'ERROR').length;
        cat.ws.send(JSON.stringify({ type: 'DEFER_TURN' }));
        await until(() => cat.msgs.filter(m => m.type === 'ERROR').length > before0);
        expect(cat.msgs.filter(m => m.type === 'ERROR').at(-1)?.message).toMatch(/Only a host or co-host/);
        await runInDurableObject(stub, async (instance: GameState) => {
            (instance as any).game.turnStartedAt = Date.now() - ANYONE_CAN_NUDGE_MS - 1000;
        });
        const seen1 = cat.msgs.length;
        cat.ws.send(JSON.stringify({ type: 'SET_AUTO_PLAY', targetPlayerId: bob.id, enabled: true }));
        await until(() => cat.msgs.length > seen1);
        expect(latest(cat.msgs).players.find((p: any) => p.id === bob.id).autoPlay).toBe(true);
    });

    it('coming back takes a player off auto-play', async () => {
        const { stub, host, cat } = await startThree('recovery-come-back');
        host.ws.send(JSON.stringify({ type: 'SET_AUTO_PLAY', targetPlayerId: cat.id, enabled: true }));
        await until(() => latest(host.msgs)?.players.find((p: any) => p.id === cat.id)?.autoPlay);
        cat.ws.close();
        await until(() => latest(host.msgs)?.connectedPlayerIds && !latest(host.msgs).connectedPlayerIds.includes(cat.id));
        const back = await open(stub, 'Cat', cat.token);
        await until(() => {
            const me = latest(back.msgs)?.players.find((p: any) => p.id === cat.id);
            return me && me.autoPlay !== true;
        });
        expect(back.id).toBe(cat.id);
        expect(latest(back.msgs).players.find((p: any) => p.id === cat.id).autoPlay).toBeUndefined();
    });

    it('when every host is gone for a while, a connected player stands in as host', async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('recovery-stand-in'));
        const host = await open(stub, 'Host');
        const bob = await open(stub, 'Bob');
        await open(stub, 'Cat');
        host.ws.close();
        // Wait until the server has noticed the host left.
        for (let i = 0; i < 100; i++) {
            const noticed = await runInDurableObject(stub, async (instance: GameState) => (instance as any).hostsAwaySince !== null);
            if (noticed) break;
            await wait(20);
        }
        await runInDurableObject(stub, async (instance: GameState) => {
            const inst = instance as any;
            expect(inst.hostsAwaySince).not.toBeNull();
            inst.hostsAwaySince = Date.now() - STAND_IN_HOST_AFTER_MS - 1000;
        });
        await runDurableObjectAlarm(stub);
        await until(() => latest(bob.msgs)?.coAdminIds?.length);
        const s = latest(bob.msgs);
        expect(s.coAdminIds).toEqual([bob.id]); // Bob joined before Cat
        expect(s.events.at(-1).type).toBe('STAND_IN_HOST');
        // A stand-in can keep the game going but can't get other people's personal links.
        bob.ws.send(JSON.stringify({ type: 'SEAT_LINK', targetPlayerId: s.players.find((p: any) => p.name === 'Cat').id }));
        await until(() => bob.msgs.some(m => m.type === 'ERROR'));
        expect(bob.msgs.filter(m => m.type === 'ERROR').at(-1)?.message).toMatch(/a co-host that the host chose/);
    });

    it('the host can remove a lobby player, who is disconnected and cannot sneak back with the old token', async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('recovery-remove'));
        const host = await open(stub, 'Host');
        const gone = await open(stub, 'Ghost');
        const seen2 = host.msgs.length;
        gone.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: 'boo' }));
        await until(() => host.msgs.length > seen2);
        const seen3 = host.msgs.length;
        host.ws.send(JSON.stringify({ type: 'REMOVE_PLAYER', targetPlayerId: gone.id }));
        await until(() => host.msgs.length > seen3);
        const s = latest(host.msgs);
        expect(s.players.map((p: any) => p.name)).toEqual(['Host']);
        expect(s.gifts).toHaveLength(0);
        expect(gone.closes).toContain(4002);
        const again = await open(stub, 'Ghost', gone.token);
        expect(again.id).not.toBe(gone.id); // a fresh seat, not the removed one
    });

    it('personal links: the token alone signs a player back in; only hosts get others\' links', async () => {
        const { stub, host, bob, cat } = await startThree('seat-links');
        const before1 = cat.msgs.filter(m => m.type === 'ERROR').length;
        cat.ws.send(JSON.stringify({ type: 'SEAT_LINK', targetPlayerId: bob.id }));
        await until(() => cat.msgs.filter(m => m.type === 'ERROR').length > before1);
        expect(cat.msgs.filter(m => m.type === 'ERROR').at(-1)?.message).toMatch(/Only a host or co-host/);
        const before2 = host.msgs.filter(m => m.type === 'SEAT_LINK').length;
        host.ws.send(JSON.stringify({ type: 'SEAT_LINK', targetPlayerId: bob.id }));
        await until(() => host.msgs.filter(m => m.type === 'SEAT_LINK').length > before2);
        const link = host.msgs.filter(m => m.type === 'SEAT_LINK').at(-1);
        expect(link).toEqual({ type: 'SEAT_LINK', playerId: bob.id, token: bob.token });
        // A new device with just the token (no name) gets Bob's seat mid-game; the old one is closed.
        const phone = await open(stub, '', link.token);
        expect(phone.id).toBe(bob.id);
        expect(phone.msgs.find(m => m.type === 'JOINED').name).toBe('Bob');
        await until(() => bob.closes.length);
        expect(bob.closes).toContain(4001);
    });

    it('a co-host cannot get the host\'s link, and a new link retires the old one', async () => {
        const { stub, host, bob, cat } = await startThree('seat-links-regen');
        const seen4 = cat.msgs.length;
        host.ws.send(JSON.stringify({ type: 'SET_CO_ADMIN', targetPlayerId: cat.id, enabled: true }));
        await until(() => cat.msgs.length > seen4);
        const before3 = cat.msgs.filter(m => m.type === 'ERROR').length;
        cat.ws.send(JSON.stringify({ type: 'SEAT_LINK', targetPlayerId: host.id }));
        await until(() => cat.msgs.filter(m => m.type === 'ERROR').length > before3);
        expect(cat.msgs.filter(m => m.type === 'ERROR').at(-1)?.message).toMatch(/Only the host/);
        const before4 = cat.msgs.filter(m => m.type === 'SEAT_LINK').length;
        cat.ws.send(JSON.stringify({ type: 'SEAT_LINK', targetPlayerId: bob.id, regenerate: true }));
        await until(() => cat.msgs.filter(m => m.type === 'SEAT_LINK').length > before4);
        const fresh = cat.msgs.filter(m => m.type === 'SEAT_LINK').at(-1).token;
        expect(fresh).not.toBe(bob.token);
        await until(() => bob.closes.length);
        expect(bob.closes).toContain(4004); // CloseCode.LINK_REPLACED
        const stale = await open(stub, '', bob.token);
        expect(stale.id).toBeUndefined();
        expect(stale.msgs.find(m => m.type === 'ERROR').message).toMatch(/does not work now/);
        const back = await open(stub, '', fresh);
        expect(back.id).toBe(bob.id);
    });

    it('making your own new link keeps this device signed in', async () => {
        const { stub, bob } = await startThree('seat-links-self');
        const before5 = bob.msgs.filter(m => m.type === 'SEAT_LINK').length;
        bob.ws.send(JSON.stringify({ type: 'SEAT_LINK', targetPlayerId: bob.id, regenerate: true }));
        await until(() => bob.msgs.filter(m => m.type === 'SEAT_LINK').length > before5);
        const fresh = bob.msgs.filter(m => m.type === 'SEAT_LINK').at(-1).token;
        expect(fresh).not.toBe(bob.token);
        expect(bob.closes).toHaveLength(0);
        bob.ws.send(JSON.stringify({ type: 'PING' }));
        const again = await open(stub, '', fresh);
        expect(again.id).toBe(bob.id);
    });

    it('hosts can save a seat for someone; only that person\'s link claims it', async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('seats-hosted'));
        const host = await open(stub, 'Host');
        const guest = await open(stub, 'Guest');
        const before6 = guest.msgs.filter(m => m.type === 'ERROR').length;
        guest.ws.send(JSON.stringify({ type: 'ADD_SEAT', name: 'Nana' }));
        await until(() => guest.msgs.filter(m => m.type === 'ERROR').length > before6);
        expect(guest.msgs.filter(m => m.type === 'ERROR').at(-1)?.message).toMatch(/Only a host or co-host/);
        const before7 = host.msgs.filter(m => m.type === 'SEAT_LINK').length;
        host.ws.send(JSON.stringify({ type: 'ADD_SEAT', name: 'Nana' }));
        await until(() => host.msgs.filter(m => m.type === 'SEAT_LINK').length > before7);
        const link = host.msgs.filter(m => m.type === 'SEAT_LINK').at(-1);
        const nana = latest(host.msgs).players.find((p: any) => p.name === 'Nana');
        expect(nana.id).toBe(link.playerId);
        expect(nana.invited).toBe(true);
        const before8 = host.msgs.filter(m => m.type === 'ERROR').length;
        host.ws.send(JSON.stringify({ type: 'ADD_SEAT', name: 'nana' }));
        await until(() => host.msgs.filter(m => m.type === 'ERROR').length > before8);
        expect(host.msgs.filter(m => m.type === 'ERROR').at(-1)?.message).toMatch(/already has that name/);
        // Typing the name doesn't take the seat...
        const imposter = await open(stub, 'Nana');
        expect(imposter.id).toBeUndefined();
        expect(imposter.msgs.find(m => m.type === 'ERROR').message).toMatch(/saved that name/);
        // The host can bring someone's gift along too.
        host.ws.send(JSON.stringify({ type: 'ADD_SEAT', name: 'Grandpa', gift: 'A jar of pickles' }));
        await until(() => latest(host.msgs)?.players.some((p: any) => p.name === 'Grandpa') && latest(host.msgs)?.gifts.length === 1);
        const grandpa = latest(host.msgs).players.find((p: any) => p.name === 'Grandpa');
        expect(latest(host.msgs).gifts).toHaveLength(1);
        const grandpaLink = host.msgs.filter(m => m.type === 'SEAT_LINK').at(-1);
        expect(grandpaLink.playerId).toBe(grandpa.id);
        // ...but the link does, and then the seat is a normal one.
        const real = await open(stub, '', link.token);
        expect(real.id).toBe(nana.id);
        expect(latest(real.msgs).players.find((p: any) => p.id === nana.id).invited).toBeUndefined();
    });

    it('hosts set the gift budget and hand-off notes; everyone sees them, cleaned up', async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('gift-details'));
        const host = await open(stub, 'Host');
        const guest = await open(stub, 'Guest');
        const before9 = guest.msgs.filter(m => m.type === 'ERROR').length;
        guest.ws.send(JSON.stringify({ type: 'SET_DETAILS', budget: '$1', notes: 'hi' }));
        await until(() => guest.msgs.filter(m => m.type === 'ERROR').length > before9);
        expect(guest.msgs.filter(m => m.type === 'ERROR').at(-1)?.message).toMatch(/Only a host or co-host/);
        const seen5 = guest.msgs.length;
        host.ws.send(JSON.stringify({ type: 'SET_DETAILS', budget: '  $25\u200b ', notes: 'Bring it   wrapped. ' + 'x'.repeat(400) }));
        await until(() => guest.msgs.length > seen5);
        const d = latest(guest.msgs).details;
        expect(d.budget).toBe('$25');
        expect(d.notes.startsWith('Bring it wrapped.')).toBe(true);
        expect(Array.from(d.notes).length).toBe(280);
        // The activity says what changed, with long notes cut short.
        const lines = latest(guest.msgs).events.map((e: any) => e.message);
        expect(lines).toContain('Host set the gift budget to $25.');
        expect(lines.find((l: string) => l.startsWith('Host added the gift notes: "Bring it wrapped. xxx'))).toMatch(/…"$/);
    });

    it('activity lines say what the gift details changed to', () => {
        expect(detailsChangeLine('Ann', 'budget', '', '$25')).toBe('Ann set the gift budget to $25.');
        expect(detailsChangeLine('Ann', 'budget', '$25', '$30')).toBe('Ann changed the gift budget from $25 to $30.');
        expect(detailsChangeLine('Ann', 'budget', '$25', '')).toBe('Ann removed the gift budget.');
        expect(detailsChangeLine('Ann', 'notes', '', 'Wrap it.')).toBe('Ann added the gift notes: "Wrap it."');
        expect(detailsChangeLine('Ann', 'notes', 'Wrap it.', 'Bring it wrapped.')).toBe('Ann changed the gift notes: "Bring it wrapped."');
        expect(detailsChangeLine('Ann', 'notes', 'Wrap it.', '')).toBe('Ann removed the gift notes.');
    });

    it('undo and "go last" refuse to act on a move or turn other than the one the host saw', async () => {
        const { host, bob, cat } = await startThree('recovery-stale-target');
        const seen6 = host.msgs.length;
        bob.ws.send(JSON.stringify({ type: 'UNWRAP', giftId: latest(bob.msgs).gifts.find((g: any) => !g.isUnwrapped).id }));
        await until(() => host.msgs.length > seen6);
        const before10 = host.msgs.filter(m => m.type === 'ERROR').length;
        host.ws.send(JSON.stringify({ type: 'UNDO', expectLabel: 'Somebody stole from someone.' }));
        await until(() => host.msgs.filter(m => m.type === 'ERROR').length > before10);
        expect(host.msgs.filter(m => m.type === 'ERROR').at(-1)?.message).toMatch(/last move changed/);
        const before11 = host.msgs.filter(m => m.type === 'ERROR').length;
        host.ws.send(JSON.stringify({ type: 'DEFER_TURN', targetPlayerId: bob.id })); // it's Cat's turn now
        await until(() => host.msgs.filter(m => m.type === 'ERROR').length > before11);
        expect(host.msgs.filter(m => m.type === 'ERROR').at(-1)?.message).toMatch(/turn changed before your action arrived/);
        expect(latest(host.msgs).activePlayerId).toBe(cat.id);
    });

    it('the stuck-turn override can mark someone away but not take them off it', async () => {
        const { stub, host, bob, cat } = await startThree('recovery-override-off');
        host.ws.send(JSON.stringify({ type: 'SET_AUTO_PLAY', targetPlayerId: bob.id, enabled: true }));
        await until(() => latest(host.msgs)?.players.find((p: any) => p.id === bob.id)?.autoPlay);
        await runInDurableObject(stub, async (instance: GameState) => {
            (instance as any).game.turnStartedAt = Date.now() - ANYONE_CAN_NUDGE_MS - 1000;
        });
        const before12 = cat.msgs.filter(m => m.type === 'ERROR').length;
        cat.ws.send(JSON.stringify({ type: 'SET_AUTO_PLAY', targetPlayerId: bob.id, enabled: false }));
        await until(() => cat.msgs.filter(m => m.type === 'ERROR').length > before12);
        expect(cat.msgs.filter(m => m.type === 'ERROR').at(-1)?.message).toMatch(/Only a host or co-host/);
    });

    it('stopping a demo forgets the undo, so it can\'t revive a game whose bots no longer move', async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('recovery-demo-undo'));
        const host = await open(stub, 'Host');
        host.ws.send(JSON.stringify({ type: 'START_DEMO' }));
        await until(() => latest(host.msgs)?.demoMode);
        const demoUpdates = host.msgs.filter(m => m.type === 'STATE_UPDATE').length;
        for (let i = 0; i < 3; i++) await runDurableObjectAlarm(stub);
        await until(() => host.msgs.filter(m => m.type === 'STATE_UPDATE').length > demoUpdates);
        const seen7 = host.msgs.length;
        host.ws.send(JSON.stringify({ type: 'STOP_DEMO' }));
        await until(() => host.msgs.length > seen7);
        const before13 = host.msgs.filter(m => m.type === 'ERROR').length;
        host.ws.send(JSON.stringify({ type: 'UNDO' }));
        await until(() => host.msgs.filter(m => m.type === 'ERROR').length > before13);
        expect(host.msgs.filter(m => m.type === 'ERROR').at(-1)?.message).toMatch(/nothing to undo/);
        expect(latest(host.msgs).status).toBe('ENDED');
    });

    it('live gift details: fields sync per keystroke, show who is editing, and log once per edit', async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('details-live'));
        const host = await open(stub, 'Host');
        const co = await open(stub, 'Co');
        const guest = await open(stub, 'Guest');
        host.ws.send(JSON.stringify({ type: 'SET_CO_ADMIN', targetPlayerId: co.id, enabled: true }));
        await until(() => latest(co.msgs)?.coAdminIds?.includes(co.id));
        const before14 = guest.msgs.filter(m => m.type === 'ERROR').length;
        guest.ws.send(JSON.stringify({ type: 'EDIT_DETAILS', field: 'budget', value: '$1', editing: true }));
        await until(() => guest.msgs.filter(m => m.type === 'ERROR').length > before14);
        expect(guest.msgs.filter(m => m.type === 'ERROR').at(-1)?.message).toMatch(/Only a host or co-host/);

        host.ws.send(JSON.stringify({ type: 'EDIT_DETAILS', field: 'budget', editing: true })); // focus
        host.ws.send(JSON.stringify({ type: 'EDIT_DETAILS', field: 'budget', value: '$2', editing: true }));
        host.ws.send(JSON.stringify({ type: 'EDIT_DETAILS', field: 'budget', value: '$25', editing: true }));
        co.ws.send(JSON.stringify({ type: 'EDIT_DETAILS', field: 'notes', value: 'Bring it', editing: true }));
        await until(() => latest(guest.msgs)?.details?.budget === '$25' && latest(guest.msgs)?.detailsEditors?.notes);
        let s = latest(guest.msgs);
        expect(s.details).toEqual({ budget: '$25', notes: 'Bring it', topic: '' }); // separate fields don't clobber each other
        expect(s.detailsEditors.budget.playerId).toBe(host.id);
        expect(s.detailsEditors.notes.playerId).toBe(co.id);

        host.ws.send(JSON.stringify({ type: 'EDIT_DETAILS', field: 'budget', value: '$25', editing: false })); // blur
        await until(() => !latest(guest.msgs)?.detailsEditors?.budget);
        s = latest(guest.msgs);
        expect(s.detailsEditors.budget).toBeUndefined();
        // One line for the whole edit, saying what it's now.
        expect(s.events.filter((e: any) => e.message === 'Host set the gift budget to $25.')).toHaveLength(1);

        co.ws.close(); // leaving mid-edit clears their indicator
        await until(() => !latest(guest.msgs)?.detailsEditors?.notes);
        expect(latest(guest.msgs).detailsEditors.notes).toBeUndefined();
        expect(latest(guest.msgs).details.notes).toBe('Bring it');
    });

    it('only hosts can change the room, and a change leaves the current move intact', async () => {
        const { stub, host, bob, cat } = await startThree('room-style');
        const before = latest(bob.msgs);
        expect(before.roomStyle).toBe('winter');
        cat.ws.send(JSON.stringify({ type: 'SET_ROOM_STYLE', style: 'classic' }));
        host.ws.send(JSON.stringify({ type: 'SET_ROOM_STYLE', style: ['classic'] }));
        const error = (msgs: any[]) => msgs.find(m => m.type === 'ERROR')?.message;
        await until(() => error(cat.msgs) && error(host.msgs));
        expect(error(cat.msgs)).toMatch(/Only a host or co-host/);
        expect(error(host.msgs)).toMatch(/available table backgrounds/);

        host.ws.send(JSON.stringify({ type: 'SET_CO_ADMIN', targetPlayerId: cat.id, enabled: true }));
        await until(() => latest(cat.msgs).coAdminIds.includes(cat.id));
        expect(latest(cat.msgs).roomStyle).toBe('winter');
        cat.ws.send(JSON.stringify({ type: 'SET_ROOM_STYLE', style: 'classic' }));
        await until(() => latest(bob.msgs).roomStyle === 'classic');
        expect(latest(bob.msgs)).toMatchObject({
            roomStyle: 'classic', activePlayerId: bob.id, turnStartedAt: before.turnStartedAt, gifts: before.gifts,
        });
        await runInDurableObject(stub, async (instance: GameState) => {
            expect(await (instance as any).ctx.storage.get('game_state')).toMatchObject({ roomStyle: 'classic' });
            expect(instance.stateFor(null).roomStyle).toBe('classic');
        });
    });

    it('names each gift\'s giver once it\'s opened, unless a host turns that off', async () => {
        const { stub, host, bob, cat } = await startThree('givers-on-open');
        expect(latest(cat.msgs).giversOnOpen).toBe(true);
        // Still wrapped: nobody else learns who brought what.
        expect(latest(cat.msgs).gifts.filter((g: any) => g.submittedById !== null)).toHaveLength(1);

        const first = latest(bob.msgs).gifts.find((g: any) => !g.isUnwrapped && g.submittedById !== bob.id).id;
        bob.ws.send(JSON.stringify({ type: 'UNWRAP', giftId: first }));
        await until(() => latest(cat.msgs)?.gifts.find((g: any) => g.id === first)?.isUnwrapped);
        expect([host.id, cat.id]).toContain(latest(cat.msgs).gifts.find((g: any) => g.id === first).submittedById);

        const seen = cat.msgs.length;
        cat.ws.send(JSON.stringify({ type: 'SET_GIVERS_ON_OPEN', on: false }));
        await until(() => cat.msgs.length > seen && cat.msgs.some(m => m.type === 'ERROR'));
        expect(cat.msgs.filter(m => m.type === 'ERROR').at(-1)?.message).toMatch(/Only a host or co-host/);

        host.ws.send(JSON.stringify({ type: 'SET_GIVERS_ON_OPEN', on: false }));
        await until(() => latest(cat.msgs)?.giversOnOpen === false);
        // Off: back to secret until the end, opened gifts included.
        expect(latest(bob.msgs).gifts.filter((g: any) => g.submittedById !== null).every((g: any) => g.submittedById === bob.id)).toBe(true);
        // The setting is saved with the game, so it survives a restart.
        await runInDurableObject(stub, async (instance: GameState) => {
            expect(((await (instance as any).ctx.storage.get('game_state')) as any).giversOnOpen).toBe(false);
        });
    });

    describe('turn timer', () => {
        const timerOf = (m: any[]) => latest(m).turnTimer;
        const errorOf = (m: any[]) => m.filter(x => x.type === 'ERROR').at(-1)?.message;

        it('is off by default; hosts set it; when time runs out the game picks for the player', async () => {
            const { stub, host, bob, cat } = await startThree('timer-basic');
            expect(timerOf(host.msgs)).toEqual({ limitMs: 0, current: null });
            const seen8 = cat.msgs.length;
            cat.ws.send(JSON.stringify({ type: 'SET_TURN_TIMER', limitMs: 60_000 }));
            await until(() => cat.msgs.length > seen8);
            expect(errorOf(cat.msgs)).toMatch(/Only a host or co-host/);
            const seen9 = host.msgs.length;
            host.ws.send(JSON.stringify({ type: 'SET_TURN_TIMER', limitMs: 7 }));
            await until(() => host.msgs.length > seen9);
            expect(errorOf(host.msgs)).toMatch(/turn time is not available/);
            const seen10 = bob.msgs.length;
            host.ws.send(JSON.stringify({ type: 'SET_TURN_TIMER', limitMs: 60_000 }));
            await until(() => bob.msgs.length > seen10);
            const t = timerOf(bob.msgs);
            expect(t.limitMs).toBe(60_000);
            expect(t.current.turnKey.startsWith(bob.id)).toBe(true);
            expect(t.current.deadline - Date.now()).toBeGreaterThan(50_000);

            await runInDurableObject(stub, async (instance: GameState) => {
                (instance as any).timer.deadline = Date.now() - 1;
            });
            const seen11 = host.msgs.length;
            await runDurableObjectAlarm(stub);
            await until(() => host.msgs.length > seen11);
            const s = latest(host.msgs);
            expect(s.gifts.filter((g: any) => g.ownerId === bob.id)).toHaveLength(1);
            expect(s.events.some((e: any) => e.type === 'TIMED_OUT' && /Time's up for Bob/.test(e.message))).toBe(true);
            expect(s.activePlayerId).toBe(cat.id);
            expect(s.turnTimer.current.turnKey.startsWith(cat.id)).toBe(true); // a fresh clock for Cat
        });

        it('hosts can add a minute and pause, only for the turn they are looking at', async () => {
            const { stub, host, bob } = await startThree('timer-controls');
            const seen12 = host.msgs.length;
            host.ws.send(JSON.stringify({ type: 'SET_TURN_TIMER', limitMs: 60_000 }));
            await until(() => host.msgs.length > seen12);
            const { turnKey, deadline } = timerOf(host.msgs).current;
            const seen13 = bob.msgs.length;
            bob.ws.send(JSON.stringify({ type: 'TIMER_ADD', turnKey }));
            await until(() => bob.msgs.length > seen13);
            expect(errorOf(bob.msgs)).toMatch(/Only a host or co-host/);
            const seen14 = host.msgs.length;
            host.ws.send(JSON.stringify({ type: 'TIMER_ADD', turnKey: 'someone-else:1' }));
            await until(() => host.msgs.length > seen14);
            expect(errorOf(host.msgs)).toMatch(/turn changed before your action arrived/);
            const seen15 = host.msgs.length;
            host.ws.send(JSON.stringify({ type: 'TIMER_ADD', turnKey }));
            await until(() => host.msgs.length > seen15);
            expect(timerOf(host.msgs).current.deadline).toBe(deadline + 60_000);

            const seen16 = host.msgs.length;
            host.ws.send(JSON.stringify({ type: 'TIMER_PAUSE', turnKey, paused: true }));
            await until(() => host.msgs.length > seen16);
            const paused = timerOf(host.msgs).current.pausedRemaining;
            expect(paused).toBeGreaterThan(100_000);
            // A paused clock never runs out.
            await runInDurableObject(stub, async (instance: GameState) => {
                (instance as any).timer.deadline = Date.now() - 1;
            });
            const seen17 = host.msgs.length;
            await runDurableObjectAlarm(stub);
            await until(() => host.msgs.length > seen17);
            expect(latest(host.msgs).activePlayerId).toBe(bob.id);
            const seen18 = host.msgs.length;
            host.ws.send(JSON.stringify({ type: 'TIMER_PAUSE', turnKey, paused: false }));
            await until(() => host.msgs.length > seen18);
            const resumed = timerOf(host.msgs).current;
            expect(resumed.pausedRemaining).toBeNull();
            expect(Math.abs(resumed.deadline - (Date.now() + paused))).toBeLessThan(2_000);
        });

        it('"pick for them now" moves the game on, and only for the current player', async () => {
            const { host, bob, cat } = await startThree('timer-pick-now');
            const seen19 = host.msgs.length;
            host.ws.send(JSON.stringify({ type: 'PICK_NOW', targetPlayerId: cat.id, turnStartedAt: latest(host.msgs).turnStartedAt }));
            await until(() => host.msgs.length > seen19);
            expect(errorOf(host.msgs)).toMatch(/turn changed before your action arrived/);
            const seen20 = host.msgs.length;
            host.ws.send(JSON.stringify({ type: 'PICK_NOW', targetPlayerId: bob.id, turnStartedAt: latest(host.msgs).turnStartedAt }));
            await until(() => host.msgs.length > seen20);
            const s = latest(host.msgs);
            expect(s.gifts.filter((g: any) => g.ownerId === bob.id)).toHaveLength(1);
            expect(s.events.at(-2).message).toBe('Host picked for Bob.');
            expect(s.undoLabel).toBe('Bob unwrapped a gift.');
        });

        it('away players are not timed (the group vote paces them), and an empty game does not play itself', async () => {
            const { stub, host, bob, cat } = await startThree('timer-away-empty');
            host.ws.send(JSON.stringify({ type: 'SET_TURN_TIMER', limitMs: 60_000 }));
            host.ws.send(JSON.stringify({ type: 'SET_AUTO_PLAY', targetPlayerId: bob.id, enabled: true }));
            await until(() => latest(host.msgs)?.players.find((p: any) => p.id === bob.id)?.autoPlay && timerOf(host.msgs).current == null);
            expect(timerOf(host.msgs).current).toBeNull();
            const seen21 = host.msgs.length;
            host.ws.send(JSON.stringify({ type: 'SET_AUTO_PLAY', targetPlayerId: bob.id, enabled: false }));
            await until(() => host.msgs.length > seen21);
            expect(timerOf(host.msgs).current).not.toBeNull();

            for (const p of [host, bob, cat]) p.ws.close();
            await until(async () => await runInDurableObject(stub, async (instance: GameState) => (instance as any).sessions.size === 0));
            await runInDurableObject(stub, async (instance: GameState) => {
                (instance as any).timer.deadline = Date.now() - 1;
            });
            await runDurableObjectAlarm(stub);
            const back = await open(stub, '', bob.token);
            const s = latest(back.msgs);
            expect(s.activePlayerId).toBe(bob.id); // nobody was around: the turn waited
            expect(s.turnTimer.current.deadline - Date.now()).toBeGreaterThan(50_000); // and gets a fresh clock
        });
    });

    it('a host can add a late arrival mid-game: they bring a gift and go after everyone already in line', async () => {
        const { stub, host, bob, cat } = await startThree('late-arrival');
        const stranger = await open(stub, 'Lee');
        expect(stranger.msgs.find(m => m.type === 'ERROR').message).toMatch(/Ask the host to add you/);
        const before15 = host.msgs.filter(m => m.type === 'ERROR').length;
        host.ws.send(JSON.stringify({ type: 'ADD_SEAT', name: 'Lee' }));
        await until(() => host.msgs.filter(m => m.type === 'ERROR').length > before15);
        expect(host.msgs.filter(m => m.type === 'ERROR').at(-1)?.message).toMatch(/must bring a gift/);
        const before16 = host.msgs.filter(m => m.type === 'SEAT_LINK').length;
        host.ws.send(JSON.stringify({ type: 'ADD_SEAT', name: 'Lee', gift: 'Late-night snacks' }));
        await until(() => host.msgs.filter(m => m.type === 'SEAT_LINK').length > before16);
        const link = host.msgs.filter(m => m.type === 'SEAT_LINK').at(-1);
        let s = latest(host.msgs);
        expect(s.turnOrder.at(-1)).toBe(link.playerId);
        expect(s.gifts).toHaveLength(4);
        const lee = await open(stub, '', link.token);
        expect(lee.id).toBe(link.playerId);
        // Bob, Cat and Host play; then it's Lee's turn, with a gift left for them.
        for (const p of [bob, cat, host]) {
            const seen22 = lee.msgs.length;
            p.ws.send(JSON.stringify({ type: 'UNWRAP', giftId: latest(p.msgs).gifts.find((g: any) => !g.isUnwrapped).id }));
            await until(() => lee.msgs.length > seen22);
        }
        s = latest(lee.msgs);
        expect(s.activePlayerId).toBe(lee.id);
        expect(s.gifts.filter((g: any) => !g.isUnwrapped)).toHaveLength(1);
        const seen23 = host.msgs.length;
        lee.ws.send(JSON.stringify({ type: 'UNWRAP', giftId: s.gifts.find((g: any) => !g.isUnwrapped).id }));
        await until(() => host.msgs.length > seen23);
        expect(latest(host.msgs).status).toBe('FINAL_STEAL');
        // Not on the final turn.
        const before17 = host.msgs.filter(m => m.type === 'ERROR').length;
        host.ws.send(JSON.stringify({ type: 'ADD_SEAT', name: 'Too Late', gift: 'x' }));
        await until(() => host.msgs.filter(m => m.type === 'ERROR').length > before17);
        expect(host.msgs.filter(m => m.type === 'ERROR').at(-1)?.message).toMatch(/final turn or over/);
    });

    it('a player whose phone goes quiet shows as offline within about half a minute', async () => {
        const { stub, host, bob } = await startThree('quiet-phone');
        expect(latest(host.msgs).connectedPlayerIds).toContain(bob.id);
        // Bob's phone stops answering heartbeats (the connection itself never closes).
        await runInDurableObject(stub, async (instance: GameState) => {
            (instance as any).sessions.get(bob.id).lastSeen = Date.now() - 60_000;
        });
        const seen24 = host.msgs.length;
        await runDurableObjectAlarm(stub);
        await until(() => host.msgs.length > seen24);
        expect(latest(host.msgs).connectedPlayerIds).not.toContain(bob.id);
        // Any sign of life brings them back.
        const seen25 = host.msgs.length;
        bob.ws.send(JSON.stringify({ type: 'SET_AUTO_PLAY', targetPlayerId: bob.id, enabled: false }));
        await until(() => host.msgs.length > seen25);
        expect(latest(host.msgs).connectedPlayerIds).toContain(bob.id);
    });

    it('the giver picks their gift\'s icon; it stays hidden until opened, and junk values are ignored', async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('gift-icons'));
        const host = await open(stub, 'Host');
        const bob = await open(stub, 'Bob');
        host.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: 'Stanley cup', icon: '🥤' })); host.ws.send(JSON.stringify({ type: 'SET_READY' }));
        bob.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: 'A thing', icon: '<script>' })); bob.ws.send(JSON.stringify({ type: 'SET_READY' }));
        await until(() => latest(host.msgs)?.gifts.find((g: any) => g.description === 'Stanley cup')?.icon === '🥤'
            && latest(bob.msgs)?.gifts.some((g: any) => g.description === 'A thing' && g.icon === undefined));
        expect(latest(host.msgs).gifts.find((g: any) => g.description === 'Stanley cup').icon).toBe('🥤'); // the giver sees it
        expect(latest(bob.msgs).gifts.every((g: any) => g.icon === undefined || g.description === 'A thing')).toBe(true); // others don't
        const bobGift = latest(bob.msgs).gifts.find((g: any) => g.description === 'A thing');
        expect(bobGift.icon).toBeUndefined();
        const seen26 = bob.msgs.length;
        bob.ws.send(JSON.stringify({ type: 'UPDATE_GIFT', giftId: bobGift.id, description: 'A thing', icon: '😂' }));
        // (Wait for the icon itself: an update from the earlier SET_READYs can land first.)
        await until(() => bob.msgs.length > seen26 && latest(bob.msgs)?.gifts.find((g: any) => g.id === bobGift.id)?.icon === '😂');
        expect(latest(bob.msgs).gifts.find((g: any) => g.id === bobGift.id).icon).toBe('😂');
        bob.ws.send(JSON.stringify({ type: 'SET_READY' })); // changing a gift takes back "I'm ready"
        await until(() => latest(host.msgs)?.notReadyIds?.length === 0);
        const seen27 = host.msgs.length;
        host.ws.send(JSON.stringify({ type: 'START_GAME' }));
        await until(() => host.msgs.length > seen27);
        const first = latest(host.msgs).activePlayerId === host.id ? host : bob;
        const target = latest(first.msgs).gifts.find((g: any) => !g.isUnwrapped && g.submittedById === null);
        first.ws.send(JSON.stringify({ type: 'UNWRAP', giftId: target.id }));
        const viewer = first === host ? bob : host;
        await until(() => latest(viewer.msgs)?.gifts.some((g: any) => g.isUnwrapped && g.icon));
        const opened = latest((first === host ? bob : host).msgs).gifts.find((g: any) => g.isUnwrapped);
        expect(opened.icon).toBe(first === host ? '😂' : '🥤'); // now everyone sees it
    });

    it('leaving the lobby frees your seat and takes your gift (so a wrong name leaves no ghost); the host keeps theirs', async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('leave-lobby'));
        const host = await open(stub, 'Host');
        const oops = await open(stub, 'Sam');
        oops.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: 'socks' }));
        await until(() => latest(host.msgs)?.gifts.some((g: any) => g.description === 'socks'));
        oops.ws.send(JSON.stringify({ type: 'LEAVE_LOBBY' }));
        oops.ws.close();
        await until(() => latest(host.msgs)?.players.length === 1 && latest(host.msgs).gifts.length === 0);
        let s = latest(host.msgs);
        expect(s.players.map((p: any) => p.name)).toEqual(['Host']);
        expect(s.gifts).toHaveLength(0);
        expect(s.events.at(-1).message).toBe('Sam left the lobby.');
        // The name is free again.
        const kai = await open(stub, 'Sam');
        expect(kai.id).toBeDefined();
        const seen28 = host.msgs.length;
        host.ws.send(JSON.stringify({ type: 'LEAVE_LOBBY' }));
        await until(() => host.msgs.length > seen28);
        s = latest(host.msgs);
        expect(s.players.some((p: any) => p.id === host.id)).toBe(true);
    });

    it('AI icon suggestions: recorded answers come back to the asker only, unknown ones are null, and asks are capped', { timeout: 20000 }, async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('ai-icons'));
        const host = await open(stub, 'Host');
        const bob = await open(stub, 'Bob');
        const before18 = host.msgs.filter(m => m.type === 'ICON_SUGGESTION').length;
        host.ws.send(JSON.stringify({ type: 'SUGGEST_ICON', description: '  Ukulele ' }));
        await until(() => host.msgs.filter(m => m.type === 'ICON_SUGGESTION').length > before18);
        expect(host.msgs.filter(m => m.type === 'ICON_SUGGESTION').at(-1)).toEqual({ type: 'ICON_SUGGESTION', description: '  Ukulele ', icons: ['🎸'] });
        expect(bob.msgs.some(m => m.type === 'ICON_SUGGESTION')).toBe(false);
        const before19 = host.msgs.filter(m => m.type === 'ICON_SUGGESTION').length;
        host.ws.send(JSON.stringify({ type: 'SUGGEST_ICON', description: 'qwzx flarb' }));
        await until(() => host.msgs.filter(m => m.type === 'ICON_SUGGESTION').length > before19);
        expect(host.msgs.filter(m => m.type === 'ICON_SUGGESTION').at(-1).icons).toEqual([]); // no Workers AI in tests
        // Paced like a person typing (a burst would hit the general flood limit first).
        // Past 25 the server answers nothing, so don't wait on a reply that will never come.
        for (let i = 0; i < 30; i++) {
            const n = bob.msgs.filter(m => m.type === 'ICON_SUGGESTION').length;
            bob.ws.send(JSON.stringify({ type: 'SUGGEST_ICON', description: `nonsense ${i}` }));
            if (n < 25) await until(() => bob.msgs.filter(m => m.type === 'ICON_SUGGESTION').length > n);
        }
        bob.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: 'cap probe' }));
        await until(() => latest(bob.msgs)?.gifts?.some((g: any) => g.description === 'cap probe'));
        expect(bob.msgs.filter(m => m.type === 'ICON_SUGGESTION')).toHaveLength(25);
    });
});
