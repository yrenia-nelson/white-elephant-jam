import { test, expect, type Page } from '@playwright/test';
import { readyUp, startGame } from './lobby';
import { tryStealFromTable, unwrapFromTable } from './tableActions';

// The table (3D): the pile in the middle, everyone around it, opened gifts in front of their holders.

const PLAYER_NAME_INPUT = 'input[placeholder="e.g. Jolly Nick"]';
const GIFT_INPUT = 'input[placeholder="e.g. A mystery cactus"]';
const LOBBY_TITLE = 'h2:has-text("Game Lobby")';
const BOARD_TITLE = 'h2:has-text("White Elephant")';

// Every test here but one runs two pages, each drawing a live 3D table: on a busy machine each step
// takes a second or two, and a whole round outgrows the usual 30 s (as CI already allows).
test.describe.configure({ timeout: 60_000 });

const myTurn = (p: Page) => p.getByText('Your Turn!').isVisible().catch(() => false);

/** A wrapped gift someone else brought (your own shows what's in it and how it shakes, not a shake prompt). */
async function othersWrappedGift(page: Page) {
    const canvas = page.getByTestId('table-canvas');
    await canvas.scrollIntoViewIfNeeded();
    const box = (await canvas.boundingBox())!;
    const gifts = page.getByTestId('table-wrapped-gift');
    const card = page.getByTestId('hover-card');
    for (let i = 0; i < await gifts.count(); i++) {
        const gift = gifts.nth(i);
        await expect(gift).toHaveAttribute('data-screen', /\d+,\d+/);
        const [x, y] = (await gift.getAttribute('data-screen'))!.split(',').map(Number);
        await page.mouse.move(box.x + x, box.y + y, { steps: 4 });
        await expect(card).toBeVisible();
        const mine = /You brought this/.test(await card.textContent() ?? '');
        await page.mouse.move(box.x + 5, box.y + 5);
        await expect(card).toHaveCount(0);
        if (!mine) return gift;
    }
    throw new Error('every wrapped gift on the table is yours');
}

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
        await b.click('button:has-text("Join"):not([data-testid="demo-as-guest"])');
        await expect(b.locator(LOBBY_TITLE)).toBeVisible();
        for (const [p, gift] of [[a, 'fuzzy socks'], [b, 'a candle']] as const) {
            await p.fill(GIFT_INPUT, gift);
            await p.click('button:has-text("Add to Pile")');
            await readyUp(p);
        }
        await startGame(a);
        for (const p of [a, b]) {
            await expect(p.locator(BOARD_TITLE)).toBeVisible();
            await expect(p.getByTestId('table-view')).toBeVisible();
            await expect(p.getByTestId('table-seat')).toHaveCount(2);
            await expect(p.getByTestId('table-wrapped-gift')).toHaveCount(2);
        }
        await expect.poll(async () => (await myTurn(a)) || (await myTurn(b)), { timeout: 15000 }).toBe(true); // a turn can arrive slowly on a busy CI runner
        const [first, second] = (await myTurn(a)) ? [a, b] : [b, a];
        // Nobody hops or cheers just because the page opened.
        for (const p of [a, b]) await expect(p.getByTestId('table-canvas')).not.toHaveAttribute('data-reactions', /./);

        // Tap a gift in the 3D pile (by its bow: bows count as part of the gift), shake it, then unwrap it.
        const target = first.getByTestId('table-wrapped-gift').first();
        await expect(target).toHaveAttribute('data-bow', /\d+,\d+/);
        const [bx, by] = (await target.getAttribute('data-bow'))!.split(',').map(Number);
        await first.getByTestId('table-canvas').click({ position: { x: bx, y: by } });
        await expect(target).toHaveAttribute('aria-pressed', 'true');
        // Its actions pop up right beside it, inside the table (not under it, below the fold on an iPad).
        const ring = first.getByTestId('quick-actions');
        await expect(first.getByTestId('quick-shake')).toBeVisible();
        const table = (await first.getByTestId('table-canvas').boundingBox())!;
        for (const key of ['quick-shake', 'quick-unwrap']) {
            const b = (await first.getByTestId(key).boundingBox())!;
            expect(b.y).toBeGreaterThanOrEqual(table.y);
            expect(b.y + b.height).toBeLessThanOrEqual(table.y + table.height);
        }
        // Shaking from there closes it, so what you felt shows uncovered.
        await first.getByTestId('quick-shake').click();
        await expect(first.getByTestId('shake-feel')).toBeVisible();
        await expect(ring).toHaveCount(0);
        await expect(target).toHaveAttribute('aria-pressed', 'false');
        // Let the panel close and the first result go away, so we know the panel shake got its
        // own reply (the server ignores rapid repeats). table-layers covers overlapping results.
        await expect(first.getByTestId('table-actions')).toHaveCount(0);
        await expect(first.getByTestId('shake-feel')).toHaveCount(0);
        await target.dispatchEvent('click');
        await first.getByTestId('table-shake').click();
        await expect(first.getByTestId('table-feel')).not.toHaveText(/Shake it/);
        // Compare all three live rectangles in one frame, while the banner is still on screen.
        await first.waitForFunction(() => {
            const rect = (id: string) => {
                const el = document.querySelector(`[data-testid="${id}"]`);
                return el?.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && el.getBoundingClientRect();
            };
            const feel = rect('shake-feel');
            return feel && ['quick-shake', 'quick-unwrap'].every(id => {
                const b = rect(id);
                return b && (b.top > feel.bottom || b.bottom < feel.top || b.left > feel.right || b.right < feel.left);
            });
        }, null, { timeout: 15_000 });
        await first.getByTestId('table-unwrap').click();
        await expect(second.getByTestId('table-opened-gift')).toHaveCount(1);
        await expect(second.getByTestId('table-wrapped-gift')).toHaveCount(1);

        // The other player skips the big reveal.
        await second.getByRole('button', { name: 'Skip' }).click({ timeout: 3000 }).catch(() => undefined);
        // The one opening it has it opened for them, rather than ripping the paper off (3D only).
        await first.getByTestId('unwrap-rip-auto').click({ timeout: 6000 }).catch(() => undefined);
        // Everyone sees it acted out once the reveal is gone (not under it): the one who opened it
        // cheers and the other looks over and claps.
        for (const p of [first, second]) await expect(p.getByTestId('table-canvas')).toHaveAttribute('data-reactions', /:cheer\b.*:clap\b/, { timeout: 10_000 });

        // Then steals it from across the table.
        await expect.poll(() => myTurn(second), { timeout: 15000 }).toBe(true); // a turn can arrive slowly on a busy CI runner
        await second.getByTestId('table-opened-gift').click();
        await second.getByTestId('quick-steal').click();
        await expect(first.getByTestId('table-opened-gift')).toHaveAttribute('aria-label', /^(Sam|Robin)'s gift/);
        await expect(second.getByTestId('table-opened-gift')).toHaveAttribute('aria-label', /^Your gift/);
        // The thief runs over and grabs it, and the one robbed topples.
        for (const p of [first, second]) await expect(p.getByTestId('table-canvas')).toHaveAttribute('data-reactions', /:steal\b.*:(robbed|faint|fist|chase|knees|cling)\b/);
    } finally {
        await Promise.all(contexts.map(c => c.close()));
    }
});

test('on your turn, Open and Steal are offered under the table, and pressing one lights up what you can pick', async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1100, height: 900 });
    await page.goto('/');
    await page.getByTestId('demo-play').click();
    await expect(page.getByTestId('table-view')).toBeVisible({ timeout: 30_000 });
    // A bot always plays first, so something is open (and stealable) by your turn; Me next skips the rest.
    const tools = page.getByTestId('practice-controls');
    await expect(tools).toBeVisible({ timeout: 15_000 });
    if ((await tools.getByTestId('practice-toggle').getAttribute('aria-expanded')) !== 'true') await tools.getByTestId('practice-toggle').click();
    const meNext = tools.getByTestId('practice-me-next');
    if (await meNext.isEnabled()) await meNext.click();
    const choices = page.getByTestId('turn-choices');
    await expect(choices).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId('unwrap-reveal')).toHaveCount(0, { timeout: 15_000 });
    const open = page.getByTestId('choose-open');
    const steal = page.getByTestId('choose-steal');
    await expect(open).toBeEnabled();
    await expect(steal).toBeEnabled();

    // Open: every wrapped gift in view glows, and you're told to tap one.
    await open.click();
    const invite = page.getByTestId('turn-invite');
    await expect(invite).toHaveAttribute('data-picking', 'open');
    await expect(invite).toContainText('Tap a glowing gift in the pile');
    const glows = page.getByTestId('gift-glow');
    await expect.poll(() => glows.count()).toBeGreaterThan(0);
    expect(await glows.count()).toBe(await page.locator('[data-testid="table-wrapped-gift"][data-screen]').count());
    // Tapping one chooses it: its own actions come up, the lights go off.
    await page.locator('[data-testid="table-wrapped-gift"][data-lit]').first().focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('table-actions')).toBeVisible();
    await expect(page.getByTestId('table-unwrap')).toBeEnabled();
    await expect(glows).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(invite).toBeVisible();

    // Steal: only opened gifts you may steal glow, not the pile.
    await page.getByTestId('turn-invite-back').click();
    await steal.click();
    await expect(invite).toHaveAttribute('data-picking', 'steal');
    await expect(invite).toContainText('Tap a glowing gift to steal it');
    await expect(glows).toHaveCount(0);
    await expect.poll(() => page.locator('[data-testid="table-opened-gift"][data-lit]').count()).toBeGreaterThan(0);
    await page.getByTestId('turn-invite-back').click();
    await expect(choices).toBeVisible();
});

test('the table opens with a swing round to the usual view, and a touch ends it there at once', async ({ page }) => {
    await page.setViewportSize({ width: 1100, height: 900 });
    await page.goto('/');
    await page.getByTestId('demo-play').click();
    const canvas = page.getByTestId('table-canvas');
    await expect(canvas).toBeVisible();
    const gift = page.getByTestId('table-wrapped-gift').first();
    const id = await gift.getAttribute('data-gift-id');
    const screenOf = () => page.locator(`[data-testid="table-wrapped-gift"][data-gift-id="${id}"]`).getAttribute('data-screen');
    // Under automation there's no swing, unless asked for: where it sits in the usual view.
    await expect.poll(screenOf).toMatch(/\d+,\d+/);
    const usual = (await screenOf())!;
    // Where it is against the usual view, in pixels (the pile itself can shift a pixel or two on a reload).
    const off = async () => {
        const [x, y] = (await screenOf())!.split(',').map(Number);
        const [ux, uy] = usual.split(',').map(Number);
        return Math.hypot(x - ux, y - uy);
    };
    const swing = async () => {
        await page.evaluate(() => localStorage.setItem('white_elephant_test_sweep', '1'));
        await page.reload();
        await expect(canvas).toBeVisible();
        await expect.poll(screenOf).toMatch(/\d+,\d+/);
    };

    // It swings round, then settles exactly where it would have been, with nothing to reset.
    await swing();
    const seen = new Set<string>();
    await expect.poll(async () => { seen.add((await screenOf())!); return seen.size; }, { intervals: [100] }).toBeGreaterThan(2);
    await expect.poll(off, { timeout: 5_000 }).toBeLessThan(6);
    await expect(page.getByTestId('reset-view')).toHaveCount(0);

    // A press while it swings ends it there and then (not left partway round).
    await swing();
    await expect.poll(off, { intervals: [50] }).toBeGreaterThan(40);
    const box = (await canvas.boundingBox())!;
    await page.mouse.click(box.x + 8, box.y + box.height - 60);
    await expect.poll(off, { timeout: 1_500 }).toBeLessThan(6);
    await page.evaluate(() => localStorage.removeItem('white_elephant_test_sweep'));
});

test('the view buttons turn and zoom the table, and a cue says it is 3D until you do', async ({ page }) => {
    await page.setViewportSize({ width: 1100, height: 900 });
    await page.goto('/');
    await page.getByTestId('demo-play').click();
    const canvas = page.getByTestId('table-canvas');
    await expect(canvas).toBeVisible();
    await canvas.scrollIntoViewIfNeeded();
    const cue = page.getByTestId('view-cue');
    await expect(cue).toBeVisible();
    await expect(cue).toContainText("It's 3D");
    await expect(page.getByTestId('reset-view')).toHaveCount(0);
    const gift = page.getByTestId('table-wrapped-gift').first();
    await expect(gift).toHaveAttribute('data-screen', /\d+,\d+/);
    const before = await gift.getAttribute('data-screen');

    await page.getByTestId('view-turn-left').click();
    await expect.poll(() => gift.getAttribute('data-screen')).not.toBe(before);
    await expect(page.getByTestId('reset-view')).toBeVisible();
    await expect(cue).toHaveCount(0);
    // Zooming in moves it too; Reset view puts it all back.
    const turned = await gift.getAttribute('data-screen');
    await page.getByTestId('view-zoom-in').click();
    await expect.poll(() => gift.getAttribute('data-screen')).not.toBe(turned);
    await page.getByTestId('reset-view').click();
    await expect(page.getByTestId('reset-view')).toHaveCount(0);
    // Back where it was (to a pixel or so: the pile can settle a touch meanwhile).
    await expect.poll(async () => {
        const [x, y] = (await gift.getAttribute('data-screen'))!.split(',').map(Number);
        const [bx, by] = before!.split(',').map(Number);
        return Math.hypot(x - bx, y - by);
    }).toBeLessThan(4);

    // Once learned, the cue doesn't come back on the next table.
    await page.reload();
    await expect(canvas).toBeVisible();
    await expect(page.getByTestId('view-turn-left')).toBeVisible();
    await expect(cue).toHaveCount(0);
});

test('the demo needs no name, and dragging the table looks around without selecting anything', async ({ page }) => {
    await page.setViewportSize({ width: 1100, height: 900 });
    await page.goto('/');
    await page.getByTestId('demo-play').click(); // no name needed
    const canvas = page.getByTestId('table-canvas');
    await expect(canvas).toBeVisible();
    await canvas.scrollIntoViewIfNeeded();
    const gift = page.getByTestId('table-wrapped-gift').first();
    await expect(gift).toHaveAttribute('data-screen', /\d+,\d+/);
    const before = await gift.getAttribute('data-screen');
    const box = (await canvas.boundingBox())!;

    // Orbit: drag across the bottom of the table.
    await page.mouse.move(box.x + box.width * 0.12, box.y + box.height * 0.9);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.8, { steps: 10 });
    await page.mouse.up();
    await expect(page.getByTestId('reset-view')).toBeVisible();
    // Along the bottom with the view buttons, out of the way of the moves feed.
    const reset = (await page.getByTestId('reset-view').boundingBox())!;
    const canvasBox = (await canvas.boundingBox())!;
    expect(reset.y + reset.height).toBeGreaterThan(canvasBox.y + canvasBox.height * 0.8);
    const feed = await page.getByTestId('game-feed').boundingBox();
    if (feed) expect(reset.x + reset.width <= feed.x || feed.x + feed.width <= reset.x || reset.y + reset.height <= feed.y || feed.y + feed.height <= reset.y).toBe(true);
    await expect.poll(() => gift.getAttribute('data-screen')).not.toBe(before);
    await expect(page.locator('[data-testid="table-wrapped-gift"][aria-pressed="true"]')).toHaveCount(0);
    await page.getByTestId('reset-view').click();
    await expect(page.getByTestId('reset-view')).toHaveCount(0);

});


test('on your turn, grab a wrapped gift and wiggle it to shake it; off your turn, dragging only looks around', async ({ browser }) => {
    const contexts = await Promise.all([0, 1].map(() => browser.newContext({ viewport: { width: 1100, height: 900 } })));
    try {
        const [a, b] = await Promise.all(contexts.map(c => c.newPage()));
        await a.goto('/');
        await a.fill(PLAYER_NAME_INPUT, 'Robin');
        await a.click('button:has-text("Create New Game")');
        await expect(a.locator(LOBBY_TITLE)).toBeVisible();
        await b.goto(a.url());
        await b.fill(PLAYER_NAME_INPUT, 'Sam');
        await b.click('button:has-text("Join"):not([data-testid="demo-as-guest"])');
        await expect(b.locator(LOBBY_TITLE)).toBeVisible();
        for (const [p, g] of [[a, 'a cast iron skillet'], [b, 'fuzzy socks']] as const) {
            await p.fill(GIFT_INPUT, g);
            await p.click('button:has-text("Add to Pile")');
            await readyUp(p);
        }
        await startGame(a);
        // Only the player whose turn it is can pick gifts up and shake them.
        await expect.poll(async () => (await myTurn(a)) || (await myTurn(b)), { timeout: 15000 }).toBe(true); // a turn can arrive slowly on a busy CI runner
        const [up, waiting] = (await myTurn(a)) ? [a, b] : [b, a];
        const canvas = up.getByTestId('table-canvas');
        await expect(canvas).toHaveAttribute('data-settled', 'true', { timeout: 15000 }); // the pile has landed

        // Waiting: dragging a gift looks around the table instead of picking it up.
        const theirCanvas = waiting.getByTestId('table-canvas');
        await expect(theirCanvas).toHaveAttribute('data-settled', 'true', { timeout: 15000 });
        await theirCanvas.scrollIntoViewIfNeeded();
        const theirGift = waiting.getByTestId('table-wrapped-gift').first();
        await expect(theirGift).toHaveAttribute('data-screen', /\d+,\d+/);
        const theirBox = (await theirCanvas.boundingBox())!;
        const [tx, ty] = (await theirGift.getAttribute('data-screen'))!.split(',').map(Number);
        await waiting.mouse.move(theirBox.x + tx, theirBox.y + ty);
        await waiting.mouse.down();
        await waiting.mouse.move(theirBox.x + tx + 90, theirBox.y + ty - 30, { steps: 10 });
        await expect(theirCanvas).not.toHaveAttribute('data-hold-tilt');
        for (let i = 0; i < 10; i++) await waiting.mouse.move(theirBox.x + tx + 90 + (i % 2 ? -18 : 18), theirBox.y + ty - 30);
        await waiting.mouse.up();
        await expect(waiting.getByTestId('reset-view')).toBeVisible(); // the camera moved
        await expect(waiting.locator('[data-testid="table-wrapped-gift"][aria-pressed="true"]')).toHaveCount(0);
        await expect(waiting.getByTestId('table-feel')).toHaveCount(0); // no shake

        const target = await othersWrappedGift(up);
        const box = (await canvas.boundingBox())!;
        const [gx, gy] = (await target.getAttribute('data-screen'))!.split(',').map(Number);
        await up.mouse.move(box.x + gx, box.y + gy);
        await up.mouse.down();
        // Carried in both hands, not hung from where you grabbed it: picked up near its edge and moved,
        // it stays about upright (it leans a little into the motion, then rights itself).
        await up.mouse.move(box.x + gx + 90, box.y + gy - 30, { steps: 10 });
        await expect.poll(async () => Number(await canvas.getAttribute('data-hold-tilt')), { timeout: 5000 }).toBeLessThan(12);
        await up.screenshot({ path: 'test-results/carry.png' });
        // Watch from before the wiggle: how it feels shows as soon as the shake registers (for a few
        // seconds), and on a busy machine the rest of the wiggle can take that long.
        const felt = up.waitForFunction(() => {
            const text = document.querySelector('[data-testid="table-feel"]')?.textContent ?? '';
            return !!text && !/wiggle|Shake/.test(text);
        }, null, { polling: 50, timeout: 15000 });
        // Whole swings (one pointer event each), so a busy machine still fits them in the shake window.
        for (let i = 0; i < 10; i++) await up.mouse.move(box.x + gx + 90 + (i % 2 ? -18 : 18), box.y + gy - 30);
        await up.mouse.up();
        // Selected, and shaken: you feel its weight. The camera didn't move (the drag was the gift's).
        await expect(target).toHaveAttribute('aria-pressed', 'true');
        await felt;
        await expect(up.getByTestId('reset-view')).toHaveCount(0);
    } finally {
        await Promise.all(contexts.map(c => c.close()));
    }
});

test('everyone sees where others point, and a gift someone picks up swings on their screen too', async ({ browser }) => {
    const contexts = await Promise.all([browser.newContext({ viewport: { width: 1100, height: 900 } }), browser.newContext({ viewport: { width: 1100, height: 900 } })]);
    try {
        const [a, b] = await Promise.all(contexts.map(c => c.newPage()));
        await a.goto('/');
        await a.fill(PLAYER_NAME_INPUT, 'Robin');
        await a.click('button:has-text("Create New Game")');
        await expect(a.locator(LOBBY_TITLE)).toBeVisible();
        await b.goto(a.url());
        await b.fill(PLAYER_NAME_INPUT, 'Sam');
        await b.click('button:has-text("Join"):not([data-testid="demo-as-guest"])');
        await expect(b.locator(LOBBY_TITLE)).toBeVisible();
        for (const [p, g] of [[a, 'a cast iron skillet'], [b, 'fuzzy socks']] as const) {
            await p.fill(GIFT_INPUT, g);
            await p.click('button:has-text("Add to Pile")');
            await readyUp(p);
        }
        await startGame(a);
        // The player whose turn it is handles the gifts; the other one watches.
        await expect.poll(async () => (await myTurn(a)) || (await myTurn(b)), { timeout: 15000 }).toBe(true); // a turn can arrive slowly on a busy CI runner
        const [up, other] = (await myTurn(a)) ? [a, b] : [b, a];
        for (const p of [a, b]) {
            await expect(p.getByTestId('table-canvas')).toHaveAttribute('data-settled', 'true', { timeout: 15000 });
            await p.getByTestId('table-canvas').scrollIntoViewIfNeeded();
        }
        const canvas = up.getByTestId('table-canvas');
        const box = (await canvas.boundingBox())!;

        // Whoever is up hovers over the table: the other player sees their cursor.
        await up.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.55);
        await up.mouse.move(box.x + box.width * 0.55, box.y + box.height * 0.6, { steps: 5 });
        const cursor = other.locator(`[data-testid="remote-cursor"][data-player-name="${up === a ? 'Robin' : 'Sam'}"]`);
        await expect(cursor).toBeVisible();
        await expect(cursor).toHaveAttribute('data-holding', 'false');
        await expect(cursor).toHaveAttribute('data-faint', 'false');
        await expect(cursor).toContainText(up === a ? 'Robin' : 'Sam');

        // The one waiting clicks about too: a small faint dot, with no name tag.
        const otherBox = (await other.getByTestId('table-canvas').boundingBox())!;
        await other.mouse.move(otherBox.x + otherBox.width * 0.4, otherBox.y + otherBox.height * 0.5);
        await other.mouse.move(otherBox.x + otherBox.width * 0.45, otherBox.y + otherBox.height * 0.55, { steps: 5 });
        const waiting = up.locator(`[data-testid="remote-cursor"][data-player-name="${up === a ? 'Sam' : 'Robin'}"]`);
        await expect(waiting).toHaveAttribute('data-faint', 'true');
        await expect(waiting).toHaveText('');

        // They pick a gift up and carry it: the other player sees a hand, and the gift moves there too.
        const giftOnB = other.getByTestId('table-wrapped-gift').first();
        const id = await giftOnB.getAttribute('data-gift-id');
        const before = await giftOnB.getAttribute('data-screen');
        const target = up.locator(`[data-testid="table-wrapped-gift"][data-gift-id="${id}"]`);
        const [gx, gy] = (await target.getAttribute('data-screen'))!.split(',').map(Number);
        await up.mouse.move(box.x + gx, box.y + gy);
        await up.mouse.down();
        await up.mouse.move(box.x + gx + 120, box.y + gy - 40, { steps: 12 });
        await expect(cursor).toHaveAttribute('data-holding', 'true');
        await up.mouse.move(box.x + gx + 180, box.y + gy - 40, { steps: 8 });
        await up.mouse.up();
        await expect(other.getByTestId('table-canvas')).toHaveAttribute('data-settled', 'true', { timeout: 15000 });
        await expect.poll(() => giftOnB.getAttribute('data-screen')).not.toBe(before);
    } finally {
        await Promise.all(contexts.map(c => c.close()));
    }
});

/**
 * A drag the way a hand makes one: a step a frame. (Playwright's WebKit fires all of a move's steps
 * within a frame or two, and a carried gift follows the hand physically, so it would be let go long
 * before it got there.)
 */
async function glide(page: Page, [x0, y0]: [number, number], [x1, y1]: [number, number], steps: number) {
    for (let i = 1; i <= steps; i++) {
        await page.mouse.move(x0 + (x1 - x0) * i / steps, y0 + (y1 - y0) * i / steps);
        await page.evaluate(() => new Promise(r => requestAnimationFrame(() => r(null))));
    }
}

test('a gift can be carried anywhere on the table, not tossed off it, and lands upright', async ({ browser, browserName }) => {
    const contexts = await Promise.all([0, 1].map(() => browser.newContext({ viewport: { width: 1100, height: 900 } })));
    try {
        const [a, b] = await Promise.all(contexts.map(c => c.newPage()));
        await a.goto('/');
        await a.fill(PLAYER_NAME_INPUT, 'Robin');
        await a.click('button:has-text("Create New Game")');
        await expect(a.locator(LOBBY_TITLE)).toBeVisible();
        await b.goto(a.url());
        await b.fill(PLAYER_NAME_INPUT, 'Sam');
        await b.click('button:has-text("Join"):not([data-testid="demo-as-guest"])');
        await expect(b.locator(LOBBY_TITLE)).toBeVisible();
        for (const [p, g] of [[a, 'a cast iron skillet'], [b, 'fuzzy socks']] as const) {
            await p.fill(GIFT_INPUT, g);
            await p.click('button:has-text("Add to Pile")');
            await readyUp(p);
        }
        await startGame(a);
        // The player whose turn it is handles the gifts; the other one waits.
        await expect.poll(async () => (await myTurn(a)) || (await myTurn(b)), { timeout: 15000 }).toBe(true); // a turn can arrive slowly on a busy CI runner
        const up = (await myTurn(a)) ? a : b;
        const canvas = up.getByTestId('table-canvas');
        await expect(canvas).toHaveAttribute('data-settled', 'true', { timeout: 15000 });
        await canvas.scrollIntoViewIfNeeded();
        const box = (await canvas.boundingBox())!;
        // Out past every edge, then a hard flick outward as it's let go.
        for (const [ex, ey] of [[0, 0.5], [1, 0.5], [0.5, 1]]) {
            const target = up.getByTestId('table-wrapped-gift').first();
            const [gx, gy] = (await target.getAttribute('data-screen'))!.split(',').map(Number);
            await up.mouse.move(box.x + gx, box.y + gy);
            await up.mouse.down();
            await glide(up, [box.x + gx, box.y + gy], [box.x + box.width * ex, box.y + box.height * ey], 12);
            // (Playwright's Firefox drops a release off the page, which a real one doesn't: there, just inside it.)
            const vp = up.viewportSize()!;
            const keepIn = (v: number, max: number) => browserName === 'firefox' ? Math.min(Math.max(v, 1), max - 1) : v;
            await up.mouse.move(keepIn(box.x + box.width * (ex * 1.4 - 0.2), vp.width), keepIn(box.y + box.height * (ey * 1.4 - 0.2), vp.height), { steps: 2 });
            await up.mouse.up();
            await expect(canvas).toHaveAttribute('data-settled', 'true', { timeout: 15000 });
            await expect(canvas).toHaveAttribute('data-off-table', '0');
            // And it landed standing up (so did anything it knocked into).
            expect(Number(await canvas.getAttribute('data-max-tilt'))).toBeLessThan(3);
        }

    } finally {
        await Promise.all(contexts.map(c => c.close()));
    }
});

test('everyone sees the same table: whoever moves the gifts runs their physics', async ({ browser }) => {
    const contexts = await Promise.all([0, 1].map(() => browser.newContext({ viewport: { width: 1100, height: 900 } })));
    try {
        const [a, b] = await Promise.all(contexts.map(c => c.newPage()));
        await a.goto('/');
        await a.fill(PLAYER_NAME_INPUT, 'Robin');
        await a.click('button:has-text("Create New Game")');
        await expect(a.locator(LOBBY_TITLE)).toBeVisible();
        await b.goto(a.url());
        await b.fill(PLAYER_NAME_INPUT, 'Sam');
        await b.click('button:has-text("Join"):not([data-testid="demo-as-guest"])');
        await expect(b.locator(LOBBY_TITLE)).toBeVisible();
        for (const [p, g] of [[a, 'a cast iron skillet'], [b, 'fuzzy socks']] as const) {
            await p.fill(GIFT_INPUT, g);
            await p.click('button:has-text("Add to Pile")');
            await readyUp(p);
        }
        await startGame(a);
        // The player whose turn it is handles the gifts; the other one watches.
        await expect.poll(async () => (await myTurn(a)) || (await myTurn(b)), { timeout: 15000 }).toBe(true); // a turn can arrive slowly on a busy CI runner
        const [up, other] = (await myTurn(a)) ? [a, b] : [b, a];
        for (const p of [a, b]) {
            await expect(p.getByTestId('table-canvas')).toHaveAttribute('data-settled', 'true', { timeout: 15000 });
            await p.getByTestId('table-canvas').scrollIntoViewIfNeeded();
        }
        const pile = async (p: Page) => JSON.parse((await p.getByTestId('table-canvas').getAttribute('data-pile')) ?? '{}') as Record<string, [number, number]>;
        const same = async () => {
            const [pa, pb] = await Promise.all([pile(a), pile(b)]);
            const ids = Object.keys(pa);
            return ids.length === 2 && ids.every(id => pb[id] && Math.hypot(pa[id][0] - pb[id][0], pa[id][1] - pb[id][1]) < 0.05);
        };
        const before = await pile(up);

        // Whoever is up carries a gift through the other one, then across, and drops it.
        // (Turn order is shuffled, so the mover is not always the host. Read their pile.)
        const canvas = up.getByTestId('table-canvas');
        const box = (await canvas.boundingBox())!;
        const target = up.getByTestId('table-wrapped-gift').first();
        const id = (await target.getAttribute('data-gift-id'))!;
        const otherGift = up.getByTestId('table-wrapped-gift').nth(1);
        const [gx, gy] = (await target.getAttribute('data-screen'))!.split(',').map(Number);
        const [ox, oy] = (await otherGift.getAttribute('data-screen'))!.split(',').map(Number);
        await up.mouse.move(box.x + gx, box.y + gy);
        await up.mouse.down();
        await glide(up, [box.x + gx, box.y + gy], [box.x + ox, box.y + oy], 12);
        await glide(up, [box.x + ox, box.y + oy], [box.x + box.width * 0.75, box.y + box.height * 0.55], 12);
        await up.mouse.up();
        await expect(canvas).toHaveAttribute('data-settled', 'true', { timeout: 15000 });
        await expect.poll(async () => {
            const after = await pile(up);
            return after[id] ? Math.hypot(after[id][0] - before[id][0], after[id][1] - before[id][1]) : 0;
        }, { timeout: 15000 }).toBeGreaterThan(0.5); // it did move

        // The other player's table shows exactly where it all ended up.
        await expect.poll(same, { timeout: 15000 }).toBe(true);

        // And so does theirs after a reload (the resting places are remembered).
        await other.reload();
        await expect(other.getByTestId('table-canvas')).toHaveAttribute('data-settled', 'true', { timeout: 15000 });
        await expect.poll(same, { timeout: 15000 }).toBe(true);
    } finally {
        await Promise.all(contexts.map(c => c.close()));
    }
});

test('hovering with a mouse shows what is known about a gift', async ({ browser }) => {
    const contexts = await Promise.all([0, 1].map(() => browser.newContext({ viewport: { width: 1100, height: 900 } })));
    try {
        const [a, b] = await Promise.all(contexts.map(c => c.newPage()));
        await a.goto('/');
        await a.fill(PLAYER_NAME_INPUT, 'Robin');
        await a.click('button:has-text("Create New Game")');
        await expect(a.locator(LOBBY_TITLE)).toBeVisible();
        await b.goto(a.url());
        await b.fill(PLAYER_NAME_INPUT, 'Sam');
        await b.click('button:has-text("Join"):not([data-testid="demo-as-guest"])');
        await expect(b.locator(LOBBY_TITLE)).toBeVisible();
        for (const [p, g] of [[a, 'a cast iron skillet'], [b, 'fuzzy socks']] as const) {
            await p.fill(GIFT_INPUT, g);
            await p.click('button:has-text("Add to Pile")');
            await readyUp(p);
        }
        await startGame(a);
        // Only the player whose turn it is can pick gifts up and shake them.
        await expect.poll(async () => (await myTurn(a)) || (await myTurn(b)), { timeout: 15000 }).toBe(true); // a turn can arrive slowly on a busy CI runner
        const up = (await myTurn(a)) ? a : b;
        const canvas = up.getByTestId('table-canvas');
        await expect(canvas).toHaveAttribute('data-settled', 'true', { timeout: 15000 });
        await canvas.scrollIntoViewIfNeeded();
        const box = (await canvas.boundingBox())!;
        const card = up.getByTestId('hover-card');

        // Someone else's wrapped gift: its wrapping, and a nudge to shake it. (Your own shows what it is: see mine.spec.)
        const target = await othersWrappedGift(up);
        const [gx, gy] = (await target.getAttribute('data-screen'))!.split(',').map(Number);
        await up.mouse.move(box.x + gx, box.y + gy, { steps: 4 });
        await expect(card).toBeVisible();
        await expect(card).toContainText(/·/); // size · shape
        await expect(card).toContainText(/shake it/);

        // Shaken: the card remembers what you felt.
        await target.dispatchEvent('click');
        await up.getByTestId('table-shake').click();
        await expect(up.getByTestId('table-feel')).not.toHaveText(/Shake/, { timeout: 5000 });
        const line = await up.getByTestId('table-feel').textContent();
        await up.mouse.move(box.x + 5, box.y + 5);
        // (The shake made it hop: find where it landed.)
        await expect(canvas).toHaveAttribute('data-settled', 'true', { timeout: 15000 });
        const [hx, hy] = (await target.getAttribute('data-screen'))!.split(',').map(Number);
        await up.mouse.move(box.x + hx, box.y + hy, { steps: 4 });
        await expect(card).toContainText(`You felt: ${line}`);

        // Off the table: gone.
        await up.mouse.move(box.x + box.width + 40, box.y + 10);
        await expect(card).toHaveCount(0);
    } finally {
        await Promise.all(contexts.map(c => c.close()));
    }
});

test('picking a gift up and setting it down make sounds', async ({ browser }) => {
    const contexts = await Promise.all([0, 1].map(() => browser.newContext({ viewport: { width: 1100, height: 900 } })));
    try {
        const [a, b] = await Promise.all(contexts.map(c => c.newPage()));
        // Count the sounds each page makes (every one is built from oscillators and noise buffers).
        for (const p of [a, b]) await p.addInitScript(() => {
            const w = window as unknown as { sounds: number };
            w.sounds = 0;
            for (const m of ['createOscillator', 'createBufferSource'] as const) {
                const orig = AudioContext.prototype[m];
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                (AudioContext.prototype as any)[m] = function (this: AudioContext) { w.sounds++; return (orig as any).call(this); };
            }
        });
        await a.goto('/');
        await a.fill(PLAYER_NAME_INPUT, 'Robin');
        await a.click('button:has-text("Create New Game")');
        await expect(a.locator(LOBBY_TITLE)).toBeVisible();
        await b.goto(a.url());
        await b.fill(PLAYER_NAME_INPUT, 'Sam');
        await b.click('button:has-text("Join"):not([data-testid="demo-as-guest"])');
        await expect(b.locator(LOBBY_TITLE)).toBeVisible();
        for (const [p, g] of [[a, 'a cast iron skillet'], [b, 'fuzzy socks']] as const) {
            await p.fill(GIFT_INPUT, g);
            await p.click('button:has-text("Add to Pile")');
            await readyUp(p);
        }
        await startGame(a);
        // The player whose turn it is handles the gifts; the other one watches.
        await expect.poll(async () => (await myTurn(a)) || (await myTurn(b)), { timeout: 15000 }).toBe(true); // a turn can arrive slowly on a busy CI runner
        const up = (await myTurn(a)) ? a : b;
        // Heard by the one handling it (another player's pick-up comes over the network, and can be dropped).
        const sounds = () => up.evaluate(() => (window as unknown as { sounds: number }).sounds);
        const canvas = up.getByTestId('table-canvas');
        await expect(canvas).toHaveAttribute('data-settled', 'true', { timeout: 15000 });
        await canvas.scrollIntoViewIfNeeded();
        const box = (await canvas.boundingBox())!;
        const target = up.getByTestId('table-wrapped-gift').first();
        const [gx, gy] = (await target.getAttribute('data-screen'))!.split(',').map(Number);

        await up.mouse.move(box.x + gx, box.y + gy);
        await up.mouse.down();
        const before = await sounds();
        await up.mouse.move(box.x + gx + 60, box.y + gy - 20, { steps: 6 }); // picked up
        await expect.poll(sounds).toBeGreaterThan(before);
        await up.waitForTimeout(600);
        const held = await sounds();
        await up.mouse.up(); // it drops onto the table
        await expect.poll(sounds, { timeout: 5000 }).toBeGreaterThan(held);
    } finally {
        await Promise.all(contexts.map(c => c.close()));
    }
});

test('demo bots think out loud before they move', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/');
    await page.fill(PLAYER_NAME_INPUT, 'Robin');
    await page.getByTestId('demo-play').click();
    await expect(page.getByTestId('table-view')).toBeVisible({ timeout: 15000 });
    // A bubble over a bot's name ("Hmm…", "Ooh, that…", "Sorry, …!"), and its pointer on the gift.
    // The newest one (the last thought can still be fading out as the next one comes in).
    const thought = page.getByTestId('bot-thought').last();
    await expect(thought).toBeVisible({ timeout: 20000 });
    await expect(thought).not.toHaveText(/^\s*$/);
    const bot = await thought.getAttribute('data-player-id');
    // Bots go first, and at this size the first one sits off frame at the end of the table: its
    // bubble is pinned to the edge, and says whose thought it is.
    if (await thought.getAttribute('data-pinned')) {
        await expect(thought).toHaveText(/^[^:]+: \S/); // "Riley: Hmm…"
        const tb = (await thought.boundingBox())!;
        const vb = (await page.getByTestId('table-view').boundingBox())!;
        expect(tb.x).toBeGreaterThanOrEqual(vb.x - 1);
        expect(tb.x + tb.width).toBeLessThanOrEqual(vb.x + vb.width + 1);
    }
    await expect(page.locator('[data-testid="remote-cursor"]')).not.toHaveCount(0);
    await page.screenshot({ path: 'test-results/bot-thinking.png' });
    expect(bot).toBeTruthy();
});

test('unwrapping and stealing make their sounds (and the one robbed hears it)', async ({ browser }) => {
    const contexts = await Promise.all([0, 1].map(() => browser.newContext({ viewport: { width: 1100, height: 900 } })));
    try {
        const [a, b] = await Promise.all(contexts.map(c => c.newPage()));
        for (const p of [a, b]) {
            await p.addInitScript(() => {
                const w = window as unknown as { heard: string[] };
                w.heard = [];
                window.addEventListener('sfx', e => w.heard.push((e as CustomEvent<string>).detail));
            });
        }
        const heard = (p: Page) => p.evaluate(() => (window as unknown as { heard: string[] }).heard);
        await a.goto('/');
        await a.fill(PLAYER_NAME_INPUT, 'Robin');
        await a.click('button:has-text("Create New Game")');
        await expect(a.locator(LOBBY_TITLE)).toBeVisible();
        await b.goto(a.url());
        await b.fill(PLAYER_NAME_INPUT, 'Sam');
        await b.click('button:has-text("Join"):not([data-testid="demo-as-guest"])');
        await expect(b.locator(LOBBY_TITLE)).toBeVisible();
        for (const [p, g] of [[a, 'a cast iron skillet'], [b, 'fuzzy socks']] as const) {
            await p.fill(GIFT_INPUT, g);
            await p.click('button:has-text("Add to Pile")');
            await readyUp(p);
        }
        await startGame(a);
        await expect.poll(async () => (await myTurn(a)) || (await myTurn(b)), { timeout: 15000 }).toBe(true);
        const [first, second] = (await myTurn(a)) ? [a, b] : [b, a];

        await unwrapFromTable(first);
        for (const p of [first, second]) await expect.poll(() => heard(p), { timeout: 8000 }).toEqual(expect.arrayContaining(['unwrap']));
        // Each opened gift's ring shows the steals it has left.
        await expect(second.getByTestId('steal-ring').first()).toHaveAttribute('data-steals-left', '2', { timeout: 10000 });

        await expect.poll(() => myTurn(second), { timeout: 10000 }).toBe(true);
        // The bell, then their name said out loud: in a room full of phones, a bell could be anyone's.
        await expect.poll(() => heard(second), { timeout: 10000 }).toEqual(expect.arrayContaining(['yourTurn', 'sayYourTurn']));
        await expect.poll(() => tryStealFromTable(second), { timeout: 10000 }).toBe(true);
        await expect.poll(() => heard(second), { timeout: 8000 }).toEqual(expect.arrayContaining(['steal', 'gotIt']));
        await expect.poll(() => heard(first), { timeout: 8000 }).toEqual(expect.arrayContaining(['steal', 'robbed']));
        expect(await heard(second)).not.toContain('robbed');
        await expect(first.getByTestId('steal-ring').first()).toHaveAttribute('data-steals-left', '1', { timeout: 8000 });
    } finally {
        await Promise.all(contexts.map(c => c.close()));
    }
});

test('shaken gifts hop and twist, but land upright', async ({ browser }) => {
    const contexts = await Promise.all([0, 1].map(() => browser.newContext({ viewport: { width: 1100, height: 900 } })));
    try {
        const [a, b] = await Promise.all(contexts.map(c => c.newPage()));
        await a.goto('/');
        await a.fill(PLAYER_NAME_INPUT, 'Robin');
        await a.click('button:has-text("Create New Game")');
        await expect(a.locator(LOBBY_TITLE)).toBeVisible();
        await b.goto(a.url());
        await b.fill(PLAYER_NAME_INPUT, 'Sam');
        await b.click('button:has-text("Join"):not([data-testid="demo-as-guest"])');
        await expect(b.locator(LOBBY_TITLE)).toBeVisible();
        for (const [p, g] of [[a, 'a tall bottle of wine'], [b, 'a board game']] as const) {
            await p.fill(GIFT_INPUT, g);
            await p.click('button:has-text("Add to Pile")');
            await readyUp(p);
        }
        await startGame(a);
        // Only the player whose turn it is can pick gifts up and shake them.
        await expect.poll(async () => (await myTurn(a)) || (await myTurn(b)), { timeout: 15000 }).toBe(true); // a turn can arrive slowly on a busy CI runner
        const up = (await myTurn(a)) ? a : b;
        const canvas = up.getByTestId('table-canvas');
        await expect(canvas).toHaveAttribute('data-settled', 'true', { timeout: 15000 });
        // The server takes one shake a second from each player (worker/gameState.ts, SHAKE): wait out
        // only what's left of that second (on a busy machine the click itself takes longer).
        let shookAt = 0;
        for (let round = 0; round < 2; round++) {
            for (const gift of await up.getByTestId('table-wrapped-gift').all()) {
                await gift.dispatchEvent('click');
                const wait = shookAt + 1000 - Date.now();
                if (wait > 0) await up.waitForTimeout(wait);
                await up.getByTestId('table-shake').click();
                shookAt = Date.now();
            }
            await expect(canvas).toHaveAttribute('data-settled', 'true', { timeout: 15000 });
            expect(Number(await canvas.getAttribute('data-max-tilt'))).toBeLessThan(3);
        }
    } finally {
        await Promise.all(contexts.map(c => c.close()));
    }
});

test('clicking a gift looks closer at it, even off your turn; letting go goes back', async ({ browser }) => {
    const contexts = await Promise.all([0, 1].map(() => browser.newContext({ viewport: { width: 1100, height: 900 } })));
    try {
        const [a, b] = await Promise.all(contexts.map(c => c.newPage()));
        await a.goto('/');
        await a.fill(PLAYER_NAME_INPUT, 'Robin');
        await a.click('button:has-text("Create New Game")');
        await expect(a.locator(LOBBY_TITLE)).toBeVisible();
        await b.goto(a.url());
        await b.fill(PLAYER_NAME_INPUT, 'Sam');
        await b.click('button:has-text("Join"):not([data-testid="demo-as-guest"])');
        await expect(b.locator(LOBBY_TITLE)).toBeVisible();
        for (const [p, g] of [[a, 'a cast iron skillet'], [b, 'fuzzy socks']] as const) {
            await p.fill(GIFT_INPUT, g);
            await p.click('button:has-text("Add to Pile")');
            await readyUp(p);
        }
        await startGame(a);
        await expect.poll(async () => (await myTurn(a)) || (await myTurn(b)), { timeout: 15000 }).toBe(true); // a turn can arrive slowly on a busy CI runner
        const waiting = (await myTurn(a)) ? b : a;
        const canvas = waiting.getByTestId('table-canvas');
        await expect(canvas).toHaveAttribute('data-settled', 'true', { timeout: 15000 });
        await canvas.scrollIntoViewIfNeeded();
        const box = (await canvas.boundingBox())!;
        const gift = waiting.getByTestId('table-wrapped-gift').last();
        await expect(gift).toHaveAttribute('data-bow', /\d+,\d+/);
        const [bx, by] = (await gift.getAttribute('data-bow'))!.split(',').map(Number);
        const fromMiddle = async () => {
            const [x, y] = (await gift.getAttribute('data-screen'))!.split(',').map(Number);
            return Math.hypot(x - box.width / 2, y - box.height / 2);
        };
        const before = await fromMiddle();

        // Click it: selected, and the camera glides in so it sits in the middle of the view.
        await canvas.click({ position: { x: bx, y: by } });
        await expect(gift).toHaveAttribute('aria-pressed', 'true');
        await expect(canvas).toHaveAttribute('data-settled', 'true', { timeout: 15000 });
        await expect(waiting.getByTestId('reset-view')).toBeVisible();
        await expect.poll(fromMiddle).toBeLessThan(Math.min(before, box.height * 0.1));

        // Let go of it (click it again): back to the table as it was.
        await gift.dispatchEvent('click');
        await expect(gift).toHaveAttribute('aria-pressed', 'false');
        await expect(canvas).toHaveAttribute('data-settled', 'true', { timeout: 15000 });
        await expect(waiting.getByTestId('reset-view')).toHaveCount(0);
        await expect.poll(fromMiddle).toBeGreaterThan(before - 5);
    } finally {
        await Promise.all(contexts.map(c => c.close()));
    }
});

test('a reaction pops up over your head on everyone\'s table, and your figure acts it out', async ({ browser }) => {
    const contexts = await Promise.all([browser.newContext(), browser.newContext()]);
    try {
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
        for (const p of [a, b]) await expect(p.getByTestId('table-seat')).toHaveCount(2);
        // Sam opens the reactions and sends a crying face; the menu closes.
        await b.getByTestId('reactions-button').click();
        await expect(b.getByTestId('reactions-menu')).toBeVisible();
        await expect(b.getByTestId('reactions-menu').getByRole('button')).toHaveCount(6);
        await b.getByTestId('reaction-cry').click();
        await expect(b.getByTestId('reactions-menu')).toHaveCount(0);
        const samId = await b.getByTestId('reaction-bubble').getAttribute('data-player-id');
        expect(samId).toBeTruthy();
        // Over Sam's head on both tables, and Sam's figure sobs (on Robin's screen too).
        // (Sam's own first: it's up already, and goes after a couple of seconds.)
        for (const p of [b, a]) {
            const bubble = p.locator(`[data-testid="reaction-bubble"][data-player-id="${samId}"]`);
            await expect(bubble).toHaveAttribute('data-reaction', 'cry');
            await expect(bubble).toHaveText('😭');
        }
        await expect(a.getByTestId('table-canvas')).toHaveAttribute('data-reactions', new RegExp(`${samId}:sob\\b`));
        // It goes after a moment.
        await expect(a.getByTestId('reaction-bubble')).toHaveCount(0, { timeout: 5_000 });
        // Escape closes the menu without sending anything.
        await b.getByTestId('reactions-button').click();
        await b.keyboard.press('Escape');
        await expect(b.getByTestId('reactions-menu')).toHaveCount(0);
        await expect(a.getByTestId('reaction-bubble')).toHaveCount(0);
    } finally {
        await Promise.all(contexts.map(c => c.close()));
    }
});

test('at a big table, Open and Steal say opened gifts are the little pictures by the players, not on the table', async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1100, height: 900 });
    await page.goto('/');
    await page.getByTestId('demo-seats').selectOption('16');
    await page.getByTestId('demo-play').click();
    await expect(page.getByTestId('table-seat')).toHaveCount(16, { timeout: 30_000 });
    const tools = page.getByTestId('practice-controls');
    await expect(tools).toBeVisible({ timeout: 15_000 });
    if ((await tools.getByTestId('practice-toggle').getAttribute('aria-expanded')) !== 'true') await tools.getByTestId('practice-toggle').click();
    const meNext = tools.getByTestId('practice-me-next');
    if (await meNext.isEnabled()) await meNext.click();
    const choices = page.getByTestId('turn-choices');
    await expect(choices).toBeVisible({ timeout: 90_000 });
    await expect(page.getByTestId('turn-choices-note')).not.toContainText('on the table');
    const steal = page.getByTestId('choose-steal');
    if (await steal.isEnabled()) {
        await expect(page.getByTestId('turn-choices-note')).toHaveText('Or tap a gift in the pile, or the little picture by a player.');
        await steal.click();
        await expect(page.getByTestId('turn-invite')).toContainText('Tap a glowing picture by a player to steal it');
        // Each one you could steal is lit, or the line says to turn the table to find it.
        const lit = await page.locator('[data-testid="table-opened-gift"][data-lit]:not(.offscreen-control)').count();
        if (lit === 0) await expect(page.getByTestId('turn-invite')).toContainText('Turn the table to see');
    }
});
