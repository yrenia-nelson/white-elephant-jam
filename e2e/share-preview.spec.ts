import { test, expect } from '@playwright/test';

// A shared link shows a picture (Teams, Slack, iMessage…): the page says where it is, and it's there.
test('a shared link has a preview picture', async ({ page, request }) => {
    await page.goto('/');
    const meta = (p: string) => page.locator(`meta[property="${p}"]`).getAttribute('content');
    const image = await meta('og:image');
    expect(image).toMatch(/^https:\/\/.+\/og-image\.jpg(\?v=\d+)?$/);
    expect(await meta('og:title')).toBe('White Elephant Jam');
    expect(await meta('og:image:width')).toBe('1200');
    expect(await meta('og:image:height')).toBe('630');
    // (Served from this build: the full address is production's, so ask for the same path here.)
    const res = await request.get(new URL(image!).pathname);
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toContain('image/jpeg');
    expect((await res.body()).length).toBeLessThan(300_000);
});
