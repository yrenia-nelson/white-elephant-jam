import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';

const PLAYER_NAME_INPUT = 'input[placeholder="e.g. Jolly Nick"]';
const GIFT_INPUT = 'input[placeholder="e.g. A mystery cactus"]';
const LOBBY_TITLE = 'h2:has-text("Game Lobby")';
const BOARD_TITLE = 'h2:has-text("White Elephant")';

function getGameIdFromUrl(url: string): string {
    const gameId = (url.match(/game=([^&]+)/) || [])[1] ?? '';
    expect(gameId).not.toBe('');
    return gameId;
}

async function createMultiplayerGame(browser: Browser, playerNames: string[]): Promise<{
    contexts: BrowserContext[];
    pages: Page[];
    gameId: string;
}> {
    const contexts: BrowserContext[] = [];
    const pages: Page[] = [];

    const hostContext = await browser.newContext();
    contexts.push(hostContext);
    const hostPage = await hostContext.newPage();
    pages.push(hostPage);

    await hostPage.goto('/');
    await hostPage.fill(PLAYER_NAME_INPUT, playerNames[0]);
    await hostPage.click('button:has-text("Create New Game")');
    await expect(hostPage.locator(LOBBY_TITLE)).toBeVisible();

    const gameId = getGameIdFromUrl(hostPage.url());

    for (let i = 1; i < playerNames.length; i++) {
        const ctx = await browser.newContext();
        contexts.push(ctx);
        const page = await ctx.newPage();
        pages.push(page);

        await page.goto(`/?game=${gameId}`);
        await page.fill(PLAYER_NAME_INPUT, playerNames[i]);
        await page.click('button:has-text("Join")');
        await expect(page.locator(LOBBY_TITLE)).toBeVisible();
    }

    return { contexts, pages, gameId };
}

async function addGifts(pages: Page[], gifts: string[]): Promise<void> {
    for (let i = 0; i < pages.length; i++) {
        await pages[i].fill(GIFT_INPUT, gifts[i]);
        await pages[i].click('button:has-text("Add to Pile")');
    }
}

async function startAdventure(hostPage: Page, pages: Page[]): Promise<void> {
    await hostPage.click('button:has-text("Start Adventure")');
    for (const page of pages) {
        await expect(page.locator(BOARD_TITLE)).toBeVisible();
    }
}

async function getActiveTurnPage(pages: Page[], timeoutMs = 5000): Promise<Page> {
    const deadline = Date.now() + timeoutMs;

    while (Date.now() < deadline) {
        for (const page of pages) {
            if (await page.getByText('Your Turn!').isVisible()) {
                return page;
            }
        }
        await pages[0].waitForTimeout(100);
    }

    throw new Error(`No active turn found within ${timeoutMs}ms`);
}

async function countActiveTurnPages(pages: Page[]): Promise<number> {
    let count = 0;
    for (const page of pages) {
        if (await page.getByText('Your Turn!').isVisible()) {
            count += 1;
        }
    }
    return count;
}

async function takeTurn(
    page: Page,
    preferSteal = true,
    timeoutMs = 4000
): Promise<'steal' | 'unwrap' | 'none'> {
    const deadline = Date.now() + timeoutMs;

    while (Date.now() < deadline) {
        const steal = page.getByText('STEAL GIFT!').first();
        const unwrap = page.getByText('UNWRAP ME!').first();
        const stealVisible = await steal.isVisible().catch(() => false);
        const unwrapVisible = await unwrap.isVisible().catch(() => false);

        if (preferSteal) {
            if (stealVisible) {
                await steal.click({ timeout: 1000 });
                return 'steal';
            }
            if (unwrapVisible) {
                await unwrap.click({ timeout: 1000 });
                return 'unwrap';
            }
        } else {
            if (unwrapVisible) {
                await unwrap.click({ timeout: 1000 });
                return 'unwrap';
            }
            if (stealVisible) {
                await steal.click({ timeout: 1000 });
                return 'steal';
            }
        }

        await page.waitForTimeout(100);
    }

    return 'none';
}

async function resolveFinalStealIfPresent(pages: Page[]): Promise<boolean> {
    for (const page of pages) {
        const keepGiftButton = page.getByRole('button', { name: /Keep My Gift/i });
        if (await keepGiftButton.isVisible()) {
            try {
                await keepGiftButton.click({ timeout: 1000 });
                return true;
            } catch {
                continue;
            }
        }
    }
    return false;
}

async function playUntilComplete(
    pages: Page[],
    referencePage: Page,
    options: { maxDurationMs: number; maxTurns: number; preferSteal: boolean }
): Promise<boolean> {
    const deadline = Date.now() + options.maxDurationMs;
    let actedTurns = 0;

    while (Date.now() < deadline && actedTurns < options.maxTurns) {
        if (await referencePage.getByText('The Exchange is Complete!').isVisible()) {
            return true;
        }

        if (await resolveFinalStealIfPresent(pages)) {
            continue;
        }

        const activePage = await getActiveTurnPage(pages, 1000).catch(() => null);
        if (!activePage) {
            continue;
        }

        const action = await takeTurn(activePage, options.preferSteal, 800);
        if (action !== 'none') {
            actedTurns += 1;
        }
    }

    while (Date.now() < deadline) {
        if (await referencePage.getByText('The Exchange is Complete!').isVisible()) {
            return true;
        }
        if (!(await resolveFinalStealIfPresent(pages))) {
            await referencePage.waitForTimeout(150);
        }
    }

    return await referencePage.getByText('The Exchange is Complete!').isVisible();
}

async function closeContexts(contexts: BrowserContext[]): Promise<void> {
    await Promise.allSettled(contexts.map((context) => context.close()));
}

test.describe('White Elephant Game Flow', () => {
    test('Full game flow with two players', async ({ browser }) => {
        const playerNames = ['Santa', 'Elf'];
        const gifts = ['Golden Bell', 'Magic Socks'];
        const { contexts, pages } = await createMultiplayerGame(browser, playerNames);
        const [page1, page2] = pages;

        try {
            await expect(page1.locator('text=Santa (You)')).toBeVisible();
            await expect(page1.locator('text=Elf')).toBeVisible();
            await expect(page2.locator('text=Elf (You)')).toBeVisible();
            await expect(page2.locator('text=Santa')).toBeVisible();

            await addGifts(pages, gifts);
            await startAdventure(page1, pages);

            const activePage = await getActiveTurnPage(pages);
            const action = await takeTurn(activePage, false);
            expect(action).not.toBe('none');

            await expect(page1.getByText('Stealable Treasures')).toBeVisible();
            await expect(page2.getByText('Stealable Treasures')).toBeVisible();
        } finally {
            await closeContexts(contexts);
        }
    });

    test('Full game flow with three players and stealing', async ({ browser }) => {
        const playerNames = ['Santa', 'Elf', 'Grinch'];
        const gifts = ['Lump of Coal', 'Handmade Scarf', 'Shiny Ornament'];
        const { contexts, pages } = await createMultiplayerGame(browser, playerNames);
        const [page1] = pages;

        try {
            await expect(page1.locator('text=Santa (You)')).toBeVisible();
            await expect(page1.locator('text=Elf')).toBeVisible();
            await expect(page1.locator('text=Grinch')).toBeVisible();

            await addGifts(pages, gifts);
            await startAdventure(page1, pages);

            const firstActivePage = await getActiveTurnPage(pages);
            const firstAction = await takeTurn(firstActivePage, false);
            expect(firstAction).not.toBe('none');

            for (const page of pages) {
                await expect(page.getByText('Stealable Treasures')).toBeVisible();
            }

            const secondActivePage = await getActiveTurnPage(pages, 8000);
            const secondAction = await takeTurn(secondActivePage, true, 2000);
            if (secondAction === 'none') {
                await resolveFinalStealIfPresent(pages);
            }

            await expect(page1.getByRole('heading', { name: 'Stealable Treasures' })).toBeVisible();
            expect(await countActiveTurnPages(pages)).toBeLessThanOrEqual(1);
        } finally {
            await closeContexts(contexts);
        }
    });

    test('Full game flow with five players (The Party)', async ({ browser }) => {
        const playerNames = ['Santa', 'Elf', 'Grinch', 'Rudolph', 'Frosty'];
        const gifts = playerNames.map((name) => `Gift from ${name}`);
        const { contexts, pages } = await createMultiplayerGame(browser, playerNames);
        const [hostPage] = pages;

        try {
            await addGifts(pages, gifts);
            await startAdventure(hostPage, pages);

            const activePage = await getActiveTurnPage(pages);
            const action = await takeTurn(activePage, false);
            expect(action).not.toBe('none');

            for (const page of pages) {
                await expect(page.getByText('Stealable Treasures')).toBeVisible();
            }
        } finally {
            await closeContexts(contexts);
        }
    });

    test('Complete Game Play-through (5 Players)', async ({ browser }) => {
        test.setTimeout(90000);

        const playerNames = ['Santa', 'Elf', 'Grinch', 'Rudolph', 'Frosty'];
        const gifts = playerNames.map((name) => `Gift from ${name}`);
        const { contexts, pages } = await createMultiplayerGame(browser, playerNames);
        const [page1] = pages;

        try {
            await addGifts(pages, gifts);
            await startAdventure(page1, pages);

            const completed = await playUntilComplete(pages, page1, {
                maxDurationMs: 70000,
                maxTurns: 80,
                preferSteal: true
            });
            expect(completed).toBe(true);

            for (const page of pages) {
                await expect(page.getByText('The Exchange is Complete!')).toBeVisible({ timeout: 10000 });
                await expect(page.getByText('Play Again')).toBeVisible();
            }
        } finally {
            await closeContexts(contexts);
        }
    });

    test('Max Chaos Scenario (Steals & Dead Gifts)', async ({ browser }) => {
        test.setTimeout(90000);

        const playerNames = ['Alice', 'Bob', 'Charlie', 'Dave', 'Eve'];
        const gifts = ['Toy Car', 'Scented Candle', 'Fuzzy Socks', 'Board Game', 'Coffee Mug'];
        const { contexts, pages } = await createMultiplayerGame(browser, playerNames);
        const [page1] = pages;

        try {
            await addGifts(pages, gifts);
            await startAdventure(page1, pages);

            const completed = await playUntilComplete(pages, page1, {
                maxDurationMs: 80000,
                maxTurns: 100,
                preferSteal: true
            });
            expect(completed).toBe(true);

            for (const page of pages) {
                await expect(page.getByText('The Exchange is Complete!')).toBeVisible({ timeout: 10000 });
            }
        } finally {
            await closeContexts(contexts);
        }
    });
});
