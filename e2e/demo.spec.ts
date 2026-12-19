import { test, expect } from '@playwright/test';
import { readyUp, answerOnPage } from './lobby';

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
    await expect(page.getByTestId('demo-lobby-note')).toContainText("a bot is the host");
    await expect(page.getByTestId('idle-notice')).toHaveCount(0); // a demo doesn't wait weeks
    // It says plainly you can bring someone along.
    await expect(page.getByTestId('demo-invite-cta')).toContainText('Try it with someone');
    await expect(page.getByTestId('demo-invite-copy')).toBeEnabled();
    // The lobby's history reads like it happened: the host set it up, a guest came in, then you.
    const story = await page.getByTestId('lobby-activity').getByTestId('log-entry').allInnerTexts();
    expect(story[0]).toMatch(/joined the game/);
    expect(story[story.length - 1]).toMatch(/set up the game/);
    // The guest's lobby: no host tools; bots arriving with their gifts.
    await expect(page.getByTestId('start-game')).toHaveCount(0); // the bot host starts it once everyone's ready
    await expect(page.getByRole('button', { name: 'Host tools' })).toHaveCount(0);
    // No empty seats: nobody can tell how many people will come, so bots still to come just walk in.
    await expect(page.getByTestId('waiting-seat')).toHaveCount(0);
    await page.screenshot({ path: 'test-results/guest-lobby.png' });

    // Your gift goes on the pile, you say you're ready, and the bot host starts the game.
    await page.fill(GIFT_INPUT, 'a jar of fancy pickles');
    // Its icon is one every device can show (the newest "pickle" emoji shows as an empty box on many).
    await expect(page.getByTestId('icon-current')).toHaveText(/🥒|🫙/);
    await page.screenshot({ path: 'test-results/guest-gift.png' });
    await page.click('button:has-text("Add to Pile")');
    // Ready, as in a real game: then a 10-second countdown, the other bots walk in and talk some smack, and the host starts.
    await readyUp(page);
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
    await page.waitForURL(/[?&]game=/);
    const gameId = new URL(page.url()).searchParams.get('game')!;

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
        await a.getByTestId('demo-as-guest').click();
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
    // Your own moves read "You …", as the turn order calls you (not the demo's "Defacto").
    await expect(feed.getByTestId('game-feed-item').filter({ hasText: 'started the game' })).toHaveText(/^You started the game/);
    await expect(feed).not.toContainText('Defacto');
});

test('Try being a host: you run a real lobby while bots walk in ready, then the countdown starts the round', async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    await page.goto('/');
    await expect(page.getByTestId('demo-as-host')).toContainText('Try being a host');
    await page.getByTestId('demo-as-host').click();
    await expect(page.locator(LOBBY_TITLE)).toBeVisible();
    const note = page.getByTestId('demo-hosting-note');
    await expect(note).toContainText("you're the host");
    await expect(note).toContainText(/\d more bots? (is|are) on the way/);
    // The host's lobby: game details and the steal limit are yours; no empty seats for bots still to come.
    await expect(page.getByTestId('waiting-seat')).toHaveCount(0);
    await expect(page.getByTestId('idle-notice')).toHaveCount(0);
    await expect(page.getByTestId('demo-invite-cta')).toHaveCount(0);

    // Bots walk in, each ready with a gift.
    await expect.poll(() => page.locator('[data-testid="player-row"]').count(), { timeout: 15_000 }).toBeGreaterThan(1);
    await expect(page.getByTestId('ready-badge').first()).toBeVisible();

    // Your gift, and you're ready; once everyone's here the real countdown runs.
    await page.fill(GIFT_INPUT, 'a jar of fancy pickles');
    await page.click('button:has-text("Add to Pile")');
    await expect(page.getByTestId('ready-up')).toBeEnabled();
    await page.getByTestId('ready-up').click();
    await expect(page.getByTestId('ready-up')).toHaveAttribute('aria-pressed', 'true');
    await expect(note).toContainText("everyone's here", { timeout: 30_000 });
    await page.screenshot({ path: testInfo.outputPath('host-demo-lobby.png'), fullPage: true });
    // The lobby closes by itself, and the bots play the round with you.
    await expect(page.locator(LOBBY_TITLE)).toHaveCount(0, { timeout: 15_000 });
    await expect(page.getByTestId('table-view')).toBeVisible();
    await expect(page.getByTestId('table-wrapped-gift')).toHaveCount(5);
});

test('Try being a host on a phone in dark mode: the Demos list and the host lobby fit', async ({ browser }, testInfo) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'dark' });
    const page = await ctx.newPage();
    try {
        await page.goto('/');
        await page.getByTestId('demo-as-host').scrollIntoViewIfNeeded();
        await page.screenshot({ path: testInfo.outputPath('host-demo-landing-phone-dark.png') });
        await page.getByTestId('demo-as-host').click();
        await expect(page.getByTestId('demo-hosting-note')).toBeVisible();
        await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
        await expect.poll(() => page.locator('[data-testid="player-row"]').count(), { timeout: 15_000 }).toBeGreaterThan(1);
        await page.screenshot({ path: testInfo.outputPath('host-demo-lobby-phone-dark.png'), fullPage: true });
    } finally {
        await ctx.close();
    }
});

test('Try being a host: a Play too switch lets you just run the game, and the bots play without you', async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    await page.goto('/');
    await page.getByTestId('demo-as-host').click();
    const sw = page.getByRole('switch', { name: /Play too/ });
    await expect(sw).toHaveAttribute('aria-checked', 'true');
    await page.fill(GIFT_INPUT, 'a jar of fancy pickles');
    await page.click('button:has-text("Add to Pile")');
    await sw.click();
    await answerOnPage(page); // "your gift leaves the pile"
    await expect(sw).toHaveAttribute('aria-checked', 'false');
    await expect(page.getByText('a bot takes your seat')).toBeVisible();
    await expect(page.getByTestId('just-hosting')).toBeVisible();
    await expect(page.getByTestId('host-play-too')).toHaveCount(0); // the switch does it
    await expect(page.locator(GIFT_INPUT)).toHaveCount(0);
    await expect(page.getByTestId('demo-hosting-note')).not.toContainText('add your gift');
    // Keyboard works too.
    await sw.focus();
    await page.keyboard.press('Space');
    await expect(sw).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.press('Space');
    await expect(sw).toHaveAttribute('aria-checked', 'false');
    await page.screenshot({ path: testInfo.outputPath('host-demo-just-hosting.png'), fullPage: true });

    await page.getByTestId('ready-up').click();
    await expect(page.getByTestId('table-view')).toBeVisible({ timeout: 45_000 });
    // A bot took your seat, so the table is still the 5 picked: five bots' gifts, none of yours.
    await expect(page.getByTestId('table-wrapped-gift')).toHaveCount(5);
    await expect(page.getByTestId('table-seat')).toHaveCount(5);
});

test('Try being a host: practice sending a bot AFK, in the lobby and at the table, and handle it with the real tools', async ({ page }, testInfo) => {
    test.setTimeout(150_000);
    await page.goto('/');
    await page.getByTestId('demo-as-host').click();
    // Host tools are right there in the lobby, not behind a button.
    await expect(page.getByTestId('lobby-host-tools')).toBeVisible();
    await expect(page.getByTestId('turn-timer-select')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Host tools' })).toHaveCount(0);

    // The practice controls sit at the bottom, folded shut, so the lobby looks like a real one.
    const practice = page.getByTestId('practice-controls');
    await expect(practice).toBeVisible({ timeout: 15_000 });
    await expect(practice.getByTestId('practice-afk')).toHaveCount(0);
    const lobbyBox = await page.getByTestId('lobby-activity').boundingBox();
    expect((await practice.boundingBox())!.y).toBeGreaterThan(lobbyBox!.y);
    // A small dev-tools link; open, it's a debug window that says it's for the demo only.
    await expect(practice.getByTestId('practice-toggle')).toHaveText('[demo dev tools]');
    await practice.getByTestId('practice-toggle').click();
    await expect(practice.getByTestId('practice-toggle')).toHaveAttribute('aria-expanded', 'true');
    await expect(practice).toContainText("Practice game only. Real games don't have these.");
    expect(await practice.evaluate(el => getComputedStyle(el).fontFamily)).toMatch(/mono|Menlo|Consolas/i);
    // The backtick key hides and shows it, like a dev console.
    await page.locator('body').press('`');
    await expect(practice.getByTestId('practice-afk')).toHaveCount(0);
    await page.locator('body').press('`');
    await expect(practice.getByTestId('practice-afk').first()).toBeVisible();
    const first = practice.getByTestId('practice-afk').first();
    const name = (await first.getAttribute('data-player-name'))!;
    await first.click();
    await expect(first).toBeChecked();
    // To everyone it's a player who went quiet: offline, not ready.
    const row = page.locator(`[data-testid="player-row"][data-player-name="${name}"]`);
    await expect(row).toContainText('Offline');
    await expect(row).toContainText('Not ready');
    await page.screenshot({ path: testInfo.outputPath('practice-afk-lobby.png'), fullPage: true });
    await first.click(); // back
    await expect(first).not.toBeChecked();
    await expect(row).not.toContainText('Offline');

    // Just host, so the bots play and the AFK one's turn comes round.
    await page.getByRole('switch', { name: /Play too/ }).click();
    await page.getByTestId('ready-up').click();
    await expect(page.getByTestId('table-view')).toBeVisible({ timeout: 45_000 });
    // Below the table, still open (it remembers), and not over the game.
    const tablePractice = page.getByTestId('practice-controls');
    await expect(tablePractice.getByTestId('practice-toggle')).toHaveAttribute('aria-expanded', 'true');
    const tableBox = await page.getByTestId('table-view').boundingBox();
    expect((await tablePractice.boundingBox())!.y).toBeGreaterThan(tableBox!.y + tableBox!.height - 1);
    // Send whoever is up next AFK.
    const nextName = (await page.locator('[data-testid="turn-order-player"][data-state="next"]').innerText()).replace(/\d|NEXT/g, '').trim();
    await tablePractice.locator(`[data-testid="practice-afk"][data-player-name="${nextName}"]`).click();
    await expect(tablePractice.locator(`[data-testid="practice-afk"][data-player-name="${nextName}"]`)).toBeChecked();
    // Their turn stalls, and the game offers the host its usual ways to keep things moving.
    const stuck = page.getByTestId('stuck-turn');
    await expect(stuck).toBeVisible({ timeout: 60_000 });
    await expect(stuck).toContainText(nextName);
    await page.screenshot({ path: testInfo.outputPath('practice-afk-table.png') });
    await stuck.getByRole('button', { name: new RegExp(`Mark ${nextName} away`) }).click();
    await expect(page.getByText(new RegExp(`${nextName} is away`)).first()).toBeVisible();

    // Ending the practice is a dev tool too, not in Host tools.
    await page.getByRole('button', { name: 'Host tools' }).click();
    await expect(page.getByTestId('host-tools-panel')).toBeVisible();
    await expect(page.getByRole('button', { name: /Stop Demo/i })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await tablePractice.getByTestId('practice-end').click();
    await answerOnPage(page);
    await expect(page.getByText('The Exchange is Complete!')).toBeVisible({ timeout: 15_000 });
});

test('a host who is just hosting, and someone watching, are never told "on your turn" about a gift', async ({ page, browser }) => {
    test.setTimeout(120_000);
    await page.goto('/');
    await page.getByTestId('demo-as-host').click();
    await page.getByRole('switch', { name: /Play too/ }).click();
    await page.getByTestId('ready-up').click();
    await expect(page.getByTestId('table-view')).toBeVisible({ timeout: 45_000 });
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    try {
        const watcher = await ctx.newPage();
        await watcher.goto(page.url());
        await watcher.getByTestId('watch-game').click();
        await expect(watcher.getByTestId('watching-banner')).toBeVisible();
        for (const p of [page, watcher]) {
            const canvas = p.getByTestId('table-canvas');
            await expect(canvas).toHaveAttribute('data-settled', 'true', { timeout: 15_000 });
            const gift = p.getByTestId('table-wrapped-gift').first();
            // Hover: no "on your turn", since they never get one.
            const box = (await canvas.boundingBox())!;
            const [gx, gy] = (await gift.getAttribute('data-screen'))!.split(',').map(Number);
            await p.mouse.move(box.x + gx, box.y + gy, { steps: 4 });
            const card = p.getByTestId('hover-card');
            await expect(card).toBeVisible();
            await expect(card).toContainText('Only the player whose turn it is can shake it.');
            await expect(card).not.toContainText('your turn');
            await p.mouse.move(2, 2);
            // Tap: same, and the open button doesn't say "Not your turn".
            await gift.dispatchEvent('click');
            await expect(p.getByTestId('table-feel')).toHaveText(/^(Only the player whose turn it is can pick it up and shake it\.|You felt: )/);
            await expect(p.getByTestId('table-unwrap')).toHaveText('Players only');
        }
    } finally {
        await ctx.close();
    }
});

test('Play a round: you go somewhere in line (never first), and the demo dev tools can put you next', async ({ page }, testInfo) => {
    test.setTimeout(90_000);
    await page.goto('/');
    await page.getByTestId('demo-play').click();
    await expect(page.getByTestId('table-view')).toBeVisible({ timeout: 30_000 });
    // Never first: a bot plays before you.
    const first = page.locator('[data-testid="turn-order-player"]').first();
    await expect(first).not.toContainText('You');
    const tools = page.getByTestId('practice-controls');
    await expect(tools).toBeVisible({ timeout: 15_000 });
    if ((await tools.getByTestId('practice-toggle').getAttribute('aria-expanded')) !== 'true') await tools.getByTestId('practice-toggle').click();
    const meNext = tools.getByTestId('practice-me-next');
    await expect(meNext).toBeVisible();
    const next = page.locator('[data-testid="turn-order-player"][data-state="next"]');
    if (await meNext.isEnabled()) await meNext.click();
    // You're next (or already playing, if the bots got through their turns meanwhile).
    await expect.poll(async () => {
        const now = await page.locator('[data-testid="turn-order-player"][data-state="now"]').innerText().catch(() => '');
        const up = await next.innerText().catch(() => '');
        return /You/.test(now) || /You/.test(up);
    }, { timeout: 10_000 }).toBe(true);
    await expect(meNext).toBeDisabled();
    await page.screenshot({ path: testInfo.outputPath('practice-me-next.png') });
});
