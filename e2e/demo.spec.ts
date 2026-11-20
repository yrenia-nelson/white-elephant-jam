import { test, expect } from '@playwright/test';

// The demo as a guest: what someone invited to a game sees, without setting one up.
const GIFT_INPUT = 'input[placeholder="e.g. A mystery cactus"]';
const LOBBY_TITLE = 'h2:has-text("Game Lobby")';

test('demo as a guest: a bot hosts, you add your gift, the host starts, you play without host tools', async ({ page }) => {
    test.setTimeout(60000);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/');
    await page.getByTestId('demo-as-guest').click();
    await expect(page.locator(LOBBY_TITLE)).toBeVisible();
    await expect(page.getByTestId('demo-lobby-note')).toContainText('you are a guest');
    // The guest's lobby: no host tools; bots arriving with their gifts.
    await expect(page.getByTestId('start-game')).toBeDisabled(); // guests see it, but only the host starts
    await expect(page.getByRole('button', { name: 'Host tools' })).toHaveCount(0);
    await expect(page.getByText(/joined the game/).first()).toBeVisible({ timeout: 15000 });
    await page.screenshot({ path: 'test-results/guest-lobby.png' });

    // Your gift goes on the pile; the bot host starts the game.
    await page.fill(GIFT_INPUT, 'a jar of fancy pickles');
    // Its icon is one every device can show (the newest "pickle" emoji shows as an empty box on many).
    await expect(page.getByTestId('icon-current')).toHaveText(/🥒|🫙/);
    await page.screenshot({ path: 'test-results/guest-gift.png' });
    await page.click('button:has-text("Add to Pile")');
    await expect(page.getByTestId('table-view')).toBeVisible({ timeout: 25000 });
    await expect(page.getByText(/started the game/).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Host tools' })).toHaveCount(0);
});
