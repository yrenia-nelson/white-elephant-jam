import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { readyUp, startGame, answerOnPage } from './lobby';
import { haveItOpenedForYou, tryStealFromTable, tryUnwrapFromTable } from './tableActions';

const PLAYER_NAME_INPUT = 'input[placeholder="e.g. Jolly Nick"]';
const GIFT_INPUT = 'input[placeholder="e.g. A mystery cactus"]';
const LOBBY_TITLE = 'h2:has-text("Game Lobby")';
const BOARD_TITLE = 'h2:has-text("White Elephant")';
const RUN_LONG_IDLE_E2E = process.env.LONG_IDLE_E2E === '1';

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
        await page.click('button:has-text("Join"):not([data-testid="demo-as-guest"])');
        await expect(page.locator(LOBBY_TITLE)).toBeVisible();
    }

    return { contexts, pages, gameId };
}

async function addGifts(pages: Page[], gifts: string[]): Promise<void> {
    for (let i = 0; i < pages.length; i++) {
        await pages[i].fill(GIFT_INPUT, gifts[i]);
        await pages[i].click('button:has-text("Add to Pile")');
        await readyUp(pages[i]);
    }
}

/** Adds a gift and says "I'm ready" (pass `ready: false` to hold off: once everyone is ready, the game starts). */
async function addGift(page: Page, gift: string, mode: 'click' | 'enter' = 'click', { ready = true } = {}): Promise<void> {
    await page.fill(GIFT_INPUT, gift);
    if (mode === 'enter') {
        await page.press(GIFT_INPUT, 'Enter');
    } else {
        await page.click('button:has-text("Add to Pile")');
    }
    if (ready) await readyUp(page);
}

async function expectGiftProgress(pages: Page[], current: number, total: number): Promise<void> {
    const progress = new RegExp(`${current}\\s*/\\s*${total}\\s*gifts ready`, 'i');
    for (const page of pages) {
        await expect(page.getByText(progress)).toBeVisible();
    }
}

async function startAdventure(hostPage: Page, pages: Page[]): Promise<void> {
    await startGame(hostPage);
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

async function getActionableTurnPage(pages: Page[], timeoutMs = 5000): Promise<Page> {
    const deadline = Date.now() + timeoutMs;

    while (Date.now() < deadline) {
        for (const page of pages) {
            const isTurn = await page.getByText('Your Turn!').isVisible().catch(() => false)
                || await page.getByText('Final Choice!').isVisible().catch(() => false);
            if (!isTurn) continue;

            const hasKeep = await page.getByRole('button', { name: /Keep My Gift/i }).isVisible().catch(() => false);
            const canUnwrap = (await page.getByTestId('table-wrapped-gift').count()) > 0;
            const canSteal = (await page.getByTestId('table-opened-gift').count()) > 0;
            if (hasKeep || canUnwrap || canSteal) {
                return page;
            }
        }
        await pages[0].waitForTimeout(100);
    }

    throw new Error(`No actionable turn found within ${timeoutMs}ms`);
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
    // Generous: with several live 3D tables on one machine, picking a gift and acting can be slow.
    // (It returns as soon as an action works.)
    timeoutMs = 20000
): Promise<'steal' | 'unwrap' | 'keep' | 'none'> {
    const deadline = Date.now() + timeoutMs;
    // Enabled action buttons only, matched by their exact accessible name.
    const action = (name: string) => page.locator('button:enabled').and(page.getByRole('button', { name, exact: true })).first();
    const tryClick = async (name: string): Promise<boolean> => {
        const target = action(name);
        if (!(await target.isVisible().catch(() => false))) return false;
        try {
            // Cards animate into place and sit under a sticky header, so give the click time to settle
            // (and a page busy drawing five tables' reveals time to take it in).
            await target.click({ timeout: 10_000 });
            return true;
        } catch {
            return false;
        }
    };

    while (Date.now() < deadline) {
        if (await tryClick('Keep My Gift')) return 'keep';
        const order: Array<'steal' | 'unwrap'> = preferSteal ? ['steal', 'unwrap'] : ['unwrap', 'steal'];
        for (const kind of order) {
            if (kind === 'steal' ? await tryStealFromTable(page) : await tryUnwrapFromTable(page)) {
                // "Just take it": left alone, the thief's snatch waits 5 s before it's taken for them, and a
                // game of steals spends minutes on that (steal-reveal.spec.ts snatches by hand).
                if (kind === 'steal') void page.getByTestId('steal-tug-take').click({ timeout: 8000 }).catch(() => undefined);
                return kind;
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
                // It springs in: on a busy machine the click waits for it to hold still (and to be taken in).
                await keepGiftButton.click({ timeout: 10_000 });
                return true;
            } catch {
                continue;
            }
        }
    }
    return false;
}

function playerRow(page: Page, playerName: string) {
    return page.locator(`[data-testid="player-row"][data-player-name="${playerName}"]`).first();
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
    test('Same player can reclaim session after tab disconnect', async ({ browser }) => {
        const contexts: BrowserContext[] = [];
        const context = await browser.newContext();
        contexts.push(context);

        try {
            const firstPage = await context.newPage();
            await firstPage.goto('/');
            await firstPage.fill(PLAYER_NAME_INPUT, 'Traveler');
            await firstPage.click('button:has-text("Create New Game")');
            await expect(firstPage.locator(LOBBY_TITLE)).toBeVisible();
            const gameId = getGameIdFromUrl(firstPage.url());

            await firstPage.close();

            const secondPage = await context.newPage();
            await secondPage.goto(`/?game=${gameId}`);
            await secondPage.fill(PLAYER_NAME_INPUT, 'Traveler');
            await secondPage.click('button:has-text("Join"):not([data-testid="demo-as-guest"])');
            await expect(secondPage.locator(LOBBY_TITLE)).toBeVisible();
            await expect(secondPage.locator('text=Traveler (You)')).toBeVisible();

            await addGift(secondPage, 'Recovered Session Gift');
            await expectGiftProgress([secondPage], 1, 1);
        } finally {
            await closeContexts(contexts);
        }
    });

    test('Prevents duplicate active names and guides recovery', async ({ browser }) => {
        const contexts: BrowserContext[] = [];
        const hostContext = await browser.newContext();
        const duplicateContext = await browser.newContext();
        contexts.push(hostContext, duplicateContext);

        const hostPage = await hostContext.newPage();
        const duplicatePage = await duplicateContext.newPage();

        try {
            await hostPage.goto('/');
            await hostPage.fill(PLAYER_NAME_INPUT, 'Maker');
            await hostPage.click('button:has-text("Create New Game")');
            await expect(hostPage.locator(LOBBY_TITLE)).toBeVisible();
            const gameId = getGameIdFromUrl(hostPage.url());

            await duplicatePage.goto(`/?game=${gameId}`);
            await duplicatePage.fill(PLAYER_NAME_INPUT, 'Maker');
            await duplicatePage.click('button:has-text("Join"):not([data-testid="demo-as-guest"])');

            await expect(duplicatePage.getByText('already uses that name')).toBeVisible();
            await expect(duplicatePage.locator(LOBBY_TITLE)).not.toBeVisible();

            await duplicatePage.fill(PLAYER_NAME_INPUT, 'Guest');
            await duplicatePage.click('button:has-text("Join"):not([data-testid="demo-as-guest"])');
            await expect(duplicatePage.locator(LOBBY_TITLE)).toBeVisible();

            await expect(hostPage.locator('text=Maker (You)')).toBeVisible();
            await expect(playerRow(hostPage, 'Guest')).toBeVisible();
        } finally {
            await closeContexts(contexts);
        }
    });

    test('Same-browser second player can join distinctly and unwrap on their turn', async ({ browser }) => {
        const contexts: BrowserContext[] = [];
        const pages: Page[] = [];

        const sharedContext = await browser.newContext();
        contexts.push(sharedContext);

        const hostPage = await sharedContext.newPage();
        const guestPage = await sharedContext.newPage();
        pages.push(hostPage, guestPage);

        try {
            await hostPage.goto('/');
            await hostPage.fill(PLAYER_NAME_INPUT, 'Maker');
            await hostPage.click('button:has-text("Create New Game")');
            await expect(hostPage.locator(LOBBY_TITLE)).toBeVisible();

            const gameId = getGameIdFromUrl(hostPage.url());

            await guestPage.goto(`/?game=${gameId}`);
            await expect(guestPage.locator(PLAYER_NAME_INPUT)).toBeVisible();
            await guestPage.fill(PLAYER_NAME_INPUT, 'Guest');
            await guestPage.click('button:has-text("Join"):not([data-testid="demo-as-guest"])');
            await expect(guestPage.locator(LOBBY_TITLE)).toBeVisible();

            await expect(hostPage.locator('text=Maker (You)')).toBeVisible();
            await expect(playerRow(hostPage, 'Guest')).toBeVisible();
            await expect(guestPage.locator('text=Guest (You)')).toBeVisible();

            await addGift(hostPage, 'Maker Gift');
            await addGift(guestPage, 'Guest Gift');
            await startAdventure(hostPage, pages);

            const firstActivePage = await getActiveTurnPage(pages);
            if (firstActivePage === guestPage) {
                const guestAction = await takeTurn(guestPage, false);
                expect(guestAction).toBe('unwrap');
            } else {
                const hostAction = await takeTurn(hostPage, false);
                expect(hostAction).toBe('unwrap');

                await expect(guestPage.getByText('Your Turn!')).toBeVisible({ timeout: 8000 });
                const guestAction = await takeTurn(guestPage, false);
                expect(guestAction).toBe('unwrap');
            }
        } finally {
            await closeContexts(contexts);
        }
    });

    test('Lobby sync across all parties: host and guests can add gifts', async ({ browser }) => {
        const playerNames = ['Maker', 'Guest One', 'Guest Two'];
        const { contexts, pages } = await createMultiplayerGame(browser, playerNames);
        const [hostPage, guestOnePage, guestTwoPage] = pages;

        try {
            await expectGiftProgress(pages, 0, 3);

            await addGift(hostPage, 'Host Gift - Snow Globe', 'click');
            await expect(hostPage.getByText('Gift submitted. You can edit or retract it until the game starts.')).toBeVisible();
            await expectGiftProgress(pages, 1, 3);

            await addGift(guestOnePage, 'Guest Gift - Tea Set', 'enter');
            await expectGiftProgress(pages, 2, 3);

            await addGift(guestTwoPage, 'Guest Gift - Puzzle', 'click');
            await expectGiftProgress(pages, 3, 3);

            // Nobody presses Start: everyone said they're ready, so the game counts down and starts by itself.
            for (const page of pages) await expect(page.getByTestId('start-game')).toHaveCount(0);
            for (const page of pages) await expect(page.getByTestId('lobby-countdown')).toContainText(/The game starts in \d seconds?\./);
            for (const page of pages) await expect(page.locator(BOARD_TITLE)).toBeVisible({ timeout: 15_000 });
        } finally {
            await closeContexts(contexts);
        }
    });

    test('Non-admin cannot start; admin can force start for recovery', async ({ browser }) => {
        const playerNames = ['Maker', 'CoAdmin', 'Guest'];
        const { contexts, pages } = await createMultiplayerGame(browser, playerNames);
        const [hostPage, coAdminPage, guestPage] = pages;

        try {
            await addGift(hostPage, 'Maker Gift');
            await addGift(coAdminPage, 'CoAdmin Gift');

            await expect(guestPage.getByTestId('start-game')).toHaveCount(0); // everyone says "I'm ready" instead
            await expect(guestPage.getByText('Add your gift to start.')).toBeVisible();

            await expect(hostPage.getByTestId('lobby-host-tools')).toBeVisible();
            await expect(hostPage.getByRole('button', { name: 'Force Start (Admin Override)' })).toBeVisible();
            await hostPage.getByRole('button', { name: 'Force Start (Admin Override)' }).click();
            await answerOnPage(hostPage);

            for (const page of pages) {
                await expect(page.locator(BOARD_TITLE)).toBeVisible();
            }
        } finally {
            await closeContexts(contexts);
        }
    });

    test('Only admin can assign co-admin, who then gets host tools', async ({ browser }) => {
        const playerNames = ['Maker', 'Helper', 'Guest'];
        const { contexts, pages } = await createMultiplayerGame(browser, playerNames);
        const [hostPage, helperPage, guestPage] = pages;

        try {
            await addGift(hostPage, 'Maker Gift');
            await addGift(helperPage, 'Helper Gift');
            await addGift(guestPage, 'Guest Gift', 'click', { ready: false });

            await expect(helperPage.getByTestId('lobby-host-tools')).toHaveCount(0);
            await playerRow(hostPage, 'Helper').getByTestId('player-menu').click();
            await hostPage.getByRole('menuitem', { name: 'Make co-host' }).click();
            await expect(playerRow(helperPage, 'Helper').getByText('Co-host', { exact: true })).toBeVisible();
            await expect(helperPage.getByTestId('lobby-host-tools')).toBeVisible();
            await expect(helperPage.getByTestId('start-game')).toHaveCount(0); // co-hosts say they're ready like everyone

            await startGame(guestPage);
            for (const page of pages) {
                await expect(page.locator(BOARD_TITLE)).toBeVisible();
            }
        } finally {
            await closeContexts(contexts);
        }
    });

    test('Non-admins cannot see admin controls in lobby', async ({ browser }) => {
        const playerNames = ['Maker', 'Guest One', 'Guest Two'];
        const { contexts, pages } = await createMultiplayerGame(browser, playerNames);
        const [hostPage, guestOnePage, guestTwoPage] = pages;

        try {
            await addGift(hostPage, 'Maker Gift');
            await addGift(guestOnePage, 'Guest One Gift');
            await addGift(guestTwoPage, 'Guest Two Gift');

            // Everyone gets a menu on their own row (to change their name or look); the host gets one on
            // everyone's. A guest's holds nothing but their own name and look.
            await expect(hostPage.getByTestId('player-menu')).toHaveCount(3);
            for (const page of [guestOnePage, guestTwoPage]) {
                await expect(page.getByTestId('player-menu')).toHaveCount(1);
                await page.getByTestId('player-menu').click();
                await expect(page.getByRole('menuitem')).toHaveText(['Change my name', 'Change my look']);
                await page.keyboard.press('Escape');
            }
            await expect(guestOnePage.getByRole('button', { name: 'Force Start (Admin Override)' })).toHaveCount(0);
            await expect(guestTwoPage.getByRole('button', { name: 'Force Start (Admin Override)' })).toHaveCount(0);
        } finally {
            await closeContexts(contexts);
        }
    });

    test('Non-admins cannot see in-game admin force controls', async ({ browser }) => {
        const playerNames = ['Maker', 'Guest'];
        const { contexts, pages } = await createMultiplayerGame(browser, playerNames);
        const [hostPage, guestPage] = pages;

        try {
            await addGift(hostPage, 'Maker Gift');
            await addGift(guestPage, 'Guest Gift');
            await startAdventure(hostPage, pages);

            await expect(hostPage.getByRole('button', { name: 'Host tools' })).toBeVisible();
            await expect(guestPage.getByRole('button', { name: 'Host tools' })).toHaveCount(0);

            await hostPage.getByRole('button', { name: 'Host tools' }).click();
            await expect(hostPage.getByRole('button', { name: 'Let current player go last' })).toBeVisible();
            await expect(hostPage.getByRole('button', { name: 'End Game' })).toBeVisible();
            await expect(guestPage.getByRole('button', { name: 'Let current player go last' })).toHaveCount(0);
            await expect(guestPage.getByRole('button', { name: 'End Game' })).toHaveCount(0);
        } finally {
            await closeContexts(contexts);
        }
    });

    test('Copy invite link button gives copied feedback', async ({ browser, browserName }) => {
        const contexts: BrowserContext[] = [];
        // Chrome asks for clipboard permission; Firefox and Safari let a click write to it (and have
        // no such permission to grant).
        const context = await browser.newContext({
            permissions: browserName === 'chromium' ? ['clipboard-read', 'clipboard-write'] : [],
        });
        contexts.push(context);
        const page = await context.newPage();

        try {
            await page.goto('/');
            await page.fill(PLAYER_NAME_INPUT, 'Maker');
            await page.click('button:has-text("Create New Game")');
            await expect(page.locator(LOBBY_TITLE)).toBeVisible();

            await page.getByTestId('copy-invite-link').click();
            await expect(page.getByTestId('copy-invite-link')).toContainText('Copied');
        } finally {
            await closeContexts(contexts);
        }
    });

    test('Admin can remove co-admin and permissions update', async ({ browser }) => {
        const playerNames = ['Maker', 'Helper', 'Guest'];
        const { contexts, pages } = await createMultiplayerGame(browser, playerNames);
        const [hostPage, helperPage, guestPage] = pages;

        try {
            await addGift(hostPage, 'Maker Gift');
            await addGift(helperPage, 'Helper Gift');
            await addGift(guestPage, 'Guest Gift', 'click', { ready: false });

            await playerRow(hostPage, 'Helper').getByTestId('player-menu').click();
            await hostPage.getByTestId('toggle-coadmin').click();
            await expect(playerRow(helperPage, 'Helper').getByText('Co-host', { exact: true })).toBeVisible();
            await expect(helperPage.getByTestId('lobby-host-tools')).toBeVisible();

            await playerRow(hostPage, 'Helper').getByTestId('player-menu').click();
            await hostPage.getByRole('menuitem', { name: 'Remove co-host' }).click();
            await playerRow(hostPage, 'Helper').getByTestId('player-menu').click();
            await expect(hostPage.getByRole('menuitem', { name: 'Make co-host' })).toBeVisible();
            await expect(helperPage.getByTestId('lobby-host-tools')).toHaveCount(0);
        } finally {
            await closeContexts(contexts);
        }
    });

    test('Admin can let the current player go last', async ({ browser }) => {
        const playerNames = ['Maker', 'Guest'];
        const { contexts, pages } = await createMultiplayerGame(browser, playerNames);
        const [hostPage, guestPage] = pages;

        try {
            await addGift(hostPage, 'Maker Gift');
            await addGift(guestPage, 'Guest Gift');
            await startAdventure(hostPage, pages);

            const firstActive = await getActiveTurnPage(pages);
            await hostPage.getByRole('button', { name: 'Host tools' }).click();
            await hostPage.getByRole('button', { name: 'Let current player go last' }).click();
            const firstActiveIndex = pages.indexOf(firstActive);
            await expect
                .poll(async () => {
                    const active = await getActiveTurnPage(pages, 1000).catch(() => null);
                    return active ? pages.indexOf(active) : -1;
                }, { timeout: 5000 })
                .not.toBe(firstActiveIndex);
            const secondActive = await getActiveTurnPage(pages, 5000);
            expect(secondActive).not.toBe(firstActive);
        } finally {
            await closeContexts(contexts);
        }
    });

    test('Admin end game and play again returns to landing', async ({ browser }) => {
        const playerNames = ['Maker', 'Guest'];
        const { contexts, pages } = await createMultiplayerGame(browser, playerNames);
        const [hostPage, guestPage] = pages;

        try {
            await addGift(hostPage, 'Maker Gift');
            await addGift(guestPage, 'Guest Gift');
            await startAdventure(hostPage, pages);

            await hostPage.getByRole('button', { name: 'Host tools' }).click();
            await hostPage.getByRole('button', { name: 'End Game' }).click();
            await answerOnPage(hostPage);
            for (const page of pages) {
                await expect(page.getByText('The Exchange is Complete!')).toBeVisible();
            }
            // The end is when everyone learns who brought what.
            const givers = guestPage.getByTestId('end-gift-giver');
            await expect(givers).toHaveCount(2);
            await expect(givers.filter({ hasText: /^from Maker$/ })).toHaveCount(1);
            await expect(givers.filter({ hasText: /^from you$/ })).toHaveCount(1);

            await hostPage.getByRole('link', { name: 'Back to the home page' }).click();
            await expect(hostPage.locator(PLAYER_NAME_INPUT)).toBeVisible();
            await expect(hostPage.getByRole('button', { name: 'Create New Game' })).toBeVisible();
        } finally {
            await closeContexts(contexts);
        }
    });

    test('the reveal says who brought the gift (a host setting, on by default)', async ({ browser }) => {
        const { contexts, pages } = await createMultiplayerGame(browser, ['Maker', 'Guest']);
        const [hostPage, guestPage] = pages;
        try {
            await addGift(hostPage, 'Maker Gift');
            await addGift(guestPage, 'Guest Gift');
            // On by default.
            await expect(hostPage.getByTestId('lobby-host-tools')).toBeVisible(); // always open in the lobby
            await expect(hostPage.getByTestId('givers-on-open')).toBeChecked();
            await startAdventure(hostPage, pages);

            const opener = await getActionableTurnPage(pages);
            const watcher = opener === hostPage ? guestPage : hostPage;
            expect(await takeTurn(opener, false, 6000)).not.toBe('none');
            await expect(watcher.getByTestId('unwrap-reveal-giver')).toHaveText(/^(From (Maker|Guest)|You brought this one!|Your own gift!|(Maker|Guest)'s own gift!)$/, { timeout: 10_000 });
            await expect(opener.getByTestId('unwrap-reveal-giver')).toHaveText(/^(From (Maker|Guest)|You brought this one!|Your own gift!|(Maker|Guest)'s own gift!)$/, { timeout: 10_000 });
        } finally {
            await closeContexts(contexts);
        }
    });

    test('Final steal keep-my-gift button ends the game', async ({ browser }) => {
        const playerNames = ['Maker', 'Guest'];
        const { contexts, pages } = await createMultiplayerGame(browser, playerNames);
        const [hostPage, guestPage] = pages;

        try {
            await addGift(hostPage, 'Maker Gift');
            await addGift(guestPage, 'Guest Gift');
            await startAdventure(hostPage, pages);

            const firstActive = await getActionableTurnPage(pages);
            const firstAction = await takeTurn(firstActive, false, 6000);
            expect(firstAction).not.toBe('none');

            // Wait for the other player to become active; avoids flaking when the UI is still updating after the first click.
            const secondActive = firstActive === hostPage ? guestPage : hostPage;
            await expect(secondActive.getByText('Your Turn!')).toBeVisible({ timeout: 8000 });
            const secondAction = await takeTurn(secondActive, false, 6000);
            expect(secondAction).not.toBe('none');

            await expect.poll(async () => resolveFinalStealIfPresent(pages), { timeout: 8000 }).toBeTruthy();

            for (const page of pages) {
                await expect(page.getByText('The Exchange is Complete!')).toBeVisible({ timeout: 8000 });
            }
        } finally {
            await closeContexts(contexts);
        }
    });

    test('The final swap plays its steal before the end screen', async ({ browser }) => {
        const playerNames = ['Maker', 'Guest'];
        const { contexts, pages } = await createMultiplayerGame(browser, playerNames);
        const [hostPage, guestPage] = pages;

        try {
            await addGift(hostPage, 'Maker Gift');
            await addGift(guestPage, 'Guest Gift');
            await startAdventure(hostPage, pages);

            // Each opens the gift they brought: had each opened the other's, the only swap would hand
            // both back, and a swap never hands anyone their own gift (own-gift.spec.ts covers that).
            const openMine = async (page: Page) => {
                const mine = await page.getByTestId('table-mine').getAttribute('data-gift-id');
                await page.locator(`[data-testid="table-wrapped-gift"][data-gift-id="${mine}"]`).dispatchEvent('click');
                await page.getByTestId('table-unwrap').click();
                haveItOpenedForYou(page);
            };
            const firstActive = await getActionableTurnPage(pages);
            await openMine(firstActive);
            const secondActive = firstActive === hostPage ? guestPage : hostPage;
            await expect(secondActive.getByText('Your Turn!')).toBeVisible({ timeout: 8000 });
            await expect(secondActive.getByTestId('unwrap-reveal')).toHaveCount(0, { timeout: 15_000 });
            await openMine(secondActive);

            // Whoever has the last word swaps (they're the one offered "Keep My Gift").
            const keep = (page: Page) => page.getByRole('button', { name: /Keep My Gift/i });
            await expect.poll(async () => (await Promise.all(pages.map(p => keep(p).isVisible()))).some(Boolean), { timeout: 8000 }).toBeTruthy();
            const finalPage = (await keep(hostPage).isVisible()) ? hostPage : guestPage;
            const other = finalPage.locator('[data-testid="table-opened-gift"][aria-label^="' + (finalPage === hostPage ? 'Guest' : 'Maker') + '\'s gift"]');
            await other.dispatchEvent('click');
            const swap = finalPage.getByTestId('table-steal');
            await expect(swap).toHaveText('Swap');
            await swap.click();

            // Everyone sees the steal play out on the table first, then the end screen.
            for (const page of pages) {
                await expect(page.getByTestId('steal-reveal')).toBeVisible({ timeout: 8000 });
                await expect(page.getByText('The Exchange is Complete!')).toBeHidden();
                // Nobody's turn is coming: the header says it's over, not "Waiting for turn...".
                await expect(page.getByTestId('turn-label')).toHaveText("That's the game!");
            }
            for (const page of pages) {
                await expect(page.getByText('The Exchange is Complete!')).toBeVisible({ timeout: 15000 });
            }
        } finally {
            await closeContexts(contexts);
        }
    });

    test('Game maker can add a gift before other players join', async ({ browser }) => {
        const contexts: BrowserContext[] = [];
        const pages: Page[] = [];

        const hostContext = await browser.newContext();
        contexts.push(hostContext);
        const hostPage = await hostContext.newPage();
        pages.push(hostPage);

        try {
            await hostPage.goto('/');
            await hostPage.fill(PLAYER_NAME_INPUT, 'Maker');
            await hostPage.click('button:has-text("Create New Game")');
            await expect(hostPage.locator(LOBBY_TITLE)).toBeVisible();

            const gameId = getGameIdFromUrl(hostPage.url());
            await addGift(hostPage, 'Early Host Gift', 'click');
            await expectGiftProgress([hostPage], 1, 1);
            await expect(hostPage.getByTestId('start-game')).toHaveCount(0);

            const guestContext = await browser.newContext();
            contexts.push(guestContext);
            const guestPage = await guestContext.newPage();
            pages.push(guestPage);

            await guestPage.goto(`/?game=${gameId}`);
            await guestPage.fill(PLAYER_NAME_INPUT, 'Late Guest');
            await guestPage.click('button:has-text("Join"):not([data-testid="demo-as-guest"])');
            await expect(guestPage.locator(LOBBY_TITLE)).toBeVisible();

            await expectGiftProgress(pages, 1, 2);
            await expect(hostPage.getByTestId('start-game')).toHaveCount(0);

            await addGift(guestPage, 'Late Guest Gift', 'click');
            await expectGiftProgress(pages, 2, 2);
            await expect(hostPage.getByTestId('lobby-countdown')).toBeVisible();
        } finally {
            await closeContexts(contexts);
        }
    });

    test('Each player can add only one gift in lobby', async ({ browser }) => {
        const contexts: BrowserContext[] = [];
        const hostContext = await browser.newContext();
        contexts.push(hostContext);
        const hostPage = await hostContext.newPage();

        try {
            await hostPage.goto('/');
            await hostPage.fill(PLAYER_NAME_INPUT, 'Maker');
            await hostPage.click('button:has-text("Create New Game")');
            await expect(hostPage.locator(LOBBY_TITLE)).toBeVisible();

            await addGift(hostPage, 'First Gift');
            await expectGiftProgress([hostPage], 1, 1);
            await expect(hostPage.getByText('Gift submitted. You can edit or retract it until the game starts.')).toBeVisible();
            await expect(hostPage.getByRole('button', { name: 'Add to Pile' })).toHaveCount(0);
            await expect(hostPage.getByRole('button', { name: 'Save Changes' })).toBeVisible();

            // Editing should not increase the gift count (still one gift total).
            await hostPage.fill(GIFT_INPUT, 'Second Gift');
            await hostPage.click('button:has-text("Save Changes")');
            await expectGiftProgress([hostPage], 1, 1);
        } finally {
            await closeContexts(contexts);
        }
    });

    test('Start button gating reflects lobby readiness for every party', async ({ browser }) => {
        const playerNames = ['Maker', 'Guest'];
        const { contexts, pages } = await createMultiplayerGame(browser, playerNames);
        const [hostPage, guestPage] = pages;

        try {
            await expect(hostPage.getByTestId('start-game')).toHaveCount(0);
            await expect(hostPage.getByText('Add your gift. Waiting on: Guest.')).toBeVisible();
            await expect(guestPage.getByTestId('start-game')).toHaveCount(0); // everyone says "I'm ready" instead
            await expect(guestPage.getByText('Add your gift. Waiting on: Maker.')).toBeVisible();

            await addGift(hostPage, 'Only Host Gift', 'click');
            await expect(hostPage.getByTestId('start-game')).toHaveCount(0);
            await expect(hostPage.getByText('Waiting on gifts from: Guest.')).toBeVisible();
            await expect(guestPage.getByTestId('start-game')).toHaveCount(0); // everyone says "I'm ready" instead
            await expect(guestPage.getByText('Add your gift to start.')).toBeVisible();

            await addGift(guestPage, 'Guest Gift', 'click');
            await expect(guestPage.getByTestId('start-game')).toHaveCount(0); // everyone says "I'm ready" instead
            await expect(hostPage.getByTestId('lobby-countdown')).toBeVisible();

            await startAdventure(hostPage, pages);
        } finally {
            await closeContexts(contexts);
        }
    });

    test('Full game flow with two players', async ({ browser }) => {
        const playerNames = ['Santa', 'Elf'];
        const gifts = ['Golden Bell', 'Magic Socks'];
        const { contexts, pages } = await createMultiplayerGame(browser, playerNames);
        const [page1, page2] = pages;

        try {
            await expect(page1.locator('text=Santa (You)')).toBeVisible();
            await expect(playerRow(page1, 'Elf')).toBeVisible();
            await expect(page2.locator('text=Elf (You)')).toBeVisible();
            await expect(playerRow(page2, 'Santa')).toBeVisible();

            await addGifts(pages, gifts);
            await startAdventure(page1, pages);

            const activePage = await getActionableTurnPage(pages, 8000);
            const action = await takeTurn(activePage, false);
            expect(action).not.toBe('none');

            await expect(page1.getByTestId('table-view')).toBeVisible();
            await expect(page2.getByTestId('table-view')).toBeVisible();
        } finally {
            await closeContexts(contexts);
        }
    });

    test('Full game flow with three players and stealing', async ({ browser }) => {
        test.setTimeout(60000); // three live 3D tables
        const playerNames = ['Santa', 'Elf', 'Grinch'];
        const gifts = ['Lump of Coal', 'Handmade Scarf', 'Shiny Ornament'];
        const { contexts, pages } = await createMultiplayerGame(browser, playerNames);
        const [page1] = pages;

        try {
            await expect(page1.locator('text=Santa (You)')).toBeVisible();
            await expect(playerRow(page1, 'Elf')).toBeVisible();
            await expect(playerRow(page1, 'Grinch')).toBeVisible();

            await addGifts(pages, gifts);
            await startAdventure(page1, pages);

            const firstActivePage = await getActionableTurnPage(pages, 8000);
            const firstAction = await takeTurn(firstActivePage, false);
            expect(firstAction).not.toBe('none');

            for (const page of pages) {
                await expect(page.getByTestId('table-view')).toBeVisible();
            }

            const secondActivePage = await getActionableTurnPage(pages, 8000);
            const secondAction = await takeTurn(secondActivePage, true, 2000);
            if (secondAction === 'none') {
                await resolveFinalStealIfPresent(pages);
            }

            await expect(page1.getByTestId('table-view')).toBeVisible();
            // Updates reach each browser at slightly different moments; wait for them to settle.
            await expect.poll(() => countActiveTurnPages(pages), { timeout: 5000 }).toBeLessThanOrEqual(1);
        } finally {
            await closeContexts(contexts);
        }
    });

    test('Full game flow with five players (The Party)', async ({ browser }) => {
        test.setTimeout(90000); // five live 3D tables on one machine
        const playerNames = ['Santa', 'Elf', 'Grinch', 'Rudolph', 'Frosty'];
        const gifts = playerNames.map((name) => `Gift from ${name}`);
        const { contexts, pages } = await createMultiplayerGame(browser, playerNames);
        const [hostPage] = pages;

        try {
            await addGifts(pages, gifts);
            await startAdventure(hostPage, pages);

            const activePage = await getActionableTurnPage(pages, 8000);
            const action = await takeTurn(activePage, false, 25000); // five live 3D tables
            expect(action).not.toBe('none');

            for (const page of pages) {
                await expect(page.getByTestId('table-view')).toBeVisible();
            }
        } finally {
            await closeContexts(contexts);
        }
    });

    test('Complete Game Play-through (5 Players)', async ({ browser }) => {
        // A whole game across five live 3D tables: ~45 s here, ~2.5 min on CI's one busy machine, where
        // every move's reveal plays on all five at once.
        test.setTimeout(240000);

        const playerNames = ['Santa', 'Elf', 'Grinch', 'Rudolph', 'Frosty'];
        const gifts = playerNames.map((name) => `Gift from ${name}`);
        const { contexts, pages } = await createMultiplayerGame(browser, playerNames);
        const [page1] = pages;

        try {
            await addGifts(pages, gifts);
            await startAdventure(page1, pages);

            const completed = await playUntilComplete(pages, page1, {
                maxDurationMs: 200000,
                maxTurns: 80,
                preferSteal: true
            });
            expect(completed).toBe(true);

            for (const page of pages) {
                await expect(page.getByText('The Exchange is Complete!')).toBeVisible({ timeout: 10000 });
                await expect(page.getByRole('link', { name: 'Back to the home page' })).toBeVisible();
            }
        } finally {
            await closeContexts(contexts);
        }
    });

    test('Wrong click at the end: the host takes back the last move on the results screen, asked on the page', async ({ browser }) => {
        test.setTimeout(90000);
        const playerNames = ['Holly', 'Ivy'];
        const { contexts, pages } = await createMultiplayerGame(browser, playerNames);
        const [host] = pages;
        try {
            await addGifts(pages, ['Snow globe', 'Mug']);
            await startAdventure(host, pages);
            expect(await playUntilComplete(pages, host, { maxDurationMs: 60000, maxTurns: 20, preferSteal: false })).toBe(true);
            // No browser pop-up (one can be blocked, which cancels it silently): it asks right there.
            let popups = 0;
            host.on('dialog', d => { popups++; void d.dismiss(); });
            await host.getByTestId('undo-move').click();
            // Asked with the safe choice focused; Escape (or Cancel) backs out.
            await expect(host.getByTestId('undo-cancel')).toBeFocused();
            await host.keyboard.press('Escape');
            await expect(host.getByTestId('undo-confirm')).toHaveCount(0);
            await expect(host.getByText('The Exchange is Complete!')).toBeVisible();
            await host.getByTestId('undo-move').click();
            await host.getByTestId('undo-confirm').click();
            for (const page of pages) await expect(page.getByText('The Exchange is Complete!')).toHaveCount(0, { timeout: 10000 });
            expect(popups).toBe(0);
            // Only hosts are offered it.
            expect(await pages[1].getByTestId('undo-move').count()).toBe(0);
        } finally {
            await closeContexts(contexts);
        }
    });

    test('Max Chaos Scenario (Steals & Dead Gifts)', async ({ browser }) => {
        test.setTimeout(240000); // five 3D tables, every move a steal if it can be: ~30 s here, ~2.5 min on CI

        const playerNames = ['Alice', 'Bob', 'Charlie', 'Dave', 'Eve'];
        const gifts = ['Toy Car', 'Scented Candle', 'Fuzzy Socks', 'Board Game', 'Coffee Mug'];
        const { contexts, pages } = await createMultiplayerGame(browser, playerNames);
        const [page1] = pages;

        try {
            await addGifts(pages, gifts);
            await startAdventure(page1, pages);

            const completed = await playUntilComplete(pages, page1, {
                maxDurationMs: 210000,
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

    if (RUN_LONG_IDLE_E2E) {
        test('Long idle resilience (4+ min): active player can still act after banter pause', async ({ browser }) => {
            test.setTimeout(360000);

            const playerNames = ['Host', 'Guest'];
            const { contexts, pages } = await createMultiplayerGame(browser, playerNames);
            const [hostPage, guestPage] = pages;

            try {
                await addGift(hostPage, 'Host Gift');
                await addGift(guestPage, 'Guest Gift');
                await startAdventure(hostPage, pages);

                const firstActive = await getActionableTurnPage(pages, 10000);
                await firstActive.waitForTimeout(250000);

                const action = await takeTurn(firstActive, false, 10000);
                expect(action).not.toBe('none');

                const firstActiveIndex = pages.indexOf(firstActive);
                await expect
                    .poll(async () => {
                        const active = await getActionableTurnPage(pages, 1000).catch(() => null);
                        return active ? pages.indexOf(active) : -1;
                    }, { timeout: 10000 })
                    .not.toBe(firstActiveIndex);
            } finally {
                await closeContexts(contexts);
            }
        });
    } else {
        test.skip('Long idle resilience (4+ min): active player can still act after banter pause', async () => { });
    }
});
