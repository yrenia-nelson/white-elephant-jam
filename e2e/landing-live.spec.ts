import { test, expect } from '@playwright/test';
import { HEADLINE, HEADLINE_PARTS, FAQ, WIKIPEDIA_URL } from '../src/components/landingCopy';

// The front page: what this is (a headline in the words people search for), a demo game playing
// beside the form, silent, and how it works below. An invite gets just the form.

test('the front page says what it is, with a demo game playing beside the form', async ({ page }) => {
    test.setTimeout(60_000);
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(HEADLINE.replace(HEADLINE_PARTS.link, `${HEADLINE_PARTS.link} (Wikipedia, opens in a new tab)`));
    await expect(page.getByTestId('headline-wikipedia')).toHaveAttribute('href', WIKIPEDIA_URL);
    await expect(page.getByTestId('landing-hero')).toContainText('Dirty Santa');
    await expect(page.getByTestId('landing-about')).toContainText(FAQ[0].q);

    // The game plays (silently: the film's sound never starts), and it's left out of the accessibility tree.
    const live = page.getByTestId('live-table');
    await expect(live).toHaveAttribute('data-playing', 'true', { timeout: 20_000 });
    await expect(live).toHaveAttribute('aria-hidden', 'true');
    const at = Number(await live.getAttribute('data-ms'));
    await expect.poll(async () => Number(await live.getAttribute('data-ms')), { timeout: 10_000 }).toBeGreaterThan(at + 500);
    await expect(live.getByTestId('film-caption')).toHaveCount(0);
    await expect(live.getByTestId('film-play')).toHaveCount(0);

    // Off screen it holds still.
    await page.getByTestId('landing-about').scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await expect(live).toHaveAttribute('data-playing', 'false');
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(live).toHaveAttribute('data-playing', 'true');

    // The players go by first names, in the feed too.
    await expect(live).toContainText('Priya');
    await expect(live).not.toContainText('Gifter A');
});

test('under Reduce Motion the demo game holds still', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    const live = page.getByTestId('live-table');
    await expect(live).toHaveAttribute('data-playing', 'false', { timeout: 20_000 });
    const at = await live.getAttribute('data-ms');
    await page.waitForTimeout(1000);
    await expect(live).toHaveAttribute('data-ms', at!);
});

test('an invite gets just the form', async ({ page }) => {
    await page.goto('/?game=abc1234');
    await expect(page.getByTestId('invite-detected')).toBeVisible();
    await expect(page.getByTestId('landing-hero')).toHaveCount(0);
    await expect(page.getByTestId('landing-about')).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('White Elephant Jam');
});

test('the page itself carries the words, for crawlers that run no scripts', async ({ request }) => {
    const html = await (await request.get('/')).text();
    expect(html).toContain(`<h1>${HEADLINE_PARTS.before}<a href="${WIKIPEDIA_URL}">${HEADLINE_PARTS.link}</a>${HEADLINE_PARTS.after}</h1>`);
    expect(html).toContain('Dirty Santa');
    for (const f of FAQ) expect(html).toContain(f.q);
});
