import { test, expect, type Page, type Browser } from '@playwright/test';
import { readyUp, startGame } from './lobby';

// The gift you brought is marked on the pile ("You brought this"), for you alone, until it's opened.

const PLAYER_NAME_INPUT = 'input[placeholder="e.g. Jolly Nick"]';
const GIFT_INPUT = 'input[placeholder="e.g. A mystery cactus"]';
const LOBBY_TITLE = 'h2:has-text("Game Lobby")';

const myTurn = (p: Page) => p.getByText('Your Turn!').isVisible().catch(() => false);

async function twoPlayers(browser: Browser, colorScheme: 'light' | 'dark') {
    const contexts = await Promise.all([0, 1].map(() => browser.newContext({ colorScheme, viewport: { width: 1100, height: 900 } })));
    const [a, b] = await Promise.all(contexts.map(c => c.newPage()));
    await a.goto('/');
    await a.fill(PLAYER_NAME_INPUT, 'Robin');
    await a.click('button:has-text("Create New Game")');
    await expect(a.locator(LOBBY_TITLE)).toBeVisible();
    await b.goto(a.url());
    await b.fill(PLAYER_NAME_INPUT, 'Sam');
    await b.click('button:has-text("Join"):not([data-testid="demo-as-guest"])');
    await expect(b.locator(LOBBY_TITLE)).toBeVisible();
    for (const [p, gift] of [[a, 'fuzzy socks'], [b, 'a candle']] as const) {
        await p.fill(GIFT_INPUT, gift);
        await p.click('button:has-text("Add to Pile")');
        await readyUp(p);
    }
    await startGame(a);
    for (const p of [a, b]) await expect(p.getByTestId('table-wrapped-gift')).toHaveCount(2);
    return { a, b, close: () => Promise.all(contexts.map(c => c.close())) };
}

/** The marker sits just above its gift's bow, on screen. */
async function expectOverItsGift(p: Page) {
    const mine = p.getByTestId('table-mine');
    await expect(mine).toBeVisible();
    await expect(mine).toContainText('You brought this');
    await expect(p.getByTestId('table-canvas')).toHaveAttribute('data-settled', 'true', { timeout: 15000 });
    const id = await mine.getAttribute('data-gift-id');
    const gift = p.locator(`[data-testid="table-wrapped-gift"][data-gift-id="${id}"]`);
    await expect.poll(async () => {
        const [mx, my] = ((await mine.getAttribute('data-screen')) ?? '0,0').split(',').map(Number);
        const [bx, by] = ((await gift.getAttribute('data-bow')) ?? '-99,-99').split(',').map(Number);
        return Math.abs(mx - bx) <= 2 && Math.abs(my - (by - 4)) <= 2;
    }).toBe(true);
    return id!;
}

test('only the giver sees "You brought this" over their wrapped gift, and it goes once opened', async ({ browser }) => {
    const { a, b, close } = await twoPlayers(browser, 'light');
    try {
        // Each sees one marker, over a different gift: their own (the server doesn't say whose the other is).
        const [mineA, mineB] = [await expectOverItsGift(a), await expectOverItsGift(b)];
        expect(mineA).not.toBe(mineB);
        for (const p of [a, b]) await expect(p.getByTestId('table-mine')).toHaveCount(1);

        // Shaken, the gift hops: the marker goes with it, and lands with it.
        await expect.poll(async () => (await myTurn(a)) || (await myTurn(b)), { timeout: 15000 }).toBe(true); // a turn can arrive slowly on a busy CI runner
        const [up, other] = (await myTurn(a)) ? [a, b] : [b, a];
        const upMine = up === a ? mineA : mineB;
        const otherMine = up === a ? mineB : mineA;
        await up.locator(`[data-testid="table-wrapped-gift"][data-gift-id="${upMine}"]`).dispatchEvent('click');
        const before = await up.getByTestId('table-mine').getAttribute('data-screen');
        await up.getByTestId('table-shake').click();
        await expect.poll(() => up.getByTestId('table-mine').getAttribute('data-screen'), { timeout: 3000 }).not.toBe(before);
        await expectOverItsGift(up);

        // Opening the other player's gift: their marker goes; yours stays.
        await up.locator(`[data-testid="table-wrapped-gift"][data-gift-id="${otherMine}"]`).dispatchEvent('click');
        await expect(up.locator(`[data-testid="table-wrapped-gift"][data-gift-id="${otherMine}"]`)).toHaveAttribute('aria-pressed', 'true');
        // (Its panel, not the shaken gift's on its way out.)
        await expect(up.getByTestId('table-feel')).toHaveText(/shake it/);
        await up.getByTestId('table-unwrap').click();
        await expect(other.getByTestId('table-opened-gift')).toHaveCount(1);
        await expect(other.getByTestId('table-mine')).toHaveCount(0);
        await expect(up.getByTestId('table-mine')).toHaveCount(1);
    } finally {
        await close();
    }
});

test('dark mode: the marker stays a gold tag with dark text', async ({ browser }) => {
    const { a, close } = await twoPlayers(browser, 'dark');
    try {
        await expectOverItsGift(a);
        const pill = a.getByTestId('table-mine').locator('span').first();
        // Computed colours may be oklch(): paint each on a canvas to read back sRGB.
        const [bg, fg] = await pill.evaluate(el => [getComputedStyle(el).backgroundColor, getComputedStyle(el).color].map(c => {
            const ctx = document.createElement('canvas').getContext('2d')!;
            ctx.fillStyle = c;
            ctx.fillRect(0, 0, 1, 1);
            return [...ctx.getImageData(0, 0, 1, 1).data.slice(0, 3)];
        }));
        const lum = (rgb: number[]) => {
            const [r, g, b] = rgb.map(c => {
                const s = c / 255;
                return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
            });
            return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        // WCAG contrast of the label on the pill.
        expect((lum(bg) + 0.05) / (lum(fg) + 0.05)).toBeGreaterThan(4.5);
        await a.getByTestId('table-view').screenshot({ path: 'test-results/dark/table-mine.png' });
    } finally {
        await close();
    }
});

test('hovering or tapping the gift you brought tells you what it is and how it feels; others get only the wrapping', async ({ browser }) => {
    const { a, b, close } = await twoPlayers(browser, 'dark');
    try {
        const hoverGift = async (p: Page, id: string) => {
            const canvas = p.getByTestId('table-canvas');
            await expect(canvas).toHaveAttribute('data-settled', 'true', { timeout: 15000 });
            const box = (await canvas.boundingBox())!;
            const [gx, gy] = (await p.locator(`[data-testid="table-wrapped-gift"][data-gift-id="${id}"]`).getAttribute('data-screen'))!.split(',').map(Number);
            await p.mouse.move(box.x + gx, box.y + gy, { steps: 4 });
            const card = p.getByTestId('hover-card');
            await expect(card).toBeVisible();
            return card;
        };
        for (const [p, mineName, theirName] of [[a, 'fuzzy socks', 'a candle'], [b, 'a candle', 'fuzzy socks']] as const) {
            const mine = (await p.getByTestId('table-mine').getAttribute('data-gift-id'))!;
            const theirs = (await p.getByTestId('table-wrapped-gift').evaluateAll((els, m) => els.map(e => e.getAttribute('data-gift-id')).find(id => id !== m), mine))!;

            // Hover: your own shows its name, its wrapping, and what a shake feels like.
            const card = await hoverGift(p, mine);
            await expect(card).toContainText(new RegExp(mineName, 'i'));
            await expect(card).toContainText('You brought this. Wrapped as:');
            await expect(card).toContainText('Shaken, it feels:');
            await expect(card).toContainText('Only you can see this.');
            // Someone else's: just the wrapping, never the name.
            const other = await hoverGift(p, theirs);
            await expect(other).not.toContainText(new RegExp(theirName, 'i'));
            await expect(other).not.toContainText('You brought this');
            await p.mouse.move(2, 2);

            // Tap: the panel says the same, and you can still shake it or (on your turn) open it.
            await p.locator(`[data-testid="table-wrapped-gift"][data-gift-id="${mine}"]`).dispatchEvent('click');
            const own = p.getByTestId('table-own-gift');
            await expect(own).toContainText(new RegExp(mineName, 'i'));
            await expect(own).toContainText('You brought this ·');
            await expect(p.getByTestId('table-feel')).toHaveText(/^Shaken, it feels: \S/);
            await expect(p.getByTestId('table-shake')).toBeVisible();
            await p.getByTestId('table-view').screenshot({ path: `test-results/dark/own-gift-${mineName.replace(/\W+/g, '-')}.png` });
            await p.locator(`[data-testid="table-wrapped-gift"][data-gift-id="${theirs}"]`).dispatchEvent('click');
            await expect(own).toHaveCount(0);
            await expect(p.getByTestId('table-actions')).not.toContainText(new RegExp(theirName, 'i'));
        }
    } finally {
        await close();
    }
});

test('"You brought this" fades while the mouse is over it, so the gifts behind it show', async ({ browser }) => {
    const { a, close } = await twoPlayers(browser, 'light');
    try {
        await expectOverItsGift(a);
        const mine = a.getByTestId('table-mine');
        const pill = mine.locator('span').first();
        const box = (await pill.boundingBox())!;
        await a.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await expect(mine).toHaveAttribute('data-faded', 'true');
        await expect.poll(() => mine.evaluate(el => Number(getComputedStyle(el).opacity))).toBeLessThan(0.3);
        // Away from it, it's back.
        const table = (await a.getByTestId('table-view').boundingBox())!;
        await a.mouse.move(table.x + 10, table.y + 10);
        await expect(mine).toHaveAttribute('data-faded', 'false');
        await expect.poll(() => mine.evaluate(el => Number(getComputedStyle(el).opacity))).toBe(1);
    } finally {
        await close();
    }
});
