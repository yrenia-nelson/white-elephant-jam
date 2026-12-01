import { expect, type Page } from '@playwright/test';

/**
 * A real game's lobby: once their gift is in, a player presses "I'm ready" (the host doesn't: their
 * Start is how they say it, so they have no ready button). Call right after adding a gift.
 */
export async function readyUp(page: Page) {
    const button = page.getByTestId('ready-up');
    if (await button.count() === 0) return;
    await expect(button).toHaveText("I'm ready");
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
}
