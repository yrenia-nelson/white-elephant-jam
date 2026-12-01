import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { readyUp } from './lobby';
import { unwrapFromTable } from './tableActions';

// The theme button: System (the default, follows the device), Light, Dark; remembered per browser.

const PLAYER_NAME_INPUT = 'input[placeholder="e.g. Jolly Nick"]';
const GIFT_INPUT = 'input[placeholder="e.g. A mystery cactus"]';
const LOBBY_TITLE = 'h2:has-text("Game Lobby")';
const BOARD_TITLE = 'h2:has-text("White Elephant")';

const theme = (page: Page) => page.evaluate(() => document.documentElement.dataset.theme);
const rootScheme = (page: Page) => page.evaluate(() => getComputedStyle(document.documentElement).colorScheme);
const lock = (page: Page) => page.locator('meta[name="darkreader-lock"]');

test('System follows the device; Light and Dark override it, stick across reloads, and steer Dark Reader', async ({ browser }) => {
    const context = await browser.newContext({ colorScheme: 'light' });
    const page = await context.newPage();
    await page.goto('/');
    const button = page.getByTestId('theme-toggle');

    // System by default: light device, light page; the device going dark takes the page with it.
    await expect(button).toHaveAttribute('data-theme-pref', 'system');
    expect(await theme(page)).toBe('light');
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect.poll(() => theme(page)).toBe('dark');
    await expect(lock(page)).toHaveCount(1);

    // Light, on a dark device: light page, and Dark Reader is free to work.
    await button.click();
    await expect(button).toHaveAttribute('data-theme-pref', 'light');
    await expect(button).toHaveAttribute('aria-label', 'Theme: Light. Switch to Dark');
    expect(await theme(page)).toBe('light');
    expect(await rootScheme(page)).toBe('light');
    await expect(page.locator('meta[name="color-scheme"]')).toHaveAttribute('content', 'light');
    await expect(lock(page)).toHaveCount(0);

    // Dark, on a light device: dark page, Dark Reader asked to stand down.
    await page.emulateMedia({ colorScheme: 'light' });
    await button.click();
    await expect(button).toHaveAttribute('data-theme-pref', 'dark');
    expect(await theme(page)).toBe('dark');
    expect(await rootScheme(page)).toBe('dark');
    await expect(page.locator('meta[name="color-scheme"]')).toHaveAttribute('content', 'dark');
    await expect(lock(page)).toHaveCount(1);

    // Remembered: a reload (and the how-to-play page) comes up dark before anything else runs.
    await page.reload();
    expect(await theme(page)).toBe('dark');
    await page.goto('/how-to-play');
    expect(await theme(page)).toBe('dark');
    await expect(page.getByTestId('theme-toggle')).toHaveAttribute('data-theme-pref', 'dark');

    // Round again to System: back to the device's setting, nothing stored.
    await page.getByTestId('theme-toggle').click();
    await expect(page.getByTestId('theme-toggle')).toHaveAttribute('data-theme-pref', 'system');
    expect(await theme(page)).toBe('light');
    expect(await page.evaluate(() => localStorage.getItem('theme'))).toBeNull();
    await context.close();
});

// --- The screens that need a real game to reach: the hover card, the stuck-turn prompt, the turn
// countdown. Shot in both themes, picked with the button (so the button is in the shots too).

type Table = { contexts: BrowserContext[]; pages: Page[]; names: string[] };

async function openTable(browser: Browser, names: string[], pref: 'light' | 'dark'): Promise<Table> {
    const contexts: BrowserContext[] = [];
    const pages: Page[] = [];
    let gameId = '';
    for (const [i, name] of names.entries()) {
        const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
        // The pick, as the theme button stores it.
        await ctx.addInitScript(p => localStorage.setItem('theme', p), pref);
        const page = await ctx.newPage();
        contexts.push(ctx);
        pages.push(page);
        if (i === 0) await page.clock.install();
        await page.goto(i === 0 ? '/' : `/?game=${gameId}`);
        await page.fill(PLAYER_NAME_INPUT, name);
        await page.click(i === 0 ? 'button:has-text("Create New Game")' : 'button:has-text("Join"):not([data-testid="demo-as-guest"])');
        await expect(page.locator(LOBBY_TITLE)).toBeVisible();
        if (i === 0) gameId = (page.url().match(/game=([^&]+)/) || [])[1] ?? '';
    }
    for (const [i, page] of pages.entries()) {
        await page.fill(GIFT_INPUT, `Gift from ${names[i]}`);
        await page.click('button:has-text("Add to Pile")');
        await readyUp(page);
    }
    await pages[0].getByTestId('start-game').click();
    for (const page of pages) await expect(page.locator(BOARD_TITLE)).toBeVisible();
    return { contexts, pages, names };
}

async function activeIndex(t: Table): Promise<number> {
    let found = -1;
    await expect.poll(async () => {
        found = -1;
        for (const [i, page] of t.pages.entries()) {
            if (await page.getByText('Your Turn!').isVisible().catch(() => false)) found = i;
        }
        return found;
    }, { timeout: 5000 }).toBeGreaterThanOrEqual(0);
    return found;
}

for (const pref of ['dark', 'light'] as const) {
    test(`${pref}: hover card, stuck-turn prompt and turn countdown`, async ({ browser }) => {
        test.setTimeout(90000);
        const t = await openTable(browser, ['Robin', 'Bob', 'Cat'], pref);
        const shot = (page: Page, name: string) => page.screenshot({ path: `test-results/theme/${pref}-${name}.png` });
        try {
            const host = t.pages[0];
            expect(await theme(host)).toBe(pref);
            let idx = await activeIndex(t);
            if (idx === 0) {
                await unwrapFromTable(host);
                await expect.poll(() => activeIndex(t), { timeout: 5000 }).not.toBe(0);
                idx = await activeIndex(t);
            }
            const up = t.pages[idx];

            // The hover card, on the player whose turn it is.
            const canvas = up.getByTestId('table-canvas');
            await expect(canvas).toHaveAttribute('data-settled', 'true', { timeout: 15000 });
            const box = (await canvas.boundingBox())!;
            const [gx, gy] = (await up.getByTestId('table-wrapped-gift').nth(0).getAttribute('data-screen'))!.split(',').map(Number);
            await up.mouse.move(box.x + gx, box.y + gy, { steps: 4 });
            await expect(up.getByTestId('hover-card')).toBeVisible();
            await shot(up, 'hover-card');

            // The host's stuck-turn prompt (a minute "passes" on the host's device).
            await host.clock.setSystemTime(Date.now() + 70_000);
            await expect(host.getByTestId('stuck-turn')).toBeVisible({ timeout: 5000 });
            await host.waitForTimeout(500);
            await shot(host, 'stuck-turn');

            // A turn timer, switched on mid-game: everyone else sees the countdown.
            await host.getByRole('button', { name: 'Host tools' }).click();
            await host.getByTestId('turn-timer-select').selectOption(String(60_000));
            await shot(host, 'host-tools-timer');
            const other = t.pages[3 - idx];
            await expect(other.getByTestId('turn-countdown')).toBeVisible();
            await other.waitForTimeout(500);
            await shot(other, 'turn-countdown');
            await shot(up, 'your-turn');
        } finally {
            await Promise.all(t.contexts.map(c => c.close()));
        }
    });
}
