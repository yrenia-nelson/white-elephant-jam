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
    // It says plainly you can bring someone along.
    await expect(page.getByTestId('demo-invite-cta')).toContainText('Try it with someone');
    await expect(page.getByTestId('demo-invite-copy')).toBeEnabled();
    // The lobby's history reads like it happened: the host set it up, a guest came in, then you.
    const story = await page.getByTestId('lobby-activity').getByTestId('log-entry').allInnerTexts();
    expect(story[0]).toMatch(/joined the game/);
    expect(story[story.length - 1]).toMatch(/set up the game/);
    // The guest's lobby: no host tools; bots arriving with their gifts.
    await expect(page.getByTestId('start-game')).toBeDisabled(); // guests see it, but only the host starts
    await expect(page.getByRole('button', { name: 'Host tools' })).toHaveCount(0);
    // No empty seats: nobody can tell how many people will come, so bots still to come just walk in.
    await expect(page.getByTestId('waiting-seat')).toHaveCount(0);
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

test('practice with a friend: a bot hosts, a buddy joins by the link, it starts once both say ready', async ({ browser }) => {
    test.setTimeout(90000);
    const contexts = await Promise.all([browser.newContext(), browser.newContext()]);
    try {
        const [a, b] = await Promise.all(contexts.map(c => c.newPage()));
        await a.goto('/');
        await a.getByTestId('demo-with-friend').click();
        await expect(a.locator(LOBBY_TITLE)).toBeVisible();
        await expect(a.getByTestId('demo-lobby-note')).toContainText("I'm ready");
        await expect(a.getByTestId('start-game')).toHaveCount(0);
        await expect(a.getByTestId('demo-ready')).toBeDisabled(); // a gift first
        await expect(a.getByTestId('demo-start-now')).toHaveCount(0); // nobody to wait for yet
        await expect(a.getByTestId('demo-invite-cta')).toBeVisible();

        // A buddy opens the same link on their own phone.
        await b.goto(a.url());
        await b.fill('input[placeholder="e.g. Jolly Nick"]', 'Sam');
        await b.click('button:has-text("Join"):not([data-testid="demo-as-guest"])');
        await expect(b.locator(LOBBY_TITLE)).toBeVisible();
        await expect(a.locator('[data-testid="player-row"][data-player-name="Sam"]')).toBeVisible();
        await expect(a.getByTestId('demo-invite-cta')).toHaveCount(0); // your friend is here: no need to ask
        await expect(b.getByTestId('demo-start-now')).toHaveCount(0); // only whoever set it up can skip the wait
        await expect(a.getByTestId('demo-start-now')).toBeVisible();

        for (const [p, gift] of [[a, 'fuzzy socks'], [b, 'a candle']] as const) {
            await p.fill(GIFT_INPUT, gift);
            await p.click('button:has-text("Add to Pile")');
        }
        // Gifts in, but nobody said ready: no countdown.
        await expect(a.getByTestId('demo-ready')).toBeEnabled();
        await a.waitForTimeout(3000);
        await expect(a.getByTestId('demo-countdown')).toHaveCount(0);

        await a.getByTestId('demo-ready').click();
        await expect(a.getByTestId('demo-ready')).toHaveAttribute('aria-pressed', 'true');
        await expect(b.locator('[data-testid="player-row"]', { hasText: '(You)' }).locator('xpath=..')).toBeVisible();
        await expect(a.getByText('Waiting for Sam to be ready.')).toBeVisible();
        await expect(b.getByTestId('ready-badge')).toHaveCount(1);
        await a.screenshot({ path: 'test-results/friend-lobby.png' });

        await b.getByTestId('demo-ready').click();
        for (const p of [a, b]) await expect(p.getByTestId('demo-countdown')).toBeVisible();
        for (const p of [a, b]) await expect(p.getByTestId('table-view')).toBeVisible({ timeout: 20000 });
        // Two people and four bots at the table.
        await expect(a.getByTestId('table-seat')).toHaveCount(6);
    } finally {
        await Promise.all(contexts.map(c => c.close()));
    }
});

test('the table keeps a feed of the last few moves in its corner, naming the gifts', async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto('/');
    await page.getByTestId('demo-play').click();
    await expect(page.getByTestId('table-view')).toBeVisible({ timeout: 15_000 });
    const feed = page.getByTestId('game-feed');
    // A bot opens a gift: the feed says who, and what it was.
    await expect(feed.getByTestId('game-feed-item').filter({ hasText: / opened / }).first()).toBeVisible({ timeout: 45_000 });
    // Never more than a few lines, and no housekeeping ("started demo mode").
    expect(await feed.getByTestId('game-feed-item').count()).toBeLessThanOrEqual(4);
    await expect(feed).not.toContainText('demo mode');
});
