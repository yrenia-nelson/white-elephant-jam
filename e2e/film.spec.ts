import { test, expect } from '@playwright/test';

// The orientation film on How to Play: the real table acting out a round, narrated, with captions.

/** Records the sounds the page plays (each announces itself as a window "sfx" event). */
const listen = () => {
    const w = window as unknown as { heard: string[] };
    w.heard = [];
    window.addEventListener('sfx', e => w.heard.push((e as CustomEvent<string>).detail));
};

test('the orientation film waits on its title card, plays, jumps to a section, and ends with what to do next', async ({ page }) => {
    test.setTimeout(60_000);
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto('/how-to-play');
    const film = page.getByTestId('orientation-film');
    await expect(film).toContainText('White Elephant Jam Participant Orientation');
    await expect(page.getByTestId('link-wikipedia')).toHaveAttribute('href', 'https://en.wikipedia.org/wiki/White_elephant_gift_exchange');
    await expect(film).toHaveAttribute('data-playing', 'false');
    // The clock shows where the film is and its full length.
    await expect(film.getByTestId('film-clock')).toHaveText(/^0:00 \/ \d:\d\d$/);

    await page.getByTestId('film-play').click();
    await expect(film).toHaveAttribute('data-playing', 'true');
    await expect(film).toContainText('Polite theft.', { timeout: 10_000 }); // after a few seconds of just music
    await expect(film).toHaveAttribute('data-chapter', '1', { timeout: 25_000 });
    await expect(film.getByTestId('film-clock')).not.toHaveText(/^0:00 /);
    await expect(film).toContainText('Hello, everyone.');

    // Jump to the section on locked gifts: three steals later, the duck is locked.
    await page.getByRole('button', { name: 'Section 6: Locked gifts' }).click();
    await expect(film).toContainText('The pickle is making the rounds');
    await expect(page.getByTestId('film-locked')).toBeVisible({ timeout: 25_000 });
    // The players act it out on the table as it plays.
    await expect(film.locator('canvas')).toHaveAttribute('data-reactions', /d:sneak\b.*c:robbed\b/);

    // The chapter list jumps too, and starts the film playing there.
    await page.getByTestId('film-chapters').getByRole('button', { name: /^The end/ }).click();
    await expect(film).toHaveAttribute('data-chapter', '7');
    await expect(film).toHaveAttribute('data-playing', 'true');
    await expect(page.getByTestId('film-chapters').getByRole('button', { name: /^The end/ })).toHaveAttribute('aria-current', 'true');
    await page.getByRole('button', { name: 'Section 8: Thank you' }).click();
    await expect(page.getByRole('button', { name: 'Watch again' }).first()).toBeVisible({ timeout: 25_000 }); // the closing card is 7 s of film time, longer on a busy machine
    await expect(film.getByRole('link', { name: 'Start a game' })).toHaveAttribute('href', '/');
    // Watch again: back to the start, playing.
    await page.getByTestId('film-play').click();
    await expect(film).toHaveAttribute('data-playing', 'true');
    await expect(film).toHaveAttribute('data-chapter', '0');
    await expect(film).toContainText('White Elephant Jam Participant Orientation');
    expect(errors).toEqual([]);
});

test('Play starts the lounge music and the narrator; pausing stops them, and a jump picks up the new line', async ({ page }) => {
    test.setTimeout(90_000);
    await page.addInitScript(listen);
    const clips: string[] = [];
    page.on('request', r => r.url().includes('/film/voice/') && clips.push(r.url()));
    await page.goto('/how-to-play');
    const film = page.getByTestId('orientation-film');
    const heard = () => page.evaluate(() => (window as unknown as { heard: string[] }).heard.filter(h => h.startsWith('film-')));
    // Nothing loads or plays before Play.
    await page.waitForTimeout(500);
    expect(await heard()).toEqual([]);
    expect(clips).toEqual([]);

    await page.getByTestId('film-play').click();
    await expect.poll(heard, { timeout: 12_000 }).toEqual(expect.arrayContaining(['film-music', 'film-voice:0-0']));
    expect(clips.some(u => /\/film\/voice\/0-0-\w+\.mp3$/.test(u))).toBe(true);
    // The film's own mute button is the site's sound toggle.
    await expect(film.getByTestId('sound-toggle')).toHaveAttribute('aria-pressed', 'true');

    await page.getByTestId('film-play').click(); // pause
    await expect(film).toHaveAttribute('data-playing', 'false');
    const before = (await heard()).length;
    await page.waitForTimeout(1500);
    expect((await heard()).length).toBe(before);

    // A jump while playing: the narrator says that section's first line.
    await page.getByTestId('film-play').click();
    await page.getByRole('button', { name: 'Section 4: Stealing' }).click();
    await expect.poll(heard, { timeout: 8000 }).toContain('film-voice:4-0');

    // At the end the music plays its closing chord instead of stopping dead.
    await page.getByTestId('film-chapters').getByRole('button', { name: /^Thank you/ }).click();
    await expect.poll(heard, { timeout: 40_000 }).toContain('film-music-end');
});

test('with sound off the film is silent: no music, no narrator, no voice downloads (captions still show)', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('white_elephant_muted', '1'));
    await page.addInitScript(listen);
    const clips: string[] = [];
    page.on('request', r => r.url().includes('/film/voice/') && clips.push(r.url()));
    await page.goto('/how-to-play');
    const film = page.getByTestId('orientation-film');
    await expect(film.getByTestId('sound-toggle')).toHaveAttribute('aria-pressed', 'false');
    await page.getByTestId('film-play').click();
    await expect(film).toContainText('Polite theft.', { timeout: 10_000 });
    await page.waitForTimeout(2000);
    expect(await page.evaluate(() => (window as unknown as { heard: string[] }).heard)).toEqual([]);
    expect(clips).toEqual([]);

    // Turning sound on mid-film brings in the music and the line being said.
    await film.getByTestId('sound-toggle').click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { heard: string[] }).heard), { timeout: 8000 })
        .toEqual(expect.arrayContaining(['film-music', 'film-voice:0-0']));
});
