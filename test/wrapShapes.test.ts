import { describe, expect, it } from 'vitest';
import { GameLogic } from '../worker/gameLogic';
import { buildBackup, parseBackup } from '../worker/backup';
import type { GameBackup } from '../shared/backup';
import {
    AI_WRAP_SYSTEM_PROMPT, AUTO_SHAPES, PICK_SHAPES, WRAP_SHAPES, WRAP_SOUNDS, aiWrapMessages, autoWrap, guessInside, guessWrap, insideOf, knownShape, parseAiWrap,
    sameWrap, sanitizeWrap, shakeLine, shapeLabel, soundOf, weightOfShakeLine, wrapKey, asIouCard, tooBigToBring,
} from '../shared/wrap';
import { SHAPE_DIMS, wrapJitter } from '../shared/wrapDims';
import { SACKS, giftLookAt } from '../src/components/giftLook';
import { plansFor } from '../src/components/unwrap3d/recipe';

describe('wrapping shapes', () => {
    it('the picker keeps six shapes; only our guess makes long, tall and round boxes, IOU cards and poster tubes', () => {
        expect(PICK_SHAPES).toEqual(['box', 'flat', 'tube', 'bag', 'lumpy', 'sack']);
        expect(AUTO_SHAPES).toEqual(['longbox', 'tallbox', 'round', 'card', 'poster']);
        for (const s of WRAP_SHAPES) expect(SHAPE_DIMS[s]).toBeDefined();
    });

    it('a shape word a page does not know is a plain box, and missing fields stay as they were', () => {
        expect(knownShape('pyramid')).toBe('box');
        expect(knownShape(undefined)).toBe('box');
        expect(shapeLabel('pyramid')).toBe('Box');
        // A newer page's shape keeps the rest of its wrapping (it used to throw the whole wrap away).
        expect(sanitizeWrap({ size: 'big', shape: 'pyramid', weight: 'heavy', sound: 'thud' })).toEqual({ size: 'big', shape: 'box', weight: 'heavy', sound: 'thud' });
        expect(sanitizeWrap({ size: 'big', shape: 7, weight: 'heavy' })).toBeUndefined();
        // An old wrap: no inside, no box-in-a-box.
        expect(insideOf({ size: 'big', shape: 'box' })).toEqual({ size: 'big', shape: 'box', kind: 'same' });
        expect(insideOf(undefined)).toEqual({ size: 'shoebox', shape: 'box', kind: 'same' });
    });

    it('a paper sack is only for small gifts', () => {
        expect(sanitizeWrap({ size: 'shoebox', shape: 'sack', weight: 'light' })?.shape).toBe('sack');
        expect(sanitizeWrap({ size: 'pocket', shape: 'sack', weight: 'light' })?.shape).toBe('sack');
        expect(sanitizeWrap({ size: 'big', shape: 'sack', weight: 'light' })?.shape).toBe('bag');
        expect(soundOf({ shape: 'sack' })).toBe('rustle');
        // What's in it is the thing itself, unless it's in a little box.
        expect(insideOf({ size: 'pocket', shape: 'sack' }).kind).toBe('item');
    });

    it('what is inside is checked: never bigger than the wrapping, and box-in-a-box needs room', () => {
        expect(sanitizeWrap({ size: 'shoebox', shape: 'box', weight: 'light', inside: { size: 'huge', shape: 'longbox' } })?.inside).toEqual({ size: 'shoebox', shape: 'longbox' });
        expect(sanitizeWrap({ size: 'shoebox', shape: 'box', weight: 'light', inside: { size: 'pocket', shape: 'blob' } })?.inside).toEqual({ size: 'pocket', shape: 'box' });
        expect(sanitizeWrap({ size: 'shoebox', shape: 'box', weight: 'light', inside: 'big' })?.inside).toBeUndefined();
        expect(sanitizeWrap({ size: 'huge', shape: 'box', weight: 'light', nested: true })?.nested).toBe(true);
        expect(sanitizeWrap({ size: 'pocket', shape: 'box', weight: 'light', nested: true })?.nested).toBeUndefined();
        expect(sanitizeWrap({ size: 'huge', shape: 'box', weight: 'light', nested: 'yes' })?.nested).toBeUndefined();
        // Box-in-a-box: a small box two sizes down.
        expect(insideOf({ size: 'huge', shape: 'box', nested: true })).toEqual({ size: 'shoebox', shape: 'box', kind: 'nested' });
        expect(insideOf({ size: 'shoebox', shape: 'box', nested: true })).toEqual({ size: 'pocket', shape: 'box', kind: 'nested' });
        expect(insideOf({ size: 'big', shape: 'box', inside: { size: 'shoebox', shape: 'tallbox' } })).toEqual({ size: 'shoebox', shape: 'tallbox', kind: 'product' });
        // A change of what's inside is a change of wrapping (so the edit saves).
        const base = { size: 'big', shape: 'box', weight: 'light', sound: 'thud' } as const;
        expect(sameWrap(base, { ...base, nested: true })).toBe(false);
        expect(sameWrap(base, { ...base, inside: { size: 'pocket', shape: 'box' } })).toBe(false);
        expect(wrapKey(base)).not.toBe(wrapKey({ ...base, nested: true }));
    });

    it('something far too big to bring is an IOU card: an envelope on the pile, the real thing inside', () => {
        expect(tooBigToBring({ size: 'huge', shape: 'longbox' })).toBe(true);
        expect(tooBigToBring({ size: 'huge', shape: 'tallbox' })).toBe(true);
        expect(tooBigToBring({ size: 'big', shape: 'longbox' })).toBe(false);
        expect(tooBigToBring({ size: 'huge', shape: 'box' })).toBe(false);
        const iou = asIouCard({ size: 'huge', shape: 'longbox', weight: 'heavy', sound: 'thud' });
        expect(iou).toEqual({ size: 'pocket', shape: 'card', weight: 'heavy', sound: 'rustle', inside: { size: 'huge', shape: 'longbox' } });
        // The server keeps it a card, and lets its inside be bigger than it.
        expect(sanitizeWrap(iou)).toEqual(iou);
        expect(sanitizeWrap({ ...iou, size: 'huge' })?.size).toBe('pocket');
        expect(insideOf(iou)).toEqual({ size: 'huge', shape: 'longbox', kind: 'iou' });
        expect(insideOf({ size: 'pocket', shape: 'card' }).kind).toBe('iou');
        // Shaken, it's an envelope; the line still hints at the weight.
        const line = shakeLine('heavy', 'gift-3', 'card', 'rustle');
        expect(line).toMatch(/envelope|card/i);
        expect(weightOfShakeLine(line)).toBe('heavy');
    });

    it('guesses a little box in a bag or sack for something solid, and nothing for something soft', () => {
        expect(guessInside('a $25 gift card', { size: 'shoebox', shape: 'bag' })).toEqual({ size: 'pocket', shape: 'box' });
        expect(guessInside('a $25 gift card', { size: 'pocket', shape: 'sack' })).toEqual({ size: 'pocket', shape: 'box' });
        expect(guessInside('bottle of red wine', { size: 'big', shape: 'bag' })).toEqual({ size: 'shoebox', shape: 'tube' });
        expect(guessInside('fuzzy socks', { size: 'shoebox', shape: 'sack' })).toBeUndefined();
        expect(guessInside('qwzx flarb', { size: 'shoebox', shape: 'bag' })).toBeUndefined();
        // Only bags and sacks: a box is its own inside.
        expect(guessInside('a $25 gift card', { size: 'shoebox', shape: 'box' })).toBeUndefined();
    });

    it('long, tall and round things come in their own kind of box', () => {
        expect(guessWrap('a kayak').wrap).toMatchObject({ size: 'huge', shape: 'longbox' });
        expect(guessWrap('KitchenAid stand mixer').wrap).toMatchObject({ size: 'big', shape: 'tallbox' });
        expect(guessWrap('a fancy hat').wrap).toMatchObject({ shape: 'round' });
        expect(guessWrap('bag of chocolate truffles').wrap.shape).toBe('sack');
    });

    it('the AI learns the new shapes, written either way', () => {
        expect(AI_WRAP_SYSTEM_PROMPT).toMatch(/longbox[\s\S]*tallbox[\s\S]*round/);
        expect(aiWrapMessages('canoe').some(m => m.content === 'Gift description: kayak')).toBe(true);
        expect(parseAiWrap('huge longbox heavy thud')).toEqual({ size: 'huge', shape: 'longbox', weight: 'heavy', sound: 'thud' });
        expect(parseAiWrap('Size: big, shape: tall box, weight: heavy')).toEqual({ size: 'big', shape: 'tallbox', weight: 'heavy' });
        // A sack too big to be one comes back as a gift bag.
        expect(parseAiWrap('big sack light rustle')?.shape).toBe('bag');
    });

    it('a sack crinkles when shaken and what is in it slides down', () => {
        for (const w of ['light', 'medium', 'heavy'] as const) {
            const line = shakeLine(w, 'gift-9', 'sack', 'rattle');
            expect(line).toMatch(/crinkle|sack|paper|bottom/i);
            expect(line).toMatch(/rattle|dice|little hard/i);
            expect(weightOfShakeLine(line)).toBe(w);
        }
        expect(shakeLine('heavy', 'gift-9', 'sack', 'rustle')).toMatch(/clinks|hardly a sound|nothing hard/i);
    });

    it('loose tiny bits pour, and hard pieces knocking together clink', () => {
        const sound = (d: string) => autoWrap(d).sound;
        expect(sound('1000 piece jigsaw puzzle of a cat')).toBe('pour');
        expect(sound('bag of whole bean coffee')).toBe('pour');
        expect(sound('a jar of jelly beans')).toBe('pour');
        expect(sound('whiskey stones')).toBe('clink');
        expect(sound('cocktail shaker set')).toBe('clink');
        // Mugs and glasses come well packed: a dull shift, not a clink.
        expect(sound('set of 4 stoneware coffee mugs')).toBe('thud');
        expect(sound('stemless wine glasses')).toBe('thud');
        expect(sound('a tea set')).toBe('thud');
        expect(sound('a funny coffee mug')).not.toBe('clink');
        expect(sound('reading glasses')).not.toBe('clink');
        expect(sound('the price is right board game')).not.toBe('pour');
        expect(parseAiWrap('shoebox box heavy clink')?.sound).toBe('clink');
        expect(parseAiWrap('shoebox sack medium pour')?.sound).toBe('pour');
    });

    it('always says what it sounds like, in words, after how heavy it feels', () => {
        const heard: Record<string, RegExp> = { rattle: /rattle/i, pour: /pour|sand|hiss/i, clink: /clink|tink/i, slosh: /slosh/i, thud: /solid|thud|knock|stiff/i, rustle: /sound|peep|quiet|clinks or knocks|nothing hard/i };
        for (const shape of ['box', 'flat', 'tube', 'bag', 'lumpy', 'sack', 'longbox', 'tallbox', 'round', 'card', 'poster'] as const) {
            for (const w of ['light', 'medium', 'heavy'] as const) {
                for (const s of WRAP_SOUNDS) {
                    for (const id of ['g1', 'gift-2', 'abc']) {
                        const line = shakeLine(w, id, shape, s);
                        expect(line, `${shape} ${w} ${s}`).toMatch(heard[s]);
                        expect(weightOfShakeLine(line)).toBe(w);
                        expect(line).toBe(shakeLine(w, id, shape, s));
                    }
                }
            }
        }
        // What you hear never names the gift.
        for (const s of WRAP_SOUNDS) for (const id of ['g1', 'gift-2', 'abc', 'x9']) expect(shakeLine('medium', id, 'box', s)).not.toMatch(/mugs?|glass(?:es)?\b|china|puzzle|beans?|lego|bottle|bricks/i);
        // An older server sends no sound: just the weight.
        expect(WRAP_SOUNDS).toEqual(['rattle', 'pour', 'clink', 'slosh', 'thud', 'rustle']);
        expect(shakeLine('light', 'g1', 'box')).not.toMatch(/sound|rattle|slosh|thud/i);
    });

    it('each gift is stretched a little, the same on every screen', () => {
        const a = wrapJitter('gift-abc');
        expect(wrapJitter('gift-abc')).toEqual(a);
        expect(wrapJitter('gift-abd')).not.toEqual(a);
        for (const id of ['a', 'b', 'xyz', 'pending-3', '']) for (const v of wrapJitter(id)) {
            expect(v).toBeGreaterThanOrEqual(0.93);
            expect(v).toBeLessThanOrEqual(1.07);
        }
    });

    it('sacks come in bright colors, with kraft and white now and then, and so are their closures handed out', () => {
        const plain = SACKS.filter(x => x.bg === '#b98a5a' || x.bg === '#efe9dc').length;
        expect(plain).toBeGreaterThan(0);
        expect(plain).toBeLessThan(SACKS.length / 3);
        const looks = Array.from({ length: 12 }, (_, i) => giftLookAt(i).sack);
        expect(new Set(looks.map(l => l.closure)).size).toBe(3);
        expect(new Set(looks.map(l => l.mark)).size).toBe(3);
        expect(new Set(looks.map(l => l.bg)).size).toBeGreaterThan(6);
    });

    it('the 3D unwrap has a plan for every shape: long and tall boxes are boxes, a sack only unrolls', () => {
        for (const shape of WRAP_SHAPES) expect(() => plansFor({ shape, seed: 1, quality: 'low' })).not.toThrow();
        expect(plansFor({ shape: 'longbox', seed: 1, quality: 'low' }).find(p => p.part === 'paper')?.recipe).toMatchObject({ make: 'boxWrap', w: SHAPE_DIMS.longbox.w });
        expect(plansFor({ shape: 'round', seed: 1, quality: 'low' }).map(p => p.recipe.make)).toEqual(['roundRibbon', 'round']);
        expect(plansFor({ shape: 'sack', seed: 1, quality: 'low' })).toEqual([]);
    });
});

describe('what is inside stays secret until it is opened', () => {
    it('only the giver sees it (and box-in-a-box) on a wrapped gift; everyone once it is open', () => {
        const g = new GameLogic();
        g.addPlayer('a', 'A');
        g.addPlayer('b', 'B');
        g.addGift('kayak', 'a', '', { size: 'huge', shape: 'longbox', weight: 'heavy', sound: 'thud', inside: { size: 'huge', shape: 'longbox' }, nested: true });
        g.addGift('gift card', 'b', '', { size: 'pocket', shape: 'sack', weight: 'light', sound: 'rustle', inside: { size: 'pocket', shape: 'box' } });
        g.startGame(['b', 'a'], 'a');
        const kayak = g.gifts.find(x => x.submittedById === 'a')!;
        // Another player, and a watcher (no seat).
        for (const viewer of ['b', null]) {
            const seen = g.getState(viewer).gifts.find(x => x.id === kayak.id)!;
            expect(seen.wrap).toEqual({ size: 'huge', shape: 'longbox' });
        }
        expect(g.getState('a').gifts.find(x => x.id === kayak.id)!.wrap).toMatchObject({ inside: { shape: 'longbox' }, nested: true });
        g.unwrapGift('b', kayak.id);
        expect(g.getState(null).gifts.find(x => x.id === kayak.id)!.wrap).toMatchObject({ inside: { size: 'huge', shape: 'longbox' }, nested: true });
        // The sack is still wrapped: nobody else learns there's a box in it.
        const card = g.gifts.find(x => x.submittedById === 'b')!;
        expect(JSON.stringify(g.getState('a').gifts.find(x => x.id === card.id))).not.toContain('inside');
    });

    it('a backup keeps what is inside, and an old backup without it is as it was', () => {
        const g = new GameLogic();
        g.addPlayer('ann', 'Ann');
        g.addPlayer('bob', 'Bob');
        g.addGift('stand mixer', 'ann', undefined, { size: 'big', shape: 'tallbox', weight: 'heavy', sound: 'thud', inside: { size: 'shoebox', shape: 'tallbox' } });
        g.addGift('mystery', 'bob', undefined, { size: 'huge', shape: 'box', weight: 'light', sound: 'rattle', nested: true });
        const src = { game: g, details: { budget: '', notes: '', topic: '' }, turnTimerMs: 0, giversOnOpen: false, sentGiftIds: new Set<string>() };
        const file = JSON.parse(JSON.stringify(buildBackup(src))) as GameBackup;
        expect(file.game.gifts.find(x => x.description === 'stand mixer')!.wrap).toEqual({ size: 'big', shape: 'tallbox', weight: 'heavy', sound: 'thud', inside: { size: 'shoebox', shape: 'tallbox' } });
        expect(file.game.gifts.find(x => x.description === 'mystery')!.wrap?.nested).toBe(true);
        const r = parseBackup(file, { importerId: 'me', importerName: 'Ann' });
        const back = new GameLogic();
        back.fromState(r.state);
        expect(back.gifts.find(x => x.description === 'stand mixer')!.wrap).toMatchObject({ inside: { size: 'shoebox', shape: 'tallbox' } });
        expect(back.gifts.find(x => x.description === 'mystery')!.wrap).toMatchObject({ nested: true });
    });
});
