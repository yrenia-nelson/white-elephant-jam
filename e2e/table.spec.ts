import { test, expect, type Page } from '@playwright/test';

// The table (3D): the pile in the middle, everyone around it, opened gifts in front of their holders.

const PLAYER_NAME_INPUT = 'input[placeholder="e.g. Jolly Nick"]';
const GIFT_INPUT = 'input[placeholder="e.g. A mystery cactus"]';
const LOBBY_TITLE = 'h2:has-text("Game Lobby")';
const BOARD_TITLE = 'h2:has-text("White Elephant")';

const myTurn = (p: Page) => p.getByText('Your Turn!').isVisible().catch(() => false);

test('play a round from the table: unwrap from the pile, then steal across the table', async ({ browser }) => {
    const contexts = await Promise.all([browser.newContext(), browser.newContext()]);
    try {
        const [a, b] = await Promise.all(contexts.map(c => c.newPage()));
        await a.goto('/');
        await a.fill(PLAYER_NAME_INPUT, 'Robin');
        await a.click('button:has-text("Create New Game")');
        await expect(a.locator(LOBBY_TITLE)).toBeVisible();
        await b.goto(a.url());
        await b.fill(PLAYER_NAME_INPUT, 'Sam');
        await b.click('button:has-text("Join")');
        await expect(b.locator(LOBBY_TITLE)).toBeVisible();
        for (const [p, gift] of [[a, 'fuzzy socks'], [b, 'a candle']] as const) {
            await p.fill(GIFT_INPUT, gift);
            await p.click('button:has-text("Add to Pile")');
        }
        await a.getByTestId('start-game').click();
        for (const p of [a, b]) {
            await expect(p.locator(BOARD_TITLE)).toBeVisible();
            await expect(p.getByTestId('table-view')).toBeVisible();
            await expect(p.getByTestId('table-seat')).toHaveCount(2);
            await expect(p.getByTestId('table-wrapped-gift')).toHaveCount(2);
        }
        await expect.poll(async () => (await myTurn(a)) || (await myTurn(b))).toBe(true);
        const [first, second] = (await myTurn(a)) ? [a, b] : [b, a];

        // Tap a gift in the 3D pile (by its bow: bows count as part of the gift), shake it, then unwrap it.
        const target = first.getByTestId('table-wrapped-gift').first();
        await expect(target).toHaveAttribute('data-bow', /\d+,\d+/);
        const [bx, by] = (await target.getAttribute('data-bow'))!.split(',').map(Number);
        await first.getByTestId('table-canvas').click({ position: { x: bx, y: by } });
        await expect(target).toHaveAttribute('aria-pressed', 'true');
        await first.getByTestId('table-shake').click();
        await expect(first.getByTestId('table-feel')).not.toHaveText(/Shake it/);
        await first.getByTestId('table-unwrap').click();
        await expect(second.getByTestId('table-opened-gift')).toHaveCount(1);
        await expect(second.getByTestId('table-wrapped-gift')).toHaveCount(1);

        // The other player steals it from across the table.
        await second.getByRole('button', { name: 'Skip' }).click().catch(() => undefined);
        await expect.poll(() => myTurn(second)).toBe(true);
        await second.getByTestId('table-opened-gift').click();
        await second.getByTestId('table-steal').click();
        await expect(first.getByTestId('table-opened-gift')).toHaveAttribute('aria-label', /^(Sam|Robin)'s gift/);
        await expect(second.getByTestId('table-opened-gift')).toHaveAttribute('aria-label', /^Your gift/);
    } finally {
        await Promise.all(contexts.map(c => c.close()));
    }
});
