import { test, expect } from '@playwright/test';
import { readyUp, startGame, answerOnPage } from './lobby';
import { unwrapFromTable } from './tableActions';

// Onboarding: rules are reachable from every screen; hosts can pre-add people and set gift details.

const PLAYER_NAME_INPUT = 'input[placeholder="e.g. Jolly Nick"]';
const GIFT_INPUT = 'input[placeholder="e.g. A mystery cactus"]';
const LOBBY_TITLE = 'h2:has-text("Game Lobby")';
const BOARD_TITLE = 'h2:has-text("White Elephant")';

async function expectRules(page: import('@playwright/test').Page) {
    await page.getByTestId('how-it-works').first().click();
    const dialog = page.getByTestId('how-it-works-dialog');
    await expect(dialog).toContainText('Locked gifts');
    await expect(dialog).toContainText('Last word');
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
}

test('the start page links to How to Play, About and the code on GitHub', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByTestId('link-github')).toHaveAttribute('href', 'https://github.com/yrenia-nelson/white-elephant-jam');
    await page.getByTestId('link-how-to-play').click();
    await expect(page).toHaveURL(/\/how-to-play$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('How to Play');
    await expect(page.getByTestId('how-to-play-rules')).toContainText('Locked gifts');
    await expect(page.getByTestId('how-to-play-rules')).toContainText('Last word');
    await page.getByRole('link', { name: 'Back to start' }).click();
    await page.getByTestId('link-about').click();
    await expect(page).toHaveURL(/\/about$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('About');
    await expect(page.getByRole('link', { name: /github\.com\/yrenia-nelson\/white-elephant-jam/ })).toBeVisible();
    await page.getByRole('link', { name: 'Back to start' }).click();
    await expect(page.locator(PLAYER_NAME_INPUT)).toBeVisible();
});

test('the rules can be opened during the game', async ({ page }) => {
    await page.goto('/');
    await page.fill(PLAYER_NAME_INPUT, 'Alex');
    await page.getByTestId('demo-play').click();
    await expect(page.locator(BOARD_TITLE)).toBeVisible({ timeout: 15000 });
    await expectRules(page);
});

test('the rules can be opened from the lobby', async ({ page }) => {
    await page.goto('/');
    await page.fill(PLAYER_NAME_INPUT, 'Alex');
    await page.click('button:has-text("Create New Game")');
    await expect(page.locator(LOBBY_TITLE)).toBeVisible();
    await expectRules(page);
});

test('host adds someone by name and their link drops them straight into the lobby', async ({ browser }) => {
    const hostCtx = await browser.newContext();
    const host = await hostCtx.newPage();
    const contexts = [hostCtx];
    try {
        await host.goto('/');
        await host.fill(PLAYER_NAME_INPUT, 'Robin');
        await host.click('button:has-text("Create New Game")');
        await expect(host.locator(LOBBY_TITLE)).toBeVisible();

        // Opened by mistake: Cancel closes it and forgets what was typed, as does Escape.
        await host.getByTestId('add-seat-open').click();
        await host.getByTestId('add-seat-name').fill('Oops');
        await host.getByTestId('add-seat-cancel').click();
        await expect(host.getByTestId('add-seat')).toHaveCount(0);
        await expect(host.getByTestId('add-seat-open')).toBeFocused();
        await host.getByTestId('add-seat-open').click();
        await expect(host.getByTestId('add-seat-name')).toHaveValue('');
        await host.keyboard.press('Escape');
        await expect(host.getByTestId('add-seat')).toHaveCount(0);
        await expect(host.locator('[data-player-name="Oops"]')).toHaveCount(0);

        await host.getByTestId('add-seat-open').click();
        await host.getByTestId('add-seat-name').fill('Nana');
        // Enter in the gift field adds them too.
        await host.getByTestId('add-seat-gift').press('Enter');
        await expect(host.getByTestId('seat-link-dialog')).toContainText("Nana's personal link");
        const link = await host.getByTestId('seat-link-value').inputValue();
        await host.getByRole('button', { name: 'Done' }).click();
        await expect(host.locator('[data-player-name="Nana"]')).toContainText('Invited');
        // Back in the form, ready to type the next person's name.
        await expect(host.getByTestId('add-seat-name')).toBeFocused();
        await host.getByTestId('add-seat-cancel').click();

        // Someone typing "Nana" can't take the seat.
        const otherCtx = await browser.newContext();
        contexts.push(otherCtx);
        const other = await otherCtx.newPage();
        await other.goto(host.url());
        await other.fill(PLAYER_NAME_INPUT, 'Nana');
        await other.click('button:has-text("Join"):not([data-testid="demo-as-guest"])');
        await expect(other.getByText(/saved that name/)).toBeVisible();

        const nanaCtx = await browser.newContext();
        contexts.push(nanaCtx);
        const nana = await nanaCtx.newPage();
        await nana.goto(link);
        await expect(nana.locator(LOBBY_TITLE)).toBeVisible();
        await expect(nana.getByText('Nana (You)')).toBeVisible();
        await expect(host.locator('[data-player-name="Nana"]')).toContainText('Online');
    } finally {
        await Promise.all(contexts.map(c => c.close()));
    }
});

test('gift details set by the host show up for guests, in the rules, and on the results screen', async ({ browser }) => {
    const hostCtx = await browser.newContext();
    const guestCtx = await browser.newContext();
    const host = await hostCtx.newPage();
    const guest = await guestCtx.newPage();
    try {
        await host.goto('/');
        await host.fill(PLAYER_NAME_INPUT, 'Robin');
        await host.click('button:has-text("Create New Game")');
        await expect(host.locator(LOBBY_TITLE)).toBeVisible();
        await guest.goto(host.url());
        await guest.fill(PLAYER_NAME_INPUT, 'Guest');
        await guest.click('button:has-text("Join"):not([data-testid="demo-as-guest"])');
        await expect(guest.locator(LOBBY_TITLE)).toBeVisible();

        await host.getByTestId('details-budget').fill('$25');
        await host.getByTestId('details-notes').fill('Bring it wrapped to the party on the 18th.');
        await host.getByTestId('details-notes').blur();
        await expect(host.getByTestId('details-status')).toHaveText('Saved');
        await expect(guest.getByTestId('gift-details')).toContainText('Bring it wrapped');
        await expect(guest.getByTestId('budget-hint')).toContainText('$25');
        await guest.getByTestId('how-it-works').first().click();
        await expect(guest.getByTestId('how-it-works-dialog')).toContainText('Budget: $25');
        await guest.keyboard.press('Escape');

        for (const [page, gift] of [[host, 'Candle'], [guest, 'Socks']] as const) {
            await page.fill(GIFT_INPUT, gift);
            await page.click('button:has-text("Add to Pile")');
            await readyUp(page);
        }
        await startGame(host);
        await expect(guest.locator(BOARD_TITLE)).toBeVisible();
        await host.getByRole('button', { name: 'Host tools' }).click();
        await host.getByRole('button', { name: 'End Game' }).click();
        await answerOnPage(host);
        await expect(guest.getByTestId('end-notes')).toContainText('Bring it wrapped');
    } finally {
        await hostCtx.close();
        await guestCtx.close();
    }
});

test('two hosts edit gift details live: no save button, and each sees who is typing where', async ({ browser }) => {
    const hostCtx = await browser.newContext();
    const coCtx = await browser.newContext();
    const host = await hostCtx.newPage();
    const co = await coCtx.newPage();
    try {
        await host.goto('/');
        await host.fill(PLAYER_NAME_INPUT, 'Robin');
        await host.click('button:has-text("Create New Game")');
        await expect(host.locator(LOBBY_TITLE)).toBeVisible();
        await co.goto(host.url());
        await co.fill(PLAYER_NAME_INPUT, 'Cohost');
        await co.click('button:has-text("Join"):not([data-testid="demo-as-guest"])');
        await expect(co.locator(LOBBY_TITLE)).toBeVisible();
        await host.getByRole('button', { name: 'Options for Cohost' }).click();
        await host.getByTestId('toggle-coadmin').click();
        await expect(co.getByTestId('details-budget')).toBeVisible();

        // The host types; the co-host watches it appear, with an indicator.
        await host.getByTestId('details-budget').pressSequentially('$30', { delay: 50 });
        await expect(co.getByTestId('details-budget')).toHaveValue('$30');
        await expect(co.getByTestId('details-budget-editor')).toHaveText('Robin is editing…');

        // Meanwhile the co-host writes the notes: neither wipes the other.
        await co.getByTestId('details-notes').pressSequentially('Ship it', { delay: 30 });
        await expect(host.getByTestId('details-notes')).toHaveValue('Ship it');
        await expect(host.getByTestId('details-notes-editor')).toHaveText('Cohost is editing…');
        await expect(host.getByTestId('details-budget')).toHaveValue('$30');

        await co.getByTestId('details-notes').blur();
        await expect(host.getByTestId('details-notes-editor')).toHaveCount(0);
    } finally {
        await hostCtx.close();
        await coCtx.close();
    }
});

test('the giver picks their gift\'s icon (our guess is pre-selected), and the reveal shows it', async ({ browser }) => {
    const hostCtx = await browser.newContext();
    const guestCtx = await browser.newContext();
    const host = await hostCtx.newPage();
    const guest = await guestCtx.newPage();
    try {
        await host.goto('/');
        await host.fill(PLAYER_NAME_INPUT, 'Robin');
        await host.click('button:has-text("Create New Game")');
        await expect(host.locator(LOBBY_TITLE)).toBeVisible();
        await guest.goto(host.url());
        await guest.fill(PLAYER_NAME_INPUT, 'Sam');
        await guest.click('button:has-text("Join"):not([data-testid="demo-as-guest"])');
        await expect(guest.locator(LOBBY_TITLE)).toBeVisible();

        // Our guess shows up as you type...
        await guest.fill(GIFT_INPUT, 'Fuzzy socks');
        await expect(guest.getByTestId('icon-current')).toHaveText('🧦');
        await guest.click('button:has-text("Add to Pile")');
        await readyUp(guest);
        // ...and a vague description can get the right icon from the giver, from any emoji there is.
        await host.fill(GIFT_INPUT, 'a thing');
        await expect(host.getByTestId('icon-current')).toHaveText('🎁');
        await host.getByTestId('icon-change').click();
        await host.getByTestId('icon-search').fill('sloth');
        await host.getByRole('radio', { name: /sloth/i }).click();
        await expect(host.getByTestId('icon-current')).toHaveText('🦥');
        await host.click('button:has-text("Add to Pile")');
        await readyUp(host);

        await startGame(host);
        await expect(guest.locator(BOARD_TITLE)).toBeVisible();
        const first = (await host.getByText('Your Turn!').isVisible()) ? host : guest;
        const other = first === host ? guest : host;
        await unwrapFromTable(first);
        const desc = await other.getByTestId('unwrap-reveal-description').last();
        await expect(desc).not.toHaveText(/^\s*$/, { timeout: 10_000 }); // after the ribbon, paper and lid
        const expected = (await desc.textContent())?.includes('a thing') ? '🦥' : '🧦';
        await expect(other.getByTestId('unwrap-reveal-emoji').last()).toHaveText(expected);
    } finally {
        await hostCtx.close();
        await guestCtx.close();
    }
});

test('when nothing else matches, the AI\'s best guess becomes the default icon, and the giver can change it', async ({ page }) => {
    await page.goto('/');
    await page.fill(PLAYER_NAME_INPUT, 'Robin');
    await page.click('button:has-text("Create New Game")');
    await expect(page.locator(LOBBY_TITLE)).toBeVisible();
    await page.fill(GIFT_INPUT, 'ukulele'); // no rule and no emoji named for it
    await expect(page.getByTestId('icon-current')).toHaveText('🎸', { timeout: 8000 });
    await expect(page.getByTestId('icon-change')).toHaveAttribute('aria-label', /AI guess/);
    // The giver's own pick sticks, even the plain gift box.
    await page.getByTestId('icon-change').click();
    await page.getByTestId('icon-panel').getByRole('radio', { name: /mystery/i }).first().click();
    await expect(page.getByTestId('icon-current')).toHaveText('🎁');
    await page.click('button:has-text("Add to Pile")');
    await readyUp(page);
    await expect(page.getByTestId('icon-current')).toHaveText('🎁');
});


test('the giver wraps their gift; others see its size and shape on the pile; whoever is up can shake it', async ({ browser }) => {
    const hostCtx = await browser.newContext();
    const guestCtx = await browser.newContext();
    try {
        const host = await hostCtx.newPage();
        await host.goto('/');
        await host.fill(PLAYER_NAME_INPUT, 'Robin');
        await host.click('button:has-text("Create New Game")');
        await expect(host.locator(LOBBY_TITLE)).toBeVisible();
        const guest = await guestCtx.newPage();
        await guest.goto(host.url());
        await guest.fill(PLAYER_NAME_INPUT, 'Sam');
        await guest.click('button:has-text("Join"):not([data-testid="demo-as-guest"])');
        await expect(guest.locator(LOBBY_TITLE)).toBeVisible();

        // Our guess follows the description: socks come in a small, soft lump.
        await host.fill(GIFT_INPUT, 'fuzzy socks');
        await expect(host.getByTestId('wrap-summary')).toHaveText('light pocket-sized · lumpy · hardly a sound');
        await host.getByTestId('wrap-change').click();
        await expect(host.getByTestId('wrap-size')).toHaveValue('pocket');
        // Our guess is its own choice in the list ("Auto: lumpy"), so it can be picked again after a change.
        await expect(host.getByTestId('wrap-shape')).toHaveValue('auto');
        await expect(host.getByTestId('wrap-shape').locator('option[value="auto"]')).toHaveText('Auto: lumpy');
        await expect(host.getByTestId('wrap-sound')).toHaveValue('rustle');
        // ...but it's the giver's call: a tiny gift in a huge flat box, with a few coins for a decoy rattle.
        await host.getByTestId('wrap-size').selectOption('huge');
        await host.getByTestId('wrap-shape').selectOption('flat');
        await host.getByTestId('wrap-sound').selectOption('rattle');
        await host.click('button:has-text("Add to Pile")');
        await readyUp(host);
        await guest.fill(GIFT_INPUT, 'a candle');
        await guest.click('button:has-text("Add to Pile")');
        await readyUp(guest);
        await startGame(host);
        await expect(guest.locator('h2:has-text("White Elephant")')).toBeVisible();

        // The huge flat box is on the pile for everyone to see; whoever's turn it is can shake it.
        const hostIsUp = await host.getByText('Your Turn!', { exact: true }).isVisible();
        const [up, waiting] = hostIsUp ? [host, guest] : [guest, host];
        for (const page of [up, waiting]) {
            const box = page.getByRole('button', { name: 'Wrapped gift: huge, flat' });
            await expect(box).toHaveCount(1);
            await expect(box).toHaveAttribute('data-shape', 'flat');
            await box.dispatchEvent('click'); // a flat gift is drawn low in its box
        }
        // Waiting: you can look, not shake. The giver (Robin) already knows how their own gift feels.
        await expect(waiting.getByTestId('table-shake')).toBeDisabled();
        const waitingFeel = waiting === host ? /^Shaken, it feels: / : 'On your turn, you can pick it up and shake it.';
        await expect(waiting.getByTestId('table-feel')).toHaveText(waitingFeel);
        await up.getByTestId('table-shake').click();
        await expect(up.getByTestId('table-feel')).toHaveText(/(feather|Barely|Hardly).*(rattle|Clack)/);
        await expect(waiting.getByTestId('table-feel')).toHaveText(waitingFeel); // only the shaker feels it
        const felt = up === host ? null : await up.getByTestId('table-feel').textContent();
        // What the giver was shown is exactly what a shake gives.
        if (felt) await expect(host.getByTestId('table-feel')).toHaveText(`Shaken, it feels: ${felt}`);
    } finally {
        await hostCtx.close();
        await guestCtx.close();
    }
});
