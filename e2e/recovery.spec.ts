import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';

// Drop-out recovery: hosts can keep a game moving when someone is away, nobody gets kicked mid-game.

const PLAYER_NAME_INPUT = 'input[placeholder="e.g. Jolly Nick"]';
const GIFT_INPUT = 'input[placeholder="e.g. A mystery cactus"]';
const LOBBY_TITLE = 'h2:has-text("Game Lobby")';
const BOARD_TITLE = 'h2:has-text("White Elephant")';

type Table = { contexts: BrowserContext[]; pages: Page[]; names: string[] };

async function openLobby(browser: Browser, names: string[], opts: { fakeHostClock?: boolean } = {}): Promise<Table> {
    const contexts: BrowserContext[] = [];
    const pages: Page[] = [];
    let gameId = '';
    for (const [i, name] of names.entries()) {
        const ctx = await browser.newContext();
        const page = await ctx.newPage();
        contexts.push(ctx);
        pages.push(page);
        if (i === 0 && opts.fakeHostClock) await page.clock.install();
        await page.goto(i === 0 ? '/' : `/?game=${gameId}`);
        await page.fill(PLAYER_NAME_INPUT, name);
        await page.click(i === 0 ? 'button:has-text("Create New Game")' : 'button:has-text("Join")');
        await expect(page.locator(LOBBY_TITLE)).toBeVisible();
        if (i === 0) gameId = (page.url().match(/game=([^&]+)/) || [])[1] ?? '';
    }
    return { contexts, pages, names };
}

async function startGame(t: Table) {
    for (const [i, page] of t.pages.entries()) {
        await page.fill(GIFT_INPUT, `Gift from ${t.names[i]}`);
        await page.click('button:has-text("Add to Pile")');
    }
    await t.pages[0].getByTestId('start-game').click();
    for (const page of t.pages) await expect(page.locator(BOARD_TITLE)).toBeVisible();
}

/** Index of the player whose turn it is (by the "Your Turn!" banner). */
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

/** Makes sure a guest (not the host) is up, unwrapping for the host if needed. */
async function guestUp(t: Table): Promise<number> {
    let idx = await activeIndex(t);
    if (idx === 0) {
        await t.pages[0].getByRole('button', { name: 'Unwrap', exact: true }).first().click();
        await expect.poll(() => activeIndex(t), { timeout: 5000 }).not.toBe(0);
        idx = await activeIndex(t);
    }
    return idx;
}

const closeAll = (t: Table) => Promise.all(t.contexts.map(c => c.close()));

test.describe('Drop-out recovery', () => {
    test('host puts an away player on auto-play and the game opens a gift for them', async ({ browser }) => {
        const t = await openLobby(browser, ['Hostess', 'Bob', 'Cat']);
        try {
            await startGame(t);
            const idx = await guestUp(t);
            const name = t.names[idx];
            const host = t.pages[0];
            await host.locator(`[data-testid="player-row"][data-player-name="${name}"]:visible`).getByTestId('toggle-autoplay').click();
            await expect(host.locator(`[data-testid="player-row"][data-player-name="${name}"]:visible`)).toContainText('Auto-play');
            // The away player sees why their turn is being played for them, and can take back over.
            await expect(t.pages[idx].getByTestId('autoplay-notice')).toBeVisible();
            await expect(host.getByText(`${name} unwrapped a gift.`).first()).toBeVisible({ timeout: 8000 });
            await t.pages[idx].getByTestId('autoplay-notice').getByRole('button', { name: "I'm back" }).click();
            await expect(t.pages[idx].getByTestId('autoplay-notice')).toHaveCount(0);
        } finally {
            await closeAll(t);
        }
    });

    test('host gets a stuck-turn prompt after a minute and can let the player go last', async ({ browser }) => {
        const t = await openLobby(browser, ['Hostess', 'Bob', 'Cat'], { fakeHostClock: true });
        try {
            await startGame(t);
            const idx = await guestUp(t);
            const host = t.pages[0];
            await expect(host.getByTestId('stuck-turn')).toHaveCount(0);
            // Pretend a minute passed on the host's device.
            await host.clock.setSystemTime(Date.now() + 70_000);
            await expect(host.getByTestId('stuck-turn')).toBeVisible({ timeout: 5000 });
            await expect(host.getByTestId('stuck-turn')).toContainText(t.names[idx]);
            await host.getByTestId('stuck-defer').click();
            await expect.poll(() => activeIndex(t), { timeout: 5000 }).not.toBe(idx);
            await expect(host.getByText(`moved ${t.names[idx]} to the back of the line`).first()).toBeVisible();
        } finally {
            await closeAll(t);
        }
    });

    test('host removes someone from the lobby; they land back on the start page', async ({ browser }) => {
        const t = await openLobby(browser, ['Hostess', 'Ghost']);
        try {
            const [host, ghost] = t.pages;
            host.once('dialog', d => d.accept());
            await host.getByTestId('remove-player').click();
            await expect(ghost.getByText('The host removed you from this game.')).toBeVisible();
            await expect(host.getByText('Hostess removed Ghost.').first()).toBeVisible();
        } finally {
            await closeAll(t);
        }
    });
});
