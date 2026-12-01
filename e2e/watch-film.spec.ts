import { test, expect } from '@playwright/test';

// "Watch how it works": the orientation film in a dialog, on the front page and in the lobby. It plays
// at once from its title card, and closing it stops it.

test('the front page opens the film in a dialog, playing from its title card; closing stops it', async ({ page }) => {
    test.setTimeout(60_000);
    await page.goto('/');
    // Nothing of the film is on the page until it's asked for.
    await expect(page.getByTestId('orientation-film')).toHaveCount(0);
    await page.getByTestId('watch-film').click();
    const dialog = page.getByTestId('film-dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('heading', { name: 'How White Elephant Jam works' })).toBeVisible();
    const film = dialog.getByTestId('orientation-film');
    await expect(film).toHaveAttribute('data-playing', 'true', { timeout: 15_000 });
    // It opens on the title card, then goes straight into the quick look at a whole game.
    await expect(film).toHaveAttribute('data-chapter', '0');
    await expect(film).toContainText('White Elephant Jam Gifter Orientation');
    await expect(film).toContainText('Okay, gifters!', { timeout: 25_000 });
    if (process.env.FILM_SHOTS) await page.screenshot({ path: `${process.env.FILM_SHOTS}/10-front-page-dialog.png` });

    // The close button: gone, and the film with it.
    await dialog.getByTestId('film-dialog-close').click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByTestId('orientation-film')).toHaveCount(0);

    // Esc closes it too.
    await page.getByTestId('watch-film').click();
    await expect(page.getByTestId('film-dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('film-dialog')).toHaveCount(0);
});

test('the lobby offers the film to new players', async ({ page }) => {
    test.setTimeout(60_000);
    await page.goto('/');
    await page.fill('#player-name', 'Newcomer');
    await page.click('button:has-text("Create New Game")');
    const rules = page.getByTestId('lobby-rules');
    await expect(rules).toBeVisible({ timeout: 15_000 });
    if (!(await rules.evaluate(el => (el as HTMLDetailsElement).open))) await page.getByTestId('lobby-rules-toggle').click();
    await page.getByTestId('lobby-watch-film').click();
    const dialog = page.getByTestId('film-dialog');
    await expect(dialog.getByTestId('orientation-film')).toHaveAttribute('data-playing', 'true', { timeout: 15_000 });
    await dialog.getByTestId('film-dialog-close').click();
    await expect(dialog).toHaveCount(0);
});
