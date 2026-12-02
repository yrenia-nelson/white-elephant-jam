import { test, expect, type Browser, type Page } from '@playwright/test';

// A real game's lobby: everyone adds a gift and presses "I'm ready", the host too; then a short countdown and it starts.

const PLAYER_NAME_INPUT = 'input[placeholder="e.g. Jolly Nick"]';
const GIFT_INPUT = 'input[placeholder="e.g. A mystery cactus"]';
const LOBBY_TITLE = 'h2:has-text("Game Lobby")';
const BOARD_TITLE = 'h2:has-text("White Elephant")';

async function joinAs(browser: Browser, gameId: string, name: string, colorScheme: 'light' | 'dark') {
    const ctx = await browser.newContext({ colorScheme });
    const page = await ctx.newPage();
    await page.goto(`/?game=${gameId}`);
    await page.fill(PLAYER_NAME_INPUT, name);
    await page.click('button:has-text("Join"):not([data-testid="demo-as-guest"])');
    await expect(page.locator(LOBBY_TITLE)).toBeVisible();
    return page;
}

async function addGift(page: Page, gift: string) {
    await page.fill(GIFT_INPUT, gift);
    await page.click('button:has-text("Add to Pile")');
}

const row = (page: Page, name: string) => page.locator(`[data-testid="player-row"][data-player-name="${name}"]`);

for (const colorScheme of ['light', 'dark'] as const) {
    test(`everyone readies up, the host too, and the game starts by itself (${colorScheme})`, async ({ browser }) => {
        test.setTimeout(90_000);
        const hostCtx = await browser.newContext({ colorScheme });
        const host = await hostCtx.newPage();
        const pageErrors: string[] = [];
        host.on('pageerror', e => pageErrors.push(e.message));
        await host.goto('/');
        await host.fill(PLAYER_NAME_INPUT, 'Hana');
        await host.click('button:has-text("Create New Game")');
        await expect(host.locator(LOBBY_TITLE)).toBeVisible();
        const gameId = (host.url().match(/game=([^&]+)/) || [])[1]!;

        const ann = await joinAs(browser, gameId, 'Ann', colorScheme);
        const bob = await joinAs(browser, gameId, 'Bob', colorScheme);
        // Nobody has a Start button: everyone, the host included, says "I'm ready".
        for (const page of [host, ann, bob]) {
            await expect(page.getByTestId('start-game')).toHaveCount(0);
            await expect(page.getByTestId('ready-up')).toHaveText('Add your gift first');
            await expect(page.getByTestId('ready-up')).toBeDisabled();
        }

        for (const [page, gift] of [[host, 'Yodeling pickle'], [ann, 'Fuzzy socks'], [bob, 'Desk cactus']] as const) await addGift(page, gift);
        await expect(host.getByText(/3\s*\/\s*3\s*gifts ready/)).toBeVisible();
        await expect(row(host, 'Ann')).toContainText('Not ready');
        await expect(row(host, 'Hana')).toContainText('Not ready');
        await expect(ann.getByText("Your gift is in. Press I'm ready once it's final.")).toBeVisible();

        await ann.getByTestId('ready-up').click();
        await expect(ann.getByTestId('ready-up')).toHaveAttribute('aria-pressed', 'true');
        await expect(row(host, 'Ann').getByTestId('ready-badge')).toBeVisible();
        await expect(ann.getByRole('status').filter({ hasText: /You're ready\. Waiting for (Hana, Bob|Bob, Hana) to be ready\./ })).toBeVisible();
        await host.getByTestId('ready-up').click();
        await expect(host.getByText("You're ready. Waiting for Bob to be ready.")).toBeVisible();
        await expect(bob.getByText("Everyone else is ready. Press I'm ready and the game starts.")).toBeVisible();
        if (colorScheme === 'dark') {
            await ann.screenshot({ path: 'test-results/dark/ready-up-guest.png', fullPage: true });
            await host.screenshot({ path: 'test-results/dark/ready-up-host.png', fullPage: true });
        }

        // Bob readies: a countdown, which Bob changing his gift stops.
        await bob.getByTestId('ready-up').click();
        for (const page of [host, ann, bob]) await expect(page.getByTestId('lobby-countdown')).toContainText(/Everyone's ready! The game starts in \d seconds?\./);
        await bob.fill(GIFT_INPUT, 'A bigger desk cactus');
        await bob.click('button:has-text("Save Changes")');
        await expect(bob.getByTestId('ready-up')).toHaveText("I'm ready");
        for (const page of [host, ann, bob]) await expect(page.getByTestId('lobby-countdown')).toHaveCount(0);
        await expect(row(host, 'Bob')).toContainText('Not ready');
        await expect(host.locator(LOBBY_TITLE)).toBeVisible();

        // Force Start is there for a player who never says it.
        await expect(host.getByTestId('lobby-host-tools')).toBeVisible(); // always open in the lobby
        await expect(host.getByRole('button', { name: /Force Start/ })).toBeVisible();

        // Pressing Ready again during the countdown stops it too.
        await bob.getByTestId('ready-up').click();
        await expect(ann.getByTestId('lobby-countdown')).toBeVisible();
        await ann.getByTestId('ready-up').click();
        await expect(ann.getByTestId('ready-up')).toHaveAttribute('aria-pressed', 'false');
        await expect(host.getByTestId('lobby-countdown')).toHaveCount(0);

        await ann.getByTestId('ready-up').click();
        await expect(ann.getByTestId('lobby-countdown')).toBeVisible();
        if (colorScheme === 'dark') await ann.screenshot({ path: 'test-results/dark/ready-up-countdown.png', fullPage: true });
        for (const page of [host, ann, bob]) await expect(page.locator(BOARD_TITLE)).toBeVisible({ timeout: 15_000 });
        expect(pageErrors).toEqual([]);
    });
}
