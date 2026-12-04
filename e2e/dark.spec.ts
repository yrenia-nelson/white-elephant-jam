import { test, expect, type Page } from '@playwright/test';
import { answerOnPage } from './lobby';

// Dark mode follows the system setting. Dark Reader (the browser extension) turns itself off on a
// page whose root computed `color-scheme` is exactly `dark` (its src/inject/detector.ts), so that
// is checked here along with the meta tag and the page colour.

test.use({ colorScheme: 'dark' });

const PLAYER_NAME_INPUT = 'input[placeholder="e.g. Jolly Nick"]';
const BOARD_TITLE = 'h2:has-text("White Elephant")';

/** Relative luminance (WCAG) of a computed `rgb(...)` colour. */
async function luminance(page: Page, selector: string, prop: 'backgroundColor' | 'color' = 'backgroundColor') {
    return page.evaluate(([sel, p]) => {
        const v = getComputedStyle(document.querySelector(sel)!)[p as 'color'];
        const [r, g, b] = v.match(/[\d.]+/g)!.slice(0, 3).map(Number).map(c => {
            const s = c / 255;
            return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    }, [selector, prop] as const);
}

test('dark system setting: dark page, color-scheme meta, and a root Dark Reader reads as dark', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('meta[name="color-scheme"]')).toHaveAttribute('content', 'light dark');
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)).toBe('dark');
    expect(await luminance(page, 'body')).toBeLessThan(0.05);
    // Dark Reader's own opt-out, set only while the system is dark.
    await expect(page.locator('meta[name="darkreader-lock"]')).toHaveCount(1);
    // The start page's panel is dark too, with light text on it.
    await expect(page.locator(PLAYER_NAME_INPUT)).toBeVisible();
    expect(await luminance(page, 'body', 'color')).toBeGreaterThan(0.6);
    await page.waitForTimeout(1000); // the panel fades in
    await page.screenshot({ path: 'test-results/dark/landing.png', fullPage: true });
});

test('light system setting is unchanged: white page, root color-scheme light', async ({ browser }) => {
    const context = await browser.newContext({ colorScheme: 'light' });
    const page = await context.newPage();
    await page.goto('/');
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)).toBe('light');
    await expect(page.locator('meta[name="darkreader-lock"]')).toHaveCount(0);
    // Switching the system to dark while the page is open adds the lock, and back removes it.
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(page.locator('meta[name="darkreader-lock"]')).toHaveCount(1);
    await page.emulateMedia({ colorScheme: 'light' });
    await expect(page.locator('meta[name="darkreader-lock"]')).toHaveCount(0);
    expect(await luminance(page, 'body')).toBeGreaterThan(0.9);
    await context.close();
});

test('dark screenshots: info pages, film, lobby, game, reveal, end', async ({ page }) => {
    test.setTimeout(90000);
    await page.setViewportSize({ width: 1280, height: 900 });

    await page.goto('/about');
    await page.screenshot({ path: 'test-results/dark/about.png', fullPage: true });
    await page.goto('/how-to-play');
    await page.screenshot({ path: 'test-results/dark/how-to-play.png', fullPage: true });
    await page.getByTestId('film-play').click();
    await page.waitForTimeout(7000);
    await page.getByTestId('orientation-film').screenshot({ path: 'test-results/dark/film.png' });

    await page.goto('/');
    await page.getByTestId('demo-as-guest').click();
    await expect(page.locator('h2:has-text("Game Lobby")')).toBeVisible();
    await page.screenshot({ path: 'test-results/dark/lobby.png', fullPage: true });

    await page.goto('/');
    await page.fill(PLAYER_NAME_INPUT, 'Robin');
    await page.getByTestId('demo-play').click();
    await expect(page.locator(BOARD_TITLE)).toBeVisible({ timeout: 15000 });
    await page.waitForTimeout(1500);
    await page.screenshot({ path: 'test-results/dark/game.png', fullPage: true });
    const reveal = page.getByTestId('unwrap-reveal-description').last();
    await expect(reveal.last()).toBeVisible({ timeout: 45000 }); // a bot looks over a few gifts first
    await page.waitForTimeout(600);
    await page.screenshot({ path: 'test-results/dark/reveal.png' });
    await page.waitForTimeout(4000);
    await page.screenshot({ path: 'test-results/dark/game-later.png', fullPage: true });

    await page.getByTestId('how-it-works').first().click();
    await expect(page.getByTestId('how-it-works-dialog')).toBeVisible();
    await page.waitForTimeout(600);
    await page.screenshot({ path: 'test-results/dark/how-it-works.png' });
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'Host tools' }).click();
    await page.screenshot({ path: 'test-results/dark/host-tools.png' });
    await page.getByRole('button', { name: 'End Game' }).click();
    await answerOnPage(page);
    await expect(page.getByText('The Exchange is Complete!')).toBeVisible();
    await page.waitForTimeout(1500);
    await page.screenshot({ path: 'test-results/dark/end.png', fullPage: true });
});

test('dark screenshots: phone drawer, turn timer, watching, player menu, personal link', async ({ page, browser }) => {
    test.setTimeout(90000);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await page.fill(PLAYER_NAME_INPUT, 'Robin');
    await page.getByTestId('demo-play').click();
    await expect(page.locator(BOARD_TITLE)).toBeVisible({ timeout: 15000 });
    await page.waitForTimeout(1500);
    await page.screenshot({ path: 'test-results/dark/phone-game.png' });
    await page.getByTestId('drawer-open').click();
    await page.waitForTimeout(800);
    await page.screenshot({ path: 'test-results/dark/phone-drawer.png' });

    await page.setViewportSize({ width: 1280, height: 900 });
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Host tools' }).click();
    await page.getByTestId('turn-timer-select').selectOption(String(60_000));
    await page.getByRole('button', { name: 'Host tools' }).click();
    await page.waitForTimeout(1500);
    await page.screenshot({ path: 'test-results/dark/turn-timer.png' });

    // A real lobby, with someone watching it.
    const context = await browser.newContext({ colorScheme: 'dark', viewport: { width: 1100, height: 900 } });
    try {
        const host = await context.newPage();
        await host.goto('/');
        await host.fill(PLAYER_NAME_INPUT, 'Robin');
        await host.click('button:has-text("Create New Game")');
        await expect(host.locator('h2:has-text("Game Lobby")')).toBeVisible();
        const watcherContext = await browser.newContext({ colorScheme: 'dark', viewport: { width: 1100, height: 900 } });
        const watcher = await watcherContext.newPage();
        await watcher.goto(host.url());
        await watcher.getByTestId('watch-game').click();
        await expect(watcher.getByTestId('watching-banner')).toBeVisible();
        await watcher.waitForTimeout(800);
        await watcher.screenshot({ path: 'test-results/dark/watching.png' });
        await watcherContext.close();

        await host.getByTestId('my-seat-link').click();
        await expect(host.getByTestId('seat-link-dialog')).toBeVisible();
        await host.waitForTimeout(600);
        await host.screenshot({ path: 'test-results/dark/seat-link.png' });
    } finally {
        await context.close();
    }
});
