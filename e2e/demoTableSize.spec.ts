import { test, expect, type Page } from '@playwright/test';

// The Demos list's "Table size": practice with a crowd the size of a real game (16 or so).
// Screenshots go to SHOTS_DIR if set (to look at by eye), else the test's own output folder.
const shot = (testInfo: { outputPath: (n: string) => string }, name: string) =>
    process.env.SHOTS_DIR ? `${process.env.SHOTS_DIR}/${name}` : testInfo.outputPath(name);

const pickSeats = async (page: Page, seats: number) => {
    await page.getByTestId('demo-seats').selectOption(String(seats));
    await expect(page.getByTestId('demo-seats')).toHaveValue(String(seats));
};

test('Table size: 16 seats at "Play a round", in turn order, and the bots play', async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1280, height: 860 });
    // What the bots think, as the server says it.
    const moves: string[] = [];
    page.on('websocket', ws => ws.on('framereceived', f => {
        const m = typeof f.payload === 'string' && f.payload.startsWith('{"type":"BOT_THINKING"') ? JSON.parse(f.payload) : null;
        if (m?.act) moves.push(m.playerId);
    }));
    await page.goto('/');
    // The usual is 5; the choice sticks in this browser.
    await expect(page.getByTestId('demo-seats')).toHaveValue('5');
    await pickSeats(page, 16);
    await page.reload();
    await expect(page.getByTestId('demo-seats')).toHaveValue('16');

    await page.getByTestId('demo-play').click();
    await expect(page.getByTestId('table-view')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('table-seat')).toHaveCount(16);
    await expect(page.getByTestId('table-wrapped-gift')).toHaveCount(16);
    // The turn order folds a big game away; opened up, it lists all 16.
    const order = page.getByTestId('turn-order');
    await expect(order.getByTestId('turn-order-more')).toBeVisible();
    await order.getByTestId('turn-order-more').click();
    await expect(order.getByTestId('turn-order-player')).toHaveCount(16);
    await expect(order.locator('[aria-current="step"]')).toHaveCount(1);
    // A bot is up, its pointer shown in full; at 16 the waiting bots still fidget (faint dots).
    await expect(page.locator('[data-testid="remote-cursor"][data-faint="false"]')).toBeAttached({ timeout: 20_000 });
    await expect(page.locator('[data-testid="remote-cursor"][data-faint="true"]').first()).toBeAttached({ timeout: 15_000 });
    await page.screenshot({ path: shot(testInfo, 'table-16-desktop.png') });
    // A bot makes its move: a gift is opened.
    await expect(page.getByTestId('table-opened-gift').first()).toBeAttached({ timeout: 60_000 });
    expect(moves.length).toBeGreaterThan(0);
});

for (const { seats, width, height, name } of [
    { seats: 24, width: 1280, height: 860, name: 'desktop' },
    { seats: 16, width: 390, height: 844, name: 'phone' },
    { seats: 24, width: 390, height: 844, name: 'phone' },
]) {
    test(`Table size: a ${seats}-seat table fits on a ${name}${seats > 16 ? ", and waiting bots only tap" : ""}`, async ({ browser }, testInfo) => {
        test.setTimeout(120_000);
        const ctx = await browser.newContext({ viewport: { width, height }, colorScheme: name === 'phone' ? 'dark' : 'light' });
        const page = await ctx.newPage();
        try {
            await page.goto('/');
            await pickSeats(page, seats);
            if (name === 'phone') {
                await page.getByTestId('demo-play').scrollIntoViewIfNeeded();
                await page.screenshot({ path: shot(testInfo, 'demos-list-phone-dark.png') });
            }
            await page.getByTestId('demo-play').click();
            await expect(page.getByTestId('table-view')).toBeVisible({ timeout: 15_000 });
            await expect(page.getByTestId('table-seat')).toHaveCount(seats);
            await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
            // A bot is up: its pointer is shown in full.
            await expect(page.locator('[data-testid="remote-cursor"][data-faint="false"]')).toBeAttached({ timeout: 20_000 });
            if (seats > 16) {
                // Above 16 players no one's hovering is shared, so the waiting bots show no pointer:
                // only, now and then, a faint tap.
                await expect(page.locator('[data-testid="tap-ripple"][data-faint="true"]').first()).toBeAttached({ timeout: 30_000 });
                // (The bot whose turn just ended may still be taking its pointer home, faint, for a second.)
                for (let i = 0; i < 16; i++) {
                    expect(await page.locator('[data-testid="remote-cursor"][data-faint="true"]').count()).toBeLessThanOrEqual(1);
                    await page.waitForTimeout(250);
                }
            }
            await page.screenshot({ path: shot(testInfo, `table-${seats}-${name}.png`) });
        } finally {
            await ctx.close();
        }
    });
}

test('Table size: "Join as a guest" at 16 seats: a bot host and a guest, the rest walk in and you play at 16', async ({ page }, testInfo) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto('/');
    await pickSeats(page, 16);
    await page.getByTestId('demo-as-guest').click();
    await expect(page.getByTestId('demo-lobby-note')).toContainText('a bot is the host');
    await expect(page.locator('[data-testid="player-row"]')).toHaveCount(3);
    await page.fill('input[placeholder="e.g. A mystery cactus"]', 'fuzzy socks');
    await page.click('button:has-text("Add to Pile")');
    await page.getByTestId('demo-ready').click();
    await expect(page.locator('[data-testid="player-row"]')).toHaveCount(16, { timeout: 20_000 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: shot(testInfo, 'guest-lobby-16-phone-dark.png'), fullPage: true });
    await expect(page.getByTestId('table-view')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('table-seat')).toHaveCount(16);
});

test('Table size: "Try being a host" at 24 seats fills the lobby in about half a minute', async ({ page }, testInfo) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto('/');
    await pickSeats(page, 24);
    await page.getByTestId('demo-as-host').click();
    await expect(page.getByTestId('demo-hosting-note')).toContainText('23 more bots are on the way');
    await expect(page.locator('[data-testid="player-row"]')).toHaveCount(24, { timeout: 40_000 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: shot(testInfo, 'host-lobby-24-phone-dark.png'), fullPage: true });
});

for (const { width, height, scheme, name } of [
    { width: 1280, height: 900, scheme: 'light', name: 'desktop' },
    { width: 390, height: 844, scheme: 'dark', name: 'phone-dark' },
] as const) {
    test(`The demos' size picker sits with the three demos, not the film (${name})`, async ({ page }, testInfo) => {
        await page.setViewportSize({ width, height });
        await page.emulateMedia({ colorScheme: scheme });
        await page.goto('/');
        // A real label for the select; the options are plain numbers, and the "people" are in quotes (apart
        // from you, they're bots). Beside it, the standard game or boomerang mode.
        await expect(page.getByRole('radiogroup', { name: 'Which game the demos play' })).toBeVisible();
        await expect(page.getByTestId('demo-group')).toContainText('\u201cpeople\u201d');
        await expect(page.getByTestId('demo-group')).not.toContainText('Table size');
        const select = page.getByLabel('How many people in the demos, you included');
        await expect(select).toHaveAttribute('data-testid', 'demo-seats');
        // (The options by the select's test id: through its label, reading them crashes Playwright's Firefox.)
        expect(await page.getByTestId('demo-seats').locator('option').allInnerTexts()).toEqual(['5', '10', '16', '24']);
        // In the page: the film's row, then the table size, then the demos it sets.
        const order = await page.evaluate(() => {
            const at = (id: string) => document.querySelector(`[data-testid="${id}"]`)!;
            const follows = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
            return {
                afterFilm: follows(at('watch-film'), at('demo-seats')),
                beforeDemos: ['demo-play', 'demo-as-guest', 'demo-as-host'].every(id => follows(at('demo-seats'), at(id))),
                withDemos: ['demo-play', 'demo-as-guest', 'demo-as-host'].every(id => at('demo-group').contains(at(id))),
                notWithFilm: !at('demo-group').contains(at('watch-film')),
                fits: document.documentElement.scrollWidth <= window.innerWidth,
            };
        });
        expect(order).toEqual({ afterFilm: true, beforeDemos: true, withDemos: true, notWithFilm: true, fits: true });
        await page.getByTestId('demo-group').scrollIntoViewIfNeeded();
        await page.locator('#try-it').scrollIntoViewIfNeeded();
        await page.screenshot({ path: shot(testInfo, `demos-list-${name}.png`) });
    });
}
