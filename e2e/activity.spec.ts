import { test, expect } from '@playwright/test';

// The running activity log: a sticky rail on desktop, a drawer (with players) on phones and tablets.

const PLAYER_NAME_INPUT = 'input[placeholder="e.g. Jolly Nick"]';
const BOARD_TITLE = 'h2:has-text("White Elephant")';

async function startDemo(page: import('@playwright/test').Page) {
    await page.goto('/');
    await page.fill(PLAYER_NAME_INPUT, 'Robin');
    await page.getByTestId('demo-play').click();
    await expect(page.locator(BOARD_TITLE)).toBeVisible({ timeout: 15000 });
}

test('desktop: the log stays in view while scrolling, and "Moves only" hides housekeeping', async ({ page }) => {
    test.setTimeout(90_000); // demo bots look over a few gifts before they open one
    await page.setViewportSize({ width: 1440, height: 900 });
    await startDemo(page);
    const rail = page.getByTestId('desktop-rail');
    await expect(rail).toBeVisible();
    await expect(page.getByTestId('drawer-open')).toBeHidden();
    // Bots move every couple of seconds; wait for a move to show up.
    await expect(rail.locator('[data-testid="log-entry"][data-event-type="UNWRAPPED"]').first()).toBeVisible({ timeout: 45000 }); // bots look over a few gifts first

    // Once it locks under the header, scrolling the page doesn't move it.
    const top = async () => (await rail.boundingBox())!.y;
    await page.mouse.wheel(0, 300);
    await page.waitForTimeout(300);
    const pinned = await top();
    await page.mouse.wheel(0, 2000);
    await page.waitForTimeout(400);
    expect(Math.abs((await top()) - pinned)).toBeLessThan(4);
    expect(pinned).toBeGreaterThan(0);

    await expect(rail.locator('[data-event-type="DEMO_STARTED"]').or(rail.locator('[data-event-type="JOINED"]')).first()).toBeVisible();
    await rail.getByTestId('log-moves-only').check();
    await expect(rail.locator('[data-event-type="JOINED"]')).toHaveCount(0);
    await expect(rail.locator('[data-event-type="UNWRAPPED"]').first()).toBeVisible();
});

test('phone: an Activity button counts new moves and opens a drawer with players and the log', async ({ page }) => {
    test.setTimeout(90_000); // demo bots look over a few gifts before they open one
    await page.setViewportSize({ width: 390, height: 800 });
    await startDemo(page);
    await expect(page.getByTestId('desktop-rail')).toBeHidden();
    const fab = page.getByTestId('drawer-open');
    await expect(fab).toBeVisible();
    // Unread count appears once the bots make moves.
    await expect(page.getByTestId('drawer-unread')).toBeVisible({ timeout: 45000 }); // bots look over a few gifts first

    await fab.click();
    const drawer = page.getByTestId('activity-drawer');
    await expect(drawer).toBeVisible();
    await expect(drawer.locator('[data-testid="log-entry"]').first()).toBeVisible();
    await drawer.getByTestId('sidebar-tab-players').click();
    await expect(drawer.getByTestId('player-row').first()).toBeVisible();
    // Having looked, the count starts over. Checked in the same frame the drawer closes: the demo's
    // bots keep moving, so a moment later there can rightly be a new unread move.
    const badgeAtClose = await page.evaluate(async () => {
        // (A made-up Escape event doesn't close a native dialog; closing it does what Escape does.)
        document.querySelector<HTMLDialogElement>('dialog[open]')?.close();
        await new Promise(r => requestAnimationFrame(() => r(null)));
        return document.querySelector('[data-testid="drawer-unread"]')?.textContent ?? '';
    });
    expect(badgeAtClose).toBe('');
    // It slides away (slow when the machine is busy: the demo's bots and the 3D table keep going).
    await expect(drawer).toHaveCount(0, { timeout: 10000 });

    // Swiping the sheet down closes it too.
    await fab.click();
    await expect(drawer).toBeVisible();
    // Wait for it to finish sliding up (on a busy machine it's still near the bottom for a while).
    // (Settled: two looks a moment apart agree, so the grab lands on the sheet, not where it was.)
    let lastY = -1;
    await expect.poll(async () => {
        const y = Math.round((await drawer.boundingBox())?.y ?? 999);
        const still = y === lastY && y < 400;
        lastY = y;
        return still;
    }, { timeout: 5000, intervals: [150] }).toBe(true);
    const handle = (await drawer.boundingBox())!;
    await page.mouse.move(handle.x + handle.width / 2, handle.y + 10);
    await page.mouse.down();
    // A frame between moves, as a finger's drag has: the sheet's drag only starts on a frame, and on a
    // page drawing a few frames a second (WebKit in CI) all eight moves would land within one.
    for (let i = 1; i <= 8; i++) {
        await page.mouse.move(handle.x + handle.width / 2, handle.y + 10 + i * 49);
        await page.evaluate(() => new Promise(r => requestAnimationFrame(() => r(null))));
    }
    await page.mouse.up();
    await expect(drawer).toHaveCount(0, { timeout: 10000 });
});

test('reading older entries isn\'t interrupted: new ones show as a "N new" pill instead', async ({ page }) => {
    test.setTimeout(90_000); // demo bots look over a few gifts before they open one
    await page.setViewportSize({ width: 1100, height: 560 });
    await startDemo(page);
    const rail = page.getByTestId('desktop-rail');
    const list = rail.getByTestId('activity-log-list');
    // Wait until there's enough history to scroll.
    await expect.poll(async () => list.evaluate(el => el.scrollHeight - el.clientHeight), { timeout: 20000 }).toBeGreaterThan(60);
    await list.evaluate(el => { el.scrollTop = el.scrollHeight; el.dispatchEvent(new Event('scroll')); });
    const pill = rail.getByTestId('log-new-pill');
    // Demo bots think, and the steal banner holds, for a while: the next move can take a bit.
    await expect(pill).toBeVisible({ timeout: 45000 });
    await pill.click();
    await expect(pill).toHaveCount(0);
    await expect.poll(() => list.evaluate(el => el.scrollTop), { timeout: 3000 }).toBeLessThan(5);
});

test('unwrapping is a moment: everyone sees the gift pop open, then it gets out of the way', async ({ page }) => {
    test.setTimeout(90_000); // demo bots look over a few gifts before they open one
    await page.setViewportSize({ width: 1280, height: 860 });
    await startDemo(page);

    // The newest reveal (an older one can still be fading out for a moment when bots move fast).
    const reveal = page.getByTestId('unwrap-reveal');
    await expect(reveal.last()).toBeVisible({ timeout: 45000 }); // a bot unwraps (after looking over a few gifts)
    // It takes its time: the ribbon, the paper, the lid, and only then what's inside (which grows from
    // nothing, so on a busy machine a frame can still have it at zero size: check it's there).
    await expect(reveal.last()).not.toHaveAttribute('data-stage', 'open');
    await expect(page.getByTestId('unwrap-reveal-emoji')).toHaveCount(0);
    await expect(page.getByTestId('unwrap-reveal-emoji').last()).toBeAttached({ timeout: 5000 });
    await expect(page.getByTestId('unwrap-reveal-description').last()).not.toHaveText(/^\s*$/);
    const shown = await page.getByTestId('unwrap-reveal-description').last().textContent();
    // (Straight on the button: it may still be moving, or the reveal may end on its own first.)
    await page.getByTestId('unwrap-reveal-skip').last().evaluate(b => (b as HTMLButtonElement).click(), undefined, { timeout: 1000 }).catch(() => {});
    // That reveal is gone (the demo bots move fast, so a newer one may already be up). Its fade-out is
    // 0.4 s, but a CI runner drawing several 3D tables in software can take a few seconds to play it.
    // Read in one look: one that goes between two looks would leave the second waiting for it to come back.
    await expect.poll(() => page.getByTestId('unwrap-reveal-description').evaluateAll((els, was) =>
        els.length === 0 || els[els.length - 1].textContent !== was, shown), { timeout: 5000 }).toBe(true);
});
