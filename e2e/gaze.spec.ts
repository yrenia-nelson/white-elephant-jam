import { test, expect, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';

// Eyeing gifts: whoever hovers over a gift, their avatar on everyone else's screen turns to look at
// it (and leans in, when it's across the table), then eases back once they stop.

const PLAYER_NAME_INPUT = 'input[placeholder="e.g. Jolly Nick"]';
const GIFT_INPUT = 'input[placeholder="e.g. A mystery cactus"]';
const LOBBY_TITLE = 'h2:has-text("Game Lobby")';

type Look = { yaw: number; pitch: number; lean: number; tilt: number; weight: number } | null;
/** Where a player's avatar is looking, on this page (seats are numbered in the order their name tags are). */
const lookOf = async (p: Page, name = 'Robin') => {
    const seat = (await p.getByTestId('table-seat').evaluateAll(els => els.map(e => e.getAttribute('data-player-name')))).indexOf(name);
    expect(seat).toBeGreaterThanOrEqual(0);
    return p.evaluate(i => (window as unknown as { __lookOf: (who: number) => Look }).__lookOf(i), seat);
};
const SHOTS = 'artifacts';

test('hovering a far gift turns your head toward it on the other screen, and you lean in', async ({ browser }) => {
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
        }
        await a.getByTestId('start-game').click();
        for (const p of [a, b]) {
            await expect(p.getByTestId('table-wrapped-gift')).toHaveCount(2);
            await expect(p.getByTestId('table-canvas')).toHaveAttribute('data-settled', 'true', { timeout: 15000 });
            await p.getByTestId('table-canvas').scrollIntoViewIfNeeded();
        }
        await expect.poll(() => b.evaluate(() => typeof (window as unknown as { __lookOf?: unknown }).__lookOf)).toBe('function');
        // Let the opening hop (whoever's up) finish, so the before shot is the usual pose.
        await b.waitForTimeout(1600);
        expect(await lookOf(b)).toBeNull();
        mkdirSync(SHOTS, { recursive: true });
        await b.getByTestId('table-canvas').screenshot({ path: `${SHOTS}/hover-gaze-before.png` });

        // Robin hovers the gift furthest across the table from them (highest up on their screen).
        const box = (await a.getByTestId('table-canvas').boundingBox())!;
        const spots = await a.getByTestId('table-wrapped-gift').evaluateAll(els => els.map(e => (e.getAttribute('data-screen') ?? '').split(',').map(Number)));
        const [gx, gy] = spots.sort((p, q) => p[1] - q[1])[0];
        await a.mouse.move(box.x + box.width / 2, box.y + box.height - 20);
        await a.mouse.move(box.x + gx, box.y + gy, { steps: 8 });
        // A slightly shaky hand: the head doesn't twitch with it.
        for (const dx of [2, -2, 1, -1]) await a.mouse.move(box.x + gx + dx, box.y + gy);

        // On Sam's screen, Robin turns toward it, nods down at it and leans in.
        await expect.poll(async () => (await lookOf(b))?.weight ?? 0, { timeout: 5000 }).toBeGreaterThan(0.9);
        const look = (await lookOf(b))!;
        expect(look.lean).toBeGreaterThan(0.03);
        expect(look.pitch).toBeGreaterThan(0);
        // Sam's own avatar isn't looking at anything.
        expect(await lookOf(b, 'Sam')).toBeNull();
        await b.getByTestId('table-canvas').screenshot({ path: `${SHOTS}/hover-gaze-after.png` });

        // Pointing at the far left and far right of the table turns the head each way.
        const yawAt = async (fx: number) => {
            await a.mouse.move(box.x + box.width * fx, box.y + box.height * 0.45, { steps: 6 });
            await b.waitForTimeout(700);
            return (await lookOf(b))?.yaw ?? 0;
        };
        const left = await yawAt(0.15);
        const right = await yawAt(0.85);
        expect(Math.abs(left - right)).toBeGreaterThan(0.3);
        // ...and the gift's direction lies between them, on its side of the table (toward it, not away).
        const u = (look.yaw - right) / (left - right);
        expect(u).toBeGreaterThan(0);
        expect(u).toBeLessThan(1);
        expect(u > 0.5).toBe(gx < box.width / 2);

        // They stop moving: about 1.5 s later the head eases back to the usual glance.
        const still = Date.now();
        await expect.poll(() => lookOf(b), { timeout: 5000, intervals: [100] }).toBeNull();
        expect(Date.now() - still).toBeGreaterThan(1200);
        await b.waitForTimeout(300);
        await b.getByTestId('table-canvas').screenshot({ path: `${SHOTS}/hover-gaze-relaxed.png` });

        // And leaving the table lets go straight away.
        await a.mouse.move(box.x + gx, box.y + gy, { steps: 4 });
        await expect.poll(async () => (await lookOf(b))?.weight ?? 0).toBeGreaterThan(0.5);
        await a.mouse.move(box.x + box.width / 2, box.y - 40);
        await a.dispatchEvent('[data-testid="table-canvas"]', 'pointerleave');
        await expect.poll(() => lookOf(b), { timeout: 1500 }).toBeNull();
    } finally {
        await Promise.all(contexts.map(c => c.close()));
    }
});
