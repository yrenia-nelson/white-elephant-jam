import { test, expect } from '@playwright/test';

// In a demo, a bot's pointer moves like a person's: it drifts at its seat while its turn starts,
// travels smoothly to the gifts it thinks about (many small steps, not a jump), and taps to move.
const PLAYER_NAME_INPUT = 'input[placeholder="e.g. Jolly Nick"]';

type Sample = { t: number; id: string; x: number; y: number };

for (const scheme of ['light', 'dark'] as const) {
    test(`a demo bot's pointer reaches for gifts and taps to move (${scheme})`, async ({ page }) => {
        test.setTimeout(90000);
        await page.emulateMedia({ colorScheme: scheme });
        await page.setViewportSize({ width: 1280, height: 860 });
        // Every place each pointer on the table is put, from the start: recorded in the page as the
        // page moves it (a timer sampling it would be starved on a busy machine, and miss steps).
        await page.addInitScript(() => {
            const log: Sample[] = [];
            const last = new Map<string, string>();
            (window as unknown as { cursorLog: Sample[] }).cursorLog = log;
            // And when the page drew a frame (a starved one draws few: the pointer can't move more often).
            const frames: number[] = [];
            (window as unknown as { frames: number[] }).frames = frames;
            const frame = (t: number) => { frames.push(t); requestAnimationFrame(frame); };
            requestAnimationFrame(frame);
            new MutationObserver(() => {
                for (const el of Array.from(document.querySelectorAll<HTMLElement>('[data-testid="remote-cursor"]'))) {
                    const id = el.dataset.playerId!, at = `${el.style.left},${el.style.top}`;
                    if (last.get(id) === at) continue;
                    last.set(id, at);
                    log.push({ t: performance.now(), id, x: parseFloat(el.style.left), y: parseFloat(el.style.top) });
                }
            }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['style'] });
        });
        // What the bots think, as the server says it.
        const thoughts: Array<{ playerId: string; giftId: string | null }> = [];
        page.on('websocket', ws => ws.on('framereceived', f => {
            const m = typeof f.payload === 'string' && f.payload.startsWith('{"type":"BOT_THINKING"') ? JSON.parse(f.payload) : null;
            if (m) thoughts.push({ playerId: m.playerId, giftId: m.giftId });
        }));
        await page.goto('/');
        await page.fill(PLAYER_NAME_INPUT, 'Robin');
        await page.getByTestId('demo-play').click();
        await expect(page.getByTestId('table-view')).toBeVisible({ timeout: 15000 });

        // Bots go first: the one up shows its pointer, thinks about a gift, and taps where it moves.
        await expect(page.locator('[data-testid="remote-cursor"]').first()).toBeVisible({ timeout: 10000 });
        await expect.poll(() => thoughts.length, { timeout: 15000 }).toBeGreaterThan(0);
        const bot = thoughts[0].playerId;
        // The one up is followed in full; the bots waiting their turn fidget too, as small faint dots.
        await expect(page.locator(`[data-testid="remote-cursor"][data-player-id="${bot}"]`)).toHaveAttribute('data-faint', 'false');
        await expect(page.locator('[data-testid="remote-cursor"][data-faint="true"]').first()).toBeAttached({ timeout: 10000 });
        expect(thoughts[0].giftId).toBeTruthy();
        // (It looks over two or three gifts first: ~15 s here, longer on CI.)
        await expect(page.locator(`[data-testid="tap-ripple"][data-player-id="${bot}"]`).first()).toBeAttached({ timeout: 45000 });
        await page.screenshot({ path: `test-results/bot-cursor-${scheme}.png` });

        const log = (await page.evaluate(() => (window as unknown as { cursorLog: Sample[] }).cursorLog)).filter(s => s.id === bot);
        expect(log.length).toBeGreaterThan(12);
        // While it waits it drifts (it isn't parked on one spot). Over its first two seconds: they come
        // as the page is still loading its 3D table, and a starved page draws few frames then.
        const firstSeconds = log.filter(s => s.t - log[0].t < 2000);
        expect(new Set(firstSeconds.map(s => `${s.x.toFixed(1)},${s.y.toFixed(1)}`)).size).toBeGreaterThanOrEqual(4);
        // Its longest trip in any one second: made of many small steps, none of them most of the way.
        // (A step only counts as a jump between moves made close together: on a starved machine the
        // page can stall for half a second, and that gap isn't a jump on screen.)
        const steps = log.slice(1).map((s, i) => ({ t: s.t, d: Math.hypot(s.x - log[i].x, s.y - log[i].y), dt: s.t - log[i].t }));
        const frames = await page.evaluate(() => (window as unknown as { frames: number[] }).frames);
        let best = { length: 0, moving: 0, biggest: 0, frames: 0 };
        for (const start of steps) {
            const window = steps.filter(s => s.t >= start.t && s.t - start.t < 1000);
            const length = window.reduce((a, s) => a + s.d, 0);
            if (length > best.length) best = { length, moving: window.filter(s => s.d > 1).length, biggest: Math.max(0, ...window.filter(s => s.dt <= 100).map(s => s.d)), frames: frames.filter(t => t >= start.t && t - start.t < 1000).length };
        }
        expect(best.length).toBeGreaterThan(40);
        // Many small steps: three or more, and none half the trip. A page too starved to draw 8 frames
        // that second (4 a second, in a full suite on a loaded machine) can't show a glide at all (its
        // pointer follows the planned path's clock, so after a stall it jumps ahead), so then that's
        // only noted: the path itself, in small steps, is test/botCursor.test.ts's.
        if (best.frames >= 8) {
            expect(best.moving, `moving steps in the busiest second (${best.frames} frames drawn)`).toBeGreaterThanOrEqual(3);
            expect(best.biggest).toBeLessThan(best.length * 0.5);
        } else test.info().annotations.push({ type: 'starved', description: `${best.frames} frames drawn in the busiest second: glide not checked` });
    });
}
