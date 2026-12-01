import { test, expect, type Page } from '@playwright/test';
import { readyUp } from './lobby';
import { tryStealFromTable, unwrapFromTable } from './tableActions';

const PLAYER_NAME_INPUT = 'input[placeholder="e.g. Jolly Nick"]';
const GIFT_INPUT = 'input[placeholder="e.g. A mystery cactus"]';
const LOBBY_TITLE = 'h2:has-text("Game Lobby")';

const myTurn = (p: Page) => p.getByText('Your Turn!').isVisible().catch(() => false);

// The host picks how many steals a gift can take in the lobby's Game details. At 1, the very first
// steal locks the gift. The host is on a phone in dark mode, to check the new control there.
test('a host sets gifts to lock after 1 steal, and the first steal locks one', async ({ browser }) => {
    test.setTimeout(90000);
    const contexts = await Promise.all([
        browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'dark' }),
        browser.newContext({ viewport: { width: 1100, height: 900 } }),
    ]);
    try {
        const [host, guest] = await Promise.all(contexts.map(c => c.newPage()));
        await host.goto('/');
        await host.fill(PLAYER_NAME_INPUT, 'Robin');
        await host.click('button:has-text("Create New Game")');
        await expect(host.locator(LOBBY_TITLE)).toBeVisible();
        await guest.goto(host.url());
        await guest.fill(PLAYER_NAME_INPUT, 'Sam');
        await guest.click('button:has-text("Join"):not([data-testid="demo-as-guest"])');
        await expect(guest.locator(LOBBY_TITLE)).toBeVisible();

        // The usual 3, until the host picks another number.
        const select = host.getByTestId('steals-per-gift');
        await expect(select).toHaveValue('3');
        await expect(guest.getByTestId('lobby-rules')).toContainText('After 3 steals, a gift stays where it is.');
        await expect(guest.getByTestId('steals-per-gift')).toHaveCount(0); // players can't change it

        await select.scrollIntoViewIfNeeded();
        await select.selectOption('1');
        await expect(guest.getByTestId('lobby-rules')).toContainText('After 1 steal, a gift stays where it is.');
        await expect(guest.getByTestId('details-steals')).toHaveText('Steals: gifts lock after 1 steal.');
        await expect(select).toHaveValue('1');
        // It fits a phone's width.
        const box = (await host.getByTestId('gift-details').boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(390);
        await host.getByTestId('gift-details').screenshot({ path: test.info().outputPath('steal-limit-phone-dark.png') });

        for (const [p, g] of [[host, 'A yodeling pickle'], [guest, 'A disco ball']] as const) {
            await p.fill(GIFT_INPUT, g);
            await p.click('button:has-text("Add to Pile")');
            await readyUp(p);
        }
        await host.getByTestId('start-game').click();
        await expect.poll(async () => (await myTurn(host)) || (await myTurn(guest)), { timeout: 15000 }).toBe(true);
        const [opener, thief] = (await myTurn(host)) ? [host, guest] : [guest, host];

        await unwrapFromTable(opener);
        await expect(opener.getByTestId('unwrap-reveal')).toBeVisible({ timeout: 8000 });
        // An opened gift's ring has one arc: the one steal it can take.
        const tableRing = (p: Page) => p.getByTestId('table-opened-gift').getByTestId('steal-ring');
        await expect(tableRing(thief)).toHaveAttribute('data-steals-total', '1', { timeout: 10000 });
        await expect(tableRing(thief)).toHaveAttribute('data-steals-left', '1');

        await expect.poll(() => myTurn(thief), { timeout: 10000 }).toBe(true);
        await expect.poll(() => tryStealFromTable(thief), { timeout: 10000 }).toBe(true);

        // That one steal locks it: the reveal stamps it, and its ring on the table is spent.
        for (const p of [thief, opener]) {
            await expect(p.getByTestId('steal-reveal-locked')).toBeVisible({ timeout: 10000 });
            await expect(p.getByTestId('steal-reveal').getByTestId('steal-ring')).toHaveAttribute('data-steals-total', '1');
        }
        for (const p of [thief, opener]) {
            await expect(tableRing(p).first()).toHaveAttribute('data-steals-left', '0', { timeout: 10000 });
        }
        await opener.screenshot({ path: test.info().outputPath('steal-limit-locked.png') });
    } finally {
        await Promise.all(contexts.map(c => c.close()));
    }
});
