import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { readyUp, startGame, answerOnPage } from './lobby';

// Personal links: a secret URL is a player's identity. Hosts can hand them out and replace them.

const PLAYER_NAME_INPUT = 'input[placeholder="e.g. Jolly Nick"]';
const GIFT_INPUT = 'input[placeholder="e.g. A mystery cactus"]';
const LOBBY_TITLE = 'h2:has-text("Game Lobby")';
const BOARD_TITLE = 'h2:has-text("White Elephant")';

async function lobbyWith(browser: Browser, names: string[]) {
    const contexts: BrowserContext[] = [];
    const pages: Page[] = [];
    let gameId = '';
    for (const [i, name] of names.entries()) {
        const ctx = await browser.newContext();
        const page = await ctx.newPage();
        contexts.push(ctx);
        pages.push(page);
        await page.goto(i === 0 ? '/' : `/?game=${gameId}`);
        await page.fill(PLAYER_NAME_INPUT, name);
        await page.click(i === 0 ? 'button:has-text("Create New Game")' : 'button:has-text("Join"):not([data-testid="demo-as-guest"])');
        await expect(page.locator(LOBBY_TITLE)).toBeVisible();
        if (i === 0) gameId = (page.url().match(/game=([^&]+)/) || [])[1] ?? '';
    }
    return { contexts, pages, gameId };
}

async function readDialogLink(page: Page): Promise<string> {
    const value = page.getByTestId('seat-link-value');
    await expect(value).toHaveValue(/seat=/);
    return value.inputValue();
}

test.describe('Personal links', () => {
    test('a host-made link signs that player in on a new device, no name needed', async ({ browser }) => {
        const { contexts, pages } = await lobbyWith(browser, ['Robin', 'Guest']);
        const [host, guest] = pages;
        try {
            await host.getByRole('button', { name: 'Options for Guest' }).click();
            await host.getByTestId('seat-link').click();
            await expect(host.getByTestId('seat-link-dialog')).toContainText("Guest's personal link");
            const link = await readDialogLink(host);

            const phone = await (await browser.newContext()).newPage();
            contexts.push(phone.context());
            await phone.goto(link);
            await expect(phone.locator(LOBBY_TITLE)).toBeVisible();
            await expect(phone.getByText('Guest (You)')).toBeVisible();
            expect(phone.url()).not.toContain('seat='); // the secret doesn't linger in the address bar
            // The same seat can't be in two places: the old device is told why it was signed out.
            await expect(guest.getByText(/open on another device/)).toBeVisible();
        } finally {
            await Promise.all(contexts.map(c => c.close()));
        }
    });

    test('a new link replaces the old one mid-game', async ({ browser }) => {
        test.setTimeout(60000); // four browsers, two of them at a 3D table: ~12 s here, over 30 s on CI once
        const { contexts, pages } = await lobbyWith(browser, ['Robin', 'Guest']);
        const [host, guest] = pages;
        try {
            for (const [i, page] of pages.entries()) {
                await page.fill(GIFT_INPUT, `Gift ${i}`);
                await page.click('button:has-text("Add to Pile")');
                await readyUp(page);
            }
            await startGame(host);
            await expect(guest.locator(BOARD_TITLE)).toBeVisible();

            await guest.locator('[data-testid="player-row"][data-player-name="Guest"]:visible').getByTestId('player-menu').click();
            await guest.getByRole('menuitem', { name: 'My personal link' }).click();
            const oldLink = await readDialogLink(guest);
            await guest.getByRole('button', { name: 'Done' }).click();

            await host.locator('[data-testid="player-row"][data-player-name="Guest"]:visible').getByTestId('player-menu').click();
            await host.getByRole('menuitem', { name: 'Personal link' }).click();
            await host.getByTestId('seat-link-regenerate').click();
            await answerOnPage(host);
            await expect.poll(() => host.getByTestId('seat-link-value').inputValue()).not.toBe(oldLink);
            const newLink = await readDialogLink(host);
            await expect(guest.getByText(/new personal link/)).toBeVisible();

            const stranger = await (await browser.newContext()).newPage();
            contexts.push(stranger.context());
            await stranger.goto(oldLink);
            await expect(stranger.getByText(/does not work now/)).toBeVisible();

            const phone = await (await browser.newContext()).newPage();
            contexts.push(phone.context());
            await phone.goto(newLink);
            await expect(phone.locator(BOARD_TITLE)).toBeVisible();
        } finally {
            await Promise.all(contexts.map(c => c.close()));
        }
    });

    test('players can open their own link from the lobby', async ({ browser }) => {
        const { contexts, pages } = await lobbyWith(browser, ['Robin', 'Guest']);
        try {
            await pages[1].getByTestId('my-seat-link').click();
            await expect(pages[1].getByTestId('seat-link-dialog')).toContainText('Your personal link');
            await readDialogLink(pages[1]);
            await pages[1].getByRole('button', { name: 'Done' }).click();
            // Guests can't get others' links: their only menu is their own, to change their name or look.
            await expect(pages[1].getByTestId('player-menu')).toHaveCount(1);
            await pages[1].getByRole('button', { name: 'Options for Guest' }).click();
            await expect(pages[1].getByRole('menuitem')).toHaveText(['Change my name', 'Change my look']);
        } finally {
            await Promise.all(contexts.map(c => c.close()));
        }
    });

    test('opening someone else\'s link in your own browser doesn\'t take over your seat', async ({ browser }) => {
        const { contexts, pages } = await lobbyWith(browser, ['Robin', 'Guest']);
        const [host, guest] = pages;
        try {
            await host.getByRole('button', { name: 'Options for Guest' }).click();
            await host.getByTestId('seat-link').click();
            const link = await readDialogLink(host);
            await host.getByRole('button', { name: 'Done' }).click();
            // The host checks the link in a second tab of the same browser.
            const tab = await host.context().newPage();
            await tab.goto(link);
            await expect(tab.getByText('Guest (You)')).toBeVisible();
            // The host's own tab is still the host, even after a reload.
            await host.reload();
            await expect(host.getByText('Robin (You)')).toBeVisible();
            await expect(guest.getByText(/open on another device/)).toBeVisible();
        } finally {
            await Promise.all(contexts.map(c => c.close()));
        }
    });
});
