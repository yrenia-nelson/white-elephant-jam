import { test, expect } from '@playwright/test';

// How to Play links to its parts, so you can send someone straight to one (…/how-to-play#locked-gifts).
test('a link to a part of How to Play opens the page there and lights that part up', async ({ page }) => {
    await page.goto('/how-to-play#locked-gifts');
    const rule = page.locator('#locked-gifts');
    await expect(rule).toHaveAttribute('data-linked', '');
    await expect(rule).toBeInViewport();
    await expect(rule).toHaveCSS('outline-style', 'solid');

    // Sections have links too; following one on the page moves the light.
    await page.locator('#boomerang h2 a').click();
    await expect(page).toHaveURL(/#boomerang$/);
    await expect(page.locator('#boomerang')).toHaveAttribute('data-linked', '');
    await expect(rule).not.toHaveAttribute('data-linked');
});

test('each part of How to Play has a button that copies a link to it', async ({ page, context, browserName }) => {
    test.skip(browserName !== 'chromium', 'clipboard permissions are Chromium-only in Playwright');
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto('/how-to-play');
    for (const id of ['set-up', 'rules', 'boomerang', 'table', 'away', 'take-turns', 'robbed-you-go-next', 'last-word']) {
        await expect(page.locator(`#${id}`)).toHaveCount(1);
    }
    await page.getByTestId('copy-link-robbed-you-go-next').click();
    await expect(page.getByTestId('copy-link-robbed-you-go-next')).toContainText('Copied');
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toMatch(/\/how-to-play#robbed-you-go-next$/);
    await expect(page).toHaveURL(/#robbed-you-go-next$/);
    await expect(page.locator('#robbed-you-go-next')).toHaveAttribute('data-linked', '');
});
