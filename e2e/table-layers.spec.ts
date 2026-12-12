import { test, expect, type Page } from '@playwright/test';

/**
 * What's drawn on top of what on the table: other players' pointers, their faint waiting dots and
 * their taps sit over the table, but under the cards and windows on it, so a pointer never covers
 * what a card says (it covered "You shook it" and the Boomerang! window). boomerang.spec.ts checks
 * the Boomerang! window the same way when it comes up.
 */

type StateLite = { status: string; activePlayerId: string | null; turnStartedAt: number; events: unknown[] };
type WejWindow = Window & { __wejNet: { send: (m: unknown) => void; lastState?: StateLite; me?: string } };
const lastState = (page: Page) => page.evaluate(() => (window as unknown as WejWindow).__wejNet.lastState ?? null);

/** The highest pointer or tap on the table, and the z-index of the given card (computed, as drawn). */
const pointerLayers = (page: Page, cardTestId: string) => page.evaluate(id => {
    const z = (el: Element) => Number(getComputedStyle(el).zIndex) || 0;
    const pointers = Array.from(document.querySelectorAll('[data-testid="remote-cursor"],[data-testid="tap-ripple"]'));
    const card = document.querySelector(`[data-testid="${id}"]`);
    return { pointers: pointers.length, top: Math.max(0, ...pointers.map(z)), card: card ? z(card) : null };
}, cardTestId);

test('other players\' pointers and taps stay under the "You shook it" card', async ({ browser }) => {
    test.setTimeout(120_000);
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await ctx.addInitScript(() => { (window as unknown as { __wejNet: unknown }).__wejNet = {}; });
    const page = await ctx.newPage();
    try {
        await page.goto('/');
        await page.getByTestId('demo-play').click();
        await expect(page.getByTestId('table-view')).toBeVisible({ timeout: 20_000 });
        const me = await page.evaluate(() => (window as unknown as WejWindow).__wejNet.me);
        // Hurry the bots along to your turn (the host's Pick now).
        let picked = '';
        await expect.poll(async () => {
            const s = await lastState(page);
            if (!s || s.status !== 'PLAYING') return false;
            if (s.activePlayerId === me) return true;
            const key = `${s.activePlayerId}:${s.events.length}`;
            if (s.activePlayerId && key !== picked) {
                picked = key;
                await page.evaluate(m => (window as unknown as WejWindow).__wejNet.send(m), { type: 'PICK_NOW', targetPlayerId: s.activePlayerId, turnStartedAt: s.turnStartedAt });
            }
            return false;
        }, { timeout: 90_000, intervals: [500] }).toBe(true);

        // Shake a gift: its card shows over the table while the bots' pointers wait around it.
        await page.getByTestId('table-wrapped-gift').first().dispatchEvent('click');
        await page.getByTestId('table-shake').click();
        await expect(page.getByTestId('shake-feel').last()).toBeVisible();
        await expect(page.locator('[data-testid="remote-cursor"]').first()).toBeAttached({ timeout: 15_000 });
        const layers = await pointerLayers(page, 'shake-feel');
        expect(layers.pointers).toBeGreaterThan(0);
        expect(layers.card).not.toBeNull();
        expect(layers.top).toBeGreaterThan(10); // still over the table and the "yours" marker
        expect(layers.top).toBeLessThan(layers.card!);
    } finally {
        await ctx.close();
    }
});
