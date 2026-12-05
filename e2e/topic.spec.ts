import { test, expect, type Browser, type Page } from '@playwright/test';
import { readyUp, startGame, answerOnPage } from './lobby';

// The host's one-line topic (where the call is): set in the lobby, changed mid-game from Host
// tools, and shown to everyone (watchers too) as a slim banner with a real, safe link.

const PLAYER_NAME_INPUT = 'input[placeholder="e.g. Jolly Nick"]';
const GIFT_INPUT = 'input[placeholder="e.g. A mystery cactus"]';
const LOBBY_TITLE = 'h2:has-text("Game Lobby")';
const BOARD_TITLE = 'h2:has-text("White Elephant")';
const SHOTS = 'artifacts/topic';

async function joinAs(browser: Browser, gameId: string, name: string, viewport = { width: 1100, height: 900 }) {
    const ctx = await browser.newContext({ viewport });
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
    await readyUp(page);
}

/** Light and dark shots of the banner area (the page follows the device theme by default). */
async function shoot(page: Page, name: string) {
    // Service icons come through this site from the service (first fetch can be slow): let them land.
    await page.waitForFunction(() => Array.from(document.querySelectorAll('img[data-testid="topic-service"]')).every(i => (i as HTMLImageElement).complete), null, { timeout: 15_000 }).catch(() => {});
    for (const scheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
        await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
        await page.screenshot({ path: `${SHOTS}/${name}-${scheme}.png` });
    }
    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'no-preference' });
}

const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

test('the host sets a topic in the lobby, changes it mid-game, and everyone sees it', async ({ browser }) => {
    test.setTimeout(120_000);
    const hostCtx = await browser.newContext({ viewport: { width: 1100, height: 900 } });
    const host = await hostCtx.newPage();
    const pageErrors: string[] = [];
    host.on('pageerror', e => pageErrors.push(e.message));
    await host.goto('/');
    await host.fill(PLAYER_NAME_INPUT, 'Sam');
    await host.click('button:has-text("Create New Game")');
    await expect(host.locator(LOBBY_TITLE)).toBeVisible();
    const gameId = (host.url().match(/game=([^&]+)/) || [])[1]!;
    const guest = await joinAs(browser, gameId, 'Ann');
    // A phone: the banner wraps instead of pushing the page sideways.
    const phone = await joinAs(browser, gameId, 'Bob', { width: 375, height: 812 });
    for (const p of [guest, phone]) p.on('pageerror', e => pageErrors.push(e.message));

    // No topic, no banner.
    await expect(guest.getByTestId('topic-banner')).toHaveCount(0);

    // The host types it into Game details (a hostile bit too, which must stay text).
    const editor = host.getByTestId('details-topic');
    await expect(host.getByText('Everyone in the game can see this.')).toBeVisible();
    await editor.click();
    await editor.fill('Call is on Discord: https://discord.gg/jamparty — not javascript:alert(1)');
    await editor.blur();
    await host.getByTestId('gift-details').scrollIntoViewIfNeeded();
    await host.getByTestId('gift-details').screenshot({ path: `${SHOTS}/host-game-details.png` });

    const banner = guest.getByTestId('topic-banner');
    await expect(banner).toContainText('Call is on Discord:');
    const link = banner.getByTestId('topic-link');
    await expect(link).toHaveCount(1);
    await expect(link).toHaveAttribute('href', 'https://discord.gg/jamparty');
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link).toHaveAttribute('rel', 'noopener noreferrer nofollow');
    await expect(link.getByTestId('topic-service')).toHaveAttribute('src', '/topic-icon/discord');
    await expect(link.getByTestId('topic-service')).toHaveAttribute('alt', 'Discord:');
    await expect(link).toContainText('discord.gg/jamparty'); // the real address, always
    await expect(banner).toContainText('not javascript:alert(1)');
    // It pulsed once the host finished typing.
    await expect(banner).toHaveAttribute('data-pulse', '1');
    await expect(guest.getByText('Sam updated the topic.').first()).toBeVisible();
    // A working link: it opens the address it shows in a new tab (the request itself is stubbed).
    await guest.context().route('https://discord.gg/**', r => r.fulfill({ status: 200, contentType: 'text/html', body: '<title>Discord</title>' }));
    const [popup] = await Promise.all([guest.waitForEvent('popup'), link.click()]);
    await expect(popup).toHaveURL('https://discord.gg/jamparty');
    await popup.close();

    await expect(phone.getByTestId('topic-banner')).toContainText('discord.gg/jamparty');
    expect(await noSideScroll(phone)).toBe(true);
    await phone.getByTestId('topic-banner').scrollIntoViewIfNeeded();
    await shoot(phone, 'lobby-phone');
    await shoot(guest, 'lobby');

    // A watcher sees it too.
    const watcherCtx = await browser.newContext({ viewport: { width: 1100, height: 900 } });
    const watcher = await watcherCtx.newPage();
    await watcher.goto(`/?game=${gameId}`);
    await watcher.getByTestId('watch-game').click();
    await expect(watcher.getByTestId('topic-banner')).toContainText('discord.gg/jamparty');

    for (const [p, gift] of [[host, 'Yodeling pickle'], [guest, 'Fuzzy socks'], [phone, 'Desk cactus']] as const) await addGift(p, gift);
    await startGame(host);
    for (const p of [host, guest, phone, watcher]) await expect(p.locator(BOARD_TITLE)).toBeVisible();
    await expect(guest.getByTestId('topic-banner')).toContainText('discord.gg/jamparty');

    // Mid-game, from Host tools: type, then close the menu with Escape (the edit still lands).
    await host.getByRole('button', { name: 'Host tools' }).click();
    const midGame = host.getByTestId('host-tools-panel').getByTestId('details-topic');
    await expect(midGame).toHaveValue(/discord\.gg\/jamparty/);
    await midGame.click();
    await midGame.fill('Moved to Teams: https://teams.microsoft.com/l/meetup-join/19%3ajam');
    await host.screenshot({ path: `${SHOTS}/host-tools.png` });
    await host.keyboard.press('Escape');
    await expect(host.getByTestId('host-tools-panel')).toHaveCount(0);

    for (const p of [guest, watcher, phone]) {
        const b = p.getByTestId('topic-banner');
        await expect(b).toContainText('Moved to Teams:');
        await expect(b.getByTestId('topic-link')).toHaveAttribute('href', 'https://teams.microsoft.com/l/meetup-join/19%3ajam');
        await expect(b.getByTestId('topic-service')).toHaveAttribute('alt', 'Teams:');
        await expect(b).toHaveAttribute('data-pulse', '1');
    }
    await expect(guest.getByText('Sam updated the topic.').first()).toBeVisible();
    expect(await noSideScroll(phone)).toBe(true);
    await shoot(guest, 'game');
    await shoot(phone, 'game-phone');

    // The results screen keeps it.
    await host.getByRole('button', { name: 'Host tools' }).click();
    await host.getByRole('button', { name: 'End Game' }).click();
    await answerOnPage(host);
    await expect(guest.getByText('The Exchange is Complete!')).toBeVisible();
    await expect(guest.getByTestId('topic-banner')).toContainText('teams.microsoft.com');
    await expect(watcher.getByTestId('topic-banner')).toContainText('teams.microsoft.com');
    // There, it's a plain line under the title (the game is over), and "How it works" is gone.
    const title = await guest.getByRole('heading', { name: 'The Exchange is Complete!' }).boundingBox();
    const topicLine = await guest.getByTestId('topic-banner').boundingBox();
    expect(topicLine!.y).toBeGreaterThan(title!.y + title!.height - 20);
    await expect(guest.getByTestId('how-it-works')).toHaveCount(0);
    await shoot(guest, 'results');

    expect(pageErrors).toEqual([]);
    for (const c of [hostCtx, guest.context(), phone.context(), watcherCtx]) await c.close();
});

test('clearing the topic removes the banner, and reduced motion skips the pulse', async ({ browser }) => {
    test.setTimeout(60_000);
    const hostCtx = await browser.newContext();
    const host = await hostCtx.newPage();
    await host.goto('/');
    await host.fill(PLAYER_NAME_INPUT, 'Sam');
    await host.click('button:has-text("Create New Game")');
    await expect(host.locator(LOBBY_TITLE)).toBeVisible();
    const gameId = (host.url().match(/game=([^&]+)/) || [])[1]!;
    const guest = await joinAs(browser, gameId, 'Ann');
    await guest.emulateMedia({ reducedMotion: 'reduce' });
    // The service's icon doesn't load: its name shows instead.
    await guest.route('**/topic-icon/**', r => r.fulfill({ status: 502, body: 'down' }));

    const editor = host.getByTestId('details-topic');
    await editor.click();
    await editor.fill('Zoom: https://us02web.zoom.us/j/123 and http://plain.example.com');
    await editor.blur();
    const banner = guest.getByTestId('topic-banner');
    await expect(banner.getByTestId('topic-service')).toHaveText('Zoom:');
    await expect(banner.getByTestId('topic-link')).toHaveCount(1); // http:// stays text
    await expect(banner).toHaveAttribute('data-pulse', '1');
    expect(await banner.evaluate(el => getComputedStyle(el).animationName)).toBe('none');

    await editor.click();
    await editor.fill('');
    await editor.blur();
    await expect(banner).toHaveCount(0);
    await expect(guest.getByText('Sam cleared the topic.').first()).toBeVisible();
    await hostCtx.close();
    await guest.context().close();
});
