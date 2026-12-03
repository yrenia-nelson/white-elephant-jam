import { describe, expect, it } from 'vitest';
import {
    AI_WRAP_SYSTEM_PROMPT, AUTO_SHAPES, aiWrapMessages, autoWrap, guessWrap, insideOf, knownShape, packedAs, parseAiWrap, sanitizeWrap, sanitizeWrapHint,
    tooBigToBring, wantsAiWrap, wrapHintFrom, type Wrap, type WrapShape, type WrapSize, type WrapSound, type WrapWeight,
} from '../shared/wrap';
import { SHAPE_DIMS } from '../shared/wrapDims';
import { parseProductPage, readMeasurements } from '../worker/linkPreview';
import { LINK_PREVIEW_VERSION } from '../worker/linkCache';
import { POSTER, plansFor, solidFor } from '../src/components/unwrap3d/recipe';
import { buildPosterRibbon, buildPosterSheets, simulate } from '../src/components/unwrap3d/cloth';

/**
 * The gifts people really bring to white elephant parties (from gift guides and party lists), odd
 * shapes and ordinary ones, and what Auto wraps each as from its name: size, shape, weight, sound.
 * The ordinary ones are here too, so a rule for an odd one never knocks them off.
 */
type Row = [description: string, size: WrapSize, shape: WrapShape, weight: WrapWeight, sound: WrapSound];
const RESEARCH: Record<string, Row[]> = {
    'rolled paper goes in a poster tube': [
        ['Attack on Titan poster', 'big', 'poster', 'light', 'rustle'],
        ['art print', 'big', 'poster', 'light', 'rustle'],
        ['vintage map of the world', 'big', 'poster', 'light', 'rustle'],
        ['Millennium Falcon blueprint', 'big', 'poster', 'light', 'rustle'],
        ['roll of wrapping paper', 'big', 'poster', 'light', 'rustle'],
        ['mini poster', 'shoebox', 'poster', 'light', 'rustle'],
        ['giant poster', 'big', 'poster', 'light', 'rustle'], // a tube never too big to bring
    ],
    'folded fabric is flat; soft goods go in a bag': [
        ['Welcome to My Crib flag', 'shoebox', 'flat', 'light', 'rustle'],
        ['mushroom tapestry', 'shoebox', 'flat', 'light', 'rustle'],
        ['happy birthday banner', 'shoebox', 'flat', 'light', 'rustle'],
        ['sherpa throw blanket', 'shoebox', 'bag', 'light', 'rustle'],
        ['fleece blanket', 'shoebox', 'bag', 'light', 'rustle'],
        ['heated throw', 'shoebox', 'bag', 'medium', 'rustle'],
        ['weighted blanket', 'big', 'bag', 'heavy', 'rustle'],
        ['beach towel', 'shoebox', 'bag', 'light', 'rustle'],
        ['hammock', 'shoebox', 'bag', 'light', 'rustle'],
        ['sleeping bag', 'big', 'bag', 'light', 'rustle'],
    ],
    'framed things are flat boxes': [
        ['framed picture', 'big', 'flat', 'medium', 'thud'],
        ['framed poster', 'big', 'flat', 'medium', 'thud'], // framed, so not rolled
        ['canvas print of my dog', 'big', 'flat', 'medium', 'thud'],
        ['picture frame', 'shoebox', 'flat', 'medium', 'thud'],
        ['neon sign', 'big', 'flat', 'medium', 'thud'],
    ],
    'long things': [
        ['umbrella', 'big', 'longbox', 'medium', 'thud'],
        ['fishing rod', 'big', 'longbox', 'medium', 'thud'],
        ['golf club', 'big', 'longbox', 'medium', 'thud'],
        ['pool noodle', 'big', 'longbox', 'light', 'rustle'],
        ['ladder toss game', 'big', 'longbox', 'medium', 'rattle'],
        ['croquet set', 'big', 'longbox', 'medium', 'rattle'],
        ['skateboard', 'big', 'longbox', 'medium', 'thud'],
        ['nerf gun', 'big', 'longbox', 'light', 'rattle'],
        ['tripod', 'shoebox', 'longbox', 'light', 'thud'],
        ['giant novelty pencil', 'big', 'longbox', 'light', 'thud'],
        ['camping chair', 'big', 'longbox', 'medium', 'thud'],
        ['kayak', 'huge', 'longbox', 'heavy', 'thud'], // too big to bring: an IOU card (below)
    ],
    'yard games and giant things': [
        ['cornhole set', 'huge', 'box', 'heavy', 'thud'],
        ['giant jenga', 'big', 'box', 'heavy', 'rattle'],
        ['yard yahtzee', 'big', 'box', 'heavy', 'rattle'],
        ['bean bag chair', 'huge', 'lumpy', 'light', 'rustle'],
        ['giant teddy bear', 'huge', 'lumpy', 'light', 'rustle'],
        ['giant plush avocado', 'huge', 'lumpy', 'light', 'rustle'],
        ['jumbo candle', 'shoebox', 'tube', 'medium', 'thud'],
        ['moving box gag', 'huge', 'box', 'light', 'rustle'],
    ],
    'inflatables come deflated in a little box': [
        ['inflatable flamingo pool float', 'shoebox', 'box', 'light', 'rustle'],
        ['inflatable dinosaur costume', 'shoebox', 'box', 'light', 'rustle'],
        ['giant inflatable unicorn', 'shoebox', 'box', 'light', 'rustle'],
        ['air mattress', 'shoebox', 'box', 'light', 'rustle'],
    ],
    'tall things': [
        ['lamp', 'shoebox', 'tallbox', 'medium', 'thud'],
        ['leg lamp', 'shoebox', 'tallbox', 'medium', 'thud'],
        ['floor lamp', 'big', 'tallbox', 'heavy', 'thud'],
        ['stand mixer', 'big', 'tallbox', 'heavy', 'thud'],
        ['air fryer', 'big', 'tallbox', 'heavy', 'thud'],
        ['trash can', 'big', 'tallbox', 'heavy', 'thud'],
        ['nutcracker', 'shoebox', 'tallbox', 'light', 'thud'],
        ['tabletop christmas tree', 'big', 'tallbox', 'medium', 'thud'],
    ],
    'kitchen': [
        ['cutting board', 'big', 'flat', 'medium', 'thud'],
        ['charcuterie board', 'big', 'flat', 'medium', 'thud'],
        ['cast iron skillet', 'big', 'lumpy', 'heavy', 'thud'],
        ['dutch oven', 'big', 'round', 'heavy', 'thud'],
        ['popcorn maker', 'big', 'box', 'heavy', 'thud'],
        ['cotton candy machine', 'big', 'box', 'heavy', 'thud'],
        ['electric kettle', 'big', 'box', 'heavy', 'thud'],
        ['mug', 'shoebox', 'box', 'medium', 'thud'],
        ['knife set', 'big', 'box', 'heavy', 'thud'],
    ],
    'drinks and glass': [
        ['bottle of wine', 'shoebox', 'tube', 'heavy', 'slosh'],
        ['whiskey', 'shoebox', 'tube', 'heavy', 'slosh'],
        ['wine glasses', 'shoebox', 'box', 'medium', 'rattle'],
        ['whiskey stones', 'pocket', 'box', 'medium', 'rattle'],
        ['cocktail kit', 'shoebox', 'box', 'heavy', 'rattle'],
        ['six pack of craft beer', 'shoebox', 'box', 'heavy', 'slosh'],
        ['bottle opener', 'pocket', 'box', 'light', 'rattle'],
        ['Stanley cup', 'shoebox', 'tube', 'medium', 'thud'],
        ['hot sauce', 'pocket', 'tube', 'medium', 'slosh'],
        ['a pickle', 'pocket', 'tube', 'medium', 'slosh'],
        ['jar of pickles', 'shoebox', 'tube', 'heavy', 'slosh'],
    ],
    'clothes come in a shirt box; small soft things are lumpy': [
        ['ugly christmas sweater', 'shoebox', 'flat', 'light', 'rustle'],
        ['hoodie', 'shoebox', 'flat', 'light', 'rustle'],
        ['matching pajamas', 'shoebox', 'flat', 'light', 'rustle'],
        ['bath robe', 'shoebox', 'flat', 'light', 'rustle'],
        ['fuzzy socks', 'pocket', 'lumpy', 'light', 'rustle'],
        ['beanie', 'shoebox', 'lumpy', 'light', 'rustle'],
        ['slippers', 'shoebox', 'lumpy', 'light', 'rustle'],
        ['flashlight gloves', 'shoebox', 'lumpy', 'light', 'rustle'],
        ['neck pillow', 'shoebox', 'lumpy', 'light', 'rustle'],
        ['throw pillow', 'shoebox', 'lumpy', 'light', 'rustle'],
        ['squishmallow', 'shoebox', 'lumpy', 'light', 'rustle'],
    ],
    'ordinary gifts': [
        ['$25 gift card', 'pocket', 'flat', 'light', 'rustle'],
        ['lottery scratch offs', 'pocket', 'flat', 'light', 'rustle'],
        ['jigsaw puzzle', 'shoebox', 'box', 'medium', 'rattle'],
        ['Cards Against Humanity', 'shoebox', 'box', 'medium', 'rattle'],
        ['board game', 'shoebox', 'box', 'medium', 'rattle'],
        ['Lego set', 'big', 'box', 'heavy', 'rattle'],
        ['succulent', 'shoebox', 'bag', 'heavy', 'thud'],
        ['candle', 'pocket', 'tube', 'medium', 'thud'],
        ['bath bombs', 'shoebox', 'box', 'medium', 'thud'],
        ['lotion set', 'shoebox', 'bag', 'medium', 'slosh'],
        ['bluetooth speaker', 'shoebox', 'box', 'medium', 'thud'],
        ['Echo Dot', 'pocket', 'box', 'light', 'thud'],
        ['portable phone charger', 'pocket', 'box', 'light', 'thud'],
        ['ring light', 'shoebox', 'box', 'light', 'thud'],
        ['instax camera', 'shoebox', 'box', 'medium', 'thud'],
        ['cookbook', 'shoebox', 'flat', 'medium', 'thud'],
        ['wall calendar', 'shoebox', 'flat', 'light', 'rustle'],
        ['advent calendar', 'big', 'flat', 'medium', 'rattle'],
        ['chocolate', 'shoebox', 'sack', 'light', 'thud'],
        ['bag of coffee beans', 'shoebox', 'sack', 'medium', 'rustle'],
        ['coasters', 'pocket', 'box', 'medium', 'rattle'],
        ['pickle ornament', 'pocket', 'box', 'light', 'rattle'],
        ['funko pop', 'shoebox', 'box', 'light', 'thud'],
        ['dumbbells', 'shoebox', 'box', 'heavy', 'thud'],
        ['kettlebell', 'shoebox', 'lumpy', 'heavy', 'thud'],
        ['massage gun', 'shoebox', 'box', 'heavy', 'thud'],
        ['drone', 'shoebox', 'box', 'medium', 'thud'],
        ['wreath', 'shoebox', 'round', 'light', 'thud'],
        ['butter hat', 'shoebox', 'round', 'light', 'thud'],
        ['toilet paper', 'big', 'lumpy', 'light', 'rustle'],
        ['ukulele', 'big', 'lumpy', 'light', 'thud'],
        ['guitar', 'huge', 'lumpy', 'medium', 'thud'],
        ['sunglasses', 'pocket', 'box', 'light', 'thud'],
        ['sled', 'big', 'flat', 'light', 'thud'],
        ['basketball', 'big', 'lumpy', 'medium', 'thud'],
    ],
    'things named for a poster, a map or a blanket that are something else': [
        ['Red Flags party game', 'shoebox', 'box', 'medium', 'rattle'],
        ['world map jigsaw puzzle', 'shoebox', 'box', 'medium', 'rattle'],
        ['movie poster puzzle', 'shoebox', 'box', 'medium', 'rattle'],
        ['flag football set', 'big', 'lumpy', 'medium', 'thud'],
        ['vacuum insulated tumbler', 'shoebox', 'tallbox', 'medium', 'thud'],
        ['stick vacuum', 'big', 'longbox', 'heavy', 'thud'],
    ],
    'giant things a size up (only plush to huge)': [
        ['giant chocolate bar', 'big', 'bag', 'light', 'thud'],
        ['giant candy cane', 'big', 'longbox', 'light', 'thud'],
        ['oversized throw blanket', 'big', 'bag', 'light', 'rustle'],
    ],
};

describe('Auto wraps the gifts people really bring', () => {
    for (const [group, rows] of Object.entries(RESEARCH)) {
        it.each(rows)(`${group}: %s`, (description, size, shape, weight, sound) => {
            const { wrap, known } = guessWrap(description);
            expect(known).toBe(true);
            expect(wrap).toEqual({ size, shape, weight, sound });
        });
    }

    it('anything far too big to bring is an IOU card, but a guitar or a giant poster is still brought', () => {
        expect(autoWrap('kayak')).toMatchObject({ shape: 'card', inside: { size: 'huge', shape: 'longbox' } });
        for (const d of ['guitar', 'giant poster', 'bean bag chair', 'giant novelty pencil', 'cornhole set']) expect(tooBigToBring(guessWrap(d).wrap)).toBe(false);
    });
});

describe('the poster tube', () => {
    it('is a shape only our guess makes, and a page that predates it draws a box', () => {
        expect(AUTO_SHAPES).toContain('poster');
        expect(sanitizeWrap({ size: 'big', shape: 'poster', weight: 'light', sound: 'rustle' })).toEqual({ size: 'big', shape: 'poster', weight: 'light', sound: 'rustle' });
        // How an older page reads it: an unknown word is a box.
        expect(knownShape('poster')).toBe('poster');
        expect(knownShape('postertube')).toBe('box');
        // Opened with nothing else inside: it's the tube itself (its cap pops off and the roll slides out).
        expect(insideOf({ size: 'big', shape: 'poster' })).toEqual({ size: 'big', shape: 'poster', kind: 'same' });
    });

    it('lies on its side: long and low', () => {
        const d = SHAPE_DIMS.poster;
        expect(d.w).toBeGreaterThan(d.h * 3);
        expect(d.h).toBe(d.d);
        expect(d.half).toEqual([d.w / 2, d.h / 2, d.d / 2]);
    });

    it('unwraps as cloth: a ribbon round its middle, the paper in two halves torn along the top', () => {
        const plans = plansFor({ shape: 'poster', seed: 3, quality: 'low' });
        expect(plans.map(p => p.recipe.make)).toEqual(['posterRibbon', 'poster']);
        // The paper starts outside the tube's solid, and never comes apart into nonsense.
        const solid = solidFor('poster');
        const sheets = buildPosterSheets(POSTER.r, POSTER.len, POSTER.ends, 3);
        expect(sheets).toHaveLength(2);
        for (const s of sheets) {
            for (let k = 0; k < s.rest.length; k += 3) {
                const [x, y, z] = [s.rest[k], s.rest[k + 1], s.rest[k + 2]];
                const inside = Math.abs(x) < solid.hx && Math.abs(z) < solid.hz && y < solid.top && y > (solid.bottom ?? 0);
                expect(inside).toBe(false);
            }
        }
        const frames = simulate(sheets, solid);
        for (const f of frames) for (const step of [f[0], f[f.length - 1]]) expect(step.every(Number.isFinite)).toBe(true);
        // The two halves meet along the tears (the back is the front mirrored).
        const [front, back] = sheets;
        expect(front.rest[0]).toBeCloseTo(back.rest[0]);
        expect(front.rest[2]).toBeCloseTo(back.rest[2]);
        const ribbon = buildPosterRibbon(POSTER.r + 0.02, POSTER.r, 0.15);
        expect(simulate([ribbon], plans[0].solid, plans[0].window)[0].at(-1)!.every(Number.isFinite)).toBe(true);
    });
});

describe('the AI knows the new shape and how things are packed', () => {
    it('is told about poster tubes, folded flags, blankets and inflatables, with examples', () => {
        expect(AI_WRAP_SYSTEM_PROMPT).toMatch(/poster for a long cardboard tube/);
        expect(AI_WRAP_SYSTEM_PROMPT).toMatch(/folded flags/);
        expect(AI_WRAP_SYSTEM_PROMPT).toMatch(/inflatable comes deflated/);
        const examples = aiWrapMessages('x').filter(m => m.role === 'assistant').map(m => parseAiWrap(m.content));
        expect(examples).toContainEqual({ size: 'big', shape: 'poster', weight: 'light', sound: 'rustle' });
        expect(examples).toContainEqual({ size: 'shoebox', shape: 'flat', weight: 'light', sound: 'rustle' });
    });

    it('never answers an IOU card (that is ours to make, with the real thing inside)', () => {
        expect(AI_WRAP_SYSTEM_PROMPT).toMatch(/never card/);
        expect(parseAiWrap('huge card light rustle')).toEqual({ size: 'huge', shape: 'box', weight: 'light', sound: 'rustle' });
    });

    it('reads "poster tube" as the poster tube, and a plain "tube" as a bottle', () => {
        expect(parseAiWrap('Big poster tube, light, rustle.')).toEqual({ size: 'big', shape: 'poster', weight: 'light', sound: 'rustle' });
        expect(parseAiWrap('shoebox tube heavy slosh')?.shape).toBe('tube');
    });
});

describe('a shop link: how it is packed beats the numbers', () => {
    it('a rolled poster goes in a tube as long as its short side', () => {
        expect(wrapHintFrom({ dimsIn: [22.375, 34], weightLb: 0.2 }, 'Trends International Attack on Titan - Key Art Wall Poster'))
            .toEqual({ size: 'big', shape: 'poster', weight: 'light', sound: 'rustle' });
        expect(wrapHintFrom({ dimsIn: [11, 17] }, 'mini poster 11x17')).toMatchObject({ size: 'shoebox', shape: 'poster' });
        expect(wrapHintFrom({ dimsIn: [36, 48, 0.1] }, 'huge world map poster')).toMatchObject({ size: 'big', shape: 'poster' });
        // No numbers: as the name says.
        expect(wrapHintFrom({}, 'Poster')).toEqual({ size: 'big', shape: 'poster', weight: 'light', sound: 'rustle' });
    });

    it('a flag, a tapestry or a blanket is folded, whatever its size laid out', () => {
        expect(wrapHintFrom({ dimsIn: [36, 24] }, 'Welcome to My Crib Flag，2x3 Feet Tapestry Funny Poster Durable Man Cave Wall Flag'))
            .toEqual({ size: 'shoebox', shape: 'flat', weight: 'light', sound: 'rustle' });
        expect(wrapHintFrom({ dimsIn: [60, 80], weightLb: 1.9 }, 'Large Tapestry Wall Hanging')).toMatchObject({ size: 'shoebox', shape: 'flat', weight: 'medium' });
        expect(wrapHintFrom({ dimsIn: [50, 60, 1], weightLb: 1.5 }, 'Sherpa Fleece Throw Blanket')).toMatchObject({ size: 'shoebox', shape: 'bag', weight: 'medium' });
        expect(wrapHintFrom({ dimsIn: [48, 72], weightLb: 15 }, 'Weighted Blanket 15 lbs')).toMatchObject({ size: 'big', shape: 'bag', weight: 'heavy' });
        // Folded, it's the thing itself: no product box inside.
        expect(wrapHintFrom({ dimsIn: [36, 24] }, 'Flag').inside).toBeUndefined();
    });

    it('an inflatable comes in a little box, however big it blows up', () => {
        expect(wrapHintFrom({ dimsIn: [72, 60, 40], weightLb: 3.1 }, 'Giant Inflatable Flamingo Pool Float')).toEqual({ size: 'big', shape: 'box', weight: 'heavy', sound: 'rustle' });
        expect(wrapHintFrom({ dimsIn: [72, 60, 40], weightLb: 1 }, 'Inflatable Dinosaur Costume')).toMatchObject({ size: 'shoebox', shape: 'box' });
    });

    it('two numbers and no thickness, light, is a sheet of paper, rolled', () => {
        expect(wrapHintFrom({ dimsIn: [24, 36] })).toEqual({ size: 'big', shape: 'poster', weight: 'light', sound: 'rustle' });
        expect(wrapHintFrom({ dimsIn: [24, 36, 0.1], weightLb: 0.3 })).toMatchObject({ shape: 'poster', weight: 'light' });
        // Not a tumbler (a round thing's two numbers), and not anything heavy or thick.
        expect(wrapHintFrom({ dimsIn: [5.43, 11.02], weightLb: 1.2 }).shape).toBe('tube');
        expect(wrapHintFrom({ dimsIn: [14, 12], weightLb: 6 }).shape).not.toBe('poster');
        expect(wrapHintFrom({ dimsIn: [24, 36, 1.5], weightLb: 4 }).shape).toBe('flat');
        // Square isn't a poster: a vinyl record, a 12 x 12 calendar.
        expect(wrapHintFrom({ dimsIn: [12.3, 12.3, 0.2], weightLb: 0.4 }).shape).not.toBe('poster');
        expect(wrapHintFrom({ dimsIn: [12, 12] }).shape).not.toBe('poster');
        // A framed poster is as the numbers say (a flat box), not rolled.
        expect(wrapHintFrom({ dimsIn: [25, 37, 1.2], weightLb: 5 }, 'Framed Poster').shape).toBe('flat');
    });

    it('the detector puts fabric before paper and skips things only named for them', () => {
        expect(packedAs('Tapestry Funny Poster')?.kind).toBe('folded');
        expect(packedAs('Framed Art Print')?.kind).toBe('framed');
        expect(packedAs('Unframed Version, Wall Poster')?.kind).toBe('rolled');
        for (const t of ['Red Flags: The Party Game', 'World Map Jigsaw Puzzle 1000 Pieces', 'Rustic Blanket Ladder', 'Heated Towel Warmer', 'Flag Football Set']) expect(packedAs(t)).toBeUndefined();
    });

    it('numbers too thick or heavy for paper or a folded flag win over the word', () => {
        expect(wrapHintFrom({ dimsIn: [27, 39, 2], weightLb: 9 }, 'Movie Poster in Black Frame Wall Decor').shape).toBe('flat');
        expect(wrapHintFrom({ dimsIn: [16, 12, 6], weightLb: 4 }, 'Poster Board Pack').shape).not.toBe('poster');
        expect(wrapHintFrom({ dimsIn: [20, 14, 8], weightLb: 7 }, 'American Flag Display Case Shadow Box')).not.toMatchObject({ shape: 'flat', size: 'shoebox' });
    });

    it('keeps the sound a link said, and only known words', () => {
        expect(sanitizeWrapHint({ size: 'big', shape: 'poster', weight: 'light', sound: 'rustle' })).toEqual({ size: 'big', shape: 'poster', weight: 'light', sound: 'rustle' });
        expect(sanitizeWrapHint({ size: 'big', sound: 'boom' })).toEqual({ size: 'big' });
    });

    it('reads feet', () => {
        const row = (k: string, v: string) => `<tr><th class="a-color-secondary prodDetSectionEntry">${k}</th><td>${v}</td></tr>`;
        expect(readMeasurements(row('Size', '3 x 5 Feet'))).toEqual({ dimsIn: [36, 60] });
        expect(readMeasurements(row('Size', '2x3 ft'))).toEqual({ dimsIn: [24, 36] });
        expect(readMeasurements(row('Product Dimensions', '34"L x 22.375"W'))).toEqual({ dimsIn: [34, 22.375] });
    });
});

describe('the two Amazon links that came back as huge plain boxes', () => {
    const amazon = (title: string, details: string, canonical = '') => `<!doctype html><html><head><title>${title}</title>${canonical ? `<link rel="canonical" href="${canonical}"/>` : ''}</head>
        <body><img id="landingImage" data-old-hires="https://m.media-amazon.com/images/I/x.jpg"><table>${details}</table></body></html>`;
    const row = (k: string, v: string) => `<tr><th class="a-color-secondary prodDetSectionEntry">    ${k}   </th>  <td class="prodDetAttrValue">    ${v}   </td></tr>`;

    it('B017S9THMC, an Attack on Titan poster: our short name loses "Poster", but the shop\'s title says it', async () => {
        const html = amazon('Amazon.com: Trends International Attack on Titan - Key Art Wall Poster, 22.375&quot; x 34&quot;, Unframed Version : Home &amp; Kitchen',
            row('Product Dimensions', '22.375&#34;W x 34&#34;H') + row('Item Weight', '3.2 ounces'),
            'https://www.amazon.com/Trends-International-Attack-Titan-Poster/dp/B017S9THMC');
        const p = await parseProductPage(html, 'https://www.amazon.com/dp/B017S9THMC');
        expect(p.title).not.toMatch(/poster/i);
        expect(p.wrap).toEqual({ size: 'big', shape: 'poster', weight: 'light', sound: 'rustle' });
        // And in the picker: the shop's hint, whatever the AI says about the short name.
        const ai: Wrap = { size: 'huge', shape: 'box', weight: 'heavy', sound: 'thud' };
        expect(autoWrap(p.title!, p.wrap, ai)).toEqual({ size: 'big', shape: 'poster', weight: 'light', sound: 'rustle' });
    });

    it('a title without the word still gets it from the page\'s own link', async () => {
        const html = amazon('Amazon.com: Trends International Attack on Titan : Home &amp; Kitchen', row('Product Dimensions', '22.375&#34;W x 34&#34;H'),
            'https://www.amazon.com/Trends-International-Attack-Titan-Poster/dp/B017S9THMC');
        expect((await parseProductPage(html, 'https://www.amazon.com/dp/B017S9THMC')).wrap).toMatchObject({ shape: 'poster' });
    });

    it('B0D3Q91PWS, a 2 x 3 ft flag: folded, about a shoebox, though its title also says "Poster"', async () => {
        const html = amazon('Amazon.com: Welcome to My Crib Flag，2x3 Feet Tapestry Funny Poster Durable Man Cave Wall Flag with Brass Grommets room decor for bed : Patio, Lawn &amp; Garden',
            row('Product Dimensions', '36&#34;L x 24&#34;W'));
        const p = await parseProductPage(html, 'https://www.amazon.com/dp/B0D3Q91PWS');
        expect(p.wrap).toEqual({ size: 'shoebox', shape: 'flat', weight: 'light', sound: 'rustle' });
        expect(autoWrap(p.title!, p.wrap)).toEqual({ size: 'shoebox', shape: 'flat', weight: 'light', sound: 'rustle' });
    });

    it('cached previews are worked out again', () => {
        expect(LINK_PREVIEW_VERSION).toBeGreaterThanOrEqual(3);
    });
});

describe('the picker\'s Auto choice (autoWrap)', () => {
    it('a rule that knows the shape beats the AI; one that only knows the kind of a big gift takes the AI\'s shape', () => {
        const aiBox: Wrap = { size: 'huge', shape: 'box', weight: 'heavy', sound: 'thud' };
        expect(autoWrap('movie poster', undefined, aiBox).shape).toBe('poster');
        expect(wantsAiWrap('movie poster')).toBe(false);
        expect(wantsAiWrap('cutting board')).toBe(false);
        // A knife set: our rules only know it's a kitchen thing, so a big one's shape is the AI's.
        expect(wantsAiWrap('knife set')).toBe(true);
        expect(autoWrap('knife set', undefined, { size: 'big', shape: 'longbox', weight: 'heavy', sound: 'thud' }).shape).toBe('longbox');
        // Unknown to our rules: the AI's guess.
        expect(wantsAiWrap('qwzx flarb')).toBe(true);
        expect(autoWrap('qwzx flarb', undefined, { size: 'big', shape: 'poster', weight: 'light', sound: 'rustle' })).toEqual({ size: 'big', shape: 'poster', weight: 'light', sound: 'rustle' });
    });

    it('the shop link wins on size and shape; a sack too big for one is a bag; inside follows the link', () => {
        expect(autoWrap('chocolate', { size: 'big' }).shape).toBe('bag');
        expect(autoWrap('stand mixer', { size: 'big', shape: 'tallbox', inside: { size: 'shoebox', shape: 'tallbox' } })).toMatchObject({ inside: { size: 'shoebox', shape: 'tallbox' } });
        expect(autoWrap('kayak', { size: 'huge', shape: 'longbox', weight: 'heavy' }).shape).toBe('card');
    });
});
