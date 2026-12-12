import { test, expect, type Page } from '@playwright/test';
import { readyUp, startGame } from './lobby';
import { tryStealFromTable, unwrapFromTable } from './tableActions';

const PLAYER_NAME_INPUT = 'input[placeholder="e.g. Jolly Nick"]';
const GIFT_INPUT = 'input[placeholder="e.g. A mystery cactus"]';
const LOBBY_TITLE = 'h2:has-text("Game Lobby")';

const myTurn = (p: Page) => p.getByText('Your Turn!').isVisible().catch(() => false);

// A steal gets a reveal as big as an unwrap: the thief, the one robbed and anyone watching all see the
// gift snatched across, with both names and the steals it has left. The watcher's page is dark, to
// check the reveal there too.
test('a steal plays its reveal for the thief, the one robbed, and a watcher', async ({ browser }) => {
    test.setTimeout(90000);
    const contexts = await Promise.all([
        browser.newContext({ viewport: { width: 1100, height: 900 } }),
        browser.newContext({ viewport: { width: 1100, height: 900 } }),
        browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'dark' }),
    ]);
    try {
        const [a, b, watcher] = await Promise.all(contexts.map(c => c.newPage()));
        await a.goto('/');
        await a.fill(PLAYER_NAME_INPUT, 'Robin');
        await a.click('button:has-text("Create New Game")');
        await expect(a.locator(LOBBY_TITLE)).toBeVisible();
        await b.goto(a.url());
        await b.fill(PLAYER_NAME_INPUT, 'Sam');
        await b.click('button:has-text("Join"):not([data-testid="demo-as-guest"])');
        await expect(b.locator(LOBBY_TITLE)).toBeVisible();
        await watcher.goto(a.url());
        await watcher.getByTestId('watch-game').click();
        await expect(watcher.getByTestId('watching-banner')).toBeVisible();
        for (const p of [a, b]) {
            await p.fill(GIFT_INPUT, 'A yodeling pickle');
            await p.click('button:has-text("Add to Pile")');
        }
        // Let startGame ready the host last, so the countdown can't finish before it runs.
        await readyUp(b);
        await startGame(a);
        await expect.poll(async () => (await myTurn(a)) || (await myTurn(b)), { timeout: 15000 }).toBe(true);
        const [opener, thief] = (await myTurn(a)) ? [a, b] : [b, a];
        const [openerName, thiefName] = opener === a ? ['Robin', 'Sam'] : ['Sam', 'Robin'];

        await unwrapFromTable(opener);
        // An unwrap isn't a steal.
        await expect(opener.getByTestId('unwrap-reveal')).toBeVisible({ timeout: 8000 });
        await expect(opener.getByTestId('steal-reveal')).toHaveCount(0);

        await expect.poll(() => myTurn(thief), { timeout: 10000 }).toBe(true);
        await expect.poll(() => tryStealFromTable(thief), { timeout: 10000 }).toBe(true);

        // Watch all three splashes concurrently. Twenty trips to WebKit for the thief's
        // bounding box alone could take longer than the other two players' entire reveals.
        const views = await Promise.all([thief, opener, watcher].map(async p => {
            const canvas = p.getByTestId('table-canvas');
            const splash = p.getByTestId('steal-reveal');
            const gift = p.getByTestId('steal-reveal-gift');
            await expect(canvas).toHaveAttribute('data-reactions', /:steal\b.*:(robbed|faint|fist|chase|knees|cling)\b/);
            await expect(splash).toHaveAttribute('data-getaway', /\w/);
            const flair = await canvas.getAttribute('data-steal-flair');
            const getaway = await splash.getAttribute('data-getaway');

            const who = p === thief ? 'You' : thiefName;
            await expect(p.getByTestId('steal-reveal-headline')).toHaveText(`${who} stole a yodeling pickle.`, { timeout: 15_000 });
            // Measure the gift every frame as it lands, in the page's own clock. The thief's
            // frame must stay round throughout the landing, and everyone's must end round.
            const shapes = await gift.locator('> div').evaluate(async el => {
                const ratios: number[] = [];
                const start = performance.now();
                do {
                    await new Promise(requestAnimationFrame);
                    if (!el.isConnected) break;
                    const box = el.getBoundingClientRect();
                    ratios.push(box.width / box.height);
                } while (ratios.length < 6 || performance.now() - start < 500);
                return ratios;
            });
            expect(shapes.length).toBeGreaterThan(5);
            for (const ratio of shapes) expect(ratio).toBeCloseTo(1, 1);
            expect(shapes.at(-1)).toBeCloseTo(1, 2);
            await expect(gift).toBeVisible();
            await expect(p.getByTestId('steal-reveal-robbed')).toHaveText(p === opener ? "You've been robbed!" : `${openerName} has been robbed.`);
            await expect(p.getByTestId('unwrap-reveal')).toHaveCount(0);

            // The ring counts down one: three steals became two (not locked).
            await expect(p.getByTestId('steal-reveal-left')).toHaveText('2 steals left');
            await expect(splash.getByTestId('steal-ring')).toHaveAttribute('data-steals-left', '2');
            if (p === watcher) {
                await expect(p.getByTestId('steal-reveal-thief')).toHaveText(thiefName);
                await expect(p.getByTestId('steal-reveal-victim')).toHaveText(openerName);
                await expect(p.getByTestId('steal-reveal-locked')).toHaveCount(0);
            }
            if (p === thief) {
                // Skip while the splash is still up, without waiting for the screenshots.
                await p.getByTestId('steal-reveal-skip').dispatchEvent('click');
                await expect(splash).toHaveCount(0, { timeout: 1500 });
            } else {
                const role = p === watcher ? 'watcher-dark' : 'victim';
                await p.screenshot({ path: test.info().outputPath(`steal-reveal-${role}.png`) });
                await expect(splash).toHaveCount(0, { timeout: 8000 });
            }
            return { flair, getaway };
        }));
        // Every screen plays the same look, at the table and on the splash.
        expect(views[0].flair).toBeTruthy();
        for (const view of views) expect(view).toEqual(views[0]);
        // And it plays once: it doesn't come back.
        await opener.waitForTimeout(1000);
        for (const p of [thief, opener, watcher]) await expect(p.getByTestId('steal-reveal')).toHaveCount(0);
    } finally {
        await Promise.all(contexts.map(c => c.close()));
    }
});

// The snatch, by hand, in a game: the thief pulls it their way (the one robbed and a watcher see it
// strain), then rips it away; everyone's splash goes on from there together.
test("a steal's snatch by hand: the thief rips it away, and everyone sees it", async ({ browser }) => {
    test.setTimeout(90000);
    const contexts = await Promise.all([0, 1, 2].map(() => browser.newContext({ viewport: { width: 1100, height: 900 } })));
    try {
        const [a, b, watcher] = await Promise.all(contexts.map(c => c.newPage()));
        await a.goto('/');
        await a.fill(PLAYER_NAME_INPUT, 'Robin');
        await a.click('button:has-text("Create New Game")');
        await expect(a.locator(LOBBY_TITLE)).toBeVisible();
        await b.goto(a.url());
        await b.fill(PLAYER_NAME_INPUT, 'Sam');
        await b.click('button:has-text("Join"):not([data-testid="demo-as-guest"])');
        await expect(b.locator(LOBBY_TITLE)).toBeVisible();
        await watcher.goto(a.url());
        await watcher.getByTestId('watch-game').click();
        await expect(watcher.getByTestId('watching-banner')).toBeVisible();
        for (const p of [a, b]) {
            await p.fill(GIFT_INPUT, 'A yodeling pickle');
            await p.click('button:has-text("Add to Pile")');
            await readyUp(p);
        }
        await startGame(a);
        await expect.poll(async () => (await myTurn(a)) || (await myTurn(b)), { timeout: 15000 }).toBe(true);
        const [opener, thief] = (await myTurn(a)) ? [a, b] : [b, a];
        await unwrapFromTable(opener);
        await expect.poll(() => myTurn(thief), { timeout: 10000 }).toBe(true);
        await expect.poll(() => tryStealFromTable(thief), { timeout: 10000 }).toBe(true);

        // The thief takes hold and pulls (left alone, it's taken for them in a few seconds).
        const splash = (p: Page) => p.getByTestId('steal-reveal');
        const pad = thief.getByTestId('steal-tug-pad');
        await expect(pad).toBeVisible({ timeout: 15000 });
        const box = (await pad.boundingBox())!;
        const x0 = box.x + box.width * 0.4, y0 = box.y + box.height * 0.3;
        // Whichever quick-fire steal it was dealt (stealTug.ts TUG_GAME), a drag all the way takes it.
        await thief.mouse.move(x0, y0);
        await thief.mouse.down();
        await thief.mouse.move(x0 + 110, y0, { steps: 5 });
        for (const p of [thief, opener, watcher]) await expect(splash(p)).toHaveAttribute('data-tug', 'on', { timeout: 5000 });
        await expect(opener.getByTestId('steal-tug')).toHaveAttribute('data-me', 'victim');
        await expect(watcher.getByTestId('steal-tug')).toHaveAttribute('data-me', 'other');
        // Only the thief has anything to do.
        for (const p of [opener, watcher]) {
            await expect(p.getByTestId('steal-tug-pad')).toHaveCount(0);
            await expect(p.getByTestId('steal-tug-take')).toHaveCount(0);
        }
        // It strains the thief's way on everyone's screen.
        const x = async (p: Page) => Number(await splash(p).getAttribute('data-tug-x').catch(() => '0'));
        for (const p of [opener, watcher]) await expect.poll(() => x(p), { timeout: 3000 }).toBeGreaterThan(0.3);
        // And, pulling by hand, the thief's hand on it, yanking.
        for (const p of [opener, watcher]) await expect(p.getByTestId('steal-tug-hand')).toHaveCSS('opacity', '1', { timeout: 3000 });
        await expect(thief.getByTestId('steal-tug-hand')).toHaveCount(0);
        await opener.screenshot({ path: test.info().outputPath('steal-snatch-robbed.png') });

        // Snatched: everyone goes on from there.
        await thief.mouse.move(x0 + 240, y0 - 30, { steps: 6 });
        await thief.mouse.up();
        for (const p of [thief, opener, watcher]) {
            await expect(splash(p)).toHaveAttribute('data-tug', 'off', { timeout: 5000 });
            await expect(p.getByTestId('steal-reveal-banner')).toBeVisible({ timeout: 5000 });
        }
        await expect(opener.getByTestId('steal-reveal-robbed')).toHaveText("You've been robbed!");
        for (const p of [thief, opener, watcher]) await expect(splash(p)).toHaveCount(0, { timeout: 12000 });
    } finally {
        await Promise.all(contexts.map(c => c.close()));
    }
});
