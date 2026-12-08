import { test, expect, type Page } from '@playwright/test';

// Steals that don't all look the same (shared/stealFlair.ts), in the dev room: each show on the splash,
// the kicker line, the quick-fire steals (the snatch as a tiny game: the getaway picks which), and the table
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

// Quick-fire steals: the snatch by hand is a word and a drag (the getaway says which word), and easy:
// a flick, a drag any way, or a tap takes it.
const GAMES = [
    ['sprint', 'swipe', 'SWIPE IT!', 'flick'],
    ['skid', 'skid', 'SKID!', 'drag'],
    ['stagger', 'heave', 'HEAVE!', 'tap'],
    ['bowl', 'flick', 'BOWL!', 'flick'],
    ['moonwalk', 'slide', 'SLIDE!', 'drag'],
    ['tiptoe', 'yank', 'Snatch it!', 'drag'],
] as const;

for (const [getaway, game, call, how] of GAMES) {
    test(`a quick-fire steal: ${call} (${getaway}), won with a ${how}`, async ({ page }) => {
        const frame = await open(page, { screen: 'steal', stealTug: true, stealMe: 'thief', stealGetaway: getaway, stealShow: 'plain', speed: 1 });
        const pad = frame.getByTestId('steal-tug-pad');
        await expect(pad).toBeVisible({ timeout: 6000 });
        await expect(pad).toHaveAttribute('data-game', game);
        await expect(frame.getByTestId('steal-tug')).toContainText(call);
        await shot(page, `game-${game}`);
        const box = (await pad.boundingBox())!;
        const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
        if (how === 'tap') await page.mouse.click(cx, cy);
        else {
            // A flick (short, let go) or a drag all the way: any way at all.
            const far = how === 'flick' ? 60 : 200;
            await page.mouse.move(cx, cy);
            await page.mouse.down();
            for (let k = 1; k <= 6; k++) await page.mouse.move(cx - (far * k) / 6, cy - (far * k) / 12);
            await page.mouse.up();
        }
        // Won: it's snatched, and on it goes to the banner.
        const reveal = frame.getByTestId('steal-reveal');
        await expect(reveal).toHaveAttribute('data-tug', 'off', { timeout: 4000 });
        await expect(frame.getByTestId('sting')).toHaveText(/\S/, { timeout: 3000 });
        await expect(frame.getByTestId('steal-reveal-headline')).toHaveText('You stole a yodeling pickle.', { timeout: 6000 });
    });
}

test('the table acts out a pinned look: bowled at, the crowd snapping photos', async ({ page }) => {
    const frame = await open(page, { screen: 'table', labPlayers: 6, labOpened: 3, stealGetaway: 'bowl', stealCrowd: 'photo', stealHeat: 2, labSeat: 'watcher' });
    await expect(frame.getByTestId('table-lab')).toHaveAttribute('data-players', '6');
    // (The splash plays over the table in a game; hidden for the pictures, to see the table under it.)
    if (process.env.STEAL_SHOTS) await frame.locator('body').evaluate(b => { const st = document.createElement('style'); st.textContent = '[data-testid=steal-reveal]{visibility:hidden}'; b.append(st); });
    await page.getByTestId('dev-lab-steal-others').click();
    const canvas = frame.getByTestId('table-canvas');
    await expect(canvas).toHaveAttribute('data-steal-flair', /^bowl bowled photo heat2/, { timeout: 8000 });
    // Pictures as it goes: the ball rolling, then the grab (bowled over, phones out), then the getaway.
    for (const [ms, name] of [[150, 'rolling'], [350, 'grab'], [500, 'getaway']] as const) {
        await page.waitForTimeout(ms);
        if (process.env.STEAL_SHOTS) await canvas.screenshot({ path: `${process.env.STEAL_SHOTS}/table-bowl-${name}.png` });
    }
    await expect(canvas).toHaveAttribute('data-reactions', /:steal\b.*:robbed\b.*:photo\b/, { timeout: 5000 });
    // The splash matches the table.
    await expect(frame.getByTestId('steal-reveal')).toHaveAttribute('data-show', 'strike');
    await expect(frame.getByTestId('steal-reveal')).toHaveAttribute('data-getaway', 'bowl');
});

test('with reduced motion: the words and the outcome, still, no flying pins or rolling balls', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const frame = await open(page, { screen: 'steal', stealShow: 'strike', stealGetaway: 'bowl', stealKicker: 'host', stealHeat: 3 });
    await expect(frame.getByTestId('steal-reveal-headline')).toHaveText('Bea stole a yodeling pickle.', { timeout: 4000 });
    await expect(frame.getByTestId('steal-reveal-kicker')).toHaveText(/Robbing the host!/);
    await expect(frame.getByTestId('steal-show-words')).toHaveText('STRIKE!');
    await expect(frame.getByTestId('steal-ball')).toHaveCount(0);
    await expect(frame.getByTestId('steal-trail')).toHaveCount(0);
});
