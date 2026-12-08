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
        for (const [p, g] of [[a, 'A yodeling pickle'], [b, 'A yodeling pickle']] as const) {
            await p.fill(GIFT_INPUT, g);
            await p.click('button:has-text("Add to Pile")');
            await readyUp(p);
        }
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

        // On the table first: the thief runs over and grabs it, and the one robbed is bowled over.
        for (const p of [thief, opener, watcher]) {
            await expect(p.getByTestId('table-canvas')).toHaveAttribute('data-reactions', /:steal\b.*:(robbed|faint|fist|chase|knees|cling)\b/, { timeout: 5000 });
        }
        // Every screen plays the same look (stealFlair.ts: dealt from the steal's event), at the table and on the splash.
        const looks = await Promise.all([thief, opener, watcher].map(p => p.getByTestId('table-canvas').getAttribute('data-steal-flair')));
        expect(looks[0]).toBeTruthy();
        expect(new Set(looks).size).toBe(1);
        for (const p of [thief, opener, watcher]) await expect(p.getByTestId('steal-reveal')).toHaveAttribute('data-show', /\w/, { timeout: 8000 });
        const shows = await Promise.all([thief, opener, watcher].map(p => p.getByTestId('steal-reveal').getAttribute('data-show')));
        expect(new Set(shows).size).toBe(1);
        // Then the splash, everyone's worded for them; the newest reveal replaces the unwrap's.
        const headline = (p: Page) => p.getByTestId('steal-reveal-headline');
        const robbed = (p: Page) => p.getByTestId('steal-reveal-robbed');
        await expect(headline(thief)).toHaveText('You stole a yodeling pickle.', { timeout: 8000 });
        // The gift's round frame stays round as it lands (a squash would stretch a shop photo), and after.
        const shapes: number[] = [];
        for (let i = 0; i < 20; i++) {
            const b = await thief.getByTestId('steal-reveal-gift').locator('> div').boundingBox();
            if (b) shapes.push(b.width / b.height);
            await thief.waitForTimeout(25);
        }
        expect(shapes.length).toBeGreaterThan(5);
        for (const r of shapes) expect(r).toBeCloseTo(1, 1);
        for (const p of [thief, opener, watcher]) {
            // (The steal reaches the other two a moment later: on CI, over 6 s once.)
            await expect(p.getByTestId('steal-reveal-gift')).toBeVisible({ timeout: 15000 });
            await expect.poll(async () => {
                const box = await p.getByTestId('steal-reveal-gift').locator('> div').boundingBox();
                return box ? Math.round((box.width / box.height) * 100) / 100 : 0;
            }, { timeout: 6000 }).toBe(1);
        }
        await expect(robbed(thief)).toHaveText(`${openerName} has been robbed.`);
        await expect(headline(opener)).toHaveText(`${thiefName} stole a yodeling pickle.`, { timeout: 8000 });
        await expect(robbed(opener)).toHaveText("You've been robbed!");
        await expect(headline(watcher)).toHaveText(`${thiefName} stole a yodeling pickle.`, { timeout: 8000 });
        await expect(robbed(watcher)).toHaveText(`${openerName} has been robbed.`);
        for (const p of [thief, opener, watcher]) await expect(p.getByTestId('unwrap-reveal')).toHaveCount(0);
        await expect(watcher.getByTestId('steal-reveal-thief')).toHaveText(thiefName);
        await expect(watcher.getByTestId('steal-reveal-victim')).toHaveText(openerName);

        // The ring counts down one: three steals became two (not locked).
        for (const p of [thief, opener, watcher]) {
            await expect(p.getByTestId('steal-reveal-left')).toHaveText('2 steals left', { timeout: 6000 });
            await expect(p.getByTestId('steal-reveal').getByTestId('steal-ring')).toHaveAttribute('data-steals-left', '2');
        }
        await expect(watcher.getByTestId('steal-reveal-locked')).toHaveCount(0);
        await watcher.screenshot({ path: test.info().outputPath('steal-reveal-watcher-dark.png') });
        await opener.screenshot({ path: test.info().outputPath('steal-reveal-victim.png') });

        // Skip clears it at once; otherwise it clears itself, quickly (it never holds up the game).
        // (A click straight on the button: it's still moving, and Playwright would wait for it to hold
        // still, by which time on a slow machine the reveal has ended on its own and the button is gone.)
        await thief.getByTestId('steal-reveal-skip').evaluate(b => (b as HTMLButtonElement).click(), undefined, { timeout: 1000 }).catch(() => {});
        await expect(thief.getByTestId('steal-reveal')).toHaveCount(0, { timeout: 1500 });
        for (const p of [opener, watcher]) await expect(p.getByTestId('steal-reveal')).toHaveCount(0, { timeout: 8000 });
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
        // Which quick-fire steal it is depends on the getaway the steal was dealt (stealTug.ts TUG_GAME).
        const game = await pad.getAttribute('data-game');
        // (Every one is a drag any way; the plain yank wants a full pull to rip it free, the others a flick will do.)
        const way = game === 'flick' ? -1 : 1;
        await thief.mouse.move(x0, y0);
        await thief.mouse.down();
        await thief.mouse.move(x0 + 110 * way, y0, { steps: 5 });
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
        await thief.mouse.move(x0 + 240 * way, y0 - 30, { steps: 6 });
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
