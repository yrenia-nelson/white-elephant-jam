import { test, expect, type Page } from '@playwright/test';
import { readyUp, startGame } from './lobby';
import { tryUnwrapFromTable } from './tableActions';
import { mkdirSync } from 'node:fs';

// Eyeing gifts: whoever hovers over a gift (their turn or not), their avatar on everyone else's
// screen turns to look at it, leaning in when it's across the table, then eases back once they stop.

const PLAYER_NAME_INPUT = 'input[placeholder="e.g. Jolly Nick"]';
const GIFT_INPUT = 'input[placeholder="e.g. A mystery cactus"]';
const LOBBY_TITLE = 'h2:has-text("Game Lobby")';
const myTurn = (p: Page) => p.getByText('Your Turn!').isVisible().catch(() => false);

type Look = { yaw: number; pitch: number; lean: number; tilt: number; weight: number; giftId?: string } | null;
/** Where a player's avatar is looking, on this page (seats are numbered in the order of their name tags). */
const lookOf = async (p: Page, name: string) => {
    const seat = (await p.getByTestId('table-seat').evaluateAll(els => els.map(e => e.getAttribute('data-player-name')))).indexOf(name);
    expect(seat).toBeGreaterThanOrEqual(0);
    return p.evaluate(i => (window as unknown as { __lookOf: (who: number) => Look }).__lookOf(i), seat);
};
/** Where a player's name tag points (just above their head), in page pixels. */
const seatAt = async (p: Page, name: string) => {
    const b = (await p.locator(`[data-testid="table-seat"][data-player-name="${name}"]`).boundingBox())!;
    return [b.x + b.width / 2, b.y + b.height] as const;
};
// GAZE_SHOTS=1 saves before/after pictures of the watcher's table to artifacts/ (not committed).
const shot = async (p: Page, name: string) => {
    if (!process.env.GAZE_SHOTS) return;
    mkdirSync('artifacts', { recursive: true });
    await p.getByTestId('table-canvas').screenshot({ path: `artifacts/hover-gaze-${name}.png` });
};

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
            await readyUp(p);
        }
        await startGame(a);
        for (const p of [a, b]) {
            await expect(p.getByTestId('table-wrapped-gift')).toHaveCount(2);
            await expect(p.getByTestId('table-canvas')).toHaveAttribute('data-settled', 'true', { timeout: 15000 });
            await p.getByTestId('table-canvas').scrollIntoViewIfNeeded();
        }
        await expect.poll(async () => (await myTurn(a)) || (await myTurn(b)), { timeout: 15000 }).toBe(true); // a turn can arrive slowly on a busy CI runner
        // The one whose turn it ISN'T does the looking; whoever is up watches.
        const [up, hov] = (await myTurn(a)) ? [a, b] : [b, a];
        const hovName = hov === a ? 'Robin' : 'Sam';
        const upName = hov === a ? 'Sam' : 'Robin';
        await expect.poll(() => up.evaluate(() => typeof (window as unknown as { __lookOf?: unknown }).__lookOf)).toBe('function');
        // Let the opening hop finish, so the before shot is the usual pose.
        await up.waitForTimeout(1600);
        expect(await lookOf(up, hovName)).toBeNull();
        await shot(up, 'before');

        const box = (await hov.getByTestId('table-canvas').boundingBox())!;
        const upBox = (await up.getByTestId('table-canvas').boundingBox())!;
        const hover = (x: number, y: number) => hov.mouse.move(box.x + x, box.y + y, { steps: 6 });

        // The gift furthest from them, as the watcher sees the table (everyone sees themselves up front).
        const [sx, sy] = await seatAt(up, hovName);
        const gifts = await up.getByTestId('table-wrapped-gift').evaluateAll(els =>
            els.map(e => [e.getAttribute('data-gift-id')!, ...(e.getAttribute('data-screen') ?? '').split(',').map(Number)] as [string, number, number]));
        const away = (g: [string, number, number]) => Math.hypot(g[1] + upBox.x - sx, g[2] + upBox.y - sy);
        const [farId] = gifts.sort((p, q) => away(q) - away(p))[0];
        const gift = hov.locator(`[data-testid="table-wrapped-gift"][data-gift-id="${farId}"]`);
        const [gx, gy] = (await gift.getAttribute('data-screen'))!.split(',').map(Number);
        await hov.mouse.move(box.x + box.width / 2, box.y + box.height - 20);
        await hover(gx, gy);
        // A slightly shaky hand: the head doesn't twitch with it.
        for (const dx of [2, -2, 1, -1]) await hov.mouse.move(box.x + gx + dx, box.y + gy);

        // On the watcher's screen, they turn to that very gift, nod down at it and lean in.
        await expect.poll(async () => (await lookOf(up, hovName))?.weight ?? 0, { timeout: 1400 }).toBeGreaterThan(0.9);
        const look = (await lookOf(up, hovName))!;
        expect(look.giftId).toBe(farId);
        expect(look.lean).toBeGreaterThan(0.03);
        expect(look.pitch).toBeGreaterThan(0);
        // The watcher's own avatar isn't looking at anything.
        expect(await lookOf(up, upName)).toBeNull();
        await shot(up, 'after');

        // Pointing at the bow (the top of a tall gift) still counts as that gift.
        const [bx, by] = (await gift.getAttribute('data-bow'))!.split(',').map(Number);
        await hover(bx, by);
        await expect.poll(async () => (await lookOf(up, hovName))?.giftId, { timeout: 1400 }).toBe(farId);

        // Lean grows with distance: next to their seat, a head turn only; across the table, a lean.
        // (Both screens frame the table the same way, so a point on one is the same spot on the other.)
        const [cx, cy] = [upBox.x + upBox.width / 2, upBox.y + upBox.height / 2];
        const leanAt = async (f: number) => {
            await hover(sx - upBox.x + (cx - sx) * f, sy - upBox.y + (cy - sy) * f);
            await up.waitForTimeout(800);
            return (await lookOf(up, hovName))?.lean ?? 0;
        };
        const nearLean = await leanAt(0.5);
        const farLean = await leanAt(1.7);
        expect(nearLean).toBeLessThan(0.05);
        expect(farLean).toBeGreaterThan(nearLean + 0.08);

        // Pointing at the far left and far right of the table turns the head each way, and the gift's
        // direction lies between them, on its side of the table (toward it, not away).
        const yawAt = async (fx: number) => {
            await hover(box.width * fx, box.height * 0.45);
            await up.waitForTimeout(700);
            return (await lookOf(up, hovName))?.yaw ?? 0;
        };
        const left = await yawAt(0.15);
        await hover(box.width * 0.85, box.height * 0.45);
        const still = Date.now();
        await up.waitForTimeout(700);
        const right = (await lookOf(up, hovName))?.yaw ?? 0;
        expect(Math.abs(left - right)).toBeGreaterThan(0.3);
        const u = (look.yaw - right) / (left - right);
        expect(u).toBeGreaterThan(0);
        expect(u).toBeLessThan(1);
        if (Math.abs(gx - box.width / 2) > 60) expect(u > 0.5).toBe(gx < box.width / 2);

        // They stop moving: about 1.5 s later the head eases back to the usual glance.
        await expect.poll(() => lookOf(up, hovName), { timeout: 6000, intervals: [100] }).toBeNull();
        expect(Date.now() - still).toBeGreaterThan(1400);
        await up.waitForTimeout(300);
        await shot(up, 'relaxed');

        // Leaving the table lets go straight away (well before the 1.5 s hold would run out).
        await hover(gx, gy);
        await expect.poll(async () => (await lookOf(up, hovName))?.weight ?? 0, { timeout: 1400 }).toBeGreaterThan(0.5);
        await hov.dispatchEvent('[data-testid="table-canvas"]', 'pointerleave');
        await expect.poll(async () => (await lookOf(up, hovName))?.weight ?? 0, { timeout: 1000 }).toBeLessThan(0.3);
        await expect.poll(() => lookOf(up, hovName), { timeout: 3000 }).toBeNull();

        // Whoever is up looks around too.
        const upGift = up.locator(`[data-testid="table-wrapped-gift"][data-gift-id="${farId}"]`);
        const [ux, uy] = (await upGift.getAttribute('data-screen'))!.split(',').map(Number);
        await up.mouse.move(upBox.x + ux, upBox.y + uy, { steps: 6 });
        // (Both at once: a lean already under way can be toward somewhere else for a moment.)
        await expect.poll(async () => {
            const look = await lookOf(hov, upName);
            return (look?.weight ?? 0) > 0.5 && look?.giftId === farId;
        }, { timeout: 4000 }).toBe(true);
    } finally {
        await Promise.all(contexts.map(c => c.close()));
    }
});

test("a demo bot looks where its pointer goes, not just at a gift it's holding", async ({ page }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width: 1100, height: 900 });
    await page.goto('/');
    await page.fill('#player-name', 'Alex');
    await page.getByTestId('demo-play').click();
    await expect(page.getByTestId('table-canvas')).toHaveAttribute('data-settled', 'true', { timeout: 20000 });
    await expect.poll(() => page.evaluate(() => typeof (window as unknown as { __lookOf?: unknown }).__lookOf)).toBe('function');
    // Over a while, each time a bot's pointer is out and empty-handed: is that bot's head looking?
    let samples = 0, looking = 0;
    for (let i = 0; i < 80 && samples < 30; i++) {
        const r = await page.evaluate(() => {
            const names = Array.from(document.querySelectorAll('[data-testid="table-seat"]')).map(e => e.getAttribute('data-player-name'));
            const lookOf = (window as unknown as { __lookOf: (seat: number) => { weight: number } | null }).__lookOf;
            return Array.from(document.querySelectorAll('[data-testid="remote-cursor"][data-holding="false"]'))
                .map(c => names.indexOf(c.getAttribute('data-player-name')))
                .filter(seat => seat > 0)
                .map(seat => (lookOf(seat)?.weight ?? 0) > 0.5);
        });
        samples += r.length;
        looking += r.filter(Boolean).length;
        await page.waitForTimeout(200);
    }
    expect(samples).toBeGreaterThan(5);
    // (Easing in after a pointer first shows takes a moment: most, not all.)
    expect(looking / samples).toBeGreaterThan(0.6);
});

test("a demo bot's own hand does its stealing: it keeps hold of the gift as its figure runs over and back", async ({ page }) => {
    test.setTimeout(200_000);
    await page.setViewportSize({ width: 1100, height: 900 });
    await page.goto('/');
    await page.fill('#player-name', 'Alex');
    await page.getByTestId('demo-play').click();
    await expect(page.getByTestId('table-canvas')).toHaveAttribute('data-settled', 'true', { timeout: 20000 });
    const canvas = page.getByTestId('table-canvas');
    // Bots play on (yours too: auto-play) until one of them steals.
    let thief: string | null = null, holding = 0, looked = 0;
    for (const start = Date.now(); Date.now() - start < 120_000 && looked < 12;) {
        const r = await page.evaluate(() => {
            const reactions = document.querySelector('[data-testid="table-canvas"]')?.getAttribute('data-reactions') ?? '';
            const steals = reactions.split(' ').filter(x => x.endsWith(':steal')).map(x => x.slice(0, -':steal'.length));
            const held = Array.from(document.querySelectorAll('[data-testid="remote-cursor"][data-holding="true"]')).map(c => c.getAttribute('data-player-id'));
            return { steals, held };
        });
        const newest = r.steals.at(-1) ?? null;
        if (newest && newest !== thief) { thief = newest; holding = 0; looked = 0; }
        if (thief) { looked++; if (r.held.includes(thief)) holding++; }
        // My own turn: unwrap one (a person playing along), so the game goes on.
        if (!thief && await page.getByText('Your Turn!').isVisible().catch(() => false)) await tryUnwrapFromTable(page);
        await page.waitForTimeout(100);
    }
    await expect(canvas).toHaveAttribute('data-reactions', /:steal\b/);
    expect(thief).toBeTruthy();
    // Right after the steal (about a second of it): the thief's hand has hold of the gift.
    expect(holding).toBeGreaterThan(4);
});
