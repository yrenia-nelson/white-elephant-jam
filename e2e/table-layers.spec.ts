import { test, expect } from '@playwright/test';
import { labGame } from '../src/dev/labGame';
import { scriptedTable } from './scriptedTable';

/**
 * What's drawn on top of what on the table: other players' pointers, their faint waiting dots and
 * their taps sit over the table, but under the cards and windows on it, so a pointer never covers
 * what a card says (it covered "You shook it" and the Boomerang! window). boomerang.spec.ts checks
 * the Boomerang! window the same way when it comes up.
 */

test('other players\' pointers and taps stay under the "You shook it" card', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    const game = labGame(5, 0);
    game.activePlayerId = 'p0';
    game.currentPlayerIndex = 0;
    await scriptedTable(page, game);
    await page.getByTestId('table-wrapped-gift').first().dispatchEvent('click');

    // The other player taps as the shake result comes in. Read all three layers together:
    // waiting for a random bot to move could outlast the entire shake card.
    const layers = page.waitForFunction(() => {
        const z = (id: string) => {
            const el = document.querySelector(`[data-testid="${id}"]`);
            if (!el || !el.getClientRects().length || getComputedStyle(el).visibility === 'hidden') return null;
            return Number(getComputedStyle(el).zIndex);
        };
        const pointer = z('remote-cursor'), tap = z('tap-ripple'), card = z('shake-feel');
        return pointer !== null && tap !== null && card !== null ? { pointer, tap, card } : null;
    });
    const [seen] = await Promise.all([layers, page.getByTestId('table-shake').click()]);
    const { pointer, tap, card } = (await seen.jsonValue())!;
    for (const layer of [pointer, tap]) {
        expect(layer).toBeGreaterThan(10); // over the table and the "yours" marker
        expect(layer).toBeLessThan(card);
    }
});
