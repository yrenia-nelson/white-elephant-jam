import { expect, type Page } from '@playwright/test';

/**
 * A real game's lobby: once their gift is in, everyone presses "I'm ready", the host included (a host
 * who is only hosting presses it without a gift). Call right after adding a gift. Practice games
 * with bots have no ready button, so this does nothing there.
 */
export async function readyUp(page: Page) {
    // A real game's button, or the practice lobby's (a bot hosts and waits for everyone to be ready).
    const real = page.getByTestId('ready-up');
    const button = await real.count() > 0 ? real : page.getByTestId('demo-ready');
    if (await button.count() === 0) return;
    await expect(button).toHaveText("I'm ready");
    await button.click();
    // Pressed, or (in a practice lobby, when you were the last) gone as the countdown takes over.
    // (One look, no waiting: the button can vanish between "is it there?" and "is it pressed?", and a
    // getAttribute on a gone button waits for it to come back, past the poll's own timeout.)
    await expect.poll(() => button.evaluateAll(els => els.length === 0 || els[0].getAttribute('aria-pressed') === 'true')).toBe(true);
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
        // Everyone's ready once the countdown shows. A host's page then starts the game at once (a
        // dev-only hook; START_GAME skips the countdown), which saves 5 s a game: a busy machine
        // spends it on the rest of the test. Anyone else's page waits the countdown out. ready-up,
        // demo and film specs check the countdown itself, without this helper.
        const countdown = page.getByTestId('lobby-countdown');
        await expect(countdown.or(page.locator('h2:has-text("White Elephant")')).first()).toBeVisible({ timeout: 15_000 });
        if (await countdown.isVisible()) {
            await page.evaluate(() => (window as unknown as { __wejStartNow?: () => boolean }).__wejStartNow?.());
        }
    } else {
        await page.getByTestId('start-game').click();
    }
    await expect(page.locator('h2:has-text("Game Lobby")')).toHaveCount(0, { timeout: 15_000 });
}

/**
 * Answers a question the page asks (its own dialog, not a browser pop-up): OK, or Cancel. Pass `text`
 * to type an answer first (a new name). Returns what the question said, to check its wording.
 */
export async function answerOnPage(page: Page, ok = true, text?: string): Promise<string> {
    const dialog = page.getByTestId('confirm-dialog');
    await expect(dialog).toBeVisible();
    const said = (await dialog.textContent()) ?? '';
    if (text !== undefined) await dialog.getByTestId('confirm-input').fill(text);
    await dialog.getByTestId(ok ? 'confirm-ok' : 'confirm-cancel').click();
    await expect(dialog).toHaveCount(0);
    return said;
}
