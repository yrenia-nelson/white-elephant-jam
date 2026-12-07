import { test, expect, type Page } from '@playwright/test';

// Steals that don't all look the same (shared/stealFlair.ts), in the dev room: each show on the splash,
// the kicker line, the snatch's microgames (WarioWare style: the getaway picks which), and the table
// acting out a pinned look. STEAL_SHOTS=<folder> saves a picture of each.

const open = async (page: Page, settings: object) => {
    await page.setViewportSize({ width: 1280, height: 1150 });
    await page.goto('/dev');
    await page.evaluate(s => localStorage.setItem('white_elephant_devroom', JSON.stringify(s)), settings);
    await page.reload();
    return page.frameLocator('[data-testid="dev-frame"]');
};
const shot = async (page: Page, name: string) => {
    const dir = process.env.STEAL_SHOTS;
    if (dir) await page.getByTestId('dev-frame').screenshot({ path: `${dir}/${name}.png` });
};

const SHOWS = [
    // [show, start at (ms), the words it shows]
    ['strike', 4060, /STRIKE!/],
    ['yoink', 4060, /YOINK!/],
    // (These two show before the snatch, a short while: slowed down to see them.)
    ['heist', 400, /JOB/],
    ['nature', 400, /in the wild/],
    ['replay', 1300, /REPLAY/],
    ['news', 1800, /BREAKING/],
    ['wanted', 2400, /WANTED/],
] as const;

for (const [show, at, words] of SHOWS) {
    test(`the steal splash plays the ${show} show, and still says who took what`, async ({ page }) => {
        const frame = await open(page, { screen: 'steal', stealShow: show, stealGetaway: show === 'strike' ? 'bowl' : 'sprint', startAt: at, speed: show === 'heist' || show === 'nature' || show === 'strike' || show === 'yoink' ? 0.25 : 1, stealHeat: show === 'replay' ? 3 : 0 });
        const reveal = frame.getByTestId('steal-reveal');
        await expect(reveal).toHaveAttribute('data-show', show);
        await expect(frame.getByTestId('steal-show-words')).toHaveText(words, { timeout: 4000 });
        await page.waitForTimeout(250);
        await shot(page, `show-${show}`);
        // The banner still lands, uncovered: who stole what from whom.
        await expect(frame.getByTestId('steal-reveal-headline')).toHaveText('Bea stole a yodeling pickle.', { timeout: 12000 });
        await expect(frame.getByTestId('steal-reveal-robbed')).toHaveText('Ann has been robbed.');
    });
}

test('a revenge steal says so; a hot one smokes; a pocket-sized one is pocketed', async ({ page }) => {
    const frame = await open(page, { screen: 'steal', stealShow: 'plain', stealKicker: 'revenge', stealHeat: 3, stealGag: 'pocket', stealCrowd: 'popcorn', startAt: 1700 });
    await expect(frame.getByTestId('steal-reveal-kicker')).toHaveText("It's personal.", { timeout: 4000 });
    await expect(frame.getByTestId('steal-reveal-heat')).toHaveAttribute('data-heat', '3');
    await expect(frame.getByTestId('steal-reveal-pocketed')).toBeVisible();
    await expect(frame.getByTestId('steal-crowd')).toHaveAttribute('data-crowd', 'popcorn');
    await page.waitForTimeout(900);
    await shot(page, 'kicker-revenge-hot-pocket');
});

test('the steal that locks it: a victory dance and its kicker', async ({ page }) => {
    const frame = await open(page, { screen: 'steal', stealsLeft: 0, stealDance: true, stealKicker: 'locks', stealShow: 'plain', startAt: 2300 });
    await expect(frame.getByTestId('steal-reveal-kicker')).toHaveText(/for keeps\. Victory dance!/, { timeout: 4000 });
    await expect(frame.getByTestId('steal-reveal-lock')).toBeVisible();
    await page.waitForTimeout(900);
    await shot(page, 'kicker-locks');
});

// The snatch by hand is a microgame: the getaway says which, the word says what to do.
const GAMES = [
    ['sprint', 'mash', 'MASH!'],
    ['skid', 'stop', 'STOP!'],
    ['stagger', 'heave', 'HEAVE!'],
    ['bowl', 'flick', 'BOWL!'],
    ['moonwalk', 'slide', 'SLIDE!'],
    ['tiptoe', 'yank', 'Snatch it!'],
] as const;

for (const [getaway, game, call] of GAMES) {
    test(`the snatch as a microgame: ${call} (${getaway})`, async ({ page }) => {
        const frame = await open(page, { screen: 'steal', stealTug: true, stealMe: 'thief', stealGetaway: getaway, stealShow: 'plain', speed: 1 });
        const pad = frame.getByTestId('steal-tug-pad');
        await expect(pad).toBeVisible({ timeout: 6000 });
        await expect(pad).toHaveAttribute('data-game', game);
        await expect(frame.getByTestId('steal-tug')).toContainText(call);
        await shot(page, `game-${game}`);
        const box = (await pad.boundingBox())!;
        const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
        const reveal = frame.getByTestId('steal-reveal');
        if (game === 'mash') {
            for (let i = 0; i < 10; i++) { await page.mouse.click(cx, cy); await page.waitForTimeout(60); }
        } else if (game === 'stop') {
            // Tap away till it's in the gold (a miss is only a near thing).
            for (let i = 0; i < 40 && (await reveal.getAttribute('data-tug')) === 'on'; i++) { await page.mouse.click(cx, cy); await page.waitForTimeout(90); }
        } else if (game === 'heave') {
            await page.mouse.move(cx, cy);
            await page.mouse.down();
            await page.waitForTimeout(1700);
            await page.mouse.up();
        } else if (game === 'yank') {
            await page.mouse.click(cx, cy);
        } else {
            // Flick it at them (left), or slide it back (right).
            const dx = game === 'flick' ? -120 : 200;
            await page.mouse.move(cx, cy);
            await page.mouse.down();
            for (let k = 1; k <= 8; k++) await page.mouse.move(cx + (dx * k) / 8, cy);
            await page.mouse.up();
        }
        // Won: it's snatched, and on it goes to the banner.
        await expect(reveal).toHaveAttribute('data-tug', 'off', { timeout: 4000 });
        await expect(frame.getByTestId('steal-reveal-headline')).toHaveText('You stole a yodeling pickle.', { timeout: 6000 });
    });
}

test('the table acts out a pinned look: bowled at, the crowd snapping photos', async ({ page }) => {
    const frame = await open(page, { screen: 'table', labPlayers: 6, labOpened: 3, stealGetaway: 'bowl', stealCrowd: 'photo', stealHeat: 2 });
    await expect(frame.getByTestId('table-lab')).toHaveAttribute('data-players', '6');
    await page.getByTestId('dev-lab-steal-others').click();
    const canvas = frame.getByTestId('table-canvas');
    await expect(canvas).toHaveAttribute('data-steal-flair', /^bowl bowled photo heat2/, { timeout: 8000 });
    await expect(canvas).toHaveAttribute('data-reactions', /:steal\b.*:robbed\b.*:photo\b/, { timeout: 5000 });
    // The splash matches the table.
    await expect(frame.getByTestId('steal-reveal')).toHaveAttribute('data-show', 'strike');
    await expect(frame.getByTestId('steal-reveal')).toHaveAttribute('data-getaway', 'bowl');
});
