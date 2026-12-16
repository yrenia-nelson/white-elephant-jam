import { test, expect, type Page, type Browser } from '@playwright/test';
import { readyUp, startGame } from './lobby';
import { haveItOpenedForYou } from './tableActions';

// The own-gift rule. Always: a swap never hands anyone the gift they brought. The host can also pick
// "Never": nobody opens, steals or swaps for their own gift (unless it's the only move left).

const PLAYER_NAME_INPUT = 'input[placeholder="e.g. Jolly Nick"]';
const GIFT_INPUT = 'input[placeholder="e.g. A mystery cactus"]';
const LOBBY_TITLE = 'h2:has-text("Game Lobby")';

const myTurn = (p: Page) => p.getByTestId('turn-label').textContent().then(t => t === 'Your Turn!' || t === 'Final Choice!').catch(() => false);

/** Robin hosts (on a phone), Sam joins; `beforeStart` runs in the lobby with both there. */
async function twoPlayers(browser: Browser, beforeStart: (host: Page, guest: Page) => Promise<void> = async () => {}) {
    const contexts = await Promise.all([
        browser.newContext({ viewport: { width: 390, height: 844 } }),
        browser.newContext({ viewport: { width: 1100, height: 900 } }),
    ]);
    const [host, guest] = await Promise.all(contexts.map(c => c.newPage()));
    await host.goto('/');
    await host.fill(PLAYER_NAME_INPUT, 'Robin');
    await host.click('button:has-text("Create New Game")');
    await expect(host.locator(LOBBY_TITLE)).toBeVisible();
    await guest.goto(host.url());
    await guest.fill(PLAYER_NAME_INPUT, 'Sam');
    await guest.click('button:has-text("Join"):not([data-testid="demo-as-guest"])');
    await expect(guest.locator(LOBBY_TITLE)).toBeVisible();
    await beforeStart(host, guest);
    for (const [p, gift] of [[host, 'fuzzy socks'], [guest, 'a candle']] as const) {
        await p.fill(GIFT_INPUT, gift);
        await p.click('button:has-text("Add to Pile")');
        await readyUp(p);
    }
    await startGame(host);
    for (const p of [host, guest]) await expect(p.getByTestId('table-wrapped-gift')).toHaveCount(2);
    return { host, guest, close: () => Promise.all(contexts.map(c => c.close())) };
}

/** Whoever's turn it is, then the other one. */
async function upFirst(a: Page, b: Page): Promise<[Page, Page]> {
    await expect.poll(async () => (await myTurn(a)) || (await myTurn(b)), { timeout: 15_000 }).toBe(true);
    return (await myTurn(a)) ? [a, b] : [b, a];
}
const wrappedGift = (p: Page, id: string) => p.locator(`[data-testid="table-wrapped-gift"][data-gift-id="${id}"]`);

test('a host picks "Never" for your own gift in the lobby; then nobody can open the gift they brought', async ({ browser }) => {
    test.setTimeout(90_000);
    const { host, guest, close } = await twoPlayers(browser, async (host, guest) => {
        const allowed = host.getByTestId('own-gift-allowed'), never = host.getByTestId('own-gift-never');
        await expect(allowed).toBeChecked(); // the lighter rule unless the host picks otherwise
        await expect(host.getByTestId('own-gift-note')).toContainText('a swap never hands it back to you');
        await expect(guest.getByTestId('own-gift-never')).toHaveCount(0); // players get no switch
        await host.getByTestId('game-rules-settings').scrollIntoViewIfNeeded();
        await host.locator('label').filter({ has: never }).click();
        await expect(never).toBeChecked();
        await expect(host.getByTestId('own-gift-note')).toContainText('Nobody opens, steals or swaps for the gift they brought');
        await expect(guest.getByTestId('details-own-gift')).toBeVisible();
        await expect(guest.getByTestId('lobby-rules')).toContainText('Not your own');
        // It fits a phone's width.
        const box = (await host.getByTestId('game-rules-settings').boundingBox())!;
        expect(box.x + box.width).toBeLessThanOrEqual(390);
        await host.getByTestId('lobby-host-tools').screenshot({ path: test.info().outputPath('lobby-own-gift-phone.png') });
    });
    try {
        const [up] = await upFirst(host, guest);
        const mine = (await up.getByTestId('table-mine').getAttribute('data-gift-id'))!;
        // Open a gift: only the other one lights up.
        await up.getByTestId('choose-open').click();
        await expect(up.locator('[data-testid="table-wrapped-gift"][data-lit]')).toHaveCount(1);
        await expect(wrappedGift(up, mine)).not.toHaveAttribute('data-lit', /.*/);
        await up.getByTestId('turn-invite-back').click();
        // Your own: no Unwrap.
        await wrappedGift(up, mine).dispatchEvent('click');
        await expect(up.getByTestId('table-unwrap')).toBeDisabled();
        await expect(up.getByTestId('table-unwrap')).toHaveText('You brought it');
        await expect(up.getByTestId('quick-shake')).toBeVisible();
        await expect(up.getByTestId('quick-unwrap')).toHaveCount(0);
        // The other one opens.
        const other = (await up.locator('[data-testid="table-wrapped-gift"]').evaluateAll((els, m) => els.map(e => e.getAttribute('data-gift-id')).find(id => id !== m), mine))!;
        await wrappedGift(up, other).dispatchEvent('click');
        await expect(up.getByTestId('table-unwrap')).toBeEnabled();
        await expect(up.getByTestId('quick-unwrap')).toBeVisible();
        await up.getByTestId('table-unwrap').click();
        haveItOpenedForYou(up);
        await expect(up.getByTestId('table-opened-gift')).toHaveCount(1);
    } finally {
        await close();
    }
});

for (const mode of ['visible', 'hidden', 'boomerang']) test(`no hand-back with two players (${mode})`, async ({ browser }) => {
    test.setTimeout(90_000);
    const { host, guest, close } = await twoPlayers(browser, async host => {
        if (mode === 'hidden') {
            // The box follows the server's setting, so it clears once the server agrees.
            await host.getByTestId('givers-on-open').click();
            await expect(host.getByTestId('givers-on-open')).not.toBeChecked();
        }
        if (mode === 'boomerang') await host.locator('label').filter({ has: host.getByTestId('game-mode-boomerang') }).click();
    });
    try {
        // Each opens the other's gift, so on the last word a swap would hand both back.
        const [first, second] = await upFirst(host, guest);
        const firstMine = (await first.getByTestId('table-mine').getAttribute('data-gift-id'))!;
        const theirs = (await first.locator('[data-testid="table-wrapped-gift"]').evaluateAll((els, m) => els.map(e => e.getAttribute('data-gift-id')).find(id => id !== m), firstMine))!;
        await wrappedGift(first, theirs).dispatchEvent('click');
        await first.getByTestId('table-unwrap').click();
        haveItOpenedForYou(first);
        await expect(second.getByTestId('turn-label')).toHaveText('Your Turn!', { timeout: 20_000 });
        await expect(second.getByTestId('unwrap-reveal')).toHaveCount(0, { timeout: 15_000 });
        await wrappedGift(second, firstMine).dispatchEvent('click');
        await second.getByTestId('table-unwrap').click();
        if (mode === 'boomerang') {
            // The way back's steals are trades, and a trade may hand someone the gift they brought: the
            // second player, up first on the way back, can steal (it hands the first their own back).
            haveItOpenedForYou(second);
            await expect(second.getByTestId('turn-label')).toHaveText('Your Move: Steal or Keep', { timeout: 30_000 });
            await expect(second.getByTestId('choose-steal')).toBeEnabled();
            await expect(second.getByTestId('choose-keep')).toBeEnabled();
            return;
        }
        haveItOpenedForYou(second);

        // The first player's last word: nothing to swap for, only Keep.
        await expect(first.getByTestId('turn-label')).toHaveText('Final Choice!', { timeout: 20_000 });
        await expect(first.getByTestId('unwrap-reveal')).toHaveCount(0, { timeout: 15_000 });
        await expect(first.getByTestId('choose-steal')).toBeDisabled();
        await expect(first.getByTestId('turn-choices-note')).toContainText('Nothing to swap for');
        await first.locator(`[data-testid="table-opened-gift"][data-gift-id="${firstMine}"]`).dispatchEvent('click');
        await expect(first.getByTestId('table-steal')).toBeDisabled();
        await expect(first.getByTestId('table-steal')).toHaveText(mode === 'hidden' ? 'Not available' : 'They brought yours');
    } finally {
        await close();
    }
});
