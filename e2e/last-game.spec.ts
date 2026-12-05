import { test, expect, type Page } from '@playwright/test';
import { readyUp, startGame, answerOnPage } from './lobby';

// "Back to your game": the front page offers the real game this browser last joined, so someone who
// closed the tab (or lost their connection) gets back to their seat with one tap.

const NAME_INPUT = 'input[placeholder="e.g. Jolly Nick"]';
const LOBBY_TITLE = 'h2:has-text("Game Lobby")';
const SHOTS = 'artifacts/last-game';
const GIFT_INPUT = 'input[placeholder="e.g. A mystery cactus"]';

async function createGame(page: Page, name: string): Promise<string> {
    await page.goto('/');
    await page.fill(NAME_INPUT, name);
    await page.click('button:has-text("Create New Game")');
    await expect(page.locator(LOBBY_TITLE)).toBeVisible();
    return (page.url().match(/game=([a-z0-9]{7})/) || [])[1] ?? '';
}

async function joinGame(page: Page, gameId: string, name: string) {
    await page.goto(`/?game=${gameId}`);
    await page.fill(NAME_INPUT, name);
    await page.click('button:has-text("Join Game")');
    await expect(page.locator(LOBBY_TITLE)).toBeVisible();
}

test('a first-time visitor sees no card', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByTestId('demo-play')).toBeVisible();
    await expect(page.getByTestId('last-game-card')).toHaveCount(0);
    await expect(page.getByTestId('last-game-ended')).toHaveCount(0);
});

test('after closing the tab, the front page takes you back to your seat', async ({ browser }) => {
    const ctx = await browser.newContext();
    const tab = await ctx.newPage();
    const gameId = await createGame(tab, 'Marge');
    // A topic, so the card names the game by it.
    const editor = tab.getByTestId('details-topic');
    await editor.click();
    await editor.fill('Office party on Zoom');
    await editor.blur();
    await expect(tab.getByTestId('topic-banner')).toContainText('Office party on Zoom');
    await tab.close();

    // A new tab on the front page (no invite in the address).
    const page = await ctx.newPage();
    await page.goto('/');
    const card = page.getByTestId('last-game-card');
    await expect(card).toBeVisible();
    await expect(card.getByTestId('last-game-label')).toHaveText('Office party on Zoom');
    await expect(card.getByTestId('last-game-name')).toHaveText('Marge');
    await page.waitForTimeout(1500); // the page's entrance animation
    await page.screenshot({ path: `${SHOTS}/front-page-card.png`, fullPage: true });

    await card.getByTestId('last-game-rejoin').click();
    await expect(page.locator(LOBBY_TITLE)).toBeVisible();
    expect(page.url()).toContain(`game=${gameId}`);
    // The same seat: still the host, under the same name (no second Marge).
    await expect(page.getByTestId('details-topic')).toBeVisible();
    await expect(page.getByText('Marge (You)', { exact: true })).toHaveCount(1);
    await expect(page.getByRole('button', { name: /^Options for Marge/ })).toHaveCount(1);
    await ctx.close();
});

test('"Not now" puts it away for good', async ({ browser }) => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    const gameId = await createGame(page, 'Homer');
    await page.goto('/');
    await expect(page.getByTestId('last-game-label')).toHaveText(gameId);
    // The words say it's for good.
    await expect(page.getByTestId('last-game-not-now')).toHaveText('Forget this game');
    await page.getByTestId('last-game-not-now').click();
    await expect(page.getByTestId('last-game-card')).toHaveCount(0);
    await page.reload();
    await expect(page.getByTestId('demo-play')).toBeVisible();
    await expect(page.getByTestId('last-game-card')).toHaveCount(0);
    await ctx.close();
});

test('leaving the game forgets it', async ({ browser }) => {
    const hostCtx = await browser.newContext();
    const gameId = await createGame(await hostCtx.newPage(), 'Lisa');

    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await joinGame(page, gameId, 'Bart');
    await page.getByRole('button', { name: 'Leave game' }).click();
    await expect(page.getByTestId('demo-play')).toBeVisible();
    await expect(page.getByTestId('last-game-card')).toHaveCount(0);
    await page.reload();
    await expect(page.getByTestId('demo-play')).toBeVisible();
    await expect(page.getByTestId('last-game-card')).toHaveCount(0);
    await ctx.close();
    await hostCtx.close();
});

test('a demo game is never offered', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('demo-as-guest').click();
    await expect(page.locator(LOBBY_TITLE)).toBeVisible();
    const fresh = await page.context().newPage();
    await fresh.goto('/');
    await expect(fresh.getByTestId('demo-play')).toBeVisible();
    await expect(fresh.getByTestId('last-game-card')).toHaveCount(0);
});

test('an invite link shows its own game, not the card', async ({ browser }) => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await createGame(page, 'Maggie');
    const other = await createGame(await (await browser.newContext()).newPage(), 'Patty');
    const fresh = await ctx.newPage();
    await fresh.goto(`/?game=${other}`);
    await expect(fresh.getByTestId('invite-detected')).toBeVisible();
    await expect(fresh.getByTestId('last-game-card')).toHaveCount(0);
    await ctx.close();
});

test('a game that is gone is forgotten', async ({ browser }) => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    // As if this browser had joined a game that has since closed (its Durable Object is empty).
    await page.goto('/');
    await page.evaluate(() => {
        localStorage.setItem('white_elephant_token_zzzz999', 'old-secret-token');
        localStorage.setItem('white_elephant_last_game', JSON.stringify({ gameId: 'zzzz999', name: 'Ghost', joinedAt: Date.now() }));
    });
    await page.reload();
    await expect(page.getByTestId('last-game-card')).toBeVisible();
    await page.getByTestId('last-game-rejoin').click();
    await expect(page.getByRole('alert')).toContainText('There is no game with that code');
    await expect(page.getByTestId('last-game-card')).toHaveCount(0);
    await page.reload();
    await expect(page.getByTestId('demo-play')).toBeVisible();
    await expect(page.getByTestId('last-game-card')).toHaveCount(0);
    await ctx.close();
});

test('a friend who joins a demo by its link is not offered it either', async ({ browser }) => {
    const hostCtx = await browser.newContext();
    const ctx = await browser.newContext();
    try {
        const a = await hostCtx.newPage();
        await a.goto('/');
        await a.getByTestId('demo-as-guest').click();
        await expect(a.locator(LOBBY_TITLE)).toBeVisible();

        // This tab never started the demo, so only the game's own state says it's one.
        const b = await ctx.newPage();
        await b.goto(a.url());
        await b.fill(NAME_INPUT, 'Sam');
        await b.click('button:has-text("Join Game")');
        await expect(b.locator(LOBBY_TITLE)).toBeVisible();
        await expect.poll(() => b.evaluate(() => localStorage.getItem('white_elephant_last_game'))).toBeNull();

        const fresh = await ctx.newPage();
        await fresh.goto('/');
        await expect(fresh.getByTestId('demo-play')).toBeVisible();
        await expect(fresh.getByTestId('last-game-card')).toHaveCount(0);
    } finally {
        await ctx.close();
        await hostCtx.close();
    }
});

test('after a game ends, the front page takes you back to its results', async ({ browser }) => {
    const ctx = await browser.newContext();
    const host = await ctx.newPage();
    const gameId = await createGame(host, 'Marge');
    const guestCtx = await browser.newContext();
    const guest = await guestCtx.newPage();
    await joinGame(guest, gameId, 'Homer');
    for (const [p, gift] of [[host, 'Lava lamp'], [guest, 'Donut pillow']] as const) {
        await p.fill(GIFT_INPUT, gift);
        await p.click('button:has-text("Add to Pile")');
        await readyUp(p);
    }
    await startGame(host);
    await host.getByRole('button', { name: 'Host tools' }).click();
    await host.getByRole('button', { name: 'End Game' }).click();
    await answerOnPage(host);
    await expect(host.getByText('The Exchange is Complete!')).toBeVisible();
    await host.close();

    // Later, a new tab on the front page: the game is over, and its results are a tap away.
    const page = await ctx.newPage();
    await page.goto('/');
    const line = page.getByTestId('last-game-ended');
    await expect(line).toContainText('has ended');
    await expect(page.getByTestId('last-game-rejoin')).toHaveCount(0);
    await line.getByTestId('last-game-results').click();
    await expect(page.getByText('The Exchange is Complete!')).toBeVisible();
    expect(page.url()).toContain(`game=${gameId}`);
    await expect(page.getByText('Lava lamp').first()).toBeVisible(); // what was in the pile
    await ctx.close();
    await guestCtx.close();
});

test('a game that has ended gets a quiet line, no Rejoin, and it can be put away', async ({ page }) => {
    await page.goto('/');
    await page.evaluate(() => {
        localStorage.setItem('white_elephant_token_endd123', 'some-secret-token');
        localStorage.setItem('white_elephant_last_game', JSON.stringify({ gameId: 'endd123', name: 'Ned', joinedAt: Date.now(), topic: 'Team party', ended: true }));
    });
    await page.reload();
    const line = page.getByTestId('last-game-ended');
    await expect(line).toContainText('Your last game, Team party, has ended.');
    await expect(page.getByTestId('last-game-rejoin')).toHaveCount(0);
    await expect(line.getByTestId('last-game-results')).toBeVisible(); // the seat's secret is here
    await line.getByTestId('last-game-dismiss').click();
    await expect(line).toHaveCount(0);
    await page.reload();
    await expect(page.getByTestId('demo-play')).toBeVisible();
    await expect(page.getByTestId('last-game-ended')).toHaveCount(0);
});
