import { test, expect, type Page } from '@playwright/test';
import { readyUp, startGame } from './lobby';
import { tryStealFromTable, unwrapFromTable } from './tableActions';

/**
 * Every panel, picker and dialog has a way back: Escape closes the top one only, focus lands somewhere
 * sensible (into a dialog when it opens, back on the button that opened it when it closes), and an
 * edit can be undone. On a phone, where these are used most.
 */
const PHONE = { width: 375, height: 812 };
const NAME_INPUT = 'input[placeholder="e.g. Jolly Nick"]';
const GIFT_INPUT = '#gift-description';
const LOBBY_TITLE = 'h2:has-text("Game Lobby")';

async function createGame(page: Page, name: string) {
    await page.goto('/');
    // Create and Join are greyed out until there's a name, and the page says why.
    await page.fill(NAME_INPUT, '');
    await expect(page.getByTestId('name-needed')).toBeVisible();
    await expect(page.locator(NAME_INPUT)).toHaveAttribute('aria-describedby', 'name-needed');
    await page.fill(NAME_INPUT, name);
    await expect(page.getByTestId('name-needed')).toHaveCount(0);
    await page.click('button:has-text("Create New Game")');
    await expect(page.locator(LOBBY_TITLE)).toBeVisible();
}

const big = async (page: Page, testId: string) => {
    const box = await page.getByTestId(testId).boundingBox();
    // A translated 36px button can measure 35.999996px in Chromium.
    expect(box!.width).toBeGreaterThanOrEqual(36 - 0.001);
    expect(box!.height).toBeGreaterThanOrEqual(36 - 0.001);
};

test('lobby: the pickers, dialogs and the gift form all have a way back', async ({ browser }) => {
    test.setTimeout(60_000);
    const context = await browser.newContext({ viewport: PHONE });
    // A browser that won't let the page copy: the personal link says so.
    await context.addInitScript(() => {
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => Promise.reject(new Error('blocked')) } });
    });
    const page = await context.newPage();
    try {
        await createGame(page, 'Hosty');
        // Small links get a phone-sized tap area (their padding, without moving anything).
        for (const id of ['my-seat-link', 'copy-invite-link', 'add-seat-open']) {
            expect((await page.getByTestId(id).boundingBox())!.height).toBeGreaterThanOrEqual(32);
        }
        // The host's own gift field is on the first screen, above Host tools and Backup (no scrolling past them).
        expect(await page.evaluate(() => window.scrollY)).toBe(0);
        const giftField = (await page.locator(GIFT_INPUT).boundingBox())!;
        // (Firefox's text sits a pixel or two taller: within a few pixels of the bottom is on the screen.)
        expect(giftField.y + giftField.height).toBeLessThanOrEqual(PHONE.height + 4);
        expect(giftField.y).toBeLessThan((await page.getByTestId('lobby-host-tools').boundingBox())!.y);
        await page.fill(GIFT_INPUT, 'fuzzy socks');

        // The icon picker: Escape closes it, back on the icon.
        await page.getByTestId('icon-change').click();
        await expect(page.getByTestId('icon-search')).toBeFocused();
        await big(page, 'icon-close');
        await page.keyboard.press('Escape');
        await expect(page.getByTestId('icon-panel')).toHaveCount(0);
        await expect(page.getByTestId('icon-change')).toBeFocused();

        // The wrapping: Escape, or Done, folds it away, back on Change.
        await page.getByTestId('wrap-change').click();
        await page.getByTestId('wrap-size').focus();
        await page.keyboard.press('Escape');
        await expect(page.getByTestId('wrap-size')).toHaveCount(0);
        await expect(page.getByTestId('wrap-change')).toBeFocused();
        await page.getByTestId('wrap-change').click();
        await page.getByTestId('wrap-done').click();
        await expect(page.getByTestId('wrap-change')).toBeFocused();

        // An edit to a saved gift can be taken back.
        await page.click('button:has-text("Add to Pile")');
        await expect(page.getByTestId('retract-gift')).toBeVisible();
        expect((await page.getByTestId('retract-gift').boundingBox())!.height).toBeGreaterThanOrEqual(32);
        await expect(page.getByTestId('discard-gift-changes')).toHaveCount(0);
        await page.fill(GIFT_INPUT, 'fuzzy wool socks');
        await page.getByTestId('discard-gift-changes').click();
        await expect(page.locator(GIFT_INPUT)).toHaveValue('fuzzy socks');
        await expect(page.getByTestId('discard-gift-changes')).toHaveCount(0);
        await expect(page.getByRole('button', { name: 'Save Changes' })).toBeDisabled();
        // An icon the giver picked stays theirs after a reload (it used to turn back into our guess,
        // leaving an untouched gift with changes to save).
        await page.getByTestId('icon-change').click();
        await page.getByTestId('icon-search').fill('candle');
        await page.getByTestId('icon-panel').getByTestId('icon-option').first().click();
        const picked = await page.getByTestId('icon-current').textContent();
        await page.getByRole('button', { name: 'Save Changes' }).click();
        await expect(page.getByRole('button', { name: 'Save Changes' })).toBeDisabled();
        await page.reload();
        await expect(page.getByTestId('icon-current')).toHaveText(picked!);
        await expect(page.getByRole('button', { name: 'Save Changes' })).toBeDisabled();
        await expect(page.getByTestId('discard-gift-changes')).toHaveCount(0);

        // Escape in a picker inside Add someone yourself closes the picker, not the form.
        await page.getByTestId('add-seat-open').click();
        await page.getByTestId('add-seat-name').fill('Nana');
        await page.getByTestId('add-seat-gift').fill('a candle');
        const form = page.getByTestId('add-seat');
        await form.getByTestId('icon-change').click();
        await page.keyboard.press('Escape');
        await expect(form.getByTestId('icon-panel')).toHaveCount(0);
        await expect(page.getByTestId('add-seat-name')).toHaveValue('Nana');
        await expect(form.getByTestId('icon-change')).toBeFocused();
        await form.getByTestId('wrap-change').click();
        await form.getByTestId('wrap-size').focus();
        await page.keyboard.press('Escape');
        await expect(form.getByTestId('wrap-size')).toHaveCount(0);
        await expect(form).toBeVisible();
        // Then Escape again closes the form.
        await page.keyboard.press('Escape');
        await expect(form).toHaveCount(0);

        // A new name is asked on the page (not a browser pop-up): Escape keeps the old one, and focus
        // goes back to the ⋯ it came from.
        let popups = 0;
        page.on('dialog', d => { popups++; void d.dismiss(); });
        const myMenu = page.locator('[data-player-name="Hosty"]').getByTestId('player-menu');
        await myMenu.click();
        await page.getByRole('menuitem', { name: 'Change my name' }).click();
        await expect(page.getByTestId('confirm-input')).toBeFocused();
        await expect(page.getByTestId('confirm-input')).toHaveValue('Hosty');
        await page.keyboard.press('Escape');
        await expect(page.getByTestId('confirm-dialog')).toHaveCount(0);
        await expect(myMenu).toBeFocused();
        await myMenu.click();
        await page.getByRole('menuitem', { name: 'Change my name' }).click();
        await page.getByTestId('confirm-input').fill('Hostess');
        await page.keyboard.press('Enter');
        await expect(page.locator('[data-player-name="Hostess"]')).toHaveCount(1);
        expect(popups).toBe(0);

        // How it works: focus goes in, stays in (Tab doesn't wander to the page behind), and comes back out.
        await page.getByTestId('how-it-works').click();
        await expect(page.getByTestId('how-it-works-close')).toBeFocused();
        await big(page, 'how-it-works-close');
        for (let i = 0; i < 4; i++) {
            await page.keyboard.press('Tab');
            expect(await page.evaluate(() => !!document.activeElement?.closest('[data-testid="how-it-works-dialog"]') || document.activeElement === document.body)).toBe(true);
        }
        await page.keyboard.press('Escape');
        await expect(page.getByTestId('how-it-works-dialog')).toHaveCount(0);
        await expect(page.getByTestId('how-it-works')).toBeFocused();

        // The personal link: Copy has focus, a blocked copy says so, Escape goes back.
        await page.getByTestId('my-seat-link').click();
        await expect(page.getByTestId('seat-link-copy')).toBeFocused();
        await page.getByTestId('seat-link-copy').click();
        await expect(page.getByTestId('seat-link-copy-failed')).toBeVisible();
        // Someone joining while it's open doesn't pull focus back to Copy.
        await page.getByTestId('seat-link-value').focus();
        const guestContext = await browser.newContext();
        const guest = await guestContext.newPage();
        await guest.goto(page.url());
        await guest.fill(NAME_INPUT, 'Guesty');
        await guest.click('button:has-text("Join"):not([data-testid="demo-as-guest"])');
        await expect(page.locator('[data-player-name="Guesty"]')).toHaveCount(1);
        await expect(page.getByTestId('seat-link-value')).toBeFocused();
        await guestContext.close();
        await page.keyboard.press('Escape');
        await expect(page.getByTestId('seat-link-dialog')).toHaveCount(0);
        await expect(page.getByTestId('my-seat-link')).toBeFocused();
    } finally {
        await context.close();
    }
});

test('table: Escape closes one thing at a time (host tools, a chosen gift, the drawer and its menus)', async ({ browser }) => {
    test.setTimeout(90_000);
    const hostContext = await browser.newContext({ viewport: PHONE });
    const guestContext = await browser.newContext();
    const host = await hostContext.newPage();
    const guest = await guestContext.newPage();
    try {
        await createGame(host, 'Hosty');
        await guest.goto(host.url());
        await guest.fill(NAME_INPUT, 'Guesty');
        await guest.click('button:has-text("Join"):not([data-testid="demo-as-guest"])');
        await expect(guest.locator(LOBBY_TITLE)).toBeVisible();
        for (const [page, gift] of [[host, 'Snow globe'], [guest, 'Mug']] as const) {
            await page.fill(GIFT_INPUT, gift);
            await page.click('button:has-text("Add to Pile")');
            await readyUp(page);
        }
        await startGame(host);
        await expect(host.getByTestId('table-view')).toBeVisible();
        // Whoever's turn it is, it reads on one line on a phone ("Your Turn!" used to wrap).
        const label = await host.getByTestId('turn-label').boundingBox();
        expect(label!.height).toBeLessThan(30);

        // Host tools: Escape in Add a late arrival cancels just that; the next one closes the panel.
        await host.getByTestId('host-tools-toggle').click();
        const panel = host.getByTestId('host-tools-panel');
        // On a phone the panel fits on screen (it used to hang off the left edge).
        const box = await panel.boundingBox();
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width).toBeLessThanOrEqual(PHONE.width);
        await panel.getByTestId('add-seat-open').click();
        await expect(panel.getByTestId('add-seat-name')).toBeFocused();
        await host.keyboard.press('Escape');
        await expect(panel.getByTestId('add-seat')).toHaveCount(0);
        await expect(panel).toBeVisible();
        await host.keyboard.press('Escape');
        await expect(panel).toHaveCount(0);
        await expect(host.getByTestId('host-tools-toggle')).toBeFocused();

        // A gift chosen with the keyboard: Escape puts it back.
        const gift = host.getByTestId('table-wrapped-gift').first();
        await gift.focus();
        await host.keyboard.press('Enter');
        await expect(host.getByTestId('table-actions')).toBeVisible();
        await host.keyboard.press('Escape');
        await expect(host.getByTestId('table-actions')).toHaveCount(0);
        await expect(gift).toHaveAttribute('aria-pressed', 'false');
        // Chosen with a tap (focus on nothing in particular): Escape too.
        await gift.dispatchEvent('click');
        await host.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
        await expect(host.getByTestId('table-actions')).toBeVisible();
        await host.keyboard.press('Escape');
        await expect(host.getByTestId('table-actions')).toHaveCount(0);

        // The phone drawer: focus goes in; Escape closes a player's menu first, then the drawer.
        await host.getByTestId('drawer-open').click();
        await expect(host.getByTestId('drawer-close')).toBeFocused();
        await host.getByTestId('sidebar-tab-players').click();
        await host.getByTestId('activity-drawer').getByTestId('player-menu').first().click();
        await expect(host.getByRole('menu')).toBeVisible();
        await host.keyboard.press('Escape');
        await expect(host.getByRole('menu')).toHaveCount(0);
        await expect(host.getByTestId('activity-drawer')).toBeVisible();
        // A personal link opened from the drawer sits on top of it: Escape closes just the link, and
        // focus is back on that player's ⋯.
        const guestMenu = host.getByTestId('activity-drawer').getByRole('button', { name: 'Options for Guesty' });
        await guestMenu.click();
        await host.getByRole('menuitem', { name: 'Personal link' }).click();
        await expect(host.getByTestId('seat-link-dialog')).toBeVisible();
        await host.keyboard.press('Escape');
        await expect(host.getByTestId('seat-link-dialog')).toHaveCount(0);
        await expect(host.getByTestId('activity-drawer')).toBeVisible();
        await expect(guestMenu).toBeFocused();
        await host.keyboard.press('Escape');
        await expect(host.getByTestId('activity-drawer')).toHaveCount(0);
        await expect(host.getByTestId('drawer-open')).toBeFocused();
    } finally {
        await hostContext.close();
        await guestContext.close();
    }
});

type Box = { x: number; y: number; width: number; height: number };
const overlaps = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

// On a phone the feed sits under the table; on a big screen it's on the table, at the bottom right.
for (const [where, VIEW] of [['a phone', PHONE], ['a big screen', { width: 1100, height: 800 }]] as const)
test(`table on ${where}: the latest moves keep clear of the name tags and the empty-pile note`, async ({ browser }) => {
    test.setTimeout(90_000);
    const contexts = [await browser.newContext({ viewport: VIEW }), await browser.newContext({ viewport: VIEW })];
    const [host, guest] = await Promise.all(contexts.map(c => c.newPage()));
    try {
        await createGame(host, 'Hosty');
        await guest.goto(host.url());
        await guest.fill(NAME_INPUT, 'Guesty');
        await guest.click('button:has-text("Join"):not([data-testid="demo-as-guest"])');
        await expect(guest.locator(LOBBY_TITLE)).toBeVisible();
        // Long gift names, so the feed's lines are as wide as they get.
        for (const [page, gift] of [[host, 'An enormous inflatable flamingo pool float'], [guest, 'A very fancy cast iron fondue set for six']] as const) {
            await page.fill(GIFT_INPUT, gift);
            await page.click('button:has-text("Add to Pile")');
            await readyUp(page);
        }
        await startGame(host);
        // Two players: the other seat is at the far side of the table, top middle, where the feed used to be.
        const turnOf = async () => {
            await expect.poll(async () => {
                for (const p of [host, guest]) if ((await p.getByTestId('turn-label').textContent()) === 'Your Turn!') return true;
                return false;
            }).toBe(true);
            return (await host.getByTestId('turn-label').textContent()) === 'Your Turn!' ? [host, guest] : [guest, host];
        };
        // Four moves for the feed: started, opened, stole, opened (the robbed player opens the last gift).
        const [first, second] = await turnOf();
        await unwrapFromTable(first);
        await expect.poll(() => tryStealFromTable(second), { timeout: 20_000 }).toBe(true);
        await unwrapFromTable(first, 30_000);

        for (const page of [host, guest]) {
            await expect(page.getByTestId('game-feed-item')).toHaveCount(4);
            await expect(page.getByTestId('unwrap-reveal')).toHaveCount(0, { timeout: 15_000 });
            await expect(page.getByTestId('steal-reveal')).toHaveCount(0, { timeout: 15_000 });
            const chip = page.getByRole('status').filter({ hasText: 'The pile is empty.' });
            await expect(chip).toBeVisible();
            // And the buttons along the bottom (Point, React, and the view's turn, zoom and Reset view).
            const buttons = [page.getByTestId('point-button'), page.getByTestId('reactions-button'), page.getByTestId('view-buttons')];
            for (const b of buttons) await expect(b).toBeVisible();
            const others = [...await page.locator('[data-testid="table-seat"]:not(.hidden)').all(), chip, ...buttons];
            expect(others.length).toBe(6);
            const items = await page.getByTestId('game-feed-item').all();
            for (const item of items) {
                const box = (await item.boundingBox())!;
                // On screen, and nothing hangs off the left (long lines are cut short, not spilled).
                expect(box.x).toBeGreaterThanOrEqual(0);
                expect(box.x + box.width).toBeLessThanOrEqual(VIEW.width);
                for (const other of others) {
                    const b = (await other.boundingBox())!;
                    expect(overlaps(box, b), `${await item.textContent()} vs ${await other.textContent()}`).toBe(false);
                }
            }
        }
    } finally {
        for (const c of contexts) await c.close();
    }
});

test('a short window: choosing a gift lifts its Steal button clear of the floating Activity button', async ({ browser }) => {
    test.setTimeout(90_000);
    const VIEW = { width: 800, height: 700 };
    const contexts = [await browser.newContext({ viewport: VIEW }), await browser.newContext({ viewport: VIEW })];
    const [host, guest] = await Promise.all(contexts.map(c => c.newPage()));
    try {
        await createGame(host, 'Hosty');
        await guest.goto(host.url());
        await guest.fill(NAME_INPUT, 'Guesty');
        await guest.click('button:has-text("Join"):not([data-testid="demo-as-guest"])');
        await expect(guest.locator(LOBBY_TITLE)).toBeVisible();
        for (const [page, gift] of [[host, 'A lava lamp'], [guest, 'A tiny cactus']] as const) {
            await page.fill(GIFT_INPUT, gift);
            await page.click('button:has-text("Add to Pile")');
            await readyUp(page);
        }
        await startGame(host);
        await expect.poll(async () => {
            for (const p of [host, guest]) if ((await p.getByTestId('turn-label').textContent()) === 'Your Turn!') return true;
            return false;
        }).toBe(true);
        const [first, second] = (await host.getByTestId('turn-label').textContent()) === 'Your Turn!' ? [host, guest] : [guest, host];
        await unwrapFromTable(first);
        await expect(second.getByTestId('turn-label')).toHaveText('Your Turn!', { timeout: 20_000 });
        await expect(second.getByTestId('unwrap-reveal')).toHaveCount(0, { timeout: 15_000 });
        await second.evaluate(() => window.scrollTo(0, 0));
        await second.getByTestId('table-opened-gift').first().dispatchEvent('click');
        const steal = second.getByTestId('table-steal');
        await expect(steal).toBeVisible();
        const fab = second.getByTestId('drawer-open');
        await expect.poll(async () => {
            const [a, b] = [(await steal.boundingBox())!, (await fab.boundingBox())!];
            return overlaps(a, b);
        }, { timeout: 5000 }).toBe(false);
    } finally {
        for (const c of contexts) await c.close();
    }
});
