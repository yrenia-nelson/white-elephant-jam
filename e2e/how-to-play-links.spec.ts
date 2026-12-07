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

// A link to a part of the How to Play film (…#film-stealing) opens the page at the film, cued there.
test('a link into the film cues it at that chapter, and the film copies a link to the part showing', async ({ page, context, browserName }) => {
    await page.goto('/how-to-play#film-stealing');
    const film = page.getByTestId('orientation-film');
    await expect(film).toBeInViewport();
    await expect(page.locator('#film')).toHaveAttribute('data-linked', '');
    await expect(film).toHaveAttribute('data-playing', 'false'); // paused: Play starts it (and its sound)
    await expect(film.getByText(/Section \d+ · Stealing/)).toBeVisible();
    const link = page.getByTestId('film-chapter-link');
    await expect(link).toHaveAttribute('title', /Stealing/);
    await expect(link).toHaveAttribute('data-url', /\/how-to-play#film-stealing$/);

    // Another chapter: the link follows the film.
    await page.getByTestId('film-chapters').getByRole('button', { name: /Locked gifts/ }).click();
    await expect(link).toHaveAttribute('data-url', /#film-locked-gifts$/);
    if (browserName === 'chromium') {
        await context.grantPermissions(['clipboard-read', 'clipboard-write']);
        await link.click();
        await expect(page.getByTestId('film-chapter-link-copied')).toHaveText(/Link to “Locked gifts” copied/);
        expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/\/how-to-play#film-locked-gifts$/);
    }
});

test('clicking the film shows a Play or Pause sign that fades away', async ({ page }) => {
    await page.goto('/how-to-play');
    const film = page.getByTestId('orientation-film');
    const picture = film.locator('> div').first();
    await picture.click();
    await expect(film).toHaveAttribute('data-playing', 'true');
    await expect(page.getByTestId('film-flash')).toHaveAttribute('data-kind', 'play');
    await expect(page.getByTestId('film-flash')).toHaveCount(0, { timeout: 3000 });
    await picture.click();
    await expect(film).toHaveAttribute('data-playing', 'false');
    await expect(page.getByTestId('film-flash')).toHaveAttribute('data-kind', 'pause');
    await expect(page.getByTestId('film-flash')).toHaveCount(0, { timeout: 3000 });
});
