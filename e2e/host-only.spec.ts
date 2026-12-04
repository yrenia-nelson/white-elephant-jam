import { test, expect, type Browser, type Page } from '@playwright/test';
import { readyUp, startGame, answerOnPage } from './lobby';
import { tryStealFromTable, tryUnwrapFromTable } from './tableActions';

// A host who runs the game without playing: no gift, no seat at the table, no turn, but every host tool.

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
    await readyUp(page);
}

for (const colorScheme of ['light', 'dark'] as const) {
    test(`a host who only hosts runs a game they don't play (${colorScheme})`, async ({ browser }) => {
        test.setTimeout(90_000);
        const hostCtx = await browser.newContext({ colorScheme });
        const host = await hostCtx.newPage();
        // The host is the first viewer with a name in the game but no seat at the table: nothing may throw.
        const pageErrors: string[] = [];
        host.on('pageerror', e => pageErrors.push(e.message));
        await host.goto('/');
        await host.fill(PLAYER_NAME_INPUT, 'Hana');
        // No choice on the front page any more: the host plays unless they switch to just hosting in the lobby.
        await expect(host.getByTestId('host-plays')).toHaveCount(0);
        await host.click('button:has-text("Create New Game")');
        await expect(host.locator(LOBBY_TITLE)).toBeVisible();
        await host.getByTestId('host-just-host').click();
        const gameId = (host.url().match(/game=([^&]+)/) || [])[1]!;

        // No gift form for the host: a note that they're just hosting, with a way back in.
        await expect(host.getByTestId('just-hosting')).toBeVisible();
        await expect(host.locator(GIFT_INPUT)).toHaveCount(0);
        await expect(host.locator('[data-testid="player-row"][data-player-name="Hana"]')).toContainText('Just hosting');

        const ann = await joinAs(browser, gameId, 'Ann', colorScheme);
        await expect(host.getByTestId('start-game')).toHaveCount(0); // real games start once everyone is ready
        const bob = await joinAs(browser, gameId, 'Bob', colorScheme);
        await addGift(ann, 'Fuzzy socks');
        await addGift(bob, 'Desk cactus');

        // Two players with gifts is enough; the host says they're ready too, with no gift.
        await expect(host.getByText(/2\s*\/\s*2\s*gifts ready/)).toBeVisible();
        await expect(host.getByTestId('ready-up')).toHaveText("I'm ready");
        await expect(host.getByRole('status').filter({ hasText: "Press I'm ready when you want the game to start." })).toBeVisible();
        await expect(ann.getByText('2 players + host')).toBeVisible();
        if (colorScheme === 'dark') await host.screenshot({ path: 'test-results/dark/host-only-lobby.png', fullPage: true });

        // Playing too puts the gift form back (and the start waits for the host's gift)...
        await host.getByTestId('host-play-too').click();
        await expect(host.locator(GIFT_INPUT)).toBeVisible();
        await expect(host.getByTestId('ready-up')).toHaveText('Add your gift first');
        await host.fill(GIFT_INPUT, 'Yodeling pickle'); // not ready yet: the countdown would start
        await host.click('button:has-text("Add to Pile")');
        await expect(host.getByText(/3\s*\/\s*3\s*gifts ready/)).toBeVisible();
        // ...and going back to just hosting takes that gift off the pile.
        await host.getByTestId('host-just-host').click();
        await answerOnPage(host);
        await expect(host.getByTestId('just-hosting')).toBeVisible();
        await expect(host.getByText(/2\s*\/\s*2\s*gifts ready/)).toBeVisible();

        await startGame(host);
        for (const page of [host, ann, bob]) await expect(page.locator(BOARD_TITLE)).toBeVisible();
        // The host has no seat at the table and never gets a turn.
        await expect(host.getByText("You're hosting: tap any gift for a closer look.")).toBeVisible();

        // Ann and Bob play it out; the host only watches it happen.
        const players = [ann, bob];
        let stole = false; // one steal along the way, so the host's table shows a gift changing hands
        const deadline = Date.now() + 60_000;
        while (Date.now() < deadline && !(await host.getByText('The Exchange is Complete!').isVisible())) {
            await expect(host.getByText('Your Turn!')).toHaveCount(0);
            await expect(host.getByText('Final Choice!')).toHaveCount(0);
            for (const page of players) {
                const up = await page.getByText('Your Turn!').isVisible() || await page.getByText('Final Choice!').isVisible();
                if (!up) continue;
                const keep = page.getByRole('button', { name: /Keep My Gift/i });
                if (await keep.isVisible()) await keep.click();
                // While the steal is owed, only steal (a try that doesn't go through is tried again next
                // time round, rather than unwrapping the last gift and ending the game without one).
                else if (!stole && await page.getByTestId('table-opened-gift').count() > 0) stole = await tryStealFromTable(page);
                else await tryUnwrapFromTable(page);
            }
            await host.waitForTimeout(200);
        }
        await expect(host.getByText('The Exchange is Complete!')).toBeVisible();
        await expect(host.getByTestId('end-hosted')).toBeVisible();
        await expect(host.getByText(/^2 players · .* · 1 steal$/)).toBeVisible();
        if (colorScheme === 'dark') await host.screenshot({ path: 'test-results/dark/host-only-end.png', fullPage: true });
        expect(pageErrors).toEqual([]);
        await hostCtx.close();
        await ann.context().close();
        await bob.context().close();
    });
}
