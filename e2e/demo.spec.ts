import { test, expect } from '@playwright/test';

// The demo as a guest: what someone invited to a game sees, without setting one up.
const GIFT_INPUT = 'input[placeholder="e.g. A mystery cactus"]';
const LOBBY_TITLE = 'h2:has-text("Game Lobby")';

test('demo as a guest: a bot hosts, you add your gift, bots arrive during a countdown, you play without host tools', async ({ page }) => {
    test.setTimeout(60000);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.addInitScript(() => {
        const w = window as unknown as { heard: string[] };
        w.heard = [];
        window.addEventListener('sfx', e => w.heard.push((e as CustomEvent<string>).detail));
    });
    await page.goto('/');
    await page.getByTestId('demo-as-guest').click();
    await expect(page.locator(LOBBY_TITLE)).toBeVisible();
    await expect(page.getByTestId('demo-lobby-note')).toContainText('you are a guest');
    await expect(page.getByTestId('idle-notice')).toHaveCount(0); // a demo doesn't wait weeks
    // The guest's lobby: no host tools; bots arriving with their gifts.
    await expect(page.getByTestId('start-game')).toBeDisabled(); // guests see it, but only the host starts
    await expect(page.getByRole('button', { name: 'Host tools' })).toHaveCount(0);
    // Seats for the bots who are not here yet.
    await expect(page.getByTestId('waiting-seat')).toHaveCount(2);
    await page.screenshot({ path: 'test-results/guest-lobby.png' });

    // Your gift goes on the pile; the bot host starts the game.
    await page.fill(GIFT_INPUT, 'a jar of fancy pickles');
    // Its icon is one every device can show (the newest "pickle" emoji shows as an empty box on many).
    await expect(page.getByTestId('icon-current')).toHaveText(/🥒|🫙/);
    await page.screenshot({ path: 'test-results/guest-gift.png' });
    await page.click('button:has-text("Add to Pile")');
    // A 10-second countdown: the other bots walk in and talk some smack, then the host starts.
    await expect(page.getByTestId('demo-countdown')).toContainText(/The game starts in \d+ seconds?\./);
    await expect(page.locator(GIFT_INPUT)).toBeDisabled();
    await expect(page.getByTestId('lobby-bot-talk').first()).toBeVisible({ timeout: 5000 });
    await expect(page.getByTestId('waiting-seat')).toHaveCount(0, { timeout: 9000 });
    await expect(page.getByText(/joined the game/).first()).toBeVisible();
    await expect(page.getByTestId('table-view')).toBeVisible({ timeout: 15000 });
    await expect(page.getByText(/started the game/).first()).toBeVisible();
    // Everyone can see who plays when: one player up now, one up next.
    await expect(page.getByTestId('turn-order-player')).toHaveCount(5);
    await expect(page.locator('[data-testid="turn-order-player"][data-state="now"]')).toHaveCount(1);
    await expect(page.locator('[data-testid="turn-order-player"][data-state="next"]')).toHaveCount(1);
    // The countdown was heard: a tick each early second, three beeps, then "go".
    const heard = await page.evaluate(() => (window as unknown as { heard: string[] }).heard);
    expect(heard.filter(h => h === 'countdownBeep').length).toBeGreaterThanOrEqual(3);
    expect(heard).toContain('countdownTick');
    expect(heard).toContain('countdownGo');
    await expect(page.getByRole('button', { name: 'Host tools' })).toHaveCount(0);
});

test('practice round from an invite: opens in a new tab and does not change the name the invite offers', async ({ page, browser }) => {
    test.setTimeout(60000);
    await page.goto('/');
    await page.fill('input[placeholder="e.g. Jolly Nick"]', 'Hosty');
    await page.getByRole('button', { name: /Create New Game/ }).click();
    const gameId = (await page.getByTestId('game-id-value').textContent())!.trim();

    // The guest is on their own phone (a fresh browser), with no saved name.
    const context = await browser.newContext();
    const guest = await context.newPage();
    await guest.goto(`/?game=${gameId}`);
    // The invite has one Join Game button; the other box is empty, for a different game.
    await expect(guest.locator('#game-id')).toHaveValue('');
    await expect(guest.getByText('Or join a different game')).toBeVisible();

    const [practice] = await Promise.all([context.waitForEvent('page'), guest.getByTestId('practice-round').click()]);
    await expect(practice.locator(LOBBY_TITLE)).toBeVisible();
    await expect(practice.getByTestId('demo-lobby-note')).toContainText('you are a guest');

    // Back on the invite: the demo's stand-in name is not offered as yours.
    await guest.reload();
    await expect(guest.getByTestId('invite-detected')).toBeVisible();
    await expect(guest.locator('input[placeholder="e.g. Jolly Nick"]')).toHaveValue('');
    await context.close();
});
