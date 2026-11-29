import { test, expect } from '@playwright/test';

// The orientation film on How to Play: the real table acting out a round, with captions.

test('the orientation film waits on its title card, plays, jumps to a section, and ends with what to do next', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto('/how-to-play');
    const film = page.getByTestId('orientation-film');
    await expect(film).toContainText('Gift Exchange Participant Orientation');
    await expect(film).toHaveAttribute('data-playing', 'false');

    await page.getByTestId('film-play').click();
    await expect(film).toHaveAttribute('data-playing', 'true');
    await expect(film).toHaveAttribute('data-chapter', '1', { timeout: 8000 });
    await expect(film).toContainText('Welcome, participant.');

    // Jump to the section on locked gifts: three steals later, the duck is locked.
    await page.getByRole('button', { name: 'Section 6: Locked gifts' }).click();
    await expect(film).toContainText('Stealing continues');
    await expect(page.getByTestId('film-locked')).toBeVisible({ timeout: 10_000 });
    // The players act it out on the table as it plays.
    await expect(film.locator('canvas')).toHaveAttribute('data-reactions', /d:sneak\b.*c:robbed\b/);

    await page.getByRole('button', { name: 'Section 8: Thank you' }).click();
    await expect(page.getByRole('button', { name: 'Watch again' }).first()).toBeVisible({ timeout: 8000 });
    await expect(film.getByRole('link', { name: 'Start a game' })).toHaveAttribute('href', '/');
    // Watch again: back to the start, playing.
    await page.getByTestId('film-play').click();
    await expect(film).toHaveAttribute('data-playing', 'true');
    await expect(film).toHaveAttribute('data-chapter', '0');
    await expect(film).toContainText('Gift Exchange Participant Orientation');
    expect(errors).toEqual([]);
});
