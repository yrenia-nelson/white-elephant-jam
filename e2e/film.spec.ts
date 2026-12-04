import { test, expect, type Locator } from '@playwright/test';

// The orientation film on How to Play: the real table acting out a round, narrated, with captions.

/** Records the sounds the page plays (each announces itself as a window "sfx" event). */
const listen = () => {
    const w = window as unknown as { heard: string[] };
    w.heard = [];
    window.addEventListener('sfx', e => w.heard.push((e as CustomEvent<string>).detail));
};

test('the orientation film waits on its title card, plays, jumps to a section, and ends with what to do next', async ({ page }) => {
    test.setTimeout(120_000);
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto('/how-to-play');
    const film = page.getByTestId('orientation-film');
    await expect(film).toContainText('White Elephant Jam Gifter Orientation');
    await expect(page.getByTestId('link-wikipedia')).toHaveAttribute('href', 'https://en.wikipedia.org/wiki/White_elephant_gift_exchange');
    await expect(film).toHaveAttribute('data-playing', 'false');
    // The clock shows where the film is and its full length.
    await expect(film.getByTestId('film-clock')).toHaveText(/^0:00 \/ \d:\d\d$/);

    const subHeight = (await film.getByTestId('film-caption').boundingBox())!.height; // empty before Play
    await page.getByTestId('film-play').click();
    await expect(film).toHaveAttribute('data-playing', 'true');
    // A few seconds of just music, then what a white elephant gift exchange is.
    await expect(film).toHaveAttribute('data-chapter', '1', { timeout: 25_000 });
    await expect(film).toContainText('what is a white elephant gift exchange?', { timeout: 10_000 });
    await expect(film.getByTestId('film-clock')).not.toHaveText(/^0:00 /);
    await expect(film).toContainText('Okay, gifters!');
    // Subtitles sit under the picture, not over it.
    const box = (await film.getByTestId('film-table').boundingBox())!;
    const sub = (await film.getByTestId('film-caption').boundingBox())!;
    expect(sub.y).toBeGreaterThanOrEqual(box.y + box.height);
    // ...in a strip that keeps its height, so the page doesn't jump as lines come and go.
    expect(sub.height).toBe(subHeight);

    // Jump to the section on locked gifts: three steals later, the duck is locked.
    await page.getByTestId('film-chapters').getByRole('button', { name: /^Locked gifts/ }).click();
    await expect(film).toContainText('The Yodeling Pickle is on the move again', { timeout: 15_000 });
    await expect(page.getByTestId('film-locked')).toBeVisible({ timeout: 45_000 });
    // The players act it out on the table as it plays.
    await expect(film.getByTestId('film-table')).toHaveAttribute('data-reactions', /d:steal\b/);

    // The chapter list jumps too, and starts the film playing there.
    await page.getByTestId('film-chapters').getByRole('button', { name: /^The end/ }).click();
    await expect(film).toHaveAttribute('data-chapter', '10');
    await expect(film).toHaveAttribute('data-playing', 'true');
    await expect(page.getByTestId('film-chapters').getByRole('button', { name: /^The end/ })).toHaveAttribute('aria-current', 'true');
    await page.getByTestId('film-chapters').getByRole('button', { name: /^Thank you/ }).click();
    await expect(page.getByRole('button', { name: 'Watch again' }).first()).toBeVisible({ timeout: 25_000 }); // the closing card is 7 s of film time, longer on a busy machine
    await expect(film.getByRole('link', { name: 'Start a game' })).toHaveAttribute('href', '/');
    // ...and the practice games with bots, to get a feel for it first.
    await expect(film.getByTestId('film-demos').getByRole('link', { name: 'the lobby' })).toHaveAttribute('href', '/?practice=guest');
    await expect(film.getByTestId('film-demos').getByRole('link', { name: 'a round' })).toHaveAttribute('href', '/?practice=play');
    // Watch again: back to the start, playing.
    await page.getByTestId('film-play').click();
    await expect(film).toHaveAttribute('data-playing', 'true');
    await expect(film).toHaveAttribute('data-chapter', '0');
    await expect(film).toContainText('White Elephant Jam Gifter Orientation');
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
    await expect.poll(heard, { timeout: 12_000 }).toEqual(expect.arrayContaining(['film-music', 'film-voice:1-0']));
    expect(clips.some(u => /\/film\/voice\/1-0-\w+\.mp3$/.test(u))).toBe(true);
    // The film's own mute button is the site's sound toggle.
    await expect(film.getByTestId('sound-toggle')).toHaveAttribute('aria-pressed', 'true');

    await page.getByTestId('film-play').click(); // pause
    await expect(film).toHaveAttribute('data-playing', 'false');
    const before = (await heard()).length;
    await page.waitForTimeout(1500);
    expect((await heard()).length).toBe(before);

    // A jump while playing: the narrator says that section's first line.
    await page.getByTestId('film-play').click();
    await page.getByTestId('film-chapters').getByRole('button', { name: /^Stealing/ }).click();
    await expect.poll(heard, { timeout: 8000 }).toContain('film-voice:7-0');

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
    await expect(film).toContainText('Okay, gifters!', { timeout: 20_000 });
    await page.waitForTimeout(2000);
    expect(await page.evaluate(() => (window as unknown as { heard: string[] }).heard)).toEqual([]);
    expect(clips).toEqual([]);

    // Turning sound on mid-film brings in the music and the line being said.
    await film.getByTestId('sound-toggle').click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { heard: string[] }).heard), { timeout: 8000 })
        .toEqual(expect.arrayContaining(['film-music', 'film-voice:1-0']));
});

test('the lobby section: gifters join, the host pastes a shop link, everyone readies (the host too), and the game counts itself in', async ({ page }) => {
    test.setTimeout(120_000);
    const shots = process.env.FILM_SHOTS; // a folder: saves a picture of each step, to look at
    const shot = async (name: string) => { if (shots) await page.getByTestId('orientation-film').screenshot({ path: `${shots}/${name}.png` }); };
    await page.goto('/how-to-play');
    const film = page.getByTestId('orientation-film');
    await page.getByTestId('film-chapters').getByRole('button', { name: /^The lobby/ }).click();
    const lobby = page.getByTestId('film-lobby');
    await expect(lobby).toBeVisible();
    // The host is first in; the start waits on more players.
    await expect(lobby.getByTestId('film-lobby-player')).toHaveCount(1);
    await expect(lobby.getByTestId('film-lobby-ready-button')).toHaveText('Add your gift first');
    await shot('1-host');
    // Everyone joins with the invite link.
    await expect(lobby.getByTestId('film-lobby-player')).toHaveCount(4, { timeout: 40_000 });
    // The host's own pointer copies the invite link.
    await expect(lobby.getByTestId('film-lobby-cursor')).toBeVisible();
    await expect(lobby).toContainText('Copied', { timeout: 10_000 });
    await shot('2-joined');
    // The host pastes a shop link: the shop's photo comes up, and the gift goes in.
    // Pasted, not typed: the whole link lands at once, with the keys shown by the field.
    await expect(lobby.getByTestId('film-lobby-paste')).toBeVisible({ timeout: 30_000 });
    await expect(lobby.getByTestId('gift-link')).toHaveValue('https://www.amazon.com/dp/B00006JSUA', { timeout: 2_000 });
    await shot('2b-paste');
    await expect(lobby.getByTestId('gift-link-preview')).toBeVisible({ timeout: 10_000 });
    await shot('3-shop-link');
    // The link is optional: it's cleared, a name typed by hand, and the wrapping picked by hand.
    await expect(lobby.getByTestId('film-lobby-name')).toHaveText('A very nice pan', { timeout: 20_000 });
    await expect(lobby.getByTestId('gift-link')).toHaveValue('');
    await expect(lobby.getByTestId('film-lobby-wrap-editor')).toHaveAttribute('data-open', 'true', { timeout: 5_000 });
    await shot('3b-manual');
    await expect(lobby.getByTestId('film-lobby-wrap')).toContainText('heavy shoebox · flat · rattles', { timeout: 10_000 });
    // Then the shop link goes back in, for the game.
    await expect(lobby.getByTestId('gift-link')).toHaveValue('https://www.amazon.com/dp/B00006JSUA', { timeout: 10_000 });
    await expect(lobby.getByTestId('film-lobby-name')).toHaveText('Cast iron skillet', { timeout: 5_000 });
    await expect(lobby.getByTestId('film-lobby-gifts')).toHaveText('3 / 4 gifts ready', { timeout: 15_000 });
    // Every gift is in; now everyone says they're ready, the host too. There's no Start button.
    await expect(lobby.getByTestId('film-lobby-ready-button')).toHaveText("I'm ready", { timeout: 45_000 });
    await expect(lobby.getByTestId('film-lobby-ready').first()).toBeVisible({ timeout: 15_000 });
    await shot('4a-readying');
    await expect(lobby.getByTestId('film-lobby-ready')).toHaveCount(3, { timeout: 15_000 });
    await expect(lobby.getByTestId('film-lobby-status')).toHaveText("Everyone else is ready. Press I'm ready and the game starts.");
    // The host readies last, and the game counts itself in.
    await expect(lobby.getByTestId('film-lobby-ready-button')).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
    await expect(lobby.getByTestId('film-lobby-ready')).toHaveCount(4);
    await expect(lobby.getByTestId('film-lobby-countdown')).toContainText("Everyone's ready! The game starts in");
    // Not set in stone: Ready again un-readies and stops the countdown.
    await expect(lobby.getByTestId('film-lobby-unready')).toHaveText('Not yet? Press Ready again to stop the countdown.');
    await expect(lobby.getByTestId('film-lobby-status')).toHaveCount(0);
    await shot('4-ready');
    await expect(film).toHaveAttribute('data-chapter', '3', { timeout: 30_000 });
    await expect(lobby).toHaveCount(0);
    // On the pile, the gift the viewer brought is pointed out (each gifter knows their own).
    await expect(film.getByTestId('film-mine')).toContainText('You brought this', { timeout: 10_000 });
    await shot('5-pile');
});

test('if something goes wrong: a stuck turn can go last or be marked away, the host sends a dropped player their own link back in, and a closed tab rejoins from the front page', async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto('/how-to-play');
    const film = page.getByTestId('orientation-film');
    await page.getByTestId('film-chapters').getByRole('button', { name: /^If something goes wrong/ }).click();
    const insert = film.getByTestId('film-insert');
    await expect(insert).toContainText('Gifter D has been up for 2:00. Keep things moving?', { timeout: 10_000 });
    await expect(film.getByTestId('film-stuck-last')).toHaveAttribute('data-lit', 'true', { timeout: 8_000 });
    if (process.env.FILM_SHOTS) await film.screenshot({ path: `${process.env.FILM_SHOTS}/11a-stuck.png` });
    await expect(film.getByTestId('film-stuck-away')).toHaveAttribute('data-lit', 'true', { timeout: 12_000 });
    await expect(film.getByTestId('film-seat-away')).toContainText('Away');
    await expect(insert).toContainText('The other players vote on their moves');
    await expect(insert).toContainText('Gifter D lost connection', { timeout: 15_000 });
    await expect(film.getByTestId('film-seat-away')).toContainText('Offline');
    await expect(film.getByTestId('film-relink')).toHaveText('Link copied', { timeout: 8_000 });
    if (process.env.FILM_SHOTS) await film.screenshot({ path: `${process.env.FILM_SHOTS}/11b-relink.png` });
    await expect(insert).toContainText('Gifter D is back', { timeout: 5_000 });
    await expect(film.getByTestId('film-seat-away')).toHaveCount(0);
    // Closed the tab: the front page's card, and Rejoin puts them back.
    await expect(insert).toContainText('Back to your game', { timeout: 8_000 });
    await expect(film.getByTestId('film-seat-away')).toContainText('Offline');
    await expect(film.getByTestId('film-rejoin')).toHaveAttribute('data-lit', 'true', { timeout: 10_000 });
    if (process.env.FILM_SHOTS) await film.screenshot({ path: `${process.env.FILM_SHOTS}/11c-rejoin.png` });
    await expect(film.getByTestId('film-seat-away')).toHaveCount(0);
});

test('the end: each opened gift says who brought it', async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto('/how-to-play');
    const film = page.getByTestId('orientation-film');
    await page.getByTestId('film-chapters').getByRole('button', { name: /^The end/ }).click();
    await expect(film.getByTestId('film-giver').first()).toBeVisible({ timeout: 40_000 });
    await expect(film.getByTestId('film-giver')).toHaveCount(4);
    await expect(film).toContainText('from Gifter C');
    if (process.env.FILM_SHOTS) await film.screenshot({ path: `${process.env.FILM_SHOTS}/10-givers.png` });
});

test('the shaking section: a player shakes a wrapped gift, it hops, and they are told how it feels', async ({ page }) => {
    test.setTimeout(60_000);
    await page.addInitScript(listen);
    await page.goto('/how-to-play');
    const film = page.getByTestId('orientation-film');
    await page.getByTestId('film-chapters').getByRole('button', { name: /^Shaking gifts/ }).click();
    const feel = film.getByTestId('film-shake-feel');
    await expect(feel).toContainText('Gifter A shook it', { timeout: 25_000 });
    await expect(feel).toContainText('It rattles: lots of little pieces.');
    // Gifter A's cursor is on the table, holding the gift it's shaking (a hand, like other players' cursors in the game).
    const cursor = film.getByTestId('film-cursor');
    await expect(cursor).toHaveAttribute('data-who', 'a');
    await expect(cursor).toHaveCSS('opacity', '1');
    if (process.env.FILM_SHOTS) await film.screenshot({ path: `${process.env.FILM_SHOTS}/5-shake.png` });
    // You hear it too (the game's shake sound), unless the sound is off.
    expect(await page.evaluate(() => (window as unknown as { heard: string[] }).heard)).toContain('shakeInside');
    // The feed in the corner says so too.
    await expect(film.getByTestId('film-blotter')).toContainText('Gifter A shook a gift');
    await expect(feel).toContainText('Something slides, then thuds.', { timeout: 25_000 });
});

test('the section bar scrubs: press or drag to any moment, and the arrow keys step through the film', async ({ page }) => {
    test.setTimeout(60_000);
    await page.goto('/how-to-play');
    const film = page.getByTestId('orientation-film');
    const bar = page.getByTestId('film-scrubber');
    const clockNow = async () => Number(await bar.getAttribute('aria-valuenow'));
    await bar.scrollIntoViewIfNeeded();
    const box = (await bar.boundingBox())!;
    const max = Number(await bar.getAttribute('aria-valuemax'));
    // Press halfway along: about halfway through the film, mid-section, held still.
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await expect.poll(async () => Math.abs((await clockNow()) - max / 2)).toBeLessThan(max * 0.1);
    const mid = await clockNow();
    // Drag toward the end, then let go: it stays there (the film was paused, so it stays paused).
    await page.mouse.move(box.x + box.width * 0.8, box.y + box.height / 2, { steps: 5 });
    await page.mouse.up();
    await expect.poll(clockNow).toBeGreaterThan(mid);
    const later = await clockNow();
    await expect(film).toHaveAttribute('data-playing', 'false');
    // The film is in a late section now (its title shows on the picture).
    expect(Number(await film.getAttribute('data-chapter'))).toBeGreaterThanOrEqual(7);
    // Keys: five seconds back.
    await bar.focus();
    await page.keyboard.press('ArrowLeft');
    await expect.poll(clockNow).toBe(later - 5);
    await page.keyboard.press('Home');
    await expect.poll(clockNow).toBe(0);
});

test("opens and steals play the game's own unwrapping and steal moments, sped up, inside the film", async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto('/how-to-play');
    const film = page.getByTestId('orientation-film');
    const box = async (sel: string) => (await film.getByTestId(sel).boundingBox())!;
    // Where the film is, on its own clock. It moves at most 100 ms a frame, so on a starved page (under
    // 10 frames a second) it runs slower than the wall clock: wait for its moments in its time.
    const filmMs = async () => Number(await film.getAttribute('data-ms'));
    const clearsBy = async (reveal: Locator, ms: number) => {
        await expect.poll(async () => (await reveal.count()) === 0 || (await filmMs()) > ms + 300, { timeout: 30_000 }).toBe(true);
        await expect(reveal).toHaveCount(0, { timeout: 2_000 });
    };
    const inside = async (sel: string) => {
        const frame = (await film.getByTestId('film-table').boundingBox())!;
        const b = await box(sel);
        expect(b.x).toBeGreaterThanOrEqual(frame.x - 1);
        expect(b.y).toBeGreaterThanOrEqual(frame.y - 1);
        expect(b.x + b.width).toBeLessThanOrEqual(frame.x + frame.width + 1);
        expect(b.y + b.height).toBeLessThanOrEqual(frame.y + frame.height + 1);
    };

    // Opening: the box unwraps and pops open with what's inside, then clears for the table.
    await page.getByTestId('film-chapters').getByRole('button', { name: /^Opening a gift/ }).click();
    const unwrap = film.getByTestId('unwrap-reveal');
    await expect(unwrap).toBeVisible({ timeout: 25_000 });
    await inside('unwrap-reveal');
    await expect(unwrap).toHaveAttribute('data-stage', 'open', { timeout: 5_000 });
    const opened = await filmMs();
    await expect(unwrap).toContainText('yodeling pickle', { ignoreCase: true });
    if (process.env.FILM_SHOTS) await film.screenshot({ path: `${process.env.FILM_SHOTS}/8-unwrap.png` });
    await clearsBy(unwrap, opened + 4_000); // the opened gift holds 4 s of the film

    // Stealing: the thief runs off with it at the table, then the banner says who stole what.
    await page.getByTestId('film-chapters').getByRole('button', { name: /^Stealing/ }).click();
    await expect(film.getByTestId('film-table')).toHaveAttribute('data-reactions', /b:steal\b/, { timeout: 25_000 });
    const steal = film.getByTestId('steal-reveal');
    await expect(steal).toBeVisible({ timeout: 5_000 });
    const stole = await filmMs();
    await inside('steal-reveal');
    await expect(steal).toContainText('Gifter B stole');
    await expect(steal).toContainText('Gifter A has been robbed.');
    await expect(film.getByTestId('film-blotter')).toContainText('Gifter B stole a Yodeling Pickle from Gifter A');
    await expect(steal).toHaveAttribute('data-stage', 'count', { timeout: 3_000 });
    // Paused after it lands (the reveal is drawn again from that moment), its round frame stays round.
    await page.getByTestId('film-play').click(); // pause
    const ratio = async () => {
        const b = await film.getByTestId('steal-reveal-gift').locator('> div').boundingBox();
        return b ? Math.round((b.width / b.height) * 100) / 100 : 0;
    };
    await expect.poll(ratio, { timeout: 3_000 }).toBe(1);
    await page.waitForTimeout(600);
    expect(await ratio()).toBe(1);
    await page.getByTestId('film-play').click(); // play on
    if (process.env.FILM_SHOTS) await film.screenshot({ path: `${process.env.FILM_SHOTS}/9-steal.png` });
    await clearsBy(steal, stole + 5_000); // a steal's banner holds 5 s of the film

    // Paused part way through one, then played again: it picks up where the film is.
    await page.getByTestId('film-chapters').getByRole('button', { name: /^If you are robbed/ }).click();
    await expect(unwrap).toBeVisible({ timeout: 25_000 });
    await film.getByTestId('film-table').click({ force: true });
    await expect(film).toHaveAttribute('data-playing', 'false');
    await film.getByTestId('film-table').click({ force: true });
    await expect(film).toHaveAttribute('data-playing', 'true');
    // (The paused one fades as the resumed one takes over.)
    await expect(unwrap.last()).toHaveAttribute('data-stage', 'open', { timeout: 5_000 });
    await expect(unwrap.last()).toContainText('Chia Pet');
});
