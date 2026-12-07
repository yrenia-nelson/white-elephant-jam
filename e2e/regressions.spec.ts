import { test, expect, type Page } from '@playwright/test';

// Regression tests for bugs found in review: each failed before its fix.

const openDev = async (page: Page, settings: object) => {
    await page.goto('/dev');
    await page.evaluate(s => localStorage.setItem('white_elephant_devroom', JSON.stringify(s)), settings);
    await page.reload();
    return page.frameLocator('[data-testid="dev-frame"]');
};

/** A practice game with bots, with you put next in line; resolves once it's your turn. */
const demoOnMyTurn = async (page: Page) => {
    await page.goto('/');
    await page.getByTestId('demo-play').click();
    await expect(page.getByTestId('table-view')).toBeVisible({ timeout: 30_000 });
    const tools = page.getByTestId('practice-controls');
    await expect(tools).toBeVisible({ timeout: 15_000 });
    if ((await tools.getByTestId('practice-toggle').getAttribute('aria-expanded')) !== 'true') await tools.getByTestId('practice-toggle').click();
    const meNext = tools.getByTestId('practice-me-next');
    await expect(meNext).toBeVisible();
    if (await meNext.isEnabled()) await meNext.click();
    await expect(page.locator('[data-testid="turn-order-player"][data-state="now"]')).toContainText('You', { timeout: 60_000 });
};

test('dev room: Replay sets the table up again, without re-running the last command', async ({ page }) => {
    const frame = await openDev(page, { screen: 'table', labPlayers: 5, labOpened: 2 });
    const lab = frame.getByTestId('table-lab');
    await expect(lab).toHaveAttribute('data-opened', '2', { timeout: 20_000 });
    await page.getByTestId('dev-lab-open-1').click();
    await expect(lab).toHaveAttribute('data-opened', '3');
    await page.getByTestId('dev-replay').click();
    // The fresh table (give a re-run command time to land, if one is coming).
    await page.waitForTimeout(1500);
    await expect(lab).toHaveAttribute('data-opened', '2');
});

for (const [stage, startAt, speed] of [['wrapped', 0, 0.25], ['opened', 4300, 1]] as const) test(`unwrap reveal: Skip is on screen on a phone held sideways (844x390), ${stage}`, async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await page.goto('/dev?embed');
    // The dev room's stage, sent what its panel would send (slowed down, so the reveal stays up).
    const s = {
        screen: 'unwrap', gift: 0, customDescription: '', customPhoto: '', size: 'shoebox', shape: 'box', insideSize: 'pocket', insideShape: '', nested: false, fromGallery: false, look: 0,
        me: 'watcher', giver: 'none', stealMe: 'watcher', stealTug: false, stealsLeft: 2, stealsPerGift: 3,
        speed, startAt, sound: false, frame: 'window', loop: false, backdrop: 'plain', unwrap3d: false, rip: false, ripWatch: false, tear: 'cloth', tearSeed: 1, quality: 'auto', workerDelay: 0,
        labPlayers: 16, labOpened: 6, labSeat: 'player', figCount: 24, figPrefix: 'p', figEmote: 'none',
    };
    const skip = page.getByTestId('unwrap-reveal-skip');
    await expect.poll(async () => {
        await page.evaluate(st => window.postMessage({ type: 'devroom', s: st, run: 1 }, window.location.origin), s);
        return skip.count();
    }).toBeGreaterThan(0);
    await expect(skip).toBeVisible();
    const box = (await skip.boundingBox())!;
    expect(box.y, 'top of Skip').toBeGreaterThanOrEqual(0);
    expect(box.y + box.height, 'bottom of Skip').toBeLessThanOrEqual(390);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(844);
});

test('unwrapping with the keyboard: focus is kept when the reveal starts', async ({ page }) => {
    test.setTimeout(120_000);
    await demoOnMyTurn(page);
    const gift = page.getByTestId('table-wrapped-gift').first();
    await gift.dispatchEvent('click');
    const unwrap = page.getByTestId('table-unwrap');
    await expect(unwrap).toBeEnabled();
    await unwrap.focus();
    // Where focus is, each frame from the moment your reveal is up (a look from here could miss a gap).
    await page.evaluate(() => {
        const seen: string[] = [];
        (window as unknown as { focusSeen: string[] }).focusSeen = seen;
        const look = () => {
            const mine = Array.from(document.querySelectorAll('[data-testid="unwrap-reveal"]')).some(el => el.textContent?.includes('You are opening'));
            if (mine) seen.push(document.activeElement?.tagName ?? 'none');
            if (seen.length < 600) requestAnimationFrame(look);
        };
        requestAnimationFrame(look);
    });
    await page.keyboard.press('Enter');
    // Yours (a bot's reveal from the turn before may still be up).
    await expect(page.getByTestId('unwrap-reveal').filter({ hasText: 'You are opening' })).toBeVisible({ timeout: 10_000 });
    await page.waitForTimeout(1500);
    const seen = await page.evaluate(() => (window as unknown as { focusSeen: string[] }).focusSeen);
    expect(seen.length).toBeGreaterThan(0);
    // Not left on the page itself: a keyboard or screen reader user would lose their place. (A frame
    // or two as focus is handed over is fine; it sat there for dozens, until the 3D ripper showed.)
    expect(seen.filter(t => t === 'BODY').length, 'frames with focus on <body> during the reveal').toBeLessThanOrEqual(3);
});

test('a long-press point: nothing more is shared of your finger once you let go', async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1280, height: 860 });
    // Every presence message the page sends, with when.
    await page.addInitScript(() => {
        const sent: Array<{ t: number; kind: string; pointer: string }> = [];
        (window as unknown as { presenceSent: typeof sent }).presenceSent = sent;
        const send = WebSocket.prototype.send;
        WebSocket.prototype.send = function (data) {
            if (typeof data === 'string' && data.includes('"PRESENCE"')) {
                try { const m = JSON.parse(data); if (m.kind) sent.push({ t: performance.now(), kind: m.kind, pointer: m.pointer }); } catch { /* not ours */ }
            }
            return send.call(this, data);
        };
    });
    await page.goto('/');
    await page.getByTestId('demo-play').click();
    await expect(page.getByTestId('table-view')).toBeVisible({ timeout: 30_000 });
    const holder = page.getByTestId('table-canvas');
    await expect(holder).toBeVisible();
    await page.waitForTimeout(2000); // the 3D table settles
    const result = await holder.evaluate(async el => {
        const canvas = (el.tagName === 'CANVAS' ? el : el.querySelector('canvas')) as HTMLCanvasElement;
        const r = canvas.getBoundingClientRect();
        const x = r.left + r.width / 2, y = r.top + r.height * 0.6;
        const ev = (type: string, dx = 0) => new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch', isPrimary: true, button: 0, buttons: type === 'pointerup' ? 0 : 1, clientX: x + dx, clientY: y });
        canvas.dispatchEvent(ev('pointerdown'));
        // Held still: a long-press starts pointing.
        await new Promise(res => setTimeout(res, 800));
        const pointing = canvas.dataset.pointing === 'true';
        // The finger moves and lifts before the next frame is drawn.
        canvas.dispatchEvent(ev('pointermove', 30));
        canvas.dispatchEvent(ev('pointerup', 30));
        const upAt = performance.now();
        await new Promise(res => setTimeout(res, 600));
        const sent = (window as unknown as { presenceSent: Array<{ t: number; kind: string; pointer: string }> }).presenceSent;
        return { pointing, all: sent.map(m => m.kind), after: sent.filter(m => m.t >= upAt && m.pointer === 'touch').map(m => m.kind) };
    });
    expect(result.pointing, 'the long-press started a point').toBe(true);
    expect(result.all).toContain('point');
    // After letting go: no "move" (it would leave your finger's dot on everyone's table).
    expect(result.after).not.toContain('move');
});
