import { expect, type Page } from '@playwright/test';

// Each look gives up quickly: a button or gift can go (the move went through, the turn passed) between
// one look and the next, and Playwright would otherwise wait for it to come back, for good.
const LOOK = 1000;
/**
 * How long a click on Unwrap or Steal gets. On CI, five live 3D tables on one machine can take 3-5 s to
 * take a click in (it was sent; the page is busy drawing everyone's reveal). Giving up sooner only
 * costs more: the fallback check, then a retry on another gift (~18 s lost once, and the 5-player games
 * ran out of time).
 */
const ACT = 10_000;

/**
 * Playing a turn on the table: tap a gift (in the pile, or in front of someone), then use the action
 * bar under the table. Shared by the specs so none of them depend on where gifts are drawn.
 */
// Selected by a click on the gift itself, whatever its shape (a flat gift is drawn low in its box, so
// "click the middle of the box" can land on the table). table.spec.ts covers real taps.
const selectGift = async (_page: Page, gift: ReturnType<Page['getByTestId']>) => {
    if ((await gift.getAttribute('aria-pressed', { timeout: LOOK }).catch(() => null)) !== 'true') await gift.dispatchEvent('click', undefined, { timeout: LOOK });
};

/** Unwraps a gift from the pile if this player can; true if they did. */
export async function tryUnwrapFromTable(page: Page): Promise<boolean> {
    const pile = page.getByTestId('table-wrapped-gift');
    const before = await pile.count();
    if (before === 0) return false;
    try {
        await selectGift(page, pile.first());
        const unwrap = page.getByTestId('table-unwrap');
        if (!(await unwrap.isEnabled({ timeout: LOOK }))) return false;
        await unwrap.click({ timeout: ACT });
        haveItOpenedForYou(page);
        return true;
    } catch {
        // A click can go through and still time out on a starved machine (it was sent, but didn't
        // report back in time): if the pile is one smaller, it did unwrap.
        await page.waitForTimeout(250);
        const did = (await pile.count()) < before;
        if (did) haveItOpenedForYou(page);
        return did;
    }
}

/** Steals (or, on the final turn, swaps for) the first opened gift this player is allowed to take. */
export async function tryStealFromTable(page: Page): Promise<boolean> {
    const opened = page.getByTestId('table-opened-gift');
    const n = await opened.count();
    for (let i = 0; i < n; i++) {
        try {
            const gift = opened.nth(i);
            const id = await gift.getAttribute('data-gift-id', { timeout: LOOK });
            await selectGift(page, gift);
            const steal = page.getByTestId('table-steal');
            if (await steal.isEnabled({ timeout: LOOK })) {
                // A click can go through and still time out on a starved machine (it was sent, but didn't
                // report back in time): it stole if the gift is now this player's. (Not "Steal is off
                // now": it is off while a gift is being opened too, and that once passed for a steal.)
                await steal.click({ timeout: ACT }).catch(async () => {
                    const mine = page.locator(`[data-testid="table-opened-gift"][data-gift-id="${id}"]`);
                    await expect(mine).toHaveAttribute('aria-label', /^Your gift/, { timeout: 3000 });
                });
                return true;
            }
        } catch {
            // It moved (someone else's turn ended): try the next one.
        }
    }
    return false;
}

/**
 * Unwraps from the pile, or fails the test. Retries for a while: on a busy machine the turn (and so
 * the Unwrap button) can arrive a moment after the gift is selected (on CI, over 10 s once).
 */
export async function unwrapFromTable(page: Page, timeoutMs = 20000) {
    const pile = page.getByTestId('table-wrapped-gift');
    const before = await pile.count();
    for (const start = Date.now(); Date.now() - start < timeoutMs;) {
        if (await tryUnwrapFromTable(page)) return;
        if ((await pile.count()) < before) {
            // (A timed-out click's unwrap showed up only after that try gave up on it.)
            haveItOpenedForYou(page);
            return;
        }
        await page.waitForTimeout(250);
    }
    throw new Error('Could not unwrap a gift from the table');
}

/**
 * The one opening it gets to rip it open themselves (3D only): the reveal waits at the bow and the
 * paper for them, and so does everyone else's (it follows theirs). Tests that aren't about that have
 * it done for them as soon as the button shows (not waited on: it may never show, without 3D).
 */
export function haveItOpenedForYou(page: Page) {
    void page.getByTestId('unwrap-rip-auto').click({ timeout: 8000 }).catch(() => undefined);
}
