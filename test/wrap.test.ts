import { env, runInDurableObject } from 'cloudflare:test';
import { describe, it, expect } from 'vitest';
import { GameLogic } from '../worker/gameLogic';
import { AiBudget } from '../worker/aiBudget';
import { guessWrap, parseAiWrap, sanitizeWrap, shakeLine, weightOfShakeLine } from '../shared/wrap';

describe('gift wrapping (rules)', () => {
    it('guesses a wrapping from the description, and only accepts real values from players', () => {
        expect(guessWrap('fuzzy socks')).toEqual({ wrap: { size: 'pocket', shape: 'lumpy', weight: 'light' }, known: true });
        expect(guessWrap('a bottle of red wine')).toEqual({ wrap: { size: 'shoebox', shape: 'tube', weight: 'heavy' }, known: true });
        expect(guessWrap('bottle of olive oil').wrap).toMatchObject({ shape: 'tube', weight: 'heavy' });
        expect(guessWrap('qwzx flarb').known).toBe(false);
        expect(sanitizeWrap({ size: 'huge', shape: 'bag', weight: 'light' })).toEqual({ size: 'huge', shape: 'bag', weight: 'light' });
        expect(sanitizeWrap({ size: 'enormous', shape: 'bag', weight: 'light' })).toBeUndefined();
        expect(sanitizeWrap('huge')).toBeUndefined();
    });

    it('reads a model reply however it is punctuated', () => {
        expect(parseAiWrap('big lumpy light')).toEqual({ size: 'big', shape: 'lumpy', weight: 'light' });
        expect(parseAiWrap('Size: shoebox, shape: tube, weight: heavy.')).toEqual({ size: 'shoebox', shape: 'tube', weight: 'heavy' });
        expect(parseAiWrap('a box')).toBeNull();
    });

    it('size and shape are on view once play starts; the weight only for the giver, until it is opened', () => {
        const g = new GameLogic();
        g.addPlayer('a', 'A');
        g.addPlayer('b', 'B');
        g.addGift('mystery thing', 'a', '', { size: 'huge', shape: 'box', weight: 'light' }); // a tiny gift in a huge box
        g.addGift('fuzzy socks', 'b');
        // Lobby: the wrapping would tie each gift to its "added a gift" event, so others don't see it.
        expect(g.getState('b').gifts.find(x => x.submittedById !== 'b')!.wrap).toBeUndefined();
        expect(g.getState('a').gifts.find(x => x.submittedById === 'a')!.wrap).toEqual({ size: 'huge', shape: 'box', weight: 'light' });
        expect(() => g.shakeGift('a', g.gifts[0].id)).toThrow(/once the game starts/);

        g.startGame(['a', 'b'], 'a');
        const aGift = g.gifts.find(x => x.submittedById === 'a')!;
        const seenByB = g.getState('b').gifts.find(x => x.id === aGift.id)!;
        expect(seenByB.wrap).toEqual({ size: 'huge', shape: 'box' });
        expect('weight' in seenByB.wrap!).toBe(false);
        expect(g.activePlayerId).toBe('a');
        expect(g.shakeGift('a', aGift.id)).toBe('light');
        // Not your turn: look, don't touch.
        expect(() => g.shakeGift('b', aGift.id)).toThrow(/only on your turn/);

        g.unwrapGift('a', g.gifts.find(x => x.submittedById === 'b')!.id);
        expect(() => g.shakeGift(g.activePlayerId!, g.gifts.find(x => x.submittedById === 'b')!.id)).toThrow(/wrapped gifts/);
    });

    it('a shake reads the same every time for the same gift', () => {
        expect(shakeLine('heavy', 'gift-1')).toBe(shakeLine('heavy', 'gift-1'));
        // Gift bags rustle instead of thudding.
        expect(shakeLine('light', 'gift-1', 'bag')).toMatch(/tissue|card|soft/i);
        expect(shakeLine('light', 'gift-1', 'box')).not.toMatch(/tissue/i);
    });
});

describe('gift wrapping (server)', () => {
    const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
    const latest = (m: any[]) => [...m].reverse().find(x => x.type === 'STATE_UPDATE')?.state;
    const open = async (stub: DurableObjectStub, name: string) => {
        const resp = await stub.fetch('http://localhost/', { headers: { Upgrade: 'websocket' } });
        const ws = resp.webSocket!;
        ws.accept();
        const msgs: any[] = [];
        ws.addEventListener('message', (e: any) => { msgs.push(JSON.parse(e.data as string)); });
        ws.send(JSON.stringify({ type: 'JOIN', name }));
        await wait(80);
        return { ws, msgs, id: msgs.find(m => m.type === 'JOINED')?.playerId as string };
    };

    it('everyone sees a shaken gift wobble, but only the shaker feels its weight', async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('wrap-shake'));
        const host = await open(stub, 'Host');
        const bob = await open(stub, 'Bob');
        host.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: 'cast iron skillet', wrap: { size: 'big', shape: 'lumpy', weight: 'heavy' } }));
        bob.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: 'a candle' }));
        await wait(80);
        // Bob goes first: only the player whose turn it is can shake.
        host.ws.send(JSON.stringify({ type: 'START_GAME', turnOrder: [bob.id, host.id] }));
        await wait(80);
        const skillet = latest(bob.msgs).gifts.find((g: any) => g.wrap?.size === 'big');
        expect(skillet.wrap).toEqual({ size: 'big', shape: 'lumpy' });

        bob.ws.send(JSON.stringify({ type: 'SHAKE', giftId: skillet.id }));
        await wait(80);
        const felt = bob.msgs.filter(m => m.type === 'SHAKE_RESULT');
        expect(felt).toHaveLength(1);
        expect(felt[0]).toMatchObject({ giftId: skillet.id, weight: 'heavy' });
        expect(felt[0].line.length).toBeGreaterThan(0);
        expect(host.msgs.filter(m => m.type === 'GIFT_SHAKEN')).toEqual([{ type: 'GIFT_SHAKEN', giftId: skillet.id, playerId: bob.id }]);
        expect(host.msgs.some(m => m.type === 'SHAKE_RESULT')).toBe(false);

        // Shaking as fast as you can click counts once a second or so.
        bob.ws.send(JSON.stringify({ type: 'SHAKE', giftId: skillet.id }));
        await wait(80);
        expect(bob.msgs.filter(m => m.type === 'SHAKE_RESULT')).toHaveLength(1);
    });

    it('the daily AI budget is shared by everything and stops at its limit', async () => {
        const stub = env.AI_BUDGET.get(env.AI_BUDGET.idFromName('budget-test'));
        const limit = Number(env.AI_DAILY_LIMIT);
        await runInDurableObject(stub, async (_obj: AiBudget, state) => {
            await state.storage.put('usage', { day: new Date().toISOString().slice(0, 10), used: limit - 1 });
        });
        expect(await stub.take()).toBe(true);
        expect(await stub.take()).toBe(false);
        expect(await stub.take()).toBe(false);
        expect(await stub.usage()).toMatchObject({ used: limit, limit });
        // A new day starts from zero.
        await runInDurableObject(stub, async (_obj: AiBudget, state) => {
            await state.storage.put('usage', { day: '2000-01-01', used: limit + 5 });
        });
        expect(await stub.take()).toBe(true);
    });

    it('tells which weight a shake line describes (for the shaker\'s own sound)', () => {
        for (const w of ['light', 'medium', 'heavy'] as const) {
            for (const shape of ['box', 'bag'] as const) {
                expect(weightOfShakeLine(shakeLine(w, 'some-gift-id', shape))).toBe(w);
            }
        }
        expect(weightOfShakeLine('Something else entirely.')).toBeUndefined();
    });
});
