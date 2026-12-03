import { test, expect } from '@playwright/test';

const GIFT_INPUT = 'input[placeholder="e.g. A mystery cactus"]';

test('the picker: our guess is its own choice, a sack is for small gifts, and a box can hide in a box', async ({ page }) => {
    await page.goto('/');
    await page.fill('input[placeholder="e.g. Jolly Nick"]', 'Wren');
    await page.click('button:has-text("Create New Game")');
    await expect(page.locator('h2:has-text("Game Lobby")')).toBeVisible();

    // A kayak's far too big to bring: our guess makes it an IOU card, and says so.
    await page.fill(GIFT_INPUT, 'a kayak');
    await expect(page.getByTestId('wrap-summary')).toHaveText('heavy pocket-sized · IOU card · hardly a sound');
    await expect(page.getByTestId('wrap-iou')).toContainText('huge long box');
    // A golf umbrella comes in a big long box: a shape only our guess makes.
    await page.fill(GIFT_INPUT, 'golf umbrella');
    await expect(page.getByTestId('wrap-iou')).toHaveCount(0);
    await expect(page.getByTestId('wrap-summary')).toHaveText('medium-weight big box · long box · thuds');
    await page.getByTestId('wrap-change').click();
    const shape = page.getByTestId('wrap-shape');
    await expect(shape).toHaveValue('auto');
    await expect(shape.locator('option[value="auto"]')).toHaveText('Auto: long box');
    // The picker's own list stays short; a sack is only for small gifts.
    await expect(shape.locator('option[value="sack"]')).toBeDisabled();
    await expect(shape.locator('option:not([value="auto"])')).toHaveCount(7); // six to pick, and the long box it has now
    await shape.selectOption('box');
    await expect(page.getByTestId('wrap-summary')).toHaveCount(0);
    await page.getByRole('button', { name: 'Done' }).click();
    await expect(page.getByTestId('wrap-summary')).toHaveText('medium-weight big box · box · thuds');
    // Auto can be picked again.
    await page.getByTestId('wrap-change').click();
    await shape.selectOption('auto');
    await page.getByTestId('wrap-nested').check();
    await page.getByRole('button', { name: 'Done' }).click();
    await expect(page.getByTestId('wrap-summary')).toHaveText('medium-weight big box · long box · thuds · box in a box');

    // A small gift in a paper sack; made bigger, it goes in a gift bag instead.
    // (A shape the giver picked stays picked when the description changes: back to Auto for the new guess.)
    await page.fill(GIFT_INPUT, 'a $25 gift card');
    await page.getByTestId('wrap-change').click();
    await shape.selectOption('auto');
    await expect(page.getByTestId('wrap-size')).toHaveValue('pocket');
    await expect(shape.locator('option[value="sack"]')).toBeEnabled();
    await shape.selectOption('sack');
    await expect(page.getByTestId('wrap-nested')).toBeDisabled(); // a pocket-sized box has no room for another
    await page.getByTestId('wrap-size').selectOption('big');
    await expect(shape).toHaveValue('bag');
    await page.getByTestId('wrap-size').selectOption('shoebox');
    await shape.selectOption('sack');
    await page.getByRole('button', { name: 'Done' }).click();
    await expect(page.getByTestId('wrap-summary')).toHaveText('light shoebox · paper sack · hardly a sound');
    await page.click('button:has-text("Add to Pile")');
    await expect(page.getByText(/Gift submitted/)).toBeVisible();
});

test('dev room: a gallery of every wrapping on the real table, and a tap plays that gift opening', async ({ page }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width: 1400, height: 1000 });
    await page.goto('/dev');
    await page.evaluate(() => localStorage.removeItem('white_elephant_devroom'));
    await page.reload();
    await page.getByTestId('dev-screen-gallery').click();
    const gallery = page.getByTestId('wrap-gallery');
    // A browsable table up top, then six fixed ones.
    await expect(gallery.getByTestId('gallery-table')).toHaveCount(7);
    await expect(gallery.locator('canvas')).toHaveCount(7);
    const fixed = gallery.getByTestId('gallery-table');
    // Every shape has a row, the auto-only ones marked.
    for (const row of ['Paper sack', 'Long box (auto only)', 'Tall box (auto only)', 'Round box (auto only)', 'Poster tube (auto only)']) {
        await expect(fixed.nth(1).getByText(row, { exact: true })).toBeVisible();
    }
    // Browsing: shapes toggle in and out of the browse table.
    const browse = gallery.getByTestId('gallery-browse');
    await gallery.getByRole('button', { name: 'reset' }).click();
    await expect(browse.getByTestId('gallery-table').getByText('Long box', { exact: true })).toBeVisible();
    await gallery.getByTestId('browse-shape-longbox').click();
    await expect(browse.getByTestId('gallery-table').getByText('Long box', { exact: true })).toHaveCount(0);

    // Tap the kayak (just above its label) to inspect it up close; then to watch it open.
    const inside = gallery.locator('#gallery-inside-differs-from-outside');
    const tapKayak = async () => {
        await inside.scrollIntoViewIfNeeded();
        await page.waitForTimeout(800); // the labels follow the table once it's drawn
        const label = (await inside.getByText('Link: kayak (IOU card)', { exact: true }).first().boundingBox())!;
        await page.mouse.click(label.x + label.width / 2, label.y - 18);
    };
    await tapKayak();
    await expect(gallery.getByTestId('gallery-inspect')).toContainText('IOU card, huge long box inside');
    await gallery.getByTestId('gallery-tap-unwrap').click();
    await tapKayak();
    await expect(page.getByTestId('dev-frame')).toBeVisible();
    await expect(page.getByTestId('dev-inside')).toHaveValue('longbox');
    await expect(page.frameLocator('[data-testid="dev-frame"]').getByTestId('unwrap-reveal')).toBeVisible();
    // And back to the gallery, with the panel hidden too.
    await page.keyboard.press('h');
    await page.getByTestId('dev-back-to-gallery').click();
    await expect(gallery).toBeVisible();
    await expect(page.getByTestId('dev-back-to-gallery')).toHaveCount(0);
});
