import { test, expect, type Page } from '@playwright/test';
import { readyUp, startGame } from './lobby';

// Whoever's up strolls round the table after their pointer while they choose: on their own screen and on
// everyone else's (their pointer is shared as they hover, and each screen walks their figure after it).

const PLAYER_NAME_INPUT = 'input[placeholder="e.g. Jolly Nick"]';
const GIFT_INPUT = 'input[placeholder="e.g. A mystery cactus"]';
const LOBBY_TITLE = 'h2:has-text("Game Lobby")';
const myTurn = (p: Page) => p.getByText('Your Turn!').isVisible().catch(() => false);
type XZ = { x: number; z: number };

/** Where a player's figure stands on this page (seats are numbered in the order of their name tags). */
const figureOf = async (p: Page, name: string) => {
    const seat = (await p.getByTestId('table-seat').evaluateAll(els => els.map(e => e.getAttribute('data-player-name')))).indexOf(name);
    expect(seat).toBeGreaterThanOrEqual(0);
    return p.evaluate(i => (window as unknown as { __pawnAt: (who: number) => XZ }).__pawnAt(i), seat);
};

test("whoever's up walks round the table after their real pointer, and the others see them go", async ({ browser }) => {
    test.setTimeout(90_000);
    const contexts = await Promise.all([1, 2].map(() => browser.newContext({ viewport: { width: 1100, height: 900 } })));
    try {
        const [a, b] = await Promise.all(contexts.map(c => c.newPage()));
        await a.goto('/');
        await a.fill(PLAYER_NAME_INPUT, 'Robin');
        await a.click('button:has-text("Create New Game")');
        await expect(a.locator(LOBBY_TITLE)).toBeVisible();
        await b.goto(a.url());
        await b.fill(PLAYER_NAME_INPUT, 'Sam');
        await b.click('button:has-text("Join"):not([data-testid="demo-as-guest"])');
        await expect(b.locator(LOBBY_TITLE)).toBeVisible();
        for (const [p, g] of [[a, 'a cast iron skillet'], [b, 'fuzzy socks']] as const) {
            await p.fill(GIFT_INPUT, g);
            await p.click('button:has-text("Add to Pile")');
            await readyUp(p);
        }
        await startGame(a);
        for (const p of [a, b]) {
            await expect(p.getByTestId('table-canvas')).toHaveAttribute('data-settled', 'true', { timeout: 15000 });
            await p.getByTestId('table-canvas').scrollIntoViewIfNeeded();
        }
        await expect.poll(async () => (await myTurn(a)) || (await myTurn(b)), { timeout: 15000 }).toBe(true);
        const [up, other] = (await myTurn(a)) ? [a, b] : [b, a];
        const upName = up === a ? 'Robin' : 'Sam';
        await expect.poll(() => up.evaluate(() => typeof (window as unknown as { __pawnAt?: unknown }).__pawnAt)).toBe('function');
        const otherName = up === a ? 'Sam' : 'Robin';
        const homeHere = await figureOf(up, upName), homeThere = await figureOf(other, upName);
        const otherHome = await figureOf(other, otherName);

        // Over the table's far left, as they see it (they sit up front): round to there they go.
        const box = (await up.getByTestId('table-canvas').boundingBox())!;
        const [hw, hd] = (await up.getByTestId('table-canvas').getAttribute('data-table'))!.split(' ').map(Number);
        const until = Date.now() + 8000;
        let far = 0, farThere = 0;
        for (let i = 0; Date.now() < until && (far < 1.5 || farThere < 1.5); i++) {
            // (A little wiggle: the pointer is shared as it moves.)
            await up.mouse.move(box.x + box.width * (0.22 + (i % 2) * 0.02), box.y + box.height * 0.38, { steps: 3 });
            await up.waitForTimeout(120);
            const here = await figureOf(up, upName), there = await figureOf(other, upName);
            far = Math.hypot(here.x - homeHere.x, here.z - homeHere.z);
            farThere = Math.hypot(there.x - homeThere.x, there.z - homeThere.z);
            // Never over the table, on either screen.
            for (const at of [here, there]) expect(Math.abs(at.x) > hw + 0.3 || Math.abs(at.z) > hd + 0.3).toBe(true);
        }
        expect(far).toBeGreaterThan(1.5);
        expect(farThere).toBeGreaterThan(1.5);
        // The one not up stays put (each screen seats its own player up front, so compare on one screen).
        const sitting = await figureOf(other, otherName);
        expect(Math.hypot(sitting.x - otherHome.x, sitting.z - otherHome.z)).toBeLessThan(0.01);
    } finally {
        await Promise.all(contexts.map(c => c.close()));
    }
});
