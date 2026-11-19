import { test, expect, type Page } from '@playwright/test';

// A new deploy while people are playing: pages reload by themselves at a quiet moment, never while
// someone is typing something unsaved, and land back in their seat.

const PLAYER_NAME_INPUT = 'input[placeholder="e.g. Jolly Nick"]';
const GIFT_INPUT = 'input[placeholder="e.g. A mystery cactus"]';
const LOBBY_TITLE = 'h2:has-text("Game Lobby")';

// Survives until the page reloads.
const mark = (p: Page) => p.evaluate(() => { (window as unknown as { marker: number }).marker = 1; });
const reloaded = async (p: Page) => !(await p.evaluate(() => (window as unknown as { marker?: number }).marker).catch(() => undefined));

test('a newer version waits for unsaved text, then reloads into the same seat', async ({ page }) => {
    await page.goto('/');
    await page.fill(PLAYER_NAME_INPUT, 'Robin');
    await page.click('button:has-text("Create New Game")');
    await expect(page.locator(LOBBY_TITLE)).toBeVisible();
    const url = page.url();
    await page.fill(GIFT_INPUT, 'a jar of pickles'); // typed, not saved yet
    await mark(page);

    // (Dev builds never compare versions, so the test raises the update the way a poll would.)
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('app-update', { detail: { level: 'soft', reason: 'build:test' } })));
    await expect(page.getByTestId('update-banner')).toBeVisible();
    await page.locator(GIFT_INPUT).blur(); // not typing, but the text is still unsaved
    await page.waitForTimeout(6000);
    expect(await reloaded(page)).toBe(false);

    await page.click('button:has-text("Add to Pile")');
    await page.locator(GIFT_INPUT).blur();
    await expect.poll(() => reloaded(page), { timeout: 15000 }).toBe(true);
    // Back in the same game, same seat, with the gift on the pile, and no second reload.
    await expect(page.locator(LOBBY_TITLE)).toBeVisible();
    expect(page.url()).toBe(url);
    await expect(page.locator(GIFT_INPUT)).toHaveValue('a jar of pickles');
    await expect(page.getByTestId('update-banner')).toHaveCount(0);
});

test('a page too old to play reloads at once, and does not loop if it still looks old', async ({ page }) => {
    // The server says this page is too old to play, until the page has reloaded.
    let tooOld = true;
    await page.route('**/version', route => tooOld
        ? route.fulfill({ json: { build: 'next', protocol: 99, minProtocol: 99 } })
        : route.continue());
    await page.goto('/');
    await expect(page.getByTestId('update-banner')).toHaveAttribute('data-level', 'required');
    const reload = page.waitForEvent('load');
    tooOld = false;
    await reload;
    await expect(page.locator(PLAYER_NAME_INPUT)).toBeVisible();
    await expect(page.getByTestId('update-banner')).toHaveCount(0);

    // Still too old after reloading (say, a stale cache): a button, not a reload loop.
    await page.route('**/version', route => route.fulfill({ json: { build: 'next', protocol: 99, minProtocol: 99 } }));
    await mark(page);
    await page.evaluate(() => window.dispatchEvent(new Event('online'))); // checks again
    await expect(page.getByTestId('update-now')).toBeVisible();
    await page.waitForTimeout(3000);
    expect(await reloaded(page)).toBe(false);
});
