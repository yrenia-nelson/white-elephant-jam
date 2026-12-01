import { expect, type Page } from '@playwright/test';

/**
 * A real game's lobby: once their gift is in, everyone presses "I'm ready", the host included (a host
 * who is only hosting presses it without a gift). Call right after adding a gift. Practice games
 * with bots have no ready button, so this does nothing there.
 */
export async function readyUp(page: Page) {
    const button = page.getByTestId('ready-up');
    if (await button.count() === 0) return;
    await expect(button).toHaveText("I'm ready");
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
}

/**
 * Gets the game going from `page`, then waits for the lobby to close. In a real game that means
 * saying "I'm ready" (if this player hasn't yet): once everyone has, the game starts by itself a
 * few seconds later. A practice game the host runs with bots still has a Start button.
 */
export async function startGame(page: Page) {
    const ready = page.getByTestId('ready-up');
    if (await ready.count() > 0) {
        if (await ready.getAttribute('aria-pressed') !== 'true') await ready.click();
    } else {
        await page.getByTestId('start-game').click();
    }
    await expect(page.locator('h2:has-text("Game Lobby")')).toHaveCount(0, { timeout: 15_000 });
}
