import { env, runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { endedOnAMove, newestGameEvent } from '../src/components/stealBeats';
import { GameLogic } from '../worker/gameLogic';
import { buildBackup, parseBackup } from '../worker/backup';
import { PROTOCOL } from '../shared/version';
import type { GameState } from '../worker/gameState';

// Boomerang mode: once every gift is open, play comes back the other way and everyone gets one more
// move (Steal or Keep), ending on the first player. A steal there hands the robbed player the thief's
// gift, and they move next (steals can chain). See spec/boomerang.qnt.

/** p1..pN in that turn order, one gift each, boomerang on (or off). */
function table(n: number, boomerang = true, steals = 3) {
    const g = new GameLogic();
    let id = 0;
    g.generateId = () => `id${++id}`;
    for (let i = 1; i <= n; i++) {
        g.addPlayer(`p${i}`, `P${i}`);
        g.addGift(`Gift ${i}`, `p${i}`);
    }
    g.setStealsPerGift(steals, 'p1');
    if (boomerang) g.setBoomerang(true, 'p1');
    g.startGame(Array.from({ length: n }, (_, i) => `p${i + 1}`), 'p1');
    return g;
}
const held = (g: GameLogic, p: string) => g.gifts.find(x => x.ownerId === p)!;
/**
 * Everyone opens a wrapped gift in turn (the forward pass, no steals): the one they brought, so that
 * every steal on the way back is open (none hands anyone their own gift: see ownGiftRule.test.ts).
 */
function openAll(g: GameLogic) {
    while (g.status === 'PLAYING') {
        const w = g.gifts.find(x => !x.isUnwrapped && !x.ownerId && x.submittedById === g.activePlayerId)
            ?? g.gifts.find(x => !x.isUnwrapped && !x.ownerId)!;
        g.unwrapGift(g.activePlayerId!, w.id);
    }
}

describe('boomerang mode', () => {
    it('is off unless a host turns it on, in the lobby only', () => {
        const g = new GameLogic();
        g.addPlayer('p1', 'P1');
        g.addPlayer('p2', 'P2');
        expect(g.boomerang).toBe(false);
        expect(() => g.setBoomerang(true, 'p2')).toThrow(/host/);
        expect(g.setBoomerang(true, 'p1')).toBe(true);
        expect(g.setBoomerang(true, 'p1')).toBe(false);
        expect(g.events.at(-1)?.type).toBe('BOOMERANG_SET');
        g.addGift('a', 'p1'); g.addGift('b', 'p2');
        g.startGame(['p1', 'p2'], 'p1');
        expect(() => g.setBoomerang(false, 'p1')).toThrow(/started/);
    });

    it('without it, the standard game is unchanged: the first player gets the final swap, then it ends', () => {
        const g = table(4, false);
        openAll(g);
        expect(g.status).toBe('FINAL_STEAL');
        expect(g.reversePass).toBeNull();
        expect(g.activePlayerId).toBe('p1');
        g.passFinalSteal('p1');
        expect(g.status).toBe('ENDED');
    });

    it('after the last gift is opened, play comes back the other way, ending on player 1', () => {
        const g = table(4);
        openAll(g);
        expect(g.status).toBe('FINAL_STEAL');
        expect(g.events.some(e => e.type === 'BOOMERANG')).toBe(true);
        expect(g.reversePass?.order).toEqual(['p4', 'p3', 'p2', 'p1']);
        const seen: string[] = [];
        while (g.status === 'FINAL_STEAL') {
            seen.push(g.activePlayerId!);
            g.passFinalSteal(g.activePlayerId!);
        }
        expect(seen).toEqual(['p4', 'p3', 'p2', 'p1']);
        expect(g.status).toBe('ENDED');
        expect(g.events.filter(e => e.type === 'PASSED_FINAL')).toHaveLength(4);
    });

    it('a steal hands over the thief\'s gift, uses one of the taken gift\'s steals, and the robbed player moves next', () => {
        const g = table(3);
        openAll(g);
        const p3Gift = held(g, 'p3'), p1Gift = held(g, 'p1');
        expect(g.activePlayerId).toBe('p3');
        g.stealGift('p3', p1Gift.id);
        expect(held(g, 'p3').id).toBe(p1Gift.id);
        expect(held(g, 'p1').id).toBe(p3Gift.id);
        expect(p1Gift.stealsLeft).toBe(2);
        expect(p3Gift.stealsLeft).toBe(3);
        expect(g.events.at(-1)?.type).toBe('SWAPPED');
        expect(g.lastSteal).toEqual({ giftId: p1Gift.id, victimId: 'p1' });
        // p1 (who was robbed) answers it, out of turn; the pass's place stays on p3.
        expect(g.activePlayerId).toBe('p1');
        expect(g.reversePass?.index).toBe(0);
        expect(g.tally.steals.p3).toBe(1);
        expect(g.tally.robbed.p1).toBe(1);
        // Keeping ends the chain: on to the next one on the way back.
        g.passFinalSteal('p1');
        expect(g.lastSteal).toBeNull();
        expect(g.activePlayerId).toBe('p2');
    });

    it('steals chain on the way back, with no stealing straight back', () => {
        const g = table(4);
        openAll(g);
        const p1Gift = held(g, 'p1'), p2Gift = held(g, 'p2'), p3Gift = held(g, 'p3'), p4Gift = held(g, 'p4');
        g.stealGift('p4', p1Gift.id);
        expect(g.activePlayerId).toBe('p1');
        // Not the gift just taken from p1.
        expect(g.isStealable('p1', p1Gift)).toBe(false);
        expect(() => g.stealGift('p1', p1Gift.id)).toThrow(/steal it back/);
        expect(held(g, 'p4').id).toBe(p1Gift.id);
        // p2's gift is fair game: p1 takes it, handing p2 the gift p1 got from p4, and p2 answers.
        g.stealGift('p1', p2Gift.id);
        expect(held(g, 'p1').id).toBe(p2Gift.id);
        expect(held(g, 'p2').id).toBe(p4Gift.id);
        expect(g.activePlayerId).toBe('p2');
        expect(g.isStealable('p2', p2Gift)).toBe(false);
        expect(g.isStealable('p2', p3Gift)).toBe(true);
        g.passFinalSteal('p2');
        // The chain began on p4's turn: next in the order is p3.
        expect(g.reversePass?.index).toBe(1);
        expect(g.activePlayerId).toBe('p3');
    });

    it('answering a steal is your move: your own turn later on is skipped, and the feed sums up the chain', () => {
        const g = table(4);
        openAll(g);
        // Way back: p4, p3, p2, p1. p4 steals from p2; p2 steals from p3; p3 keeps.
        g.stealGift('p4', held(g, 'p2').id);
        expect(g.activePlayerId).toBe('p2');
        g.stealGift('p2', held(g, 'p3').id);
        expect(g.activePlayerId).toBe('p3');
        g.passFinalSteal('p3');
        expect(g.events.at(-1)?.message).toBe('P3 kept their gift. Steal chain: P4 → P2 → P3.');
        expect(g.reversePass?.answered.sort()).toEqual(['p2', 'p3']);
        // p3 and p2 answered, so their own turns are skipped: on to p1's last word.
        expect(g.activePlayerId).toBe('p1');
        expect(g.reversePass?.index).toBe(3);
    });

    it("player 1's last word: their steal ends the game with no answer, even if they answered a steal before", () => {
        const g = table(3);
        openAll(g);
        // Way back: p3, p2, p1. p3 steals from p1; p1 answers by stealing from p2; p2 keeps.
        g.stealGift('p3', held(g, 'p1').id);
        g.stealGift('p1', held(g, 'p2').id);
        g.passFinalSteal('p2');
        // p2 answered (skipped), and p1 answered but still has the last word.
        expect(g.activePlayerId).toBe('p1');
        const target = g.gifts.find(x => x.ownerId !== 'p1' && g.isStealable('p1', x))!;
        const victim = target.ownerId!;
        g.stealGift('p1', target.id);
        expect(g.status).toBe('ENDED');
        expect(g.activePlayerId).toBeNull();
        expect(g.lastSteal).toBeNull();
        expect(g.reversePass?.index).toBe(3);
        expect(g.events.at(-1)?.message).toMatch(/to end the game/);
        expect(held(g, 'p1').id).toBe(target.id);
        expect(held(g, victim)).toBeTruthy();
    });

    it('a robbed player with nothing they could steal is passed over, and play goes on', () => {
        // One steal a gift: p3 takes p1's (it locks). p1 now holds p3's and can't take the locked one;
        // p2's is the only other, unless taking it would hand p2 the gift they brought.
        const g = table(3, true, 1);
        openAll(g);
        const p1Gift = held(g, 'p1'), p2Gift = held(g, 'p2');
        g.stealGift('p3', p1Gift.id);
        expect(p1Gift.stealsLeft).toBe(0);
        expect(g.activePlayerId).toBe(g.isStealable('p1', p2Gift) ? 'p1' : 'p2');
        // p1 takes p2's; p2 now holds p3's and every other gift is locked: passed over, p2's own turn.
        if (g.activePlayerId === 'p1') {
            g.stealGift('p1', p2Gift.id);
            expect(g.gifts.filter(x => x.ownerId !== 'p2').every(x => x.stealsLeft === 0)).toBe(true);
            // Nobody's left with a steal to make (all but p3's gift are locked, and p3 holds that): over.
            expect(g.status).toBe('ENDED');
        }
    });

    it('frozen stays frozen: a locked gift can\'t be taken, and its holder can only keep it', () => {
        const g = table(3, true, 1);
        // p1 opens p3's gift, p2 steals it (it locks), p1 opens their own, p3 opens p2's. (Which gift
        // p1 opens first is pinned: startGame shuffles the pile, and in some orders p1's only swap on the
        // way back would hand p3 their own gift, so p1 would be passed over too.)
        g.unwrapGift('p1', g.gifts.find(x => x.submittedById === 'p3')!.id);
        const locked = held(g, 'p1');
        g.stealGift('p2', locked.id);
        expect(locked.stealsLeft).toBe(0);
        openAll(g);
        expect(g.status).toBe('FINAL_STEAL');
        // p3 may swap for p1's gift, not p2's locked one.
        expect(g.activePlayerId).toBe('p3');
        expect(g.isStealable('p3', locked)).toBe(false);
        expect(g.isStealable('p3', held(g, 'p1'))).toBe(true);
        g.passFinalSteal('p3');
        // p2 holds the locked gift: nothing to swap, so p2 is passed over and p1 is up.
        expect(g.activePlayerId).toBe('p1');
        expect(held(g, 'p2').id).toBe(locked.id);
    });

    it('an empty reverse pass leaves the final unwrap as the board reveal, even in a demo', () => {
        // Each holds the gift the other brought: with "never your own", neither may take theirs back.
        const g = table(2);
        g.noOwnGift = true;
        g.unwrapGift('p1', g.gifts.find(x => x.submittedById === 'p2')!.id);
        g.unwrapGift('p2', g.gifts.find(x => x.submittedById === 'p1')!.id);
        expect(g.status).toBe('ENDED');
        expect(g.events.at(-1)?.type).toBe('BOOMERANG');
        expect(endedOnAMove(newestGameEvent(g.events))).toBe(true);
        g.recordEvent('DEMO_STOPPED', 'Practice over', null);
        expect(newestGameEvent(g.events)?.type).toBe('UNWRAPPED');
        g.recordEvent('DEMO_STOPPED', 'Host stopped', 'p1');
        expect(endedOnAMove(newestGameEvent(g.events))).toBe(false);
    });

    it('a game where nobody can swap ends without a reverse turn', () => {
        const g = table(2, true, 1);
        g.unwrapGift('p1', g.gifts[0].id);
        // p2 steals p1's gift (locks); p1 opens the last one; p1 steals nothing.
        g.stealGift('p2', held(g, 'p1').id);
        openAll(g);
        // p1's gift has 1 steal left, but p2 holds a locked one (can't swap); p1 can't take a locked one.
        expect(g.status).toBe('ENDED');
        expect(g.events.some(e => e.type === 'BOOMERANG')).toBe(true);
    });

    it('player 1 has the final word even when turns were reshuffled', () => {
        const g = table(4);
        g.unwrapGift('p1', g.gifts.find(x => !x.isUnwrapped)!.id);
        // p2 is sent to the back of the line.
        g.deferTurn('p1');
        openAll(g);
        expect(g.reversePass?.order.at(-1)).toBe('p1');
        expect(g.reversePass?.order[0]).toBe('p2');
    });

    it('the votes and auto-play for an away player on the way back: steal or keep, and play goes on', () => {
        const g = table(3);
        openAll(g);
        const kinds = g.moveOptions().map(o => o.kind).sort();
        expect(kinds).toEqual(['keep', 'steal', 'steal']);
        g.playForActivePlayer();
        expect(g.activePlayerId).toBe('p2');
        expect(() => g.deferTurn('p1')).toThrow();
    });

    it('an undo on the way back puts the pass back as it was', () => {
        const g = table(3);
        openAll(g);
        const before = g.moveState();
        g.stealGift('p3', held(g, 'p1').id);
        g.restoreMoveState(before);
        expect(g.activePlayerId).toBe('p3');
        expect(g.reversePass?.index).toBe(0);
        expect(g.lastSteal).toBeNull();
    });

    it('survives storage, and a backup', () => {
        const g = table(3);
        openAll(g);
        g.stealGift('p3', held(g, 'p1').id);
        g.passFinalSteal('p1');
        const copy = new GameLogic();
        copy.fromState(JSON.parse(JSON.stringify(g.toState())));
        expect(copy.boomerang).toBe(true);
        expect(copy.reversePass).toEqual(g.reversePass);
        expect(copy.activePlayerId).toBe('p2');

        const src = { game: g, turnTimerMs: 0, giversOnOpen: true, details: { budget: '', notes: '', topic: '' }, sentGiftIds: new Set<string>() };
        const file = JSON.parse(JSON.stringify(buildBackup(src as never)));
        const restored = parseBackup(file, { importerId: 'me', importerName: 'P1' });
        expect(restored.state.boomerang).toBe(true);
        const pass = restored.state.reversePass!;
        expect(pass.order).toHaveLength(3);
        // p1 answered p3's steal (by keeping): that's in the backup too, in the new player IDs.
        expect(pass).toEqual({ order: pass.order, index: 1, answering: false, answered: [pass.order[2]], chain: [] });
        const back = new GameLogic();
        back.fromState(restored.state);
        expect(back.status).toBe('FINAL_STEAL');
        expect(back.activePlayerId).toBe(pass.order[1]);
    });

    it('random games always end, everyone has at most one turn of their own on the way back, and nothing breaks', () => {
        fc.assert(fc.property(
            fc.integer({ min: 2, max: 7 }),
            fc.integer({ min: 1, max: 5 }),
            fc.array(fc.nat(1000), { minLength: 400, maxLength: 400 }),
            (n, steals, picks) => {
                const g = table(n, true, steals);
                let k = 0;
                const pick = <T,>(xs: T[]) => xs[picks[k++ % picks.length] % xs.length];
                // Who moved on their own turn on the way back (not answering a steal).
                const reverseMovers: string[] = [];
                for (let step = 0; step < 400 && g.status !== 'ENDED'; step++) {
                    const p = g.activePlayerId!;
                    expect(p).toBeTruthy();
                    const options = g.moveOptions();
                    expect(options.length).toBeGreaterThan(0);
                    const inPass = !!g.reversePass;
                    if (inPass && g.reversePass!.order[g.reversePass!.index] === p && g.lastSteal?.victimId !== p) reverseMovers.push(p);
                    const o = pick(options);
                    expect(g.applyMoveOption(o.id)).toBe(true);
                    for (const gift of g.gifts) expect(gift.stealsLeft).toBeGreaterThanOrEqual(0);
                    // Every holder has exactly one gift.
                    const owners = g.gifts.filter(x => x.ownerId).map(x => x.ownerId);
                    expect(new Set(owners).size).toBe(owners.length);
                    if (inPass) expect(g.gifts.every(x => x.isUnwrapped && x.ownerId)).toBe(true);
                }
                expect(g.status).toBe('ENDED');
                expect(new Set(reverseMovers).size).toBe(reverseMovers.length);
                if (reverseMovers.length) expect(g.reversePass!.order.indexOf(reverseMovers.at(-1)!)).toBeLessThan(g.reversePass!.order.length);
            },
        ), { numRuns: 200 });
    });
});

describe('a boomerang demo', () => {
    const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
    const until = async (check: () => unknown, timeoutMs = 3000) => {
        for (const start = Date.now(); !check() && Date.now() - start < timeoutMs;) await wait(10);
    };
    const latest = (m: any[]) => [...m].reverse().find(x => x.type === 'STATE_UPDATE')?.state;

    for (const boomerang of [true, false]) {
        it(`plays to the end ${boomerang ? 'through the reverse pass, bots stealing' : 'as a standard game'}`, async () => {
            const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName(`boomerang-demo-${boomerang}`));
            const ws = (await stub.fetch('http://localhost/', { headers: { Upgrade: 'websocket' } })).webSocket!;
            ws.accept();
            const msgs: any[] = [];
            ws.addEventListener('message', (e: any) => { msgs.push(JSON.parse(e.data as string)); });
            ws.send(JSON.stringify({ type: 'JOIN', protocol: PROTOCOL, name: 'Host' }));
            await until(() => msgs.some(m => m.type === 'JOINED'));
            const me = msgs.find(m => m.type === 'JOINED').playerId as string;
            ws.send(JSON.stringify({ type: 'START_DEMO', seats: 5, ...(boomerang ? { boomerang: true } : {}) }));
            await until(() => latest(msgs)?.status === 'PLAYING');
            expect(!!latest(msgs).boomerang).toBe(boomerang);

            let clock = Date.now();
            await runInDurableObject(stub, async (instance: GameState) => { (instance as any).now = () => clock; });
            let mySwap = false;
            for (let step = 0; step < 400 && latest(msgs)?.status !== 'ENDED'; step++) {
                const s = latest(msgs);
                const n = msgs.length;
                if (s.activePlayerId === me) {
                    const wrapped = s.gifts.find((g: any) => !g.isUnwrapped);
                    const swapFor = s.reversePass && s.gifts.find((g: any) => s.swapTargets?.includes(g.id));
                    if (s.status === 'FINAL_STEAL' && swapFor && s.gifts.find((g: any) => g.ownerId === me).stealsLeft > 0) {
                        mySwap = true;
                        ws.send(JSON.stringify({ type: 'STEAL', giftId: swapFor.id }));
                    } else if (s.status === 'FINAL_STEAL') ws.send(JSON.stringify({ type: 'PASS' }));
                    else if (wrapped) ws.send(JSON.stringify({ type: 'UNWRAP', giftId: wrapped.id }));
                    else ws.send(JSON.stringify({ type: 'STEAL', giftId: s.gifts.find((g: any) => g.ownerId && g.ownerId !== me && g.stealsLeft > 0).id }));
                } else {
                    clock += 5000;
                    await runDurableObjectAlarm(stub);
                }
                await until(() => msgs.length > n, 1000);
            }
            const end = latest(msgs);
            expect(end.status).toBe('ENDED');
            const types = end.events.map((e: any) => e.type);
            if (boomerang) {
                expect(types).toContain('BOOMERANG');
                // Moves on the way back (steals and keeps): at most one keep a turn, and it was over after the pass.
                const after = end.events.slice(types.indexOf('BOOMERANG') + 1).filter((e: any) => e.type === 'SWAPPED' || e.type === 'PASSED_FINAL');
                expect(after.length).toBeGreaterThan(0);
                expect(after.filter((e: any) => e.type === 'PASSED_FINAL').length).toBeLessThanOrEqual(end.reversePass.order.length);
                expect(end.reversePass.index).toBe(end.reversePass.order.length);
                // The host moved on the way back, unless the steals before their turn left them nothing to
                // steal (chains lock gifts faster): then they were passed over.
                const mine = end.gifts.find((g: any) => g.ownerId === me);
                const nothingLeft = mine.stealsLeft <= 0 || end.gifts.every((g: any) => g.ownerId === me || g.stealsLeft <= 0);
                expect(mySwap || after.some((e: any) => e.actorId === me) || nothingLeft).toBe(true);
            } else {
                expect(types).not.toContain('BOOMERANG');
                expect(end.reversePass).toBeUndefined();
            }
            ws.close();
        });
    }
});
