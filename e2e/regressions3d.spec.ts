import { test, expect, type Page } from '@playwright/test';

// Regressions in the 3D (the table, the unwrap) and the dev room that plays them (dev server only).
// Each test says what it guards, and how it went wrong before.
const open = async (page: Page, settings: object) => {
    await page.goto('/dev');
    await page.evaluate(s => localStorage.setItem('white_elephant_devroom', JSON.stringify(s)), settings);
    await page.reload();
    return page.frameLocator('[data-testid="dev-frame"]');
};

// Guards: a table whose WebGL context keeps getting lost ends up as the flat view, and only that.
// Before: a half-alive 3D table stayed under the flat view (a Point button, name tags where the seats
// had been, and the dead canvas showing as a broken-canvas icon).
test("the table's context lost over and over: the flat view, with nothing of the 3D table left", async ({ page }) => {
    test.setTimeout(150_000);
    const frame = await open(page, { screen: 'table', labPlayers: 5, labOpened: 2, labSeat: 'player' });
    await expect(frame.getByTestId('table-lab')).toHaveAttribute('data-players', '5');
    const table = frame.getByTestId('table-canvas');
    const seatsShown = frame.locator('[data-testid="table-seat"]:visible');
    /** The table is drawn on a canvas that isn't marked (a fresh one), and its context is alive. */
    const built = async () => {
        await expect(table).not.toHaveAttribute('data-marked', /./, { timeout: 15_000 });
        // (The scene writes data-trash once it has the canvas: by then it listens for a lost context.)
        await expect(table).toHaveAttribute('data-trash', /\d/, { timeout: 15_000 });
        await expect.poll(() => table.evaluate(c => {
            const gl = (c as HTMLCanvasElement).getContext('webgl2') ?? (c as HTMLCanvasElement).getContext('webgl');
            return !!gl && !gl.isContextLost();
        }), { timeout: 10_000 }).toBe(true);
    };
    /** Lost, and never given back. */
    const lose = (mark: string) => table.evaluate((c, mark) => {
        const gl = (c as HTMLCanvasElement).getContext('webgl2') ?? (c as HTMLCanvasElement).getContext('webgl');
        (c as HTMLCanvasElement).dataset.marked = mark;
        gl?.getExtension('WEBGL_lose_context')?.loseContext();
    }, mark);

    await built();
    // The 3D table's own things are there to begin with (so "gone" below means something).
    await expect(frame.getByTestId('point-button')).toBeVisible({ timeout: 15_000 });
    await expect(seatsShown.first()).toBeVisible();

    // Three times it's built again on a fresh canvas (about 2.5 s after each loss).
    for (let k = 1; k <= 3; k++) {
        await lose(`lost-${k}`);
        await built();
    }
    await expect(frame.getByTestId('point-button')).toBeVisible({ timeout: 15_000 });
    await expect(seatsShown.first()).toBeVisible();
    // Turn the view, if a drag does that here, so Reset view is up when the table goes. (Not sure the
    // lab's table turns under this drag: if it doesn't, the Reset view check below proves little.)
    const box = (await table.boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.12, box.y + box.height * 0.9);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.8, { steps: 10 });
    await page.mouse.up();
    const turned = await frame.getByTestId('reset-view').waitFor({ state: 'visible', timeout: 3_000 }).then(() => true, () => false);
    test.info().annotations.push({ type: 'reset-view-shown-before-the-last-loss', description: String(turned) });

    // The fourth: it won't hold here. The flat view.
    await lose('lost-4');
    await expect(table).toBeHidden({ timeout: 15_000 });
    // Not built again: the same (lost) canvas, out of sight.
    await expect(table).toHaveAttribute('data-marked', 'lost-4');
    await expect(frame.getByTestId('point-button')).toHaveCount(0);
    await expect(frame.getByTestId('reset-view')).toHaveCount(0);
    // No name tags left where the seats were, nor anyone's pointer.
    await expect(seatsShown).toHaveCount(0);
    await expect(frame.getByTestId('remote-cursor')).toHaveCount(0);
    // The wrapped gifts are a plain list now (each says its size and shape).
    const flat = frame.getByTestId('table-wrapped-gift').first();
    await expect(flat).toBeVisible();
    await expect(flat).toContainText('·');
    // And it stays that way (nothing builds the 3D table again behind it).
    await page.waitForTimeout(4_000);
    await expect(table).toBeHidden();
    await expect(table).toHaveAttribute('data-marked', 'lost-4');
    await expect(frame.getByTestId('point-button')).toHaveCount(0);
    await expect(seatsShown).toHaveCount(0);
});

// Guards: a table set up again (Replay, or other settings) starts from its settings.
// Before: the fresh table played the panel's last move again (Open 1, then Replay: one too many opened).
test("table lab: Replay or another size of table doesn't play the last move again", async ({ page }) => {
    test.setTimeout(60_000);
    const frame = await open(page, { screen: 'table', labPlayers: 10, labOpened: 2, labSeat: 'player' });
    const lab = frame.getByTestId('table-lab');
    await expect(lab).toHaveAttribute('data-players', '10');
    await expect(lab).toHaveAttribute('data-opened', '2');
    await expect(frame.getByTestId('table-canvas')).toHaveAttribute('data-trash', /\d/, { timeout: 15_000 });

    await page.getByTestId('dev-lab-open-1').click();
    await expect(lab).toHaveAttribute('data-opened', '3');

    // Replay: the table as the settings have it. (And still so a moment later: the old move isn't played late.)
    await page.getByTestId('dev-replay').click();
    await expect(lab).toHaveAttribute('data-opened', '2');
    await page.waitForTimeout(800);
    await expect(lab).toHaveAttribute('data-opened', '2');

    // The same for a table of another size.
    await page.getByTestId('dev-lab-open-1').click();
    await expect(lab).toHaveAttribute('data-opened', '3');
    await page.getByTestId('dev-lab-players').selectOption('16');
    await expect(lab).toHaveAttribute('data-players', '16');
    await expect(lab).toHaveAttribute('data-opened', '2');
    await page.waitForTimeout(800);
    await expect(lab).toHaveAttribute('data-opened', '2');
    // A new move still plays.
    await page.getByTestId('dev-lab-open-1').click();
    await expect(lab).toHaveAttribute('data-opened', '3');
});

// Guards: moves wait their turn. Before: one clicked while a steal was being staged was dropped.
test('table lab: a move clicked while a steal is being staged is played after it', async ({ page }) => {
    test.setTimeout(60_000);
    // Nobody holds a gift yet: staging the steal opens one for the victim first (over a second), so
    // the next click lands well inside it.
    const frame = await open(page, { screen: 'table', labPlayers: 16, labOpened: 0, labSeat: 'player' });
    const lab = frame.getByTestId('table-lab');
    await expect(lab).toHaveAttribute('data-players', '16');
    await expect(lab).toHaveAttribute('data-opened', '0');
    await expect(frame.getByTestId('table-canvas')).toHaveAttribute('data-trash', /\d/, { timeout: 15_000 });

    await page.getByTestId('dev-lab-steal-others').click();
    await page.getByTestId('dev-lab-open-5').click();
    // The steal plays (its victim's gift is the one opened for it)...
    await expect(frame.getByTestId('table-lab-status')).toHaveText(/steals from/, { timeout: 15_000 });
    await expect(frame.getByTestId('steal-reveal')).toBeVisible({ timeout: 10_000 });
    // ...and then the five: six opened in all.
    await expect(lab).toHaveAttribute('data-opened', '6', { timeout: 15_000 });
});

// Guards: an unwrap that starts while the one before is still going away keeps the canvas they share.
// Before: the old reveal's clean-up took the canvas off the new one, or shrank it to 1x1.
// NOTE: the dev room can't quite set this up. It has no AnimatePresence around the reveal (it's keyed
// by the run, so the old one is gone at once, and its clean-up runs before the new one starts); only a
// game's board keeps the old reveal up while it fades. So this likely passes on the old code too: it
// checks what can be seen of it from here (one canvas, in the newest reveal, full size, and it opens).
test('two 3D unwraps back to back: the second keeps the canvas they share', async ({ page }) => {
    test.setTimeout(60_000);
    const frame = await open(page, { screen: 'unwrap', shape: 'box', unwrap3d: true, speed: 1, tear: 'cloth', tearSeed: 2, backdrop: 'plain' });
    const canvas = frame.getByTestId('unwrap3d-canvas');
    await expect(canvas).toBeVisible({ timeout: 15_000 });
    await expect(canvas).toHaveAttribute('data-cloth', 'ready', { timeout: 15_000 });

    // Two more, one straight after the other (a new tear each), while the first is still playing.
    await page.getByTestId('dev-tear-seed').fill('9');
    await page.getByTestId('dev-tear-seed').fill('10');
    await page.getByTestId('dev-replay').click();
    await page.getByTestId('dev-replay').click();
    await page.waitForTimeout(1_000);

    // One reveal, one canvas, and the canvas is in that reveal's 3D layer (beside the reveal itself).
    await expect(frame.getByTestId('unwrap-reveal')).toHaveCount(1);
    await expect(frame.getByTestId('unwrap-3d')).toHaveCount(1);
    await expect(canvas).toHaveCount(1);
    await expect(frame.getByTestId('unwrap-3d').getByTestId('unwrap3d-canvas')).toHaveCount(1);
    await expect(canvas).toBeVisible();
    // Full size (not the 1x1 it's shrunk to between unwraps), and still drawing.
    const size = await canvas.evaluate(c => {
        const el = c as HTMLCanvasElement;
        return { w: el.width, h: el.height, shownW: el.getBoundingClientRect().width, lost: el.getContext('webgl2')?.isContextLost() ?? null };
    });
    expect(size.w).toBeGreaterThan(1);
    expect(size.h).toBeGreaterThan(1);
    expect(size.shownW).toBeGreaterThan(100);
    expect(size.lost).toBe(false);
    await expect(frame.getByTestId('unwrap-reveal')).toHaveAttribute('data-stage', 'open', { timeout: 15_000 });
    // Still one canvas once it has opened.
    await expect(canvas).toHaveCount(1);
    await expect(frame.getByTestId('unwrap-reveal-description')).not.toBeEmpty();
});

// Guards: the room's R works while the frame has focus (after a click on what's playing).
// Before: the key went to the frame's page, which did nothing with it.
test('dev room: R replays while the frame has focus', async ({ page }) => {
    test.setTimeout(60_000);
    // The 2D reveal on a plain page: quick, and a click on it does nothing.
    const frame = await open(page, { screen: 'unwrap', shape: 'box', unwrap3d: false, speed: 2, backdrop: 'plain' });
    const reveal = frame.getByTestId('unwrap-reveal');
    await expect(reveal).toHaveAttribute('data-stage', 'open', { timeout: 15_000 });
    // Marked: a replay makes a new one, without the mark.
    await reveal.evaluate(el => { (el as HTMLElement).dataset.marked = 'first'; });

    // A click inside the frame gives it the focus (near a corner, clear of the gift and Skip).
    await frame.locator('body').click({ position: { x: 12, y: 12 } });
    // (The room's own page would hear the key otherwise, and this would prove nothing.)
    await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute('data-testid'))).toBe('dev-frame');
    await expect(reveal).toHaveAttribute('data-marked', 'first');

    await page.keyboard.press('r');
    await expect(reveal).not.toHaveAttribute('data-marked', 'first', { timeout: 5_000 });
    await expect(reveal).toHaveAttribute('data-stage', 'open', { timeout: 15_000 });
});

// Guards: picking a gift that's on the move looks at it where it ends up, not where it was picked.
// Before: the camera glided to the spot it was clicked at, and the gift (flying to its thief) was gone from it.
test('table lab: clicking a gift as it flies to its thief keeps it in view', async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1280, height: 900 });
    const frame = await open(page, { screen: 'table', labPlayers: 6, labOpened: 5, labSeat: 'watcher', frame: 'window', panel: false });
    const lab = frame.getByTestId('table-lab');
    const canvas = frame.getByTestId('table-canvas');
    await expect(lab).toHaveAttribute('data-opened', '5', { timeout: 20_000 });
    await expect(canvas).toHaveAttribute('data-settled', 'true', { timeout: 20_000 });
    const bubbles = frame.getByTestId('table-opened-gift');
    const spots = () => bubbles.evaluateAll(els => els.map(e => ({ id: e.getAttribute('data-gift-id'), x: parseFloat((e as HTMLElement).style.left), y: parseFloat((e as HTMLElement).style.top) })));
    const before = await spots();
    await page.getByTestId('dev-lab-steal-others').click();
    // The one that's on its way: click it as soon as it's moved.
    let moving: string | null = null;
    await expect.poll(async () => {
        const now = await spots();
        moving = now.find(s => { const b = before.find(o => o.id === s.id); return b && Number.isFinite(s.x) && Math.hypot(s.x - b.x, s.y - b.y) > 20; })?.id ?? null;
        return moving;
    }, { timeout: 15_000, intervals: [50] }).not.toBeNull();
    await frame.locator(`[data-testid="table-opened-gift"][data-gift-id="${moving}"]`).dispatchEvent('click');
    // Once it's landed and the camera's done: it's in view, near the middle (its bubble is nudged off
    // faces and name tags, so not quite on it). Before, it was out of view altogether.
    await page.waitForTimeout(4000);
    await expect(canvas).toHaveAttribute('data-settled', 'true', { timeout: 20_000 });
    const box = (await canvas.boundingBox())!;
    const gift = (await spots()).find(s => s.id === moving)!;
    expect(Math.hypot(gift.x - box.width / 2, gift.y - box.height / 2), 'from the middle of the view').toBeLessThan(box.height * 0.25);
});
